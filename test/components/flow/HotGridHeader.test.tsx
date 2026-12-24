/**
 * Block headers made on the flow, on a mounted grid: what one is, what goes under it,
 * and that a flow with a heading in it already keeps its numbers.
 */

import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({
    toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), info: vi.fn() }),
}));

import { useFlowStore } from "@/lib/store/useFlowStore";

import { AUTOMATIC, mountPage, OFF, unmountNumbers } from "../../support/numberedPage";

vi.setConfig({ testTimeout: 30_000 });

beforeEach(() => useFlowStore.setState({ ...AUTOMATIC, argMarker: "%Number%" }));
afterEach(unmountNumbers);

const { AC2, BLOCK } = OFF;
const HEADER = "format.toggleHeader";

type Page = Awaited<ReturnType<typeof mountPage>>;
const type = (grid: Page, text: string) => {
    act(() => grid.hot.getActiveEditor()!.beginEditing());
    act(() => grid.hot.getActiveEditor()!.setValue(text));
    grid.press({ key: "Enter", code: "Enter" });
};

describe("a header made on the flow", () => {
    it("takes the line typed under it into its answer, and the one after counts on", async () => {
        const grid = await mountPage("offcase", { [AC2]: ["w", "x", "y"], [BLOCK]: [null] });
        grid.hot.selectCell(0, BLOCK);
        grid.run(HEADER);
        type(grid, "Link turn");
        type(grid, "It turns the link");
        type(grid, "Next answer");

        const { block } = grid.marks(0, BLOCK);
        expect(block).toBeTruthy();
        expect(grid.marks(0, BLOCK)).toEqual({ kind: "block", bold: true, block });
        expect(grid.marks(1, BLOCK)).toEqual({ block });
        expect(grid.marks(2, BLOCK)).toEqual({});
        expect(grid.labels(BLOCK, 3)).toEqual(["1", null, "2"]);
        expect(grid.partner().meta).toEqual(grid.saved().meta);
    });

    it("takes in the answer it is put over, and leaves the others their numbers", async () => {
        const grid = await mountPage("offcase", {
            [AC2]: ["w", "x", "y"],
            [BLOCK]: ["a", "b", "c"],
        });
        grid.hot.selectCell(0, BLOCK);
        grid.run("cell.insert");
        act(() => grid.hot.setDataAtCell(0, BLOCK, "Overview block", "edit"));
        grid.hot.selectCell(0, BLOCK);
        grid.run(HEADER);

        expect(grid.labels(BLOCK, 4)).toEqual(["1", null, "2", "3"]);

        // Pressed again it is a plain cell, and the answer under it is one of its own.
        grid.run(HEADER);
        expect(grid.saved().meta).toEqual({});
        expect(grid.partner().meta).toEqual({});

        grid.run("edit.undo");
        expect(grid.labels(BLOCK, 4)).toEqual(["1", null, "2", "3"]);
    });

    it("stays a line of the answer it is inside", async () => {
        const grid = await mountPage(
            "offcase",
            { [AC2]: ["w", "x"], [BLOCK]: ["a", "sub", "c", "d"] },
            {
                meta: {
                    [`0,${BLOCK}`]: { block: "b1", kind: "block" },
                    [`1,${BLOCK}`]: { block: "b1" },
                    [`2,${BLOCK}`]: { block: "b1" },
                },
            },
        );
        expect(grid.labels(BLOCK, 4)).toEqual(["1", null, null, "2"]);
        grid.hot.selectCell(1, BLOCK);
        grid.run(HEADER);

        expect(grid.labels(BLOCK, 4)).toEqual(["1", null, null, "2"]);
    });

    it("is no argument for the other side to answer", async () => {
        const grid = await mountPage("offcase", {
            [AC2]: ["States CP", "Perm do both", "Solvency deficit"],
            [BLOCK]: [null, "a", "b"],
        });
        grid.hot.selectCell(0, AC2);
        grid.run(HEADER);
        expect(grid.labels(BLOCK, 3)).toEqual([null, "1", "2"]);
        grid.run(HEADER);
        expect(grid.labels(BLOCK, 3)).toEqual([null, "2", "3"]);
        expect(grid.saved().meta).toEqual({});
    });

    it("moves with what is under it", async () => {
        const grid = await mountPage("offcase", {
            [AC2]: ["w", "x", "y", "z"],
            [BLOCK]: ["Link turn", "why", null, null],
        });
        grid.hot.selectCell(0, BLOCK);
        grid.run(HEADER);
        grid.run("cell.move");
        grid.press({ key: "ArrowDown", code: "ArrowDown", keyCode: 40 });
        grid.press({ key: "ArrowDown", code: "ArrowDown", keyCode: 40 });
        grid.press({ key: "Enter", code: "Enter", keyCode: 13 });

        const said = grid.hot.getDataAtCol(BLOCK).filter(Boolean);
        expect(said).toEqual(["Link turn", "why"]);
        const at = grid.hot.getDataAtCol(BLOCK).indexOf("Link turn");
        expect(at).toBeGreaterThan(0);
        expect(grid.hot.getDataAtCell(at + 1, BLOCK)).toBe("why");
    });
});

describe("a heading that was on a flow before", () => {
    it("is not joined to the answer under it", async () => {
        const grid = await mountPage(
            "offcase",
            { [AC2]: ["w", "x"], [BLOCK]: ["Sent heading", "typed answer"] },
            { meta: { [`0,${BLOCK}`]: { kind: "block", bold: true } } },
        );
        expect(grid.labels(BLOCK, 2)).toEqual(["1", "2"]);
    });
});
