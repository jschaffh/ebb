/**
 * Undo and redo on a pane that has shown more than one sheet: which sheet a
 * step lands on, and what a partner, a second pane, and a setting do to it.
 */

import { act, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({
    toast: Object.assign(vi.fn(), {
        error: vi.fn(),
        success: vi.fn(),
        info: vi.fn(),
        warning: vi.fn(),
    }),
}));

import HotGrid from "@/components/flow/HotGrid";
import { applyOp, type CollabOp } from "@/lib/collab/ops";
import { driftedSheetIds, getReplica } from "@/lib/collab/replica";
import { applyRemoteDoc } from "@/lib/collab/runtime";
import { createClock } from "@/lib/collab/stamp";
import { executeCommand } from "@/lib/commands/commands";
import type { CommandId } from "@/lib/commands/registry";
import { getActiveHot } from "@/lib/grid/hotInstance";
import { resetMetaUndo } from "@/lib/grid/metaUndo";
import { makeFlowRound, makeFlowSheet } from "@/lib/model/flow";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { focusedSheetId, useFlowStore } from "@/lib/store/useFlowStore";

vi.setConfig({ testTimeout: 30_000 });

afterEach(() => {
    act(() => {
        useFlowStore.setState({
            round: null,
            activeSheetId: null,
            splitSheetId: null,
            focusedPane: 1,
            alignSpeeches: false,
        });
        useCollabStore.getState().reset();
    });
    resetMetaUndo();
});

/** The pane the way the workspace mounts it: whichever sheet is showing. */
function Pane({ pane }: { pane: 1 | 2 }) {
    const id = useFlowStore((s) => (pane === 1 ? s.activeSheetId : s.splitSheetId));
    return id ? <HotGrid sheetId={id} pane={pane} /> : null;
}

/** Sheets A and B, with A showing. */
async function mount({ a = [["A0"]], b = [["B0"]], bGroup = "aff" as "aff" | "neg" } = {}) {
    const round = makeFlowRound();
    const sheetA = { ...makeFlowSheet({ title: "1.", group: "aff", order: 0 }), data: a };
    const sheetB = { ...makeFlowSheet({ title: "2.", group: bGroup, order: 1 }), data: b };
    round.sheets = [round.sheets[0], sheetA, sheetB];
    act(() => useFlowStore.getState().loadRound(round, { activeSheetId: sheetA.id }));
    render(
        <>
            <Pane pane={1} />
            <Pane pane={2} />
        </>,
    );
    await waitFor(() => expect(getActiveHot()?.getDataAtCell(0, 0)).toBe(a[0][0]));
    const saved = (id: string) => useFlowStore.getState().round!.sheets.find((s) => s.id === id)!;
    return {
        a: sheetA.id,
        b: sheetB.id,
        run: (id: CommandId) => act(() => executeCommand(id)),
        turnTo: (id: string) => act(() => useFlowStore.getState().setActiveSheet(id)),
        type: (row: number, col: number, text: string) =>
            act(() => getActiveHot()!.setDataAtCell(row, col, text)),
        /** The first column of a sheet as it is saved. */
        column: (id: string, col = 0) => saved(id).data.map((row) => row[col] ?? null),
        saved,
        showing: () => focusedSheetId(useFlowStore.getState()),
        /** What a partner did, on top of everything this side has. */
        partner: (...ops: CollabOp[]) => {
            const ctx = { actor: "sam", clock: createClock("sam", () => Date.now() + 5_000) };
            const doc = ops.reduce((was, op) => applyOp(was, op, ctx), getReplica()!);
            act(() => void applyRemoteDoc(useFlowStore.getState().round!, doc));
        },
        drifted: () => driftedSheetIds(useFlowStore.getState().round!),
    };
}

