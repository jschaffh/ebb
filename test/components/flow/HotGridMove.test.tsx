/** Move cells, and what a partner is left holding once the move is put down. */

import { act, render, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";

import HotGrid from "@/components/flow/HotGrid";
import { projectDoc } from "@/lib/collab/doc";
import { merge } from "@/lib/collab/merge";
import { applyOp, type CollabOp } from "@/lib/collab/ops";
import { driftedSheetIds, getReplica } from "@/lib/collab/replica";
import { applyRemoteDoc } from "@/lib/collab/runtime";
import { createClock } from "@/lib/collab/stamp";
import type { CollabDoc } from "@/lib/collab/types";
import { executeCommand } from "@/lib/commands/commands";
import { getActiveHot } from "@/lib/grid/hotInstance";
import { resetMetaUndo } from "@/lib/grid/metaUndo";
import { makeFlowRound, makeFlowSheet, type CellMeta, type FlowSheet } from "@/lib/model/flow";
import { useFlowStore } from "@/lib/store/useFlowStore";

vi.setConfig({ testTimeout: 30_000 });

afterEach(() => {
    act(() => useFlowStore.setState({ round: null, activeSheetId: null, alignSpeeches: false }));
    resetMetaUndo();
});

const DATA = [["a0", "b0"], ["a1", "b1"], ["a2", "b2"], [null], ["a4", "b4"]];
const META: Record<string, CellMeta> = {
    "0,0": { highlight: true, starred: true, num: "7" },
    "2,0": { card: true, id: "arg" },
    "4,1": { bold: true, replyTo: "arg" },
};

/** What a sheet says, however wide or tall its stored rows are. */
function page({ data, meta }: FlowSheet) {
    const text = data.flatMap((row, r) =>
        row.flatMap((cell, c) => (cell ? [[`${r},${c}`, cell] as const] : [])),
    );
    return { text: Object.fromEntries(text), meta };
}

async function mount(group: "aff" | "neg" = "aff") {
    const round = makeFlowRound();
    const sheet = { ...makeFlowSheet({ title: "1.", group, order: 0 }), data: DATA, meta: META };
    round.sheets = [round.sheets[0], sheet];
    act(() => useFlowStore.getState().loadRound(round, { activeSheetId: sheet.id }));
    render(<HotGrid sheetId={sheet.id} pane={1} />);
    await waitFor(() => expect(getActiveHot()?.getData().flat()).toContain("a0"));
    const hot = getActiveHot()!;
    const before = getReplica()!;
    const press = (key: string) =>
        act(
            () =>
                void hot.rootElement.dispatchEvent(
                    new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
                ),
        );
    return {
        before,
        sheet,
        /** Moves the cells down a row, from the row and columns given. */
        down(row: number, from: number, to = from) {
            act(() => {
                hot.selectCell(row, from, row, to);
                executeCommand("cell.move");
            });
            press("ArrowDown");
            press("Enter");
        },
        press,
        undo: () => act(() => executeCommand("edit.undo")),
        mine: () => page(useFlowStore.getState().round!.sheets.find(({ id }) => id === sheet.id)!),
        /** The sheet of a partner who had this one's copy and has heard the rest. */
        theirs: () =>
            page(
                projectDoc(merge(before, getReplica()!).doc, round).sheets.find(
                    ({ id }) => id === sheet.id,
                )!,
            ),
    };
}

describe("moving a cell down a row", () => {
    it("costs nobody a mark, on the cells that moved or the ones that did not", async () => {
        const m = await mount();
        m.down(2, 0);
        const { "2,0": a2, ...text } = page(m.sheet).text;
        const { "2,0": marks, ...meta } = META;
        expect(m.mine()).toEqual({
            text: { ...text, "3,0": a2 },
            meta: { ...meta, "3,0": marks },
        });
        expect(m.theirs()).toEqual(m.mine());
        expect(driftedSheetIds(useFlowStore.getState().round!)).toEqual([]);
    });

    it("changes no cell but its own, and sends no rows nobody wrote on", async () => {
        const m = await mount();
        m.down(2, 0);
        const cells = (doc: CollabDoc) => Object.values(doc.sheets[m.sheet.id].cells);
        const was = new Set(cells(m.before));
        const changed = cells(getReplica()!).filter((cell) => !was.has(cell));
        expect(changed.map(({ text, deleted }) => [text, deleted !== null])).toEqual([
            [null, true],
            ["a2", false],
        ]);
    });

    it("moves a block of columns the same way, on a pane lined up with the round", async () => {
        act(() => useFlowStore.setState({ alignSpeeches: true }));
        const m = await mount("neg");
        const at = getActiveHot()!.getDataAtRow(0).indexOf("a0");
        m.down(1, at, at + 1);
        expect(m.mine().text).toMatchObject({ "1,0": "a2", "1,1": "b2", "2,0": "a1", "2,1": "b1" });
        expect(m.mine().meta).toEqual({
            "0,0": META["0,0"],
            "1,0": META["2,0"],
            "4,1": META["4,1"],
        });
        expect(m.theirs()).toEqual(m.mine());
    });

    it("takes back all of it on an undo", async () => {
        const m = await mount();
        const before = m.mine();
        m.down(2, 0);
        m.undo();
        expect(m.mine()).toEqual(before);
        expect(m.theirs()).toEqual(before);
        expect(driftedSheetIds(useFlowStore.getState().round!)).toEqual([]);
    });
});

describe("undo of a move, after a partner wrote on a line it passed", () => {
    const sam = { actor: "sam", clock: createClock("sam", () => Date.now() + 1_000) };
    const column = () =>
        getActiveHot()!
            .getDataAtCol(0)
            .slice(0, 6)
            .map((text) => text || null);
    /** Moves the block at `row` and has the partner write on one row or another. */
    async function passed(rows: [first: number, last: number], by: number, wrote: number) {
        const m = await mount();
        const hot = getActiveHot()!;
        act(() => {
            hot.selectCell(rows[0], 0, rows[1], 0);
            executeCommand("cell.move");
        });
        for (let i = 0; i < Math.abs(by); i++) m.press(by > 0 ? "ArrowDown" : "ArrowUp");
        m.press("Enter");
        const text = `${column()[wrote] ?? ""} by Sam`;
        const op = { kind: "cellText", sheetId: m.sheet.id, col: 0, row: wrote, text } as const;
        const sent = applyOp(getReplica()!, op, sam);
        act(() => void applyRemoteDoc(useFlowStore.getState().round!, sent));
        expect(column()[wrote]).toBe(text);
        return m;
    }

    it.each([
        ["two rows down", [0, 0], 2, 0, ["a0", "a1 by Sam", "a2", null, "a4", null]],
        ["on the block itself", [0, 0], 2, 2, ["a0 by Sam", "a1", "a2", null, "a4", null]],
        ["three rows up", [4, 4], -3, 3, ["a0", "a1", "a2 by Sam", null, "a4", null]],
        ["a block of two, three down", [0, 1], 3, 0, ["a0", "a1", "a2 by Sam", null, "a4", null]],
        ["a block of two, two up", [2, 3], -2, 3, ["a0", "a1 by Sam", "a2", null, "a4", null]],
    ] as const)("keeps it: %s", async (_, rows, by, wrote, after) => {
        const m = await passed([...rows], by, wrote);
        const moved = column();
        m.undo();
        expect(column()).toEqual(after);
        expect(m.theirs()).toEqual(m.mine());
        act(() => executeCommand("edit.redo"));
        expect(column()).toEqual(moved);
    });
});

/** An op on the sheet the test is about, which is not named until it is mounted. */
type Told = CollabOp extends infer Op
    ? Op extends { sheetId: string }
        ? Omit<Op, "sheetId">
        : never
    : never;

describe("a partner writing in the column while a cell is in the air", () => {
    /** Picks up a2 and takes it down two rows, and has the partner do something. */
    async function interrupted(...ops: Told[]) {
        const m = await mount();
        const warned = vi.spyOn(toast, "warning").mockImplementation(() => "");
        const hot = getActiveHot()!;
        act(() => {
            hot.selectCell(2, 0);
            executeCommand("cell.move");
        });
        for (const key of ["ArrowDown", "ArrowDown"]) m.press(key);
        const sam = { actor: "sam", clock: createClock("sam") };
        const sent = ops.reduce(
            (doc, op) => applyOp(doc, { ...op, sheetId: m.sheet.id } as CollabOp, sam),
            getReplica()!,
        );
        act(() => void applyRemoteDoc(useFlowStore.getState().round!, sent));
        const column = () =>
            hot
                .getDataAtCol(0)
                .slice(0, 8)
                .map((text) => text || null);
        /** What is on the grid is what is saved and what the partner hears. */
        const settled = () => {
            expect(m.mine().text).toEqual(
                Object.fromEntries(
                    hot
                        .getData()
                        .flatMap((row, r) =>
                            (row as (string | null)[]).flatMap((text, c) =>
                                text ? [[`${r},${c}`, text]] : [],
                            ),
                        ),
                ),
            );
            expect(driftedSheetIds(useFlowStore.getState().round!)).toEqual([]);
        };
        return { ...m, hot, column, settled, warned };
    }
    const type = (row: number, text: string) => ({ kind: "cellText", col: 0, row, text }) as const;
    afterEach(() => void vi.restoreAllMocks());

    it("has it there when the cell is put down", async () => {
        const m = await interrupted(type(5, "a5, by Sam"), type(4, "a4, by Sam"));
        expect(m.column()).toEqual([
            "a0",
            "a1",
            null,
            "a4, by Sam",
            "a2",
            "a5, by Sam",
            null,
            null,
        ]);
        m.press("Enter");
        expect(m.column()).toEqual([
            "a0",
            "a1",
            null,
            "a4, by Sam",
            "a2",
            "a5, by Sam",
            null,
            null,
        ]);
        m.settled();
        expect(m.mine().meta["4,0"]).toEqual(META["2,0"]);
        m.undo();
        expect(m.column()).toEqual([
            "a0",
            "a1",
            "a2",
            null,
            "a4, by Sam",
            "a5, by Sam",
            null,
            null,
        ]);
        m.settled();
    });

    it("has it there when the cell is let go", async () => {
        const m = await interrupted(type(5, "a5, by Sam"), type(2, "a2, by Sam"));
        m.press("Escape");
        expect(m.column()).toEqual([
            "a0",
            "a1",
            "a2, by Sam",
            null,
            "a4",
            "a5, by Sam",
            null,
            null,
        ]);
        m.settled();
    });

    it("goes on moving the same line when a row is opened above it", async () => {
        const m = await interrupted({ kind: "insertRow", row: 1 });
        expect(m.column()).toEqual(["a0", null, "a1", null, "a4", "a2", null, null]);
        m.press("ArrowUp");
        m.press("Enter");
        expect(m.column()).toEqual(["a0", null, "a1", null, "a2", "a4", null, null]);
        m.settled();
    });

    it("lets go of a line that was deleted, and says so", async () => {
        const m = await interrupted({ kind: "removeCell", col: 0, row: 2 });
        expect(m.warned).toHaveBeenCalledWith(expect.stringContaining("put back"));
        expect(m.column()).toEqual(["a0", "a1", null, "a4", null, null, null, null]);
        m.press("ArrowDown");
        m.settled();
        expect(m.hot.getSelectedLast()).toEqual([3, 0, 3, 0]);
    });

    it("does not touch it for a change in another column", async () => {
        const m = await interrupted({ ...type(2, "b2, by Sam"), col: 1 });
        expect(m.column()).toEqual(["a0", "a1", null, "a4", "a2", null, null, null]);
        m.press("Enter");
        expect(m.mine().text).toMatchObject({ "2,1": "b2, by Sam", "4,0": "a2", "3,0": "a4" });
        m.settled();
    });
});
