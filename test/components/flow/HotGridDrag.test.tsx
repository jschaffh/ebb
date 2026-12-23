/**
 * Picking a piece up off a mounted grid and putting it down: by its tag, by the
 * grip, by the keyboard, on another sheet, and back again with undo.
 */

import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({
    toast: Object.assign(vi.fn(), {
        error: vi.fn(),
        success: vi.fn(),
        info: vi.fn(),
        warning: vi.fn(),
    }),
}));

import HotGrid from "@/components/flow/HotGrid";
import { projectDoc } from "@/lib/collab/doc";
import { applyOp, type CollabOp } from "@/lib/collab/ops";
import { driftedSheetIds, getReplica } from "@/lib/collab/replica";
import { applyRemoteDoc } from "@/lib/collab/runtime";
import { createClock } from "@/lib/collab/stamp";
import { executeCommand } from "@/lib/commands/commands";
import type { CommandId } from "@/lib/commands/registry";
import { getActiveHot } from "@/lib/grid/hotInstance";
import { resetMetaUndo } from "@/lib/grid/metaUndo";
import { letGo } from "@/lib/grid/pieceInHand";
import { setPresences } from "@/lib/grid/presenceBridge";
import { makeFlowRound, makeFlowSheet, type CellMeta, type FlowSheet } from "@/lib/model/flow";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { focusedSheetId, useFlowStore } from "@/lib/store/useFlowStore";

vi.setConfig({ testTimeout: 30_000 });

const NC1 = 1;
const AC2 = 2;
const TYPE = "application/x-ebb-piece";

const BLOCK_DATA: (string | null)[][] = [
    [null, "1. No link", "Link---Signaling"],
    [null, null, "Smith"],
    [null, null, "Jones"],
    [null, "2. Turn", "two"],
    [null, "3. No impact", null],
    [null, "4. Perm", "four"],
];
const BLOCK_META: Record<string, CellMeta> = {
    "0,2": { kind: "block", bold: true, block: "b1" },
    "1,2": { card: true, block: "b1" },
    "2,2": { card: true, block: "b1" },
};

const blank = (n: number): null[] => Array.from({ length: n }, () => null);

/** A sheet as it is now, however short its stored rows were when it was opened. */
const page = ({ data, meta }: FlowSheet) =>
    structuredClone({ data: data.map((row) => [...row, ...blank(7)].slice(0, 7)), meta });

/** The parts of a DataTransfer the drag uses. jsdom has none of its own. */
function transfer(types: string[] = []) {
    const data = new Map(types.map((type) => [type, "x"]));
    return {
        effectAllowed: "none",
        dropEffect: "none",
        get types() {
            return [...data.keys()];
        },
        setData: (type: string, value: string) => void data.set(type, value),
        getData: (type: string) => data.get(type) ?? "",
        setDragImage: vi.fn(),
    };
}

/** jsdom lays nothing out, so each cell is given a box to be pointed at in. */
function boxes() {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
        () => ({ top: 0, bottom: 20, height: 20, left: 0, right: 100, width: 100 }) as DOMRect,
    );
}
/** With no layout nothing is in view, so the cells near the top are asked for. */
function drawAll(hot: NonNullable<ReturnType<typeof getActiveHot>>) {
    act(() =>
        hot.updateSettings({ viewportRowRenderingOffset: 12, viewportColumnRenderingOffset: 10 }),
    );
}
const UPPER = 4;
const LOWER = 16;

afterEach(() => {
    vi.restoreAllMocks();
    act(() => {
        letGo();
        setPresences([]);
        useFlowStore.setState({
            round: null,
            activeSheetId: null,
            splitSheetId: null,
            focusedPane: 1,
            alignSpeeches: false,
            showTypeTags: true,
        });
        useCollabStore.getState().reset();
    });
    resetMetaUndo();
});

beforeEach(() => vi.clearAllMocks());

/** The pane the way the workspace mounts it: whichever sheet is showing. */
function Pane({ pane }: { pane: 1 | 2 }) {
    const id = useFlowStore((s) => (pane === 1 ? s.activeSheetId : s.splitSheetId));
    return id ? <HotGrid sheetId={id} pane={pane} /> : null;
}

