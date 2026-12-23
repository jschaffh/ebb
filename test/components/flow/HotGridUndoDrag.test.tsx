/**
 * Undoing a drag among the steps of more than one sheet. A drag can change the
 * rows of two sheets at once, and each sheet's steps are on the pane showing it.
 */

import { act, render, waitFor } from "@testing-library/react";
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
import { applyOp, type CollabOp } from "@/lib/collab/ops";
import { driftedSheetIds, getReplica } from "@/lib/collab/replica";
import { applyRemoteDoc } from "@/lib/collab/runtime";
import { createClock } from "@/lib/collab/stamp";
import { executeCommand } from "@/lib/commands/commands";
import type { CommandId } from "@/lib/commands/registry";
import { getActiveHot, gridShowing } from "@/lib/grid/hotInstance";
import { resetMetaUndo } from "@/lib/grid/metaUndo";
import { letGo } from "@/lib/grid/pieceInHand";
import { makeFlowRound, makeFlowSheet } from "@/lib/model/flow";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { focusedSheetId, useFlowStore } from "@/lib/store/useFlowStore";

import { handOn } from "../../support/dragging";

vi.setConfig({ testTimeout: 30_000 });

beforeEach(() => {
    // jsdom animates nothing, and a cell that is revealed is lit up.
    HTMLElement.prototype.animate = vi.fn();
});

