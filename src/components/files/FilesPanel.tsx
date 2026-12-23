"use client";

import { CaretDown, CaretLeft, CaretRight, PushPin } from "@phosphor-icons/react";
import {
    memo,
    useCallback,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    type DragEvent,
    type KeyboardEvent,
    type MouseEvent,
    type PointerEvent,
} from "react";

import { endFileDrag, startFileDrag } from "@/components/flow/useDragPieces";
import { segmentedTabClass } from "@/components/ui/segmented-tab";
import { Tip } from "@/components/ui/tooltip";
import { marksForKind } from "@/lib/bridge/flowPlan";
import { PROBLEM_TEXT, type FileEntry, type LineKind, type OutlineLine } from "@/lib/bridge/live";
import { executeCommand } from "@/lib/commands/commands";
import { PANEL_WIDTH_MAX, PANEL_WIDTH_MIN, panelWidth } from "@/lib/files/panelMemory";
import { DEPTHS, panelKey, type PanelRow } from "@/lib/files/panelRows";
import { kindTag } from "@/lib/grid/labels";
import { liveKeymap } from "@/lib/keymap/effective";
import { resolveCommand } from "@/lib/keymap/resolve";
import { isMacPlatform } from "@/lib/platform";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { useFilesPanel } from "@/lib/store/useFilesPanel";
import { focusedSheetId, useFlowStore } from "@/lib/store/useFlowStore";
import { cn } from "@/lib/utils";

/** Every row is this tall, so which ones are in view is a division. */
const ROW = 26;
/** Rows drawn past each edge of the view, so a scroll does not outrun them. */
const SPARE = 8;
/** What the view is taken to hold until it has been measured. */
const GUESS = 800;
/** How far each level is indented, in px. */
const INDENT = 14;
/** How often to look for a CardMirror that is not running. It reads one file. */
const LOOK_MS = 2_000;

const LIST_ID = "files-panel-list";
const rowId = (row: number) => `files-row-${row}`;

/** What a line is, in full, for a screen reader. */
const KIND_NAME: Record<LineKind, string> = {
    pocket: "Pocket",
    hat: "Hat",
    block: "Block",
    tag: "Card",
    analytic: "Analytic",
};

/**
 * The files beside the flow: a list of them, and the outline of the one that is
 * open. The box at the top has the keyboard the whole time, so a letter always
 * filters and an arrow always moves; what each key does is `panelKey`'s to say.
 */
