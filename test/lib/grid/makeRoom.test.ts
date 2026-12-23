import { describe, expect, it } from "vitest";

import { gridCol } from "@/lib/grid/colSpace";
import { closeEmptyRows, isRowEmpty, openRows } from "@/lib/grid/makeRoom";
import { sheetGrid } from "@/lib/grid/sheetGrid";
import type { CellMeta } from "@/lib/model/flow";

const page = (data: (string | null)[][], meta: Record<string, CellMeta> = {}) =>
    sheetGrid({ data, meta }, data[0].length);

describe("openRows", () => {
    it("opens rows across every column, and each cell's marks go down with it", () => {
        const grid = page(
            [
                ["a1", "b1"],
                ["a2", "b2"],
            ],
            { "1,0": { card: true }, "1,1": { starred: true } },
        );

        grid.growTo(4);
        grid.apply(openRows(grid, 1, 2));

        expect(grid.toSheet()).toEqual({
            data: [
                ["a1", "b1"],
                [null, null],
                [null, null],
                ["a2", "b2"],
            ],
            meta: { "3,0": { card: true }, "3,1": { starred: true } },
        });
    });
});

describe("closeEmptyRows", () => {
    it("closes the rows it is asked about, and only where nothing is left on them", () => {
        const grid = page(
            [
                ["a1", null],
                [null, null],
                [null, "b3"],
                [null, null],
                ["a5", "b5"],
                [null, null],
                ["a7", null],
            ],
            { "4,1": { card: true }, "6,0": { impact: true } },
        );

        const { changes, closed } = closeEmptyRows(grid, [1, 2, 3]);
        grid.apply(changes);

        expect(closed).toEqual([1, 3]);
        expect(grid.toSheet()).toEqual({
            data: [
                ["a1", null],
                [null, "b3"],
                ["a5", "b5"],
                [null, null],
                ["a7", null],
            ],
            meta: { "2,1": { card: true }, "4,0": { impact: true } },
        });
    });

    it("leaves a blank row that something is still marked on", () => {
        const grid = page(
            [
                ["a1", null],
                [null, null],
                ["a3", null],
            ],
            {
                "1,1": { replyTo: "arg" },
            },
        );

        expect(isRowEmpty(grid, 1)).toBe(false);
        expect(closeEmptyRows(grid, [1])).toEqual({ changes: [], closed: [] });
    });

    it("moves nothing when there is nothing to close", () => {
        const grid = page([["a1"], ["a2"]]);
        expect(closeEmptyRows(grid, [0, 1])).toEqual({ changes: [], closed: [] });
        expect(grid.getDataAtCell(1, gridCol(0))).toBe("a2");
    });
});