afterEach(() => {
    Reflect.deleteProperty(HTMLElement.prototype, "animate");
    vi.restoreAllMocks();
    act(() => {
        letGo();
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

/** Sheets A and B with one column written on each, A showing and B beside it if `split`. */
async function mount({ split = false } = {}) {
    const round = makeFlowRound();
    const sheet = (title: string, order: number, lines: string[]) => ({
        ...makeFlowSheet({ title, group: "aff" as const, order }),
        data: lines.map((line) => [line]),
    });
    const a = sheet("1.", 0, ["a0", "a1", "a2", "a3"]);
    const b = sheet("2.", 1, ["b0", "b1"]);
    const c = sheet("3.", 2, ["c0"]);
    round.sheets = [round.sheets[0], a, b, c];
    act(() =>
        useFlowStore.getState().loadRound(round, {
            activeSheetId: a.id,
            ...(split && { splitSheetId: b.id }),
        }),
    );
    if (split) act(() => useFlowStore.setState({ splitSheetId: b.id }));
    render(
        <>
            <Pane pane={1} />
            <Pane pane={2} />
        </>,
    );
    await waitFor(() => expect(gridShowing(a.id)?.hot.getDataAtCell(0, 0)).toBe("a0"));
    if (split) await waitFor(() => expect(gridShowing(b.id)).not.toBeNull());
    const hot = (id: string) => gridShowing(id)!.hot;
    const focus = async (pane: 1 | 2) => {
        act(() => useFlowStore.getState().focusPane(pane));
        const id = focusedSheetId(useFlowStore.getState())!;
        await waitFor(() => expect(getActiveHot()).toBe(hot(id)));
    };
    return {
        a: a.id,
        b: b.id,
        c: c.id,
        focus,
        run: (id: CommandId) => act(() => executeCommand(id)),
        turnTo: (id: string) => act(() => useFlowStore.getState().setActiveSheet(id)),
        type: (sheetId: string, row: number, text: string) =>
            act(() => hot(sheetId).setDataAtCell(row, 0, text)),
        /** Drags a cell of one sheet on screen onto a row of another, or of the same one. */
        drag: ([from, row]: [string, number], [to, at]: [string, number]) => {
            const dt = handOn(hot(from)).grab(row, 0);
            // Held over the sheet's name, where no pane is showing it.
            if (!gridShowing(to)) act(() => useFlowStore.getState().setActiveSheet(to));
            const there = handOn(hot(to));
            there.drop(dt, at, 0);
        },
        column: (id: string) =>
            useFlowStore
                .getState()
                .round!.sheets.find((s) => s.id === id)!
                .data.map((row) => row[0] ?? null),
        showing: () => focusedSheetId(useFlowStore.getState()),
        /** What a partner did, on top of everything this side has. */
        partner: (...ops: CollabOp[]) => {
            const ctx = { actor: "sam", clock: createClock("sam", () => Date.now() + 5_000) };
            const doc = ops.reduce((was, op) => applyOp(was, op, ctx), getReplica()!);
            act(() => void applyRemoteDoc(useFlowStore.getState().round!, doc));
        },
        /** What the first rows of a sheet say on screen. */
        shown: (id: string, rows: number) =>
            Array.from({ length: rows }, (_, row) => hot(id).getDataAtCell(row, 0) as unknown),
        drifted: () => driftedSheetIds(useFlowStore.getState().round!),
    };
}

describe("a drag on one sheet", () => {
    it("is undone and redone where it was made, after turning to another", async () => {
        const m = await mount();
        m.drag([m.a, 1], [m.a, 6]);
        const moved = m.column(m.a);
        expect(moved).not.toEqual(["a0", "a1", "a2", "a3"]);
        m.turnTo(m.b);

        m.run("edit.undo");
        expect(m.showing()).toBe(m.a);
        expect(m.column(m.a)).toEqual(["a0", "a1", "a2", "a3"]);

        m.turnTo(m.b);
        m.run("edit.redo");
        expect(m.showing()).toBe(m.a);
        expect(m.column(m.a)).toEqual(moved);
        expect(m.column(m.b)).toEqual(["b0", "b1"]);
        expect(m.drifted()).toEqual([]);
    });
});

describe("a drag between the panes of a split", () => {
    /** Types on A, then drags a line above it to B, whose pane has the step. */
    const dragged = async () => {
        const m = await mount({ split: true });
        await m.focus(1);
        m.type(m.a, 3, "typed");
        m.drag([m.a, 1], [m.b, 4]);
        expect(m.column(m.a)).toEqual(["a0", "a2", "typed"]);
        expect(m.column(m.b)).toEqual(["b0", "b1", null, null, "a1"]);
        return m;
    };

    it("leaves an earlier step on the other sheet at its own line", async () => {
        const m = await dragged();
        await m.focus(1);
        m.run("edit.undo");
        expect(m.column(m.a)).toEqual(["a0", "a2", "a3"]);

        await m.focus(2);
        m.run("edit.undo");
        expect(m.column(m.a)).toEqual(["a0", "a1", "a2", "a3"]);
        expect(m.column(m.b)).toEqual(["b0", "b1"]);
        await m.focus(1);
        m.run("edit.redo");
        expect(m.column(m.a)).toEqual(["a0", "a1", "a2", "typed"]);
        expect(m.drifted()).toEqual([]);
    });

    it("follows a row a partner adds to either sheet, on both panes", async () => {
        const m = await dragged();
        await m.focus(2);
        m.partner(
            { kind: "insertRow", sheetId: m.a, row: 0 },
            { kind: "cellText", sheetId: m.a, col: 0, row: 0, text: "sam" },
            { kind: "insertRow", sheetId: m.b, row: 1 },
        );
        // The pane nobody is in shows it, and the debater is still in theirs.
        expect(m.shown(m.a, 4)).toEqual(["sam", "a0", "a2", "typed"]);
        expect(m.shown(m.b, 3)).toEqual(["b0", null, "b1"]);
        expect(m.showing()).toBe(m.b);

        m.run("edit.undo");
        expect(m.column(m.a)).toEqual(["sam", "a0", "a1", "a2", "typed"]);
        expect(m.column(m.b)).toEqual(["b0", null, "b1"]);
        await m.focus(1);
        m.run("edit.undo");
        expect(m.column(m.a)).toEqual(["sam", "a0", "a1", "a2", "a3"]);
        expect(m.shown(m.a, 5)).toEqual(["sam", "a0", "a1", "a2", "a3"]);
        expect(m.drifted()).toEqual([]);
    });

    it.each([1, 2] as const)("does so once pane %s is the one left", async (stays) => {
        const m = await dragged();
        await m.focus(stays);
        act(() => useFlowStore.getState().toggleSplit());

        m.run("edit.undo");
        expect(m.column(m.a)).toEqual(["a0", "a1", "a2", "typed"]);
        expect(m.column(m.b)).toEqual(["b0", "b1"]);
        m.run("edit.undo");
        expect(m.column(m.a)).toEqual(["a0", "a1", "a2", "a3"]);

        m.run("edit.redo");
        expect(m.column(m.a)).toEqual(["a0", "a1", "a2", "typed"]);
        m.run("edit.redo");
        expect(m.column(m.a)).toEqual(["a0", "a2", "typed"]);
        expect(m.column(m.b)).toEqual(["b0", "b1", null, null, "a1"]);
        expect(m.drifted()).toEqual([]);
    });
});

describe("a drag to a sheet turned to on the way", () => {
    const dragged = async () => {
        const m = await mount();
        m.type(m.a, 3, "typed");
        m.drag([m.a, 1], [m.b, 4]);
        expect(m.showing()).toBe(m.b);
        expect(m.column(m.a)).toEqual(["a0", "a2", "typed"]);
        return m;
    };
    const splitWith = async (m: Awaited<ReturnType<typeof mount>>, id: string) => {
        act(() => useFlowStore.setState({ splitSheetId: id }));
        await waitFor(() => expect(gridShowing(id)).not.toBeNull());
        await m.focus(2);
    };

    it("is undone in the order things were done", async () => {
        const m = await dragged();
        m.run("edit.undo");
        expect(m.showing()).toBe(m.a);
        expect(m.column(m.a)).toEqual(["a0", "a1", "a2", "typed"]);
        m.run("edit.undo");
        expect(m.column(m.a)).toEqual(["a0", "a1", "a2", "a3"]);
        m.run("edit.redo");
        m.run("edit.redo");
        expect(m.showing()).toBe(m.b);
        expect(m.column(m.a)).toEqual(["a0", "a2", "typed"]);
        expect(m.column(m.b)).toEqual(["b0", "b1", null, null, "a1"]);
        expect(m.drifted()).toEqual([]);
    });

    it("leaves no earlier step to a pane that could not run it on its own line", async () => {
        const m = await dragged();
        // A's step waits under the drag, which stays with B.
        await splitWith(m, m.a);
        m.run("edit.undo");
        expect(m.column(m.a)).toEqual(["a0", "a2", "typed"]);

        await m.focus(1);
        m.run("edit.undo");
        expect(m.column(m.a)).toEqual(["a0", "a1", "a2", "typed"]);
        expect(m.column(m.b)).toEqual(["b0", "b1"]);
        expect(m.drifted()).toEqual([]);
    });

    it("keeps a step made on the other pane since, before and after the drag is undone", async () => {
        const m = await dragged();
        await splitWith(m, m.a);
        m.type(m.a, 1, "since");
        await m.focus(1);
        m.run("edit.undo");
        expect(m.column(m.a)).toEqual(["a0", "a1", "since", "typed"]);
        await m.focus(2);
        m.run("edit.undo");
        expect(m.column(m.a)).toEqual(["a0", "a1", "a2", "typed"]);
        expect(m.drifted()).toEqual([]);
    });

    it("takes its sheet's earlier steps along when it is dropped itself", async () => {
        const m = await dragged();
        act(() => void useFlowStore.getState().removeSheet(m.b));
        m.turnTo(m.a);
        m.run("edit.undo");
        // The drag can no longer be undone, so neither can what waited on it.
        expect(m.column(m.a)).toEqual(["a0", "a2", "typed"]);
    });
});