describe("undo after turning to another sheet", () => {
    it("takes the step back on the sheet it was made on, and shows it", async () => {
        const m = await mount();
        m.type(0, 0, "typed on A");
        m.type(0, 0, "typed twice on A");
        m.turnTo(m.b);

        m.run("edit.undo");

        expect(m.column(m.b)).toEqual(["B0"]);
        expect(m.column(m.a)).toEqual(["typed on A"]);
        expect(m.showing()).toBe(m.a);
        expect(getActiveHot()!.getDataAtCell(0, 0)).toBe("typed on A");
        expect(m.drifted()).toEqual([]);
    });

    it("redoes on that sheet too, by the grid's own redo as well as the command", async () => {
        const m = await mount();
        m.type(0, 0, "typed on A");
        m.run("edit.undo");
        m.turnTo(m.b);

        // Ctrl+Y is the grid's own binding and never passes through a command.
        act(() => (getActiveHot()!.getPlugin("undoRedo") as unknown as { redo(): void }).redo());

        expect(m.showing()).toBe(m.a);
        expect(m.column(m.a)).toEqual(["typed on A"]);
        expect(m.column(m.b)).toEqual(["B0"]);
    });

    it("goes back through both sheets in the order things were done", async () => {
        const m = await mount();
        m.type(0, 0, "A1");
        m.turnTo(m.b);
        m.type(0, 0, "B1");
        m.turnTo(m.a);
        m.type(0, 0, "A2");
        const seen = () => [m.showing() === m.a ? "A" : "B", m.column(m.a)[0], m.column(m.b)[0]];

        const back = [1, 2, 3].map(() => (m.run("edit.undo"), seen()));
        const forward = [1, 2, 3].map(() => (m.run("edit.redo"), seen()));

        expect(back).toEqual([
            ["A", "A1", "B1"],
            ["B", "A1", "B0"],
            ["A", "A0", "B0"],
        ]);
        expect(forward).toEqual([
            ["A", "A1", "B0"],
            ["B", "A1", "B1"],
            ["A", "A2", "B1"],
        ]);
        expect(m.drifted()).toEqual([]);
    });

    it("takes back a mark, and leaves the marks of the other sheet", async () => {
        const m = await mount();
        getActiveHot()!.selectCell(0, 0);
        m.run("format.toggleBold");
        m.turnTo(m.b);
        getActiveHot()!.selectCell(0, 0);
        m.run("format.toggleHighlight");
        m.turnTo(m.a);
        m.turnTo(m.b);

        m.run("edit.undo");
        expect([m.saved(m.a).meta, m.saved(m.b).meta]).toEqual([{ "0,0": { bold: true } }, {}]);
        m.run("edit.undo");
        expect([m.saved(m.a).meta, m.saved(m.b).meta]).toEqual([{}, {}]);
        m.run("edit.redo");
        expect([m.saved(m.a).meta, m.saved(m.b).meta]).toEqual([{ "0,0": { bold: true } }, {}]);
        expect(m.drifted()).toEqual([]);
    });

    it("puts a deleted row back on a sheet that had grown", async () => {
        const m = await mount();
        const insert = () => act(() => getActiveHot()!.alter("insert_row_above", 0));
        for (let i = 0; i < 4; i++) insert();
        act(() => getActiveHot()!.alter("remove_row", 4));
        expect(m.column(m.a)).toEqual([]);
        m.turnTo(m.b);

        m.run("edit.undo");

        expect(m.column(m.a)).toEqual([null, null, null, null, "A0"]);
        // The bottom of the grid still takes text, and the text is a step.
        const last = getActiveHot()!.countRows() - 1;
        m.type(last, 0, "low");
        expect(m.column(m.a)[last]).toBe("low");
        m.run("edit.undo");
        expect(m.column(m.a)).toEqual([null, null, null, null, "A0"]);
        expect(m.drifted()).toEqual([]);
    });

    it("passes over the steps of a deleted sheet", async () => {
        const m = await mount();
        m.type(0, 0, "A1");
        m.turnTo(m.b);
        m.type(0, 0, "B1");
        act(() => void useFlowStore.getState().removeSheet(m.b));
        expect(m.showing()).toBe(m.a);

        m.run("edit.undo");

        expect(m.column(m.a)).toEqual(["A0"]);
        m.run("edit.undo");
        expect(m.column(m.a)).toEqual(["A0"]);
    });

    it("drops the steps of a sheet whose columns have shifted since", async () => {
        // B is a neg sheet, so aligning gives it a leading column and A none.
        const m = await mount({ bGroup: "neg" });
        m.type(0, 0, "A1");
        m.turnTo(m.b);
        m.type(0, 0, "B1");
        m.turnTo(m.a);
        act(() => useFlowStore.setState({ alignSpeeches: true }));

        m.run("edit.undo");

        expect(m.column(m.b)).toEqual(["B1"]);
        expect(m.column(m.a)).toEqual(["A0"]);
        expect(m.showing()).toBe(m.a);
    });

    it("drops them when the sheet on screen is the one that shifted", async () => {
        const m = await mount({ bGroup: "neg" });
        m.turnTo(m.b);
        m.type(0, 1, "B1");
        act(() => useFlowStore.setState({ alignSpeeches: true }));

        m.run("edit.undo");

        expect(m.saved(m.b).data).toEqual([["B0", "B1", null, null, null, null]]);
    });
});

