import { describe, expect, it } from "vitest";

import { argumentRows, argumentRowAt, nextUnanswered } from "@/lib/files/nextArgument";
import { markerReader } from "@/lib/grid/argNumber";
import { gridCol } from "@/lib/grid/colSpace";
import { sheetGrid } from "@/lib/grid/sheetGrid";
import type { CellMeta } from "@/lib/model/flow";

const THEIRS = gridCol(0);
const MINE = gridCol(1);
const marker = markerReader("%Speech% #%Number% ", "2AC");

const page = (data: (string | null)[][], meta: Record<string, CellMeta> = {}) =>
    sheetGrid({ data, meta }, 2);
const starts = (grid: ReturnType<typeof page>) => argumentRows(grid, THEIRS, marker);
const next = (grid: ReturnType<typeof page>, after: number) =>
    nextUnanswered(grid, starts(grid), THEIRS, MINE, after);

describe("where their arguments start", () => {
    it("is each filled cell, and each group once", () => {
        const grid = page([["a"], [null], ["b"], ["c"], ["c2"]], {
            "3,0": { group: true },
            "4,0": { group: true },
        });
        expect(starts(grid)).toEqual([0, 2, 3]);
        expect(argumentRowAt(starts(grid), 1)).toBe(0);
        expect(argumentRowAt(starts(grid), 4)).toBe(3);
        expect(argumentRowAt([2], 1)).toBeNull();
    });

    it("is each number they typed, once they have typed any", () => {
        const grid = page([["2AC #1 No link"], ["and it's old"], ["2AC #2 Turn"]]);
        expect(starts(grid)).toEqual([0, 2]);
    });

    it("is the top of a block and not its cards", () => {
        const grid = page([["Block"], ["card"], ["b"]], {
            "0,0": { kind: "block", block: "x" },
            "1,0": { card: true, block: "x" },
        });
        expect(starts(grid)).toEqual([0, 2]);
    });
});

describe("the next argument with no answer", () => {
    it("is the first below that has nothing beside it", () => {
        const grid = page([
            ["1", "yes"],
            ["2", "yes"],
            ["3", null],
            ["4", null],
        ]);
        expect(next(grid, 0)).toBe(2);
        expect(next(grid, 2)).toBe(3);
        expect(next(grid, 3)).toBeNull();
    });

    it("counts an answer on any row before the argument after it", () => {
        const grid = page([
            ["1", "yes"],
            ["2", null],
            [null, "further down"],
            ["3", null],
        ]);
        expect(next(grid, 0)).toBe(3);
    });

    it("counts an answer that is linked to it from somewhere else", () => {
        const grid = page(
            [
                ["1", "yes"],
                [null, "answers 2 from up here"],
                ["2", null],
                ["3", null],
            ],
            { "2,0": { id: "two" }, "1,1": { replyTo: "two" } },
        );
        expect(next(grid, 0)).toBe(3);
    });

    it("does not count a blank cell that is only waiting for one", () => {
        const grid = page(
            [
                ["1", "yes"],
                ["2", null],
            ],
            { "0,0": { id: "one" }, "1,0": { id: "two" }, "1,1": { replyTo: "two" } },
        );
        expect(next(grid, 0)).toBe(1);
    });
});