export default function FilesPanel() {
    const { view, asked, file, problem, undoable } = useFilesPanel();
    const text = useFilesPanel((s) => s.text);
    const box = useRef<HTMLInputElement>(null);
    const panel = useRef<HTMLElement>(null);
    const count = useFilesPanel((s) => (s.view === "files" ? s.files.length : s.rows.length));
    const selected = useFilesPanel((s) =>
        s.view === "files" ? s.at : s.rows.findIndex((row) => row.index === s.line),
    );
    const width = useFilesPanel((s) => s.width);
    const inFile = view === "outline";

    // Asked for from the palette, the panel opens under a dialog that gives the
    // focus back to the flow as it closes, so it is taken again after that.
    useEffect(() => {
        const take = () => {
            box.current?.focus({ preventScroll: true });
            box.current?.select();
        };
        take();
        const id = requestAnimationFrame(take);
        return () => cancelAnimationFrame(id);
    }, [asked]);

    // The list starts on the page's own file.
    const page = useFlowStore((s) => focusedSheetId(s));
    const shownPage = useRef(page);
    useEffect(() => {
        if (shownPage.current === page) return;
        shownPage.current = page;
        useFilesPanel.getState().pageChanged();
    }, [page]);

    // What is wrong is put right in CardMirror, so coming back is when to look.
    // Only one that is closed is looked for in between, since that asks nothing
    // of it: another call could put its question to the debater again.
    useEffect(() => {
        if (!problem) return;
        const again = () => useFilesPanel.getState().retry();
        window.addEventListener("focus", again);
        const timer = problem === "closed" ? setInterval(again, LOOK_MS) : undefined;
        return () => {
            window.removeEventListener("focus", again);
            clearInterval(timer);
        };
    }, [problem]);

    function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
        const { act } = useFilesPanel.getState();
        const command = resolveCommand(liveKeymap(useFlowStore.getState()), e.nativeEvent);
        const undo = undoable && (command === "edit.undo" || command === "edit.redo");
        const action = panelKey(e.nativeEvent, isMacPlatform());
        if (!action && !undo && command !== "panel.files") return;
        e.preventDefault();
        e.stopPropagation();
        if (action) act(action);
        else if (undo) executeCommand(command);
        else box.current?.select();
    }

    const label = inFile ? `Filter ${file?.name ?? "this file"}` : "Search your files";

    return (
        <aside
            ref={panel}
            className="no-print group/files border-border bg-card relative flex h-full shrink-0 flex-col border-l"
            style={{ width }}
            aria-label="Files"
            data-testid="files-panel"
            data-keeps-focus
        >
            <Edge
                width={width}
                // Straight to the element: the grid measures itself again on every
                // change of the width in the store, which a pointer cannot wait for.
                onDrag={(to) => {
                    if (panel.current) panel.current.style.width = `${to}px`;
                }}
            />
            <div className="flex h-9 shrink-0 items-center gap-1 px-2 text-[13px]">
                {inFile && (
                    <Tip label="Back to your files">
                        <button
                            type="button"
                            aria-label="Back to your files"
                            onClick={() => useFilesPanel.getState().act({ do: "back" })}
                            className="text-muted-foreground hover:text-foreground hover:bg-accent shrink-0 rounded p-1 transition-colors"
                        >
                            <CaretLeft size={14} />
                        </button>
                    </Tip>
                )}
                <h2 className="text-foreground min-w-0 flex-1 truncate px-1 font-semibold">
                    {inFile ? file?.name : "Files"}
                </h2>
                {inFile && <DepthButtons onPress={() => box.current?.focus()} />}
            </div>
            <input
                ref={box}
                type="text"
                value={text}
                onChange={(e) => useFilesPanel.getState().setText(e.target.value)}
                onKeyDown={onKeyDown}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                placeholder={inFile ? "Filter by heading, tag or cite" : "Search your files"}
                // The caret carries the focus, as it does in the search palette.
                className="border-border text-foreground placeholder:text-muted-foreground w-full shrink-0 border-y bg-transparent px-3 py-1.5 text-[13px] outline-none!"
                data-testid="files-box"
                data-flow-undo={undoable ? "" : undefined}
                role="combobox"
                aria-label={label}
                aria-expanded
                aria-haspopup={inFile ? "tree" : "listbox"}
                aria-controls={LIST_ID}
                aria-activedescendant={
                    !problem && selected >= 0 && selected < count ? rowId(selected) : undefined
                }
            />
            {problem ? (
                <Said>{PROBLEM_TEXT[problem]}</Said>
            ) : (
                <Rows
                    key={inFile ? file?.file : "files"}
                    count={count}
                    selected={selected}
                    box={box}
                />
            )}
            <div className="border-border text-muted-foreground flex shrink-0 gap-x-3 border-t px-3 py-1.5 text-[11px]">
                <span>{inFile ? "Enter put on flow" : "Enter open"}</span>
                <span>Tab to flow</span>
                <span>{inFile ? "Esc to files" : "Esc close"}</span>
            </div>
        </aside>
    );
}

function Said({ children }: { children: React.ReactNode }) {
    return (
        <div
            role="status"
            data-testid="files-message"
            className="text-muted-foreground min-h-0 flex-1 px-3 py-2 text-[13px]"
        >
            {children}
        </div>
    );
}

function DepthButtons({ onPress }: { onPress: () => void }) {
    const depth = useFilesPanel((s) => s.depth);
    return (
        <div
            role="group"
            aria-label="Show down to"
            className="border-border flex flex-none overflow-hidden rounded-md border text-[11px]"
        >
            {DEPTHS.map(({ depth: to, label, name }) => (
                <Tip key={to} label={`Show ${name} (Alt+${to})`}>
                    <button
                        type="button"
                        aria-label={`Show ${name}`}
                        aria-pressed={depth === to}
                        onClick={() => {
                            useFilesPanel.getState().act({ do: "depth", to });
                            onPress();
                        }}
                        className={segmentedTabClass(depth === to)}
                        data-testid={`files-depth-${to}`}
                    >
                        {label}
                    </button>
                </Tip>
            ))}
        </div>
    );
}

// --- Rows --------------------------------------------------------------------------

interface RowsProps {
    count: number;
    /** Which row is selected, or -1. */
    selected: number;
    box: React.RefObject<HTMLInputElement | null>;
}

/**
 * The rows in view, out of however many there are. The list is what a line is
 * dragged by rather than the line, because one scrolled out of view on the way
 * is gone, and a browser says nothing about the end of a drag whose source is.
 */