async function mount(
    data = BLOCK_DATA,
    meta = BLOCK_META,
    second: { data: (string | null)[][]; meta: Record<string, CellMeta> } = {
        data: [[null, "other 1"]],
        meta: {},
    },
    group: "aff" | "neg" = "aff",
) {
    const round = makeFlowRound();
    const sheet = { ...makeFlowSheet({ title: "1.", group, order: 0 }), data, meta };
    const next = { ...makeFlowSheet({ title: "2.", group: "aff", order: 1 }), ...second };
    round.sheets = [round.sheets[0], sheet, next];
    act(() => useFlowStore.getState().loadRound(round, { activeSheetId: sheet.id }));
    const { container } = render(
        <>
            <button data-sheet-id={sheet.id}>1.</button>
            <button data-sheet-id={next.id}>2.</button>
            <Pane pane={1} />
            <Pane pane={2} />
        </>,
    );
    await waitFor(() => expect(getActiveHot()).not.toBeNull());
    await waitFor(() =>
        expect(getActiveHot()!.getDataAtRow(0).filter(Boolean)).toContain("1. No link"),
    );
    boxes();
    const hot = getActiveHot()!;
    drawAll(hot);
    const td = (row: number, col: number) => hot.getCell(row, col)!;
    const handle = (row: number, col: number) =>
        td(row, col).querySelector<HTMLElement>(".flow-kind, .flow-grip")!;
    const saved = (id = sheet.id) =>
        useFlowStore.getState().round!.sheets.find((s) => s.id === id)!;
    return {
        hot,
        container,
        sheetId: sheet.id,
        nextId: next.id,
        pageName: (id: string) => container.querySelector(`button[data-sheet-id="${id}"]`)!,
        td,
        handle,
        saved,
        column: (col: number, id = sheet.id) =>
            saved(id)
                .data.map((row) => row[col] ?? null)
                .join("|"),
        run: (id: CommandId) => act(() => executeCommand(id)),
        /** Presses the tag and starts dragging it. */
        grab(row: number, col: number, dt = transfer()) {
            const tag = handle(row, col);
            act(() => {
                fireEvent.mouseDown(tag, { button: 0 });
                fireEvent.dragStart(tag, { dataTransfer: dt });
            });
            return dt;
        },
        over(dt: ReturnType<typeof transfer>, row: number, col: number, clientY = UPPER) {
            let allowed = false;
            act(() => {
                const event = new MouseEvent("dragover", {
                    bubbles: true,
                    cancelable: true,
                    clientY,
                });
                Object.defineProperty(event, "dataTransfer", { value: dt });
                td(row, col).dispatchEvent(event);
                allowed = event.defaultPrevented;
            });
            return allowed;
        },
        drop(dt: ReturnType<typeof transfer>, row: number, col: number, clientY = UPPER) {
            act(() => {
                for (const type of ["dragover", "drop", "dragend"]) {
                    const event = new MouseEvent(type, {
                        bubbles: true,
                        cancelable: true,
                        clientY,
                    });
                    Object.defineProperty(event, "dataTransfer", { value: dt });
                    td(row, col).dispatchEvent(event);
                }
            });
        },
        bar: () => {
            const cell = container.querySelector(".flow-drop-bar")?.closest("td");
            if (!cell) return null;
            const { row, col } = hot.getCoords(cell)!;
            const edge = cell.querySelector(".flow-drop-bar")!.classList.contains("at-bottom")
                ? "bottom"
                : "top";
            return `${row},${col} ${edge}`;
        },
        key: (key: string, init: KeyboardEventInit = {}) =>
            act(() => {
                fireEvent.keyDown(hot.getCell(...cursor(hot))!, { key, code: key, ...init });
            }),
        undoable: () =>
            (
                hot.getPlugin("undoRedo") as unknown as { isUndoAvailable(): boolean }
            ).isUndoAvailable(),
        /** What a partner holding this replica would see. */
        partner: (id = sheet.id) =>
            projectDoc(getReplica()!, useFlowStore.getState().round!).sheets.find(
                (s) => s.id === id,
            )!,
        drifted: () => driftedSheetIds(useFlowStore.getState().round!),
    };
}

function cursor(hot: NonNullable<ReturnType<typeof getActiveHot>>): [number, number] {
    const cell = hot.getSelectedRangeLast()!.highlight;
    return [cell.row!, cell.col!];
}

