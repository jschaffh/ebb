/**
 * Undo on a sheet that something else has written to since: a partner, or the
 * speech doc. Both arrive the same way, and neither is this side's to undo.
 */

import { act, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({
    toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

import type { CollabOp } from "@/lib/collab/ops";
import { driftedSheetIds } from "@/lib/collab/replica";
import type { CellMeta } from "@/lib/model/flow";
import { writeFromDoc } from "@/lib/speech/flowPort";
import { useFlowStore } from "@/lib/store/useFlowStore";

import { AUTOMATIC, mountPage, OFF, unmountNumbers } from "../../support/numberedPage";

vi.setConfig({ testTimeout: 30_000 });

afterEach(() => {
    cleanup();
    unmountNumbers();
});

const { BLOCK, AC2 } = OFF;

async function mount(block: (string | null)[], meta: Record<number, CellMeta> = {}) {
    useFlowStore.setState(AUTOMATIC);
    const page = await mountPage(
        "offcase",
        { [AC2]: ["a", null, null, "b", null, null], [BLOCK]: block },
        {
            meta: Object.fromEntries(
                Object.entries(meta).map(([row, marks]) => [`${row},${BLOCK}`, marks]),
            ),
        },
    );
    const { hot } = page;
    const text = (row: number) => (hot.getDataAtCell(row, BLOCK) as string | null) || null;
    const at = { sheetId: page.sheetId, col: BLOCK };
    const column = () => Array.from({ length: 7 }, (_, row) => text(row));
    return {
        ...page,
        column,
        text,
        select: (row: number) => act(() => void hot.selectCell(row, BLOCK)),
        type: (row: number, value: string) =>
            act(() => hot.setDataAtCell(row, BLOCK, value, "edit")),
        outside: (...ops: CollabOp[]) => act(() => writeFromDoc(ops)),
        write: (row: number, text: string | null, marks: CellMeta = {}): CollabOp[] => [
            { kind: "cellText", ...at, row, text },
            { kind: "cellMeta", ...at, row, meta: marks },
        ],
    };
}

const drift = () => driftedSheetIds(useFlowStore.getState().round!);

describe("undoing a cell that was opened, after something else changed the cells under it", () => {
    it("keeps a line that came in, on the row the rest of the column goes back to", async () => {
        const page = await mount(["one", "two", null, null, null, null]);
        page.select(0);
        page.run("cell.insertBelow");
        page.type(1, "mine");
        expect(page.column()).toEqual(["one", "mine", "two", null, null, null, null]);

        page.outside(...page.write(3, "from the doc", { id: "n" }));
        page.run("edit.undo");
        expect(page.column().slice(0, 4)).toEqual(["one", null, "two", "from the doc"]);
        page.run("edit.undo");
        expect(page.column().slice(0, 4)).toEqual(["one", "two", "from the doc", null]);
        expect(page.marks(2, BLOCK)).toEqual({ id: "n" });
        expect(drift()).toEqual([]);

        page.run("edit.redo");
        page.run("edit.redo");
        expect(page.column().slice(0, 4)).toEqual(["one", "mine", "two", "from the doc"]);
        expect(page.marks(3, BLOCK)).toEqual({ id: "n" });
    });

    it("keeps new words and new marks, and does not bring back a line that was deleted", async () => {
        const page = await mount(["one", "two", "three", "four", null, null]);
        page.select(0);
        page.run("cell.insertBelow");
        page.outside(
            ...page.write(2, "two, reworded", { id: "b", card: true }),
            ...page.write(3, null),
        );
        page.run("edit.undo");
        expect(page.column().slice(0, 4)).toEqual(["one", "two, reworded", null, "four"]);
        expect(page.marks(1, BLOCK)).toEqual({ id: "b", card: true });
        expect(drift()).toEqual([]);
    });

    it("keeps a cell's name when only that was given it", async () => {
        const page = await mount(["one", "two", null, null, null, null]);
        page.select(0);
        page.run("cell.insertBelow");
        page.outside(
            { kind: "cellMeta", sheetId: page.sheetId, col: BLOCK, row: 0, meta: { id: "a" } },
            { kind: "cellMeta", sheetId: page.sheetId, col: BLOCK, row: 2, meta: { id: "b" } },
        );
        page.run("edit.undo");
        expect(page.marks(0, BLOCK)).toEqual({ id: "a" });
        expect(page.marks(1, BLOCK)).toEqual({ id: "b" });
    });

    it("keeps a line on a row that was opened for it across the page", async () => {
        const page = await mount(["one", "two", "three", null, null, null]);
        page.select(0);
        page.run("cell.insertBelow");
        page.outside(
            { kind: "insertRow", sheetId: page.sheetId, row: 3 },
            ...page.write(3, "from the doc", { id: "n" }),
        );
        expect(page.column().slice(0, 5)).toEqual(["one", null, "two", "from the doc", "three"]);
        page.run("edit.undo");
        const left = page.column().filter((text) => text);
        expect(left.toSorted()).toEqual(["from the doc", "one", "three", "two"]);
        expect(drift()).toEqual([]);
    });
});

describe("undoing what was typed in a cell that has been reworded since", () => {
    it("takes back the typing and nothing else", async () => {
        const page = await mount(["one", "two", null, null, null, null]);
        page.type(1, "two typed");
        page.outside(...page.write(1, "two typed, reworded"), ...page.write(0, "one, reworded"));
        page.run("edit.undo");
        expect(page.column().slice(0, 2)).toEqual(["one, reworded", "two"]);
        page.run("edit.redo");
        expect(page.column().slice(0, 2)).toEqual(["one, reworded", "two typed, reworded"]);
    });
});

describe("a sheet that is taller than the grid's own padding", () => {
    it("loses no row off the bottom to an undo", async () => {
        const page = await mount(["one", null, null, null, null, null]);
        page.type(0, "typed");
        page.outside(...page.write(400, "far down", { id: "z" }));
        page.run("edit.undo");
        expect(page.text(400)).toBe("far down");
    });
});
