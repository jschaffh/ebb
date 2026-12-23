"use client";

/**
 * Moving a piece of the flow by hand: the drag from a cell's tag, the bar that
 * shows where it would land, the turn to another sheet on the way, and the same
 * move made from the keyboard.
 *
 * The drag is the browser's own. Its source is the pane and not the tag that
 * was pressed, because turning to another sheet draws over that tag, and a
 * browser says nothing about the end of a drag whose source is gone.
 */

import type { HotTableRef } from "@handsontable/react-wrapper";
import type Handsontable from "handsontable";
import { useCallback, useEffect, type RefObject } from "react";

import type { PlannedCell } from "@/lib/bridge/flowPlan";
import { contactName } from "@/lib/collab/contacts";
import { executeCommand } from "@/lib/commands/commands";
import type { CommandId } from "@/lib/commands/registry";
import { gridCol, toGridCol, toMemoryCol, toModelCol, type ModelCol } from "@/lib/grid/colSpace";
import { sheetInMemory } from "@/lib/grid/dropPiece";
import type { MoveRange } from "@/lib/grid/moveSession";
import {
    aimAt,
    aimAway,
    aimedCells,
    aimedRow,
    heldBy,
    heldCells,
    heldFrom,
    heldText,
    isInHand,
    letGo,
    pickUp,
    pickUpLines,
    putDown,
    stepAim,
} from "@/lib/grid/pieceInHand";
import { pieceAt } from "@/lib/grid/pieces";
import { getPresences } from "@/lib/grid/presenceBridge";
import { lockLabel } from "@/lib/grid/presenceDecor";
import { liveKeymap } from "@/lib/keymap/effective";
import { resolveCommand } from "@/lib/keymap/resolve";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { focusedSheetId, useFlowStore } from "@/lib/store/useFlowStore";

/** Says a drag is a piece of a flow, which text dragged in from elsewhere is not. */
const PIECE_TYPE = "application/x-ebb-piece";
/** How long a piece has to be held over a sheet's name to turn to that sheet. */
const HOLD_MS = 500;
/** How near an edge of the flow a piece has to be held to scroll it, in px. */
const EDGE = 40;
/** The most one drag event scrolls. Browsers send them on while nothing moves. */
const MAX_SCROLL = 24;
/** What a cell is picked up by. */
const HANDLE = ".flow-kind, .flow-grip";

/** The commands that turn to another sheet, which a move in progress goes along with. */
const TURNS_SHEET = /^sheet\.(next|prev|jump\d)$/;

interface Cell {
    row: number;
    col: ModelCol;
}

interface PaneRefs {
    wrapRef: RefObject<HTMLDivElement | null>;
    hotRef: RefObject<HotTableRef | null>;
    sheetIdRef: RefObject<string | null>;
    spacersRef: RefObject<number>;
    /** A viewer may select a block by its tag and may not move it. */
    viewOnly: boolean;
    /** Says who is typing in a cell, and so why it stays where it is. */
    refuse: (holder: string) => void;
}

// --- Turning to another sheet --------------------------------------------------

let hovered: string | null = null;
let holding: ReturnType<typeof setTimeout> | undefined;

function hoverSheet(id: string | null): void {
    if (id === hovered) return;
    clearTimeout(holding);
    hovered = id;
    if (id === null || id === focusedSheetId(useFlowStore.getState())) return;
    holding = setTimeout(() => {
        if (heldBy()) useFlowStore.getState().setActiveSheet(id);
    }, HOLD_MS);
}

/** What an event is over. A drag can report the text it is over and not the element. */
function closest(e: Event, selector: string): HTMLElement | null {
    const at = e.target instanceof Text ? e.target.parentElement : e.target;
    return at instanceof Element ? at.closest<HTMLElement>(selector) : null;
}

/** Every sheet's name, wherever the sheet list is, carries its id. */
function watchSheetNames(e: DragEvent): void {
    const name = closest(e, "[data-sheet-id]");
    hoverSheet(name?.dataset.sheetId ?? null);
}

/** Nothing landed, so the debater is put back on the sheet the piece is still on. */
function cancel(): void {
    const from = heldFrom();
    letGo();
    if (from && from !== focusedSheetId(useFlowStore.getState())) {
        useFlowStore.getState().setActiveSheet(from);
    }
}

