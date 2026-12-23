import { describe, expect, it } from "vitest";

import { hashText } from "@/lib/collab/hash";
import { readMarks, writeMarks } from "@/lib/grid/cellMarks";
import {
    BOLD_CLASS,
    EXTENDED_CLASS,
    GROUP_CLASS,
    HIGHLIGHT_CLASS,
    KICKED_CLASS,
} from "@/lib/grid/codec";
import { gridCol } from "@/lib/grid/colSpace";
import { extendRun, extensionRequiredRows, nextSameSideColumn } from "@/lib/grid/extendCells";
import type { SpeechCol } from "@/lib/grid/flowColumns";
import { sheetGrid } from "@/lib/grid/sheetGrid";

import { fakeGrid } from "../../support/fakeHot";

const columns: SpeechCol[] = [
    { id: "1ac", name: "1AC", short: "1AC", side: "aff" },
    { id: "1nc", name: "1NC", short: "1NC", side: "neg" },
    { id: "2ac", name: "2AC", short: "2AC", side: "aff" },
    { id: "2nc", name: "2NC", short: "2NC", side: "neg" },
];

const source = { app: "cardmirror", token: "token-1", key: "doc|card" };

describe("nextSameSideColumn", () => {
    it("skips the intervening opponent speech", () => {
        expect(nextSameSideColumn(columns, 0)).toBe(2);
        expect(nextSameSideColumn(columns, 1)).toBe(3);
    });

    it("returns null for the side's last speech and an overflow column", () => {
        expect(nextSameSideColumn(columns, 2)).toBeNull();
        expect(nextSameSideColumn(columns, 8)).toBeNull();
    });
});