describe("what a cell is picked up by", () => {
    it("is its tag, or a grip where it has none and something is in it", async () => {
        const { handle } = await mount();
        expect(handle(0, AC2).textContent).toBe("BLK");
        expect(handle(3, AC2).className).toBe("flow-grip");
        expect(handle(4, AC2)).toBeNull();
    });

    it("is the grip everywhere with the type tags off", async () => {
        const { handle } = await mount();
        act(() => useFlowStore.setState({ showTypeTags: false }));
        expect(handle(0, AC2).className).toBe("flow-grip");
    });

    it("is nothing for a partner who is only viewing", async () => {
        const m = await mount();
        act(() => useCollabStore.setState({ selfRole: "viewer" }));
        act(() => m.hot.render());
        expect(m.handle(3, AC2)).toBeNull();
        const dt = m.grab(0, AC2);
        m.drop(dt, 4, AC2);
        expect(m.column(AC2)).toBe("Link---Signaling|Smith|Jones|two||four");
    });

    it("selects the whole block when a BLK tag is clicked, so Delete removes it", async () => {
        const m = await mount();
        act(() => {
            fireEvent.mouseDown(m.handle(0, AC2), { button: 0 });
            fireEvent.mouseUp(m.handle(0, AC2), { button: 0 });
        });
        expect(m.hot.getSelectedLast()).toEqual([0, AC2, 2, AC2]);

        act(() => m.hot.emptySelectedCells());
        expect(m.column(AC2)).toBe("|||two||four");
        expect(m.saved().meta).toEqual({ "0,2": { bold: true } });
    });

    it("keeps several selected cells selected until it is clear they are not moving", async () => {
        const m = await mount();
        act(() => m.hot.selectCells([[3, AC2, 5, AC2]]));
        act(() => void fireEvent.mouseDown(m.handle(3, AC2), { button: 0 }));
        expect(m.hot.getSelectedLast()).toEqual([3, AC2, 5, AC2]);
        act(() => void fireEvent.mouseUp(m.handle(3, AC2), { button: 0 }));
        expect(m.hot.getSelectedLast()).toEqual([3, AC2, 3, AC2]);
    });
});