// --- Drawing -------------------------------------------------------------------

function addBar(td: HTMLElement, edge: "top" | "bottom"): void {
    const bar = document.createElement("span");
    bar.className = `flow-drop-bar at-${edge}`;
    td.append(bar);
    td.classList.add("cell-aimed");
}

function clearBars(within: ParentNode): void {
    for (const bar of within.querySelectorAll(".flow-drop-bar")) {
        bar.parentElement?.classList.remove("cell-aimed");
        bar.remove();
    }
}

/** Draws the bar without a render of the grid, which a pointer move cannot wait for. */
function moveBar(hot: Handsontable, sheetId: string, spacers: number): void {
    clearBars(hot.rootElement);
    const aimed = aimedCells(sheetId);
    for (const col of aimed?.cols ?? []) {
        const td = hot.getCell(aimed!.row, toGridCol(col, spacers));
        if (td) addBar(td, aimed!.edge);
    }
}

/** How far to scroll for a pointer at `at` between two edges: faster further in. */
function pull(at: number, start: number, end: number): number {
    // The edge zones of a pane too small to hold two of them meet in the middle.
    const edge = Math.min(EDGE, (end - start) / 2);
    const depth = at < start + edge ? at - start - edge : Math.max(at - end + edge, 0);
    return Math.round((Math.max(Math.min(depth / edge, 1), -1) || 0) * MAX_SCROLL);
}

/**
 * Scrolls the flow under a piece held at its edge. A browser does this for a
 * page and not for the box the grid scrolls in.
 */
function scrollAtEdge(hot: Handsontable, e: DragEvent): void {
    const holder = hot.rootElement.querySelector<HTMLElement>(".ht_master .wtHolder");
    if (!holder) return;
    const { top, bottom, left, right } = holder.getBoundingClientRect();
    holder.scrollTop += pull(e.clientY, top, bottom);
    holder.scrollLeft += pull(e.clientX, left, right);
}

/** What follows the pointer: the piece's first line, and how much comes with it. */
function dragImage(): HTMLElement {
    const { text, more } = heldText() ?? { text: "", more: 0 };
    const image = document.createElement("div");
    image.className = "flow-drag-image";
    image.textContent = more > 0 ? `${text} (+${more})` : text;
    document.body.append(image);
    // The browser takes its picture as the drag starts and has no use for it after.
    setTimeout(() => image.remove());
    return image;
}

/** Hands what was just picked up to the browser, which carries it from here. */
function startDrag(data: DataTransfer | null): void {
    if (data) {
        // The type is the message. What is held stays in `pieceInHand`.
        data.setData(PIECE_TYPE, "");
        data.effectAllowed = "move";
        data.setDragImage(dragImage(), 12, 12);
    }
    document.addEventListener("dragover", watchSheetNames);
}

/** The end of a drag, wherever it came from. Answers whether it had landed nowhere. */
function endDrag(): boolean {
    document.removeEventListener("dragover", watchSheetNames);
    hoverSheet(null);
    if (heldBy() !== "pointer") return false;
    cancel();
    return true;
}

/**
 * Starts dragging lines of a file, from beside the flow. The panes take them the
 * way they take a piece of their own. Answers whether there is anything to drag,
 * and a partner who is only viewing has nothing.
 */
export function startFileDrag(data: DataTransfer | null, lines: readonly PlannedCell[]): boolean {
    if (useCollabStore.getState().selfRole === "viewer" || !pickUpLines(lines)) return false;
    startDrag(data);
    return true;
}

export function endFileDrag(): void {
    // The pane it was over drew the bar, and hears no end of this drag.
    if (endDrag()) clearBars(document);
}

/** The selected ranges, in the sheet's own columns. */
function selectedRanges(hot: Handsontable, spacers: number): MoveRange[] {
    return (hot.getSelected() ?? []).map(([r1, c1, r2, c2]) => ({
        startRow: Math.max(Math.min(r1, r2), 0),
        endRow: Math.max(r1, r2),
        startCol: Math.max(Math.min(c1, c2) - spacers, 0),
        endCol: Math.max(c1, c2) - spacers,
    }));
}

/**
 * Wires a pane for moving pieces. `drawPiece` marks a cell as the grid renders
 * it, and `moveKey` answers whether a key belongs to a move in progress.
 */