function Rows({ count, selected, box }: RowsProps) {
    const { view, files, outline, rows, text, slow, file } = useFilesPanel();
    const viewOnly = useCollabStore((s) => s.selfRole === "viewer");
    const list = useRef<HTMLDivElement>(null);
    const pressed = useRef<number | null>(null);
    const [top, setTop] = useState(0);
    const [height, setHeight] = useState(GUESS);
    const inFile = view === "outline";

    useEffect(() => {
        const el = list.current;
        if (!el || typeof ResizeObserver === "undefined") return;
        const watch = new ResizeObserver(() => setHeight(el.clientHeight || GUESS));
        watch.observe(el);
        return () => watch.disconnect();
    }, []);

    // Before the paint, so the selection never shows out of view. The first time,
    // it goes in the middle, with what is around it on both sides.
    const placed = useRef(false);
    useLayoutEffect(() => {
        const el = list.current;
        if (!el || selected < 0) return;
        const tall = el.clientHeight || GUESS;
        const at = selected * ROW;
        if (!placed.current) el.scrollTop = at - (tall - ROW) / 2;
        else if (at < el.scrollTop) el.scrollTop = at;
        else if (at + ROW > el.scrollTop + tall) el.scrollTop = at + ROW - tall;
        placed.current ||= count > 0;
        setTop(el.scrollTop);
    }, [selected, count]);

    const rowUnder = (e: MouseEvent | DragEvent): number | null => {
        const row = (e.target as Element).closest<HTMLElement>("[data-row]")?.dataset.row;
        return row === undefined ? null : Number(row);
    };

    // Only while a line is held. The browser looks again for what to drag once the
    // pointer has moved, and by then the panel's edge can have moved over a list
    // that it was pressed beside.
    const letUp = useCallback(() => {
        pressed.current = null;
        if (list.current) list.current.draggable = false;
    }, []);
    useEffect(() => {
        document.addEventListener("mouseup", letUp);
        return () => document.removeEventListener("mouseup", letUp);
    }, [letUp]);

    function onMouseDown(e: MouseEvent<HTMLDivElement>) {
        const row = e.button === 0 && inFile && !viewOnly ? rowUnder(e) : null;
        pressed.current = row;
        e.currentTarget.draggable = row !== null;
    }

    function onClick(e: MouseEvent) {
        const row = rowUnder(e);
        const { openFile, selectLine, toggleLine } = useFilesPanel.getState();
        box.current?.focus({ preventScroll: true });
        if (row === null) return;
        if (!inFile) openFile(files[row]);
        else if ((e.target as Element).closest("[data-toggle]")) toggleLine(rows[row].index);
        else selectLine(rows[row].index);
    }

    function onDragStart(e: DragEvent) {
        const row = pressed.current === null ? undefined : rows[pressed.current];
        const { selectLine, take } = useFilesPanel.getState();
        if (row) selectLine(row.index);
        const lines = row && take(row.index);
        if (!lines || !startFileDrag(e.dataTransfer, lines)) e.preventDefault();
    }

    const first = Math.max(Math.floor(top / ROW) - SPARE, 0);
    const last = Math.min(Math.ceil((top + height) / ROW) + SPARE, count);
    const drawn = Array.from({ length: Math.max(last - first, 0) }, (_, i) => first + i);

    let nothing: string | null = null;
    if (count === 0) {
        if (inFile && !outline) nothing = slow ? "Reading the file..." : "";
        else if (inFile) nothing = text.trim() ? "No lines match" : "This file has no headings";
        else nothing = slow ? "Looking for your files..." : text.trim() ? "No files match" : "";
    }

    return (
        <div
            ref={list}
            id={LIST_ID}
            role={inFile ? "tree" : "listbox"}
            aria-label={inFile ? file?.name : "Files"}
            className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto"
            data-testid="files-list"
            onScroll={(e) => setTop(e.currentTarget.scrollTop)}
            onMouseDown={onMouseDown}
            onClick={onClick}
            onDragStart={onDragStart}
            onDragEnd={() => {
                letUp();
                endFileDrag();
            }}
        >
            {nothing !== null && <Said>{nothing}</Said>}
            <div className="relative" style={{ height: count * ROW }}>
                {drawn.map((row) =>
                    inFile ? (
                        <LineRow
                            key={row}
                            row={row}
                            count={count}
                            at={rows[row]}
                            line={outline!.lines[rows[row].index]}
                            selected={row === selected}
                        />
                    ) : (
                        <FileRow
                            key={row}
                            row={row}
                            file={files[row]}
                            selected={row === selected}
                        />
                    ),
                )}
            </div>
        </div>
    );
}

/** The selected row is plainer while the keyboard is on the flow. */
const rowClass = (selected: boolean) =>
    cn(
        "absolute inset-x-0 flex cursor-default items-center gap-1.5 pr-2 text-[12.5px] select-none",
        selected ? "bg-accent/60 group-focus-within/files:bg-accent" : "hover:bg-accent/40",
    );