describe("extendRun", () => {
    it("copies the exact run and moves only the destination tail", () => {
        const grid = fakeGrid(
            [
                ["tag", "neg-a", "dest-a", "neg-b"],
                [null, "neg-c", "dest-b", "neg-d"],
                ["warrant", null, "dest-c", null],
                [null, null, null, null],
                [null, null, null, null],
                [null, null, null, null],
            ],
            {
                "0,0": `${BOLD_CLASS} ${KICKED_CLASS}`,
                "1,0": GROUP_CLASS,
                "2,0": HIGHLIGHT_CLASS,
                "1,2": BOLD_CLASS,
            },
            { "0,0": source },
        );

        const changes = extendRun(grid, {
            sourceCol: gridCol(0),
            targetCol: gridCol(2),
            startRow: 0,
            height: 3,
        });
        grid.setDataAtCell(changes);

        expect(grid.col(0)).toEqual(["tag", null, "warrant", null, null, null]);
        expect(grid.col(1)).toEqual(["neg-a", "neg-c", null, null, null, null]);
        expect(grid.col(2)).toEqual(["tag", null, "warrant", "dest-a", "dest-b", "dest-c"]);
        expect(grid.col(3)).toEqual(["neg-b", "neg-d", null, null, null, null]);
        expect(grid.classNames["0,0"]).toBe(`${BOLD_CLASS} ${KICKED_CLASS}`);
        expect(grid.classNames["0,2"]).toBe(`${BOLD_CLASS} ${EXTENDED_CLASS}`);
        expect(grid.classNames["1,2"]).toBe(GROUP_CLASS);
        expect(grid.classNames["2,2"]).toBe(HIGHLIGHT_CLASS);
        expect(grid.sources["0,0"]).toEqual(source);
        expect(grid.sources["0,2"]).toEqual(source);
    });

    it("marks only the run's first argument, re-marking a re-extended one", () => {
        const grid = fakeGrid(
            [
                [null, null, null],
                ["tag", null, null],
                ["warrant", null, null],
                [null, null, null],
            ],
            { "1,0": EXTENDED_CLASS, "2,0": EXTENDED_CLASS },
        );

        extendRun(grid, { sourceCol: gridCol(0), targetCol: gridCol(2), startRow: 0, height: 3 });

        expect(grid.classNames["0,2"]).toBeFalsy();
        expect(grid.classNames["1,2"]).toBe(EXTENDED_CLASS);
        expect(grid.classNames["2,2"]).toBeFalsy();
    });

    it("names the first argument and points its copy at it, and no other line", () => {
        const grid = fakeGrid([
            [null, null, null],
            ["tag", null, null],
            ["warrant", null, null],
            [null, null, null],
        ]);

        extendRun(grid, { sourceCol: gridCol(0), targetCol: gridCol(2), startRow: 0, height: 3 });

        const { id } = readMarks(grid, 1, gridCol(0));
        expect(id).toBeTruthy();
        expect(readMarks(grid, 1, gridCol(2))).toEqual({ extended: true, extendOf: id });
        for (const row of [0, 2]) {
            expect(readMarks(grid, row, gridCol(0))).toEqual({});
            expect(readMarks(grid, row, gridCol(2))).toEqual({});
        }
    });

    it("keeps a name the argument already has", () => {
        const grid = fakeGrid([["tag", null, null]]);
        writeMarks(grid, 0, gridCol(0), { id: "a1" });

        extendRun(grid, { sourceCol: gridCol(0), targetCol: gridCol(2), startRow: 0, height: 1 });

        expect(readMarks(grid, 0, gridCol(0))).toEqual({ id: "a1" });
        expect(readMarks(grid, 0, gridCol(2)).extendOf).toBe("a1");
    });

    it("rewrites the first argument's text alone", () => {
        const grid = fakeGrid([
            ["one", null, null],
            ["two", null, null],
        ]);

        const changes = extendRun(grid, {
            sourceCol: gridCol(0),
            targetCol: gridCol(2),
            startRow: 0,
            height: 2,
            headText: (text) => text.toUpperCase(),
        });
        grid.setDataAtCell(changes);

        expect(grid.col(2)).toEqual(["ONE", "two"]);
        expect(grid.col(0)).toEqual(["one", "two"]);
    });

    it("keeps words formatted when the copy leaves out the marker before them", () => {
        // The marker and the argument share a word, so where the cut falls
        // cannot be read off the two texts.
        const [text, rest] = ["2AC #3 2AC ev is old", "2AC ev is old"];
        const grid = fakeGrid([[text, null, null]]);
        writeMarks(grid, 0, gridCol(0), {
            runs: {
                of: hashText(text),
                at: [
                    [0, 6, "b"],
                    [7, 13, "u"],
                ],
            },
        });

        const changes = extendRun(grid, {
            sourceCol: gridCol(0),
            targetCol: gridCol(2),
            startRow: 0,
            height: 1,
            headText: () => rest,
        });
        grid.setDataAtCell(changes);

        expect(grid.col(2)).toEqual([rest]);
        expect(readMarks(grid, 0, gridCol(2)).runs).toEqual({
            of: hashText(rest),
            at: [[0, 6, "u"]],
        });
        expect(readMarks(grid, 0, gridCol(0)).runs?.of).toBe(hashText(text));
    });

    it("makes an extended block a block of its own", () => {
        const grid = sheetGrid(
            {
                data: [
                    ["Link", null, null],
                    ["Smith", null, null],
                    ["Impact", null, null],
                ],
                meta: {
                    "0,0": { kind: "block", block: "b1" },
                    "1,0": { card: true, block: "b1" },
                    "2,0": { card: true, block: "b2" },
                },
            },
            3,
        );

        extendRun(grid, { sourceCol: gridCol(0), targetCol: gridCol(2), startRow: 0, height: 3 });

        const [heading, card, lone] = [0, 1, 2].map((row) => readMarks(grid, row, gridCol(2)));
        expect(heading).toEqual({
            kind: "block",
            extended: true,
            extendOf: readMarks(grid, 0, gridCol(0)).id,
            block: expect.any(String),
        });
        expect(heading.extendOf).toBeTruthy();
        expect(heading.block).not.toBe("b1");
        expect(card).toEqual({ card: true, block: heading.block });
        expect(lone).toEqual({ card: true });
    });

    it("reports capacity that preserves an occupied destination tail", () => {
        const grid = fakeGrid([
            ["source", null, "a"],
            [null, null, "b"],
            [null, null, "c"],
        ]);

        expect(extensionRequiredRows(grid, gridCol(2), 0, 2)).toBe(5);
    });

    it("preserves destination metadata below its last text when capacity is available", () => {
        const grid = fakeGrid(
            [
                ["tag", null, "dest"],
                ["warrant", null, null],
                [null, null, null],
                [null, null, null],
                [null, null, null],
                [null, null, null],
                [null, null, null],
            ],
            { "4,2": HIGHLIGHT_CLASS },
            { "4,2": source },
        );

        expect(extensionRequiredRows(grid, gridCol(2), 0, 2)).toBe(7);
        grid.setDataAtCell(
            extendRun(grid, {
                sourceCol: gridCol(0),
                targetCol: gridCol(2),
                startRow: 0,
                height: 2,
            }),
        );

        expect(grid.col(2)).toEqual(["tag", "warrant", "dest", null, null, null, null]);
        expect(grid.classNames["6,2"]).toBe(HIGHLIGHT_CLASS);
        expect(grid.sources["6,2"]).toEqual(source);
    });
});
