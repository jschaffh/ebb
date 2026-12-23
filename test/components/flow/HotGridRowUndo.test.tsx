/**
 * Deleting rows and taking it back, on this screen and on a partner's.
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
import { projectDoc } from "@/lib/collab/doc";
import { applyOp, type CollabOp } from "@/lib/collab/ops";
import { getReplica } from "@/lib/collab/replica";
import { applyRemoteDoc } from "@/lib/collab/runtime";
import { createClock } from "@/lib/collab/stamp";
import { executeCommand } from "@/lib/commands/commands";
import type { CommandId } from "@/lib/commands/registry";
import { getActiveHot } from "@/lib/grid/hotInstance";
import { resetMetaUndo } from "@/lib/grid/metaUndo";
import { makeFlowRound, makeFlowSheet, type CellMeta, type FlowSheet } from "@/lib/model/flow";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { useFlowStore } from "@/lib/store/useFlowStore";

vi.setConfig({ testTimeout: 30_000 });

afterEach(() => {
    act(() => {
        useFlowStore.setState({ round: null, activeSheetId: null, alignSpeeches: false });
        useCollabStore.getState().reset();
    });
    resetMetaUndo();
});

/** What a sheet says, however wide or tall its stored rows are. */
function page({ data, meta }: FlowSheet) {
    const text = data.flatMap((row, r) =>
        row.flatMap((cell, c) => (cell ? [[`${r},${c}`, cell] as const] : [])),
    );
    return { text: Object.fromEntries(text), meta };
}

async function mount(
    data: (string | null)[][],
    meta: Record<string, CellMeta> = {},
    group: "aff" | "neg" = "aff",
) {
    const round = makeFlowRound();
    const sheet = { ...makeFlowSheet({ title: "1.", group, order: 0 }), data, meta };
    round.sheets = [round.sheets[0], sheet];
    act(() => useFlowStore.getState().loadRound(round, { activeSheetId: sheet.id }));
    render(<HotGrid sheetId={sheet.id} pane={1} />);
    await waitFor(() =>
        expect(getActiveHot()?.getData().flat()).toContain(data.flat().find(Boolean)),
    );
    const hot = getActiveHot()!;
    const named = (sheets: FlowSheet[]) => sheets.find((s) => s.id === sheet.id)!;
    return {
        hot,
        run: (id: CommandId) => act(() => executeCommand(id)),
        remove: (row: number, amount = 1) => act(() => hot.alter("remove_row", row, amount)),
        mine: () => page(named(useFlowStore.getState().round!.sheets)),
        /** What a partner holding this replica sees. */
        theirs: () => page(named(projectDoc(getReplica()!, useFlowStore.getState().round!).sheets)),
        /** A partner's change, on top of everything this side has. */
        partner: (...ops: ((sheetId: string) => CollabOp)[]) => {
            const ctx = { actor: "sam", clock: createClock("sam", () => Date.now() + 5_000) };
            const doc = ops.reduce((was, op) => applyOp(was, op(sheet.id), ctx), getReplica()!);
            act(() => void applyRemoteDoc(useFlowStore.getState().round!, doc));
        },
    };
}

const DATA = [
    ["a0", "b0"],
    ["a1", null],
    ["a2", "b2"],
    ["a3", "b3"],
];
const META: Record<string, CellMeta> = {
    "1,0": { bold: true, id: "arg", source: { app: "cardmirror", token: "t" } },
    "2,1": { starred: true, replyTo: "arg" },
    "3,0": { card: true },
};

describe("undoing a row delete", () => {
    it("gives a partner back the text and the marks, and redo takes them away", async () => {
        const m = await mount(DATA, META);
        const before = m.mine();
        m.remove(1);
        const without = m.mine();
        expect(m.theirs()).toEqual(without);

        m.run("edit.undo");
        expect(m.mine()).toEqual(before);
        expect(m.theirs()).toEqual(before);

        m.run("edit.redo");
        expect(m.mine()).toEqual(without);
        expect(m.theirs()).toEqual(without);
    });

    it("gives back every row of several, deleted together or one by one", async () => {
        const m = await mount(DATA, META);
        const before = m.mine();
        m.remove(1, 2);
        m.remove(0);

        m.run("edit.undo");
        m.run("edit.undo");

        expect(m.mine()).toEqual(before);
        expect(m.theirs()).toEqual(before);
    });

    it("saves the row when the grid's own undo is what ran", async () => {
        const m = await mount(DATA, META);
        const before = m.mine();
        m.remove(1);

        act(() => (m.hot.getPlugin("undoRedo") as unknown as { undo(): void }).undo());

        expect(m.mine()).toEqual(before);
    });

    it("lands on the sheet's own columns on an aligned pane", async () => {
        act(() => useFlowStore.setState({ alignSpeeches: true }));
        const m = await mount(DATA, META, "neg");
        const before = m.mine();
        m.remove(1, 2);

        m.run("edit.undo");

        expect(m.mine()).toEqual(before);
        expect(m.theirs()).toEqual(before);
    });

    it("puts it all on the row it is now, after a partner added one above", async () => {
        const m = await mount(DATA, META);
        m.remove(1);
        m.partner(
            (sheetId) => ({ kind: "insertRow", sheetId, row: 0 }),
            (sheetId) => ({ kind: "cellText", sheetId, col: 0, row: 0, text: "sam" }),
        );

        m.run("edit.undo");

        expect(m.mine()).toEqual({
            text: {
                "0,0": "sam",
                "1,0": "a0",
                "1,1": "b0",
                "2,0": "a1",
                "3,0": "a2",
                "3,1": "b2",
                "4,0": "a3",
                "4,1": "b3",
            },
            meta: { "2,0": META["1,0"], "3,1": META["2,1"], "4,0": META["3,0"] },
        });
        expect(m.theirs()).toEqual(m.mine());
    });

    it("leaves a column that ends above the row where it was", async () => {
        const m = await mount([["a0", "b0"]]);
        // Typed, so the first column runs further down than the second.
        for (let row = 1; row < 8; row++) act(() => m.hot.setDataAtCell(row, 0, `a${row}`));
        for (let row = 1; row < 5; row++) act(() => m.hot.setDataAtCell(row, 1, `b${row}`));
        const before = m.mine();
        m.remove(6);

        m.run("edit.undo");

        expect(m.mine()).toEqual(before);
        expect(m.theirs()).toEqual(before);
    });
});