const LineRow = memo(function LineRow({
    row,
    count,
    at,
    line,
    selected,
}: {
    row: number;
    count: number;
    at: PanelRow;
    line: OutlineLine;
    selected: boolean;
}) {
    const { kind, text, cite } = line;
    const tag = kindTag(marksForKind(kind))!;
    const words = text.trim();
    return (
        <div
            id={rowId(row)}
            role="treeitem"
            aria-label={[KIND_NAME[kind], words || "No text", cite].filter(Boolean).join(", ")}
            aria-level={at.indent + 1}
            aria-expanded={at.open ?? undefined}
            aria-selected={selected}
            aria-posinset={row + 1}
            aria-setsize={count}
            data-row={row}
            data-testid={`files-row-${row}`}
            className={rowClass(selected)}
            style={{ top: row * ROW, height: ROW, paddingLeft: 4 + at.indent * INDENT }}
        >
            <span
                aria-hidden="true"
                data-toggle={at.open === null ? undefined : ""}
                className="text-muted-foreground flex w-4 shrink-0 justify-center self-stretch py-1.5"
            >
                {at.open === null ? null : at.open ? (
                    <CaretDown size={12} />
                ) : (
                    <CaretRight size={12} />
                )}
            </span>
            <span
                className={`flow-kind-${tag.kind} w-[30px] shrink-0 rounded-[2px] text-center text-[9px] leading-[13px] font-bold tracking-[0.02em] text-white`}
            >
                {tag.text}
            </span>
            <span
                className={cn(
                    "min-w-0 flex-1 truncate",
                    words ? "text-foreground" : "text-muted-foreground",
                    kind !== "tag" && kind !== "analytic" && "font-semibold",
                )}
            >
                {words || "No text"}
            </span>
            {cite && (
                <span className="text-muted-foreground max-w-[35%] shrink-0 truncate text-[11px]">
                    {cite}
                </span>
            )}
        </div>
    );
});

const FileRow = memo(function FileRow({
    row,
    file: { name, folder, pinned },
    selected,
}: {
    row: number;
    file: FileEntry;
    selected: boolean;
}) {
    return (
        <div
            id={rowId(row)}
            role="option"
            aria-label={[name, folder, pinned && "Pinned"].filter(Boolean).join(", ")}
            aria-selected={selected}
            data-row={row}
            data-testid={`files-row-${row}`}
            className={cn(rowClass(selected), "pl-3")}
            style={{ top: row * ROW, height: ROW }}
        >
            <span className="text-foreground min-w-0 flex-1 truncate">{name}</span>
            {folder && (
                <span className="text-muted-foreground max-w-[45%] shrink-0 truncate text-[11px]">
                    {folder}
                </span>
            )}
            {pinned && <PushPin size={12} className="text-muted-foreground shrink-0" />}
        </div>
    );
});

// --- Width -------------------------------------------------------------------------

/** The panel's left edge, which sets how wide it is. */
function Edge({ width, onDrag }: { width: number; onDrag: (width: number) => void }) {
    const drag = useRef<{ pointerId: number; from: number; width: number } | null>(null);
    const { setWidth } = useFilesPanel.getState();
    const widthAt = (e: PointerEvent) => panelWidth(width - (e.clientX - drag.current!.from));

    function onPointerDown(e: PointerEvent<HTMLDivElement>) {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        drag.current = { pointerId: e.pointerId, from: e.clientX, width };
    }

    function onPointerMove(e: PointerEvent<HTMLDivElement>) {
        if (drag.current?.pointerId !== e.pointerId) return;
        drag.current.width = widthAt(e);
        onDrag(drag.current.width);
    }

    function onPointerUp(e: PointerEvent<HTMLDivElement>) {
        if (drag.current?.pointerId !== e.pointerId) return;
        setWidth(drag.current.width);
        drag.current = null;
        e.currentTarget.releasePointerCapture?.(e.pointerId);
    }

    function onKeyDown(e: KeyboardEvent) {
        const to = { ArrowLeft: width + 10, ArrowRight: width - 10 }[e.key];
        if (to === undefined) return;
        e.preventDefault();
        setWidth(to);
    }

    return (
        <div
            role="separator"
            aria-label="Resize files"
            aria-orientation="vertical"
            aria-valuemin={PANEL_WIDTH_MIN}
            aria-valuemax={PANEL_WIDTH_MAX}
            aria-valuenow={width}
            tabIndex={0}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onKeyDown={onKeyDown}
            data-testid="files-edge"
            className="hover:after:bg-border focus-visible:after:bg-ring absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:left-1/2 after:w-px after:bg-transparent after:transition-colors"
        />
    );
}
