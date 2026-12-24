/**
 * Block headers made on the flow, on a mounted grid: what one is, what goes under it,
 * and that a flow with a heading in it already keeps its numbers.
 */

import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({
    toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), info: vi.fn() }),
}));

import { putAtCursor } from "@/lib/files/atCursor";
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
    it("takes in what is typed under it with Enter, and nothing gone down to", async () => {
        const grid = await mountPage("offcase", {
            [AC2]: ["v", "w", "x", "y"],
            [BLOCK]: [null],
        });
        grid.hot.selectCell(0, BLOCK);
        grid.run(HEADER);
        type(grid, "Link turn");
        type(grid, "It turns the link");
        type(grid, "And the impact");
        grid.hot.selectCell(2, BLOCK);
        grid.hot.selectCell(3, BLOCK);
        type(grid, "Next answer");

        const { block } = grid.marks(0, BLOCK);
        expect(block).toBeTruthy();
        expect(grid.marks(0, BLOCK)).toEqual({ kind: "block", bold: true, block });
        expect(grid.marks(1, BLOCK).block).toBe(block);
        expect(grid.marks(2, BLOCK).block).toBe(block);
        expect(grid.marks(3, BLOCK)).toEqual({});
        expect(grid.labels(BLOCK, 4)).toEqual(["1", null, null, "2"]);
        expect(grid.partner().meta).toEqual(grid.saved().meta);

        // Taken out from under it, a line is an answer of its own.
        grid.hot.selectCell(2, BLOCK);
        grid.run("number.same");
        expect(grid.labels(BLOCK, 4)).toEqual(["1", null, "2", "3"]);
        expect(grid.partner().meta).toEqual(grid.saved().meta);
    });

    it("leaves the answers under it that are to other arguments alone", async () => {
        const grid = await mountPage("offcase", {
            [AC2]: ["w", "x", "y", "z"],
            [BLOCK]: ["a", "b", "c", "d"],
        });
        grid.hot.selectCell(0, BLOCK);
        grid.run(HEADER);
        expect(grid.labels(BLOCK, 4)).toEqual(["1", "2", "3", "4"]);
        grid.run(HEADER);
        expect(grid.saved().meta).toEqual({});
    });

    it("takes along the lines that were more of its answer already", async () => {
        const grid = await mountPage(
            "offcase",
            { [AC2]: ["w", "x", "y"], [BLOCK]: ["Link turn", "why", "b"] },
            { meta: { [`1,${BLOCK}`]: { num: "=" } } },
        );
        grid.hot.selectCell(0, BLOCK);
        grid.run(HEADER);
        const { block } = grid.marks(0, BLOCK);
        expect(grid.marks(1, BLOCK)).toEqual({ num: "=", block });
        expect(grid.labels(BLOCK, 3)).toEqual(["1", null, "2"]);
    });

    it("has a number of its own on a row put in over an answer", async () => {
        const grid = await mountPage("offcase", {
            [AC2]: ["w", null, "x"],
            [BLOCK]: ["a", "Link turn", "b"],
        });
        grid.hot.selectCell(1, BLOCK);
        grid.run(HEADER);
        // It heads the line under it, which is the answer to their second.
        expect(grid.labels(BLOCK, 3)).toEqual(["1", "2", null]);
    });

    it("is part of the answer it is made in after Meta+Enter", async () => {
        const grid = await mountPage("offcase", {
            [AC2]: ["w", "x", "y", "z"],
            [BLOCK]: ["a", null, "c", "d"],
        });
        grid.hot.selectCell(0, BLOCK);
        grid.run("cell.numberArg");
        grid.run(HEADER);
        type(grid, "Second reason");
        expect(grid.labels(BLOCK, 4)).toEqual(["1", null, "3", "4"]);
    });

    it("takes in a card from a file that is put right under it", async () => {
        const grid = await mountPage("offcase", {
            [AC2]: ["w", "x", "y", "z"],
            [BLOCK]: [null, null, "c", "d"],
        });
        grid.hot.selectCell(0, BLOCK);
        grid.run(HEADER);
        type(grid, "AT: No link");
        act(() => void putAtCursor([{ text: "Arms sales", meta: { card: true } }]));
        const { block } = grid.marks(0, BLOCK);
        expect(grid.marks(1, BLOCK)).toMatchObject({ card: true, block });
        expect(grid.labels(BLOCK, 4)).toEqual(["1", null, "3", "4"]);
        expect(grid.partner().meta).toEqual(grid.saved().meta);
    });

    it("is bold though it was made while its words were being typed", async () => {
        const grid = await mountPage("offcase", { [AC2]: ["w"], [BLOCK]: [null] });
        grid.hot.selectCell(0, BLOCK);
        act(() => grid.hot.getActiveEditor()!.beginEditing());
        act(() => grid.hot.getActiveEditor()!.setValue("Link turn"));
        grid.run(HEADER);
        grid.press({ key: "Enter", code: "Enter" });
        expect(grid.marks(0, BLOCK)).toMatchObject({ kind: "block", bold: true });
    });

    it("leaves a block from CardMirror whole when it is taken off a line in it", async () => {
        const inBlock = { block: "b1" };
        const meta = {
            [`0,${BLOCK}`]: { ...inBlock, kind: "block" as const, bold: true },
            [`1,${BLOCK}`]: inBlock,
            [`2,${BLOCK}`]: { ...inBlock, card: true },
        };
        const grid = await mountPage(
            "offcase",
            { [AC2]: ["w", "x", "y"], [BLOCK]: ["Block", "typed", "card", "d"] },
            { meta },
        );
        const before = grid.labels(BLOCK, 4);
        grid.hot.selectCell(1, BLOCK);
        grid.run(HEADER);
        grid.run(HEADER);
        expect(grid.labels(BLOCK, 4)).toEqual(before);
        expect(grid.marks(0, BLOCK).block).toBe("b1");
        expect(grid.marks(2, BLOCK)).toEqual({ ...inBlock, card: true });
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

    it("has the arguments put under it counted, and numbers set by hand follow", async () => {
        const grid = await mountPage(
            "offcase",
            { [AC2]: ["w", "States CP", "y"], [BLOCK]: ["a", null, "c"] },
            { meta: { [`2,${BLOCK}`]: { num: "3" } } },
        );
        grid.hot.selectCell(1, AC2);
        grid.run(HEADER);
        expect(grid.labels(BLOCK, 3)).toEqual(["1", null, "2"]);
        grid.run("cell.numberArg");
        act(() => grid.hot.setDataAtCell(2, AC2, "Perm do both", "edit"));
        expect(grid.labels(AC2, 4)).toEqual([null, null, null, null]);
    });

    it("moves with what is under it", async () => {
        const grid = await mountPage(
            "offcase",
            { [AC2]: ["w", "x", "y", "z"], [BLOCK]: ["Link turn", "why", null, null] },
            { meta: { [`1,${BLOCK}`]: { num: "=" } } },
        );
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