describe("dragging", () => {
    it("moves a block to another argument and leaves every other answer beside its own", async () => {
        const m = await mount();
        const dt = m.grab(0, AC2);
        expect(dt.types).toContain(TYPE);
        m.drop(dt, 4, AC2);

        expect(m.saved().data.map((row) => [row[NC1], row[AC2]])).toEqual([
            ["1. No link", null],
            ["2. Turn", "two"],
            ["3. No impact", "Link---Signaling"],
            [null, "Smith"],
            [null, "Jones"],
            ["4. Perm", "four"],
        ]);
        expect(m.saved().meta).toEqual({
            "2,2": { kind: "block", bold: true, block: "b1" },
            "3,2": { card: true, block: "b1" },
            "4,2": { card: true, block: "b1" },
        });
        // The cursor is on what was moved.
        expect(m.hot.getSelectedLast()).toEqual([2, AC2, 4, AC2]);
        expect(m.drifted()).toEqual([]);
    });

    it("is one undo, for a partner too", async () => {
        const m = await mount();
        const before = page(m.saved());
        m.drop(m.grab(0, AC2), 4, AC2);
        const after = page(m.saved());

        m.run("edit.undo");
        expect(page(m.saved())).toEqual(before);
        expect(m.drifted()).toEqual([]);
        expect(m.partner().data[0][AC2]).toBe("Link---Signaling");
        expect(m.undoable()).toBe(false);

        m.run("edit.redo");
        expect(page(m.saved())).toEqual(after);
        expect(m.drifted()).toEqual([]);
    });

    it("adds no undo step when a piece is dropped where it already was", async () => {
        const m = await mount();
        for (const [row, half] of [
            [0, LOWER],
            [2, LOWER],
            [3, UPPER],
        ] as const) {
            m.drop(m.grab(0, AC2), row, AC2, half);
        }
        m.drop(m.grab(3, AC2), 2, AC2, LOWER);
        expect(m.column(AC2)).toBe("Link---Signaling|Smith|Jones|two||four");
        expect(m.undoable()).toBe(false);
    });

    it("shows where a piece would land, and nothing once it is let go", async () => {
        const m = await mount();
        const dt = m.grab(0, AC2);
        expect(m.over(dt, 4, AC2)).toBe(true);
        expect(m.bar()).toBe("4,2 top");
        expect(m.over(dt, 5, AC2, LOWER)).toBe(true);
        expect(m.bar()).toBe("5,2 bottom");
        // A redraw in the middle of the drag keeps it.
        act(() => m.hot.render());
        expect(m.bar()).toBe("5,2 bottom");
        expect(m.over(dt, 1, AC2)).toBe(false);
        expect(m.bar()).toBeNull();
        m.over(dt, 4, AC2);

        // Esc ends a browser's drag without a drop.
        act(() => void fireEvent.dragEnd(m.td(0, AC2), { dataTransfer: dt }));
        expect(m.bar()).toBeNull();
        expect(m.column(AC2)).toBe("Link---Signaling|Smith|Jones|two||four");
        expect(m.undoable()).toBe(false);
    });

    it("scrolls the flow while a piece is held at its edge, and stops with the drag", async () => {
        const m = await mount();
        const holder = m.container.querySelector<HTMLElement>(".ht_master .wtHolder")!;
        const dt = m.grab(0, AC2);
        // The box every element was given is 20 tall, so all of it is an edge.
        m.over(dt, 4, AC2, 19);
        const down = holder.scrollTop;
        expect(down).toBeGreaterThan(0);
        m.over(dt, 4, AC2, 1);
        expect(holder.scrollTop).toBeLessThan(down);
        m.drop(dt, 4, AC2);
        const settled = holder.scrollTop;
        m.over(dt, 4, AC2, 19);
        expect(holder.scrollTop).toBe(settled);
    });

    it("takes a card out of its block, and one undo puts it back in", async () => {
        const m = await mount();
        m.drop(m.grab(1, AC2), 4, AC2);
        expect(m.saved().data.map((row) => row[AC2])).toEqual([
            "Link---Signaling",
            "Jones",
            "two",
            "Smith",
            "four",
        ]);
        expect(m.saved().meta["3,2"]).toEqual({ card: true });

        m.run("edit.undo");
        expect(m.saved().meta).toEqual(BLOCK_META);
    });

    it("moves every selected cell, in order", async () => {
        const m = await mount();
        act(() =>
            m.hot.selectCells([
                [5, AC2, 5, AC2],
                [3, AC2, 3, AC2],
            ]),
        );
        m.drop(m.grab(3, AC2), 8, AC2);
        expect(
            m
                .saved()
                .data.slice(5)
                .map((row) => row[AC2]),
        ).toEqual([null, null, null, "two", "four"]);
    });

    it("leaves something dragged in from another app alone", async () => {
        const m = await mount();
        const text = transfer(["text/plain"]);
        expect(m.over(text, 4, AC2)).toBe(false);
        expect(m.bar()).toBeNull();
        m.drop(text, 4, AC2);
        expect(m.undoable()).toBe(false);
    });

    it("refuses a cell a partner is typing in, and says who", async () => {
        const m = await mount();
        act(() =>
            setPresences([
                {
                    endpointId: "sam",
                    sheetId: m.sheetId,
                    col: AC2,
                    row: 1,
                    editing: true,
                    heldAt: Date.now(),
                } as never,
            ]),
        );
        const dt = m.grab(0, AC2);
        expect(m.container.querySelector("[data-testid='lock-hint']")).not.toBeNull();
        m.drop(dt, 4, AC2);
        expect(m.column(AC2)).toBe("Link---Signaling|Smith|Jones|two||four");
    });

    it("lands in the speech pointed at on an aligned pane", async () => {
        // A sheet that starts with the 1NC draws one inert column for the 1AC.
        act(() => useFlowStore.setState({ alignSpeeches: true }));
        const m = await mount(
            [
                [null, "1. No link", "typed"],
                [null, "2. Turn", null],
            ],
            {},
            undefined,
            "neg",
        );
        expect(m.hot.getDataAtCell(0, 3)).toBe("typed");
        m.drop(m.grab(0, 3), 1, 3);
        expect(m.saved().data).toEqual([
            [null, "1. No link", null, ...blank(3)],
            [null, "2. Turn", "typed", ...blank(3)],
        ]);
    });
});