describe("a partner changing the rows of a sheet that is not showing", () => {
    const typedThenTurned = async (sheet?: { bGroup: "neg" }) => {
        const m = await mount({ a: [["A0"], ["A1"], ["A2"]], ...sheet });
        m.type(1, 0, "typed on A");
        m.turnTo(m.b);
        return m;
    };

    it("moves the step with its row", async () => {
        const m = await typedThenTurned();
        m.partner(
            { kind: "insertRow", sheetId: m.a, row: 0 },
            { kind: "cellText", sheetId: m.a, col: 0, row: 0, text: "sam" },
        );

        m.run("edit.undo");

        expect(m.column(m.a)).toEqual(["sam", "A0", "A1", "A2"]);
        expect(m.column(m.b)).toEqual(["B0"]);
        m.turnTo(m.b);
        m.partner({ kind: "removeRow", sheetId: m.a, row: 0 });
        m.run("edit.redo");
        expect(m.column(m.a)).toEqual(["A0", "typed on A", "A2"]);
        expect(m.drifted()).toEqual([]);
    });

    it("moves it with its column alone, on an aligned pane", async () => {
        act(() => useFlowStore.setState({ alignSpeeches: true }));
        const m = await mount({ b: [["B0"], ["B1"]], bGroup: "neg" });
        m.turnTo(m.b);
        // The neg sheet leads with one inert column, so its first is grid column 1.
        m.type(1, 1, "typed on B");
        m.type(1, 2, "beside it");
        m.turnTo(m.a);
        m.partner({ kind: "insertCell", sheetId: m.b, col: 0, row: 0 });

        m.run("edit.undo");
        m.run("edit.undo");

        expect(m.column(m.b)).toEqual([null, "B0", "B1"]);
        expect(m.column(m.b, 1)).toEqual([null, null, null]);
        expect(m.drifted()).toEqual([]);
    });

    it("drops a step whose row is gone, and keeps the steps of other sheets", async () => {
        const m = await typedThenTurned();
        m.type(0, 0, "typed on B");
        m.turnTo(m.a);
        m.turnTo(m.b);
        m.partner({ kind: "removeRow", sheetId: m.a, row: 1 });

        m.run("edit.undo");
        m.run("edit.undo");

        expect(m.column(m.b)).toEqual(["B0"]);
        expect(m.column(m.a)).toEqual(["A0", "A2"]);
        expect(m.showing()).toBe(m.b);
    });

    it("leaves the steps of the sheet showing where they are", async () => {
        const m = await typedThenTurned();
        m.type(1, 0, "typed on B");
        m.partner({ kind: "insertRow", sheetId: m.a, row: 0 });

        m.run("edit.undo");

        expect(m.column(m.b)).toEqual(["B0"]);
        expect(m.column(m.a)).toEqual([null, "A0", "typed on A", "A2"]);
    });
});

describe("undo in a split", () => {
    const split = async () => {
        const m = await mount({ a: [["A0"], ["A1"]] });
        const left = getActiveHot()!;
        act(() => useFlowStore.setState({ splitSheetId: m.b }));
        await waitFor(() => expect(getActiveHot()).not.toBe(left));
        const focus = async (pane: 1 | 2) => {
            act(() => useFlowStore.getState().focusPane(pane));
            await waitFor(() => expect(getActiveHot() === left).toBe(pane === 1));
        };
        await focus(1);
        return { ...m, focus };
    };

    it("follows a sheet to the other pane, and what was done to it there", async () => {
        const m = await split();
        m.type(1, 0, "typed on the left");
        // The sheet in the other pane, so the two trade places.
        m.turnTo(m.b);
        await m.focus(2);
        act(() => getActiveHot()!.alter("insert_row_above", 0));
        expect(m.column(m.a)).toEqual([null, "A0", "typed on the left"]);

        await m.focus(1);
        m.run("edit.undo");
        expect(m.column(m.a)).toEqual([null, "A0", "typed on the left"]);
        expect(m.column(m.b)).toEqual(["B0"]);

        await m.focus(2);
        m.run("edit.undo");
        expect(m.column(m.a)).toEqual(["A0", "typed on the left"]);
        m.run("edit.undo");
        expect(m.column(m.a)).toEqual(["A0", "A1"]);
        expect(m.drifted()).toEqual([]);
    });

    it("keeps the steps of a pane that closes", async () => {
        const m = await split();
        m.type(0, 0, "typed on A");
        await m.focus(2);
        m.type(0, 0, "typed on B");
        // The pane with the focus is the one whose sheet stays.
        act(() => useFlowStore.getState().toggleSplit());
        expect(m.showing()).toBe(m.b);

        m.run("edit.undo");
        expect([m.column(m.a), m.column(m.b)]).toEqual([["typed on A", "A1"], ["B0"]]);
        m.run("edit.undo");
        expect([m.column(m.a), m.column(m.b)]).toEqual([["A0", "A1"], ["B0"]]);
        expect(m.showing()).toBe(m.a);
    });
});