export function useDragPieces({
    wrapRef,
    hotRef,
    sheetIdRef,
    spacersRef,
    viewOnly,
    refuse,
}: PaneRefs): {
    drawPiece: (td: HTMLElement, row: number, col: ModelCol) => void;
    moveKey: (e: KeyboardEvent) => boolean;
} {
    useEffect(() => {
        const wrap = wrapRef.current;
        if (!wrap) return;
        let pressed: (Cell & { among: boolean }) | null = null;

        const cellAt = (td: HTMLElement | null): Cell | null => {
            const hot = hotRef.current?.hotInstance;
            const at = hot && td ? hot.getCoords(td as HTMLTableCellElement) : null;
            if (!at || at.row === null || at.col === null || at.row < 0 || at.col < 0) return null;
            const col = toModelCol(gridCol(at.col), spacersRef.current);
            return col === null ? null : { row: at.row, col };
        };

        const select = ({ row, col }: Cell) => {
            const hot = hotRef.current?.hotInstance;
            const grid = sheetIdRef.current && sheetInMemory(sheetIdRef.current);
            if (!hot || !grid) return;
            const at = toGridCol(col, spacersRef.current);
            const piece = pieceAt(grid, row, toMemoryCol(col));
            const rows = piece?.rows ?? [row];
            hot.selectCell(rows[0], at, rows[rows.length - 1], at, false);
        };

        const onMouseDown = (e: MouseEvent) => {
            if (e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
            const hot = hotRef.current?.hotInstance;
            if (!hot || !closest(e, HANDLE)) return;
            const cell = cellAt(closest(e, "td"));
            if (!cell) return;
            // Kept from Handsontable, which cancels a press to start selecting
            // with it, and a cancelled press starts no drag.
            e.stopPropagation();
            hot.getActiveEditor()?.finishEditing();
            const ranges = selectedRanges(hot, spacersRef.current);
            const among =
                ranges.some(
                    (r) =>
                        cell.row >= r.startRow &&
                        cell.row <= r.endRow &&
                        cell.col >= r.startCol &&
                        cell.col <= r.endCol,
                ) &&
                (ranges.length > 1 ||
                    ranges[0].startRow !== ranges[0].endRow ||
                    ranges[0].startCol !== ranges[0].endCol);
            if (!among) select(cell);
            pressed = { ...cell, among };
            if (!viewOnly) wrap.draggable = true;
        };

        // A press that never became a drag is a click on that one piece.
        const onMouseUp = () => {
            if (pressed?.among && !heldBy()) select(pressed);
            pressed = null;
            wrap.draggable = false;
        };

        const onDragStart = (e: DragEvent) => {
            const hot = hotRef.current?.hotInstance;
            const sheetId = sheetIdRef.current;
            if (!pressed || !hot || !sheetId) return;
            const { row, col, among } = pressed;
            const ranges = among ? selectedRanges(hot, spacersRef.current) : [];
            if (viewOnly || !pickUp(sheetId, row, col, ranges, "pointer")) {
                e.preventDefault();
                return;
            }
            const holder = typingIn(sheetId);
            if (holder !== null) {
                letGo();
                refuse(holder);
                e.preventDefault();
                return;
            }
            startDrag(e.dataTransfer);
            hot.render();
        };

        const onDragOver = (e: DragEvent) => {
            const hot = hotRef.current?.hotInstance;
            const sheetId = sheetIdRef.current;
            if (!hot || !sheetId || heldBy() !== "pointer") return;
            if (!e.dataTransfer?.types.includes(PIECE_TYPE)) return;
            const td = closest(e, "td");
            const cell = cellAt(td);
            const box = td?.getBoundingClientRect();
            const lower = box !== undefined && e.clientY > box.top + box.height / 2;
            if (cell && aimAt(sheetId, cell.row, cell.col, lower)) {
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
            } else aimAway();
            scrollAtEdge(hot, e);
            moveBar(hot, sheetId, spacersRef.current);
        };

        const onDragLeave = (e: DragEvent) => {
            const hot = hotRef.current?.hotInstance;
            const sheetId = sheetIdRef.current;
            if (!hot || !sheetId || heldBy() !== "pointer") return;
            if (e.relatedTarget && wrap.contains(e.relatedTarget as Node)) return;
            aimAway();
            moveBar(hot, sheetId, spacersRef.current);
        };

        const onDrop = (e: DragEvent) => {
            const hot = hotRef.current?.hotInstance;
            if (!hot || heldBy() !== "pointer") return;
            if (!e.dataTransfer?.types.includes(PIECE_TYPE)) return;
            e.preventDefault();
            putDown(hot);
            hot.render();
        };

        const onDragEnd = () => {
            pressed = null;
            wrap.draggable = false;
            if (endDrag()) hotRef.current?.hotInstance?.render();
        };

        // Capture, so this runs before Handsontable's listener on its root.
        wrap.addEventListener("mousedown", onMouseDown, { capture: true });
        document.addEventListener("mouseup", onMouseUp);
        wrap.addEventListener("dragstart", onDragStart);
        wrap.addEventListener("dragover", onDragOver);
        wrap.addEventListener("dragleave", onDragLeave);
        wrap.addEventListener("drop", onDrop);
        wrap.addEventListener("dragend", onDragEnd);
        return () => {
            wrap.removeEventListener("mousedown", onMouseDown, { capture: true });
            document.removeEventListener("mouseup", onMouseUp);
            wrap.removeEventListener("dragstart", onDragStart);
            wrap.removeEventListener("dragover", onDragOver);
            wrap.removeEventListener("dragleave", onDragLeave);
            wrap.removeEventListener("drop", onDrop);
            wrap.removeEventListener("dragend", onDragEnd);
            document.removeEventListener("dragover", watchSheetNames);
            hoverSheet(null);
            // A pane that is gone hears neither the end of its drag nor another key.
            letGo();
        };
    }, [wrapRef, hotRef, sheetIdRef, spacersRef, viewOnly, refuse]);

    const drawPiece = useCallback(
        (td: HTMLElement, row: number, col: ModelCol) => {
            const sheetId = sheetIdRef.current;
            if (!sheetId || !heldBy()) return;
            if (isInHand(sheetId, row, col)) td.classList.add("cell-moving");
            const aimed = aimedCells(sheetId);
            if (aimed?.row === row && aimed.cols.includes(col)) addBar(td, aimed.edge);
        },
        [sheetIdRef],
    );

    const moveKey = useCallback(
        (e: KeyboardEvent): boolean => {
            const hot = hotRef.current?.hotInstance;
            const sheetId = sheetIdRef.current;
            if (!hot || !sheetId || heldBy() !== "keys") return false;
            const far = e.metaKey || e.ctrlKey;
            const steps: Record<string, Parameters<typeof stepAim>[1]> = {
                ArrowUp: { rows: -1, far },
                ArrowDown: { rows: 1, far },
                ArrowLeft: { cols: -1 },
                ArrowRight: { cols: 1 },
            };
            if (e.key === "Escape") cancel();
            else if (e.key === "Enter") putDown(hot);
            else if (steps[e.key]) stepAim(sheetId, steps[e.key]);
            else {
                const command = resolveCommand(liveKeymap(useFlowStore.getState()), {
                    key: e.key,
                    code: e.code,
                    metaKey: e.metaKey,
                    ctrlKey: e.ctrlKey,
                    altKey: e.altKey,
                    shiftKey: e.shiftKey,
                    getModifierState: (key) => e.getModifierState(key),
                });
                if (command && TURNS_SHEET.test(command)) turnSheet(command);
                return true;
            }
            hot.render();
            const row = aimedRow();
            if (row !== null) hot.scrollViewportTo({ row });
            return true;
        },
        [hotRef, sheetIdRef],
    );

    return { drawPiece, moveKey };
}

/** Turns to another sheet with the piece in hand, aimed at the same row of it. */
function turnSheet(command: CommandId): void {
    executeCommand(command);
    const to = focusedSheetId(useFlowStore.getState());
    if (to) stepAim(to, {});
}

/** Who has an editor open on a cell of the piece in hand, or null. */
function typingIn(sheetId: string): string | null {
    const { contacts } = useFlowStore.getState();
    for (const { row, col } of heldCells()) {
        const holder = lockLabel(getPresences(), sheetId, col, row, Date.now(), (id) =>
            contactName(contacts, id),
        );
        if (holder !== null) return holder;
    }
    return null;
}