describe("a partner in the middle of it", () => {
    /** A change from a partner who holds everything this machine does. */
    function fromSam(...ops: CollabOp[]) {
        let t = Date.now() + 1_000;
        const ctx = { actor: "sam", clock: createClock("sam", () => t++) };
        const doc = ops.reduce((acc, op) => applyOp(acc, op, ctx), getReplica()!);
        act(() => applyRemoteDoc(useFlowStore.getState().round!, doc));
    }

    it("moves the right cells after a row was added above them mid-drag", async () => {
        const m = await mount();
        const dt = m.grab(0, AC2);
        fromSam({ kind: "insertRow", sheetId: m.sheetId, row: 0 });
        await waitFor(() => expect(m.hot.getDataAtCell(1, AC2)).toBe("Link---Signaling"));
        m.drop(dt, 5, AC2);

        const rows = m.saved().data.map((row) => [row[NC1], row[AC2]]);
        expect(rows).toContainEqual(["3. No impact", "Link---Signaling"]);
        expect(rows).toContainEqual(["2. Turn", "two"]);
        expect(rows.flat().filter((text) => text === "Smith")).toHaveLength(1);
    });

    it("is undone where the piece is now, with what they changed since kept", async () => {
        const m = await mount();
        m.drop(m.grab(0, AC2), 4, AC2);
        const { sheetId } = m;
        fromSam(
            { kind: "cellText", sheetId, col: AC2, row: 3, text: "Smith, reworded" },
            { kind: "cellText", sheetId, col: AC2, row: 5, text: "four, reworded" },
            { kind: "insertRow", sheetId, row: 0 },
        );
        await waitFor(() => expect(m.hot.getDataAtCell(6, AC2)).toBe("four, reworded"));

        m.run("edit.undo");

        expect(m.saved().data.map((row) => [row[NC1], row[AC2]])).toEqual([
            [null, null],
            ["1. No link", "Link---Signaling"],
            [null, "Smith, reworded"],
            [null, "Jones"],
            ["2. Turn", "two"],
            ["3. No impact", null],
            ["4. Perm", "four, reworded"],
        ]);
        expect(m.drifted()).toEqual([]);
    });
});

describe("dragging to another sheet", () => {
    beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
    afterEach(() => void vi.useRealTimers());

    const hold = (element: Element, dt: ReturnType<typeof transfer>, ms: number) => {
        act(() => void fireEvent.dragOver(element, { dataTransfer: dt }));
        act(() => void vi.advanceTimersByTime(ms));
    };

    async function across() {
        vi.useRealTimers();
        const m = await mount();
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        const dt = m.grab(0, AC2);
        return { m, dt };
    }

    it("switches after half a second over its name, and not before", async () => {
        const { m, dt } = await across();
        hold(m.pageName(m.nextId), dt, 400);
        expect(focusedSheetId(useFlowStore.getState())).toBe(m.sheetId);
        hold(m.pageName(m.nextId), dt, 150);
        expect(focusedSheetId(useFlowStore.getState())).toBe(m.nextId);
    });

    it("forgets a name it only passed over", async () => {
        const { m, dt } = await across();
        hold(m.pageName(m.nextId), dt, 300);
        hold(m.container, dt, 300);
        expect(focusedSheetId(useFlowStore.getState())).toBe(m.sheetId);
    });

    it("drops there, and one undo puts it back and shows the sheet it came from", async () => {
        const { m, dt } = await across();
        const before = page(m.saved());
        hold(m.pageName(m.nextId), dt, 600);
        expect(m.hot.getDataAtCell(0, NC1)).toBe("other 1");
        m.drop(dt, 0, AC2);

        expect(m.saved().data.map((row) => [row[NC1], row[AC2]])).toEqual([
            ["1. No link", null],
            ["2. Turn", "two"],
            ["3. No impact", null],
            ["4. Perm", "four"],
        ]);
        expect(m.column(AC2, m.nextId)).toBe("Link---Signaling|Smith|Jones");
        expect(m.saved(m.nextId).meta["0,2"]).toEqual(BLOCK_META["0,2"]);
        expect(m.drifted()).toEqual([]);

        m.run("edit.undo");
        expect(page(m.saved())).toEqual(before);
        expect(m.saved(m.nextId).data.flat().filter(Boolean)).toEqual(["other 1"]);
        expect(focusedSheetId(useFlowStore.getState())).toBe(m.sheetId);
        expect(m.drifted()).toEqual([]);

        m.run("edit.redo");
        expect(m.column(AC2, m.nextId)).toBe("Link---Signaling|Smith|Jones");
        expect(m.drifted()).toEqual([]);
    });

    it("goes back to the sheet it came from when the drag is cancelled", async () => {
        const { m, dt } = await across();
        hold(m.pageName(m.nextId), dt, 600);
        act(() => void fireEvent.dragEnd(m.td(0, AC2), { dataTransfer: dt }));
        expect(focusedSheetId(useFlowStore.getState())).toBe(m.sheetId);
        expect(m.undoable()).toBe(false);
    });
});

describe("moving a block from the keyboard", () => {
    it("steps through the places it can go, and drops it on Enter", async () => {
        const m = await mount();
        act(() => m.hot.selectCell(0, AC2));
        m.run("cell.move");
        expect(m.td(1, AC2)).toHaveClass("cell-moving");
        m.key("ArrowDown");
        expect(m.bar()).toBe("3,2 bottom");
        m.key("ArrowDown");
        expect(m.bar()).toBe("4,2 top");
        m.key("Enter");

        expect(m.bar()).toBeNull();
        expect(m.saved().data[2]).toEqual([null, "3. No impact", "Link---Signaling", ...blank(4)]);
        m.run("edit.undo");
        expect(m.column(AC2)).toBe("Link---Signaling|Smith|Jones|two||four");
        expect(m.undoable()).toBe(false);
    });

    it("jumps between their arguments with Mod", async () => {
        const m = await mount();
        act(() => m.hot.selectCell(0, AC2));
        m.run("cell.move");
        m.key("ArrowDown", { ctrlKey: true });
        expect(m.bar()).toBe("3,2 bottom");
        m.key("ArrowDown", { ctrlKey: true });
        expect(m.bar()).toBe("4,2 top");
        m.key("ArrowUp", { ctrlKey: true });
        expect(m.bar()).toBe("3,2 bottom");
    });

    it("moves one card, sideways too, and Esc leaves it all alone", async () => {
        const m = await mount();
        act(() => m.hot.selectCell(1, AC2));
        m.run("cell.move");
        expect(m.td(0, AC2)).not.toHaveClass("cell-moving");
        m.key("ArrowRight");
        expect(m.bar()).toBe("1,3 top");
        m.key("x");
        m.key("Escape");
        expect(m.bar()).toBeNull();
        expect(m.td(1, AC2)).not.toHaveClass("cell-moving");
        expect(m.column(AC2)).toBe("Link---Signaling|Smith|Jones|two||four");
        expect(m.undoable()).toBe(false);
    });

    it("carries the block to another sheet by that sheet's own keys", async () => {
        const m = await mount();
        act(() => m.hot.selectCell(0, AC2));
        m.run("cell.move");
        m.key("]", { ctrlKey: true });
        await waitFor(() => expect(m.hot.getDataAtCell(0, NC1)).toBe("other 1"));
        expect(m.bar()).toBe("0,2 top");
        m.key("Enter");
        expect(m.column(AC2, m.nextId)).toBe("Link---Signaling|Smith|Jones");
        expect(m.drifted()).toEqual([]);
    });

    it("moves a cell outside a block the way it always has", async () => {
        const m = await mount();
        act(() => m.hot.selectCell(3, AC2));
        m.run("cell.move");
        m.key("ArrowDown");
        // The live preview has already moved it.
        expect(m.hot.getDataAtCell(4, AC2)).toBe("two");
        m.key("Escape");
        expect(m.column(AC2)).toBe("Link---Signaling|Smith|Jones|two||four");
    });
});

describe("two panes", () => {
    it("moves a piece from one to the other, and undo in either stays honest", async () => {
        const m = await mount();
        act(() => m.hot.setDataAtCell(5, AC2, "four, typed"));
        act(() => useFlowStore.setState({ splitSheetId: m.nextId, focusedPane: 1 }));
        await waitFor(() => expect(m.container.querySelectorAll(".ht_master")).toHaveLength(2));
        const dt = m.grab(0, AC2);
        act(() => useFlowStore.getState().focusPane(2));
        await waitFor(() => expect(getActiveHot()).not.toBe(m.hot));
        const other = getActiveHot()!;
        drawAll(other);
        act(() => {
            for (const type of ["dragover", "drop", "dragend"]) {
                const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY: 4 });
                Object.defineProperty(event, "dataTransfer", { value: dt });
                other.getCell(0, AC2)!.dispatchEvent(event);
            }
        });
        expect(m.column(AC2, m.nextId)).toBe("Link---Signaling|Smith|Jones");
        expect(m.column(AC2)).toBe("|two||four, typed");
        expect(m.drifted()).toEqual([]);

        // The first pane's own history followed the rows that closed.
        act(() => (m.hot.getPlugin("undoRedo") as unknown as { undo(): void }).undo());
        expect(m.column(AC2)).toBe("|two||four");

        act(() => useFlowStore.getState().focusPane(2));
        await waitFor(() => expect(getActiveHot()).toBe(other));
        m.run("edit.undo");
        expect(m.column(AC2)).toBe("Link---Signaling|Smith|Jones|two||four");
        expect(m.drifted()).toEqual([]);
    });
});
