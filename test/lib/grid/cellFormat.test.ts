import { describe, expect, it } from "vitest";

import { hashText } from "@/lib/collab/hash";
import {
    formatOf,
    formatWhole,
    hasFormat,
    toggleInText,
    withFormat,
    type Format,
} from "@/lib/grid/cellFormat";
import type { CellMeta } from "@/lib/model/flow";

const TEXT = "No link";
const PLAIN: Format = { bold: false, runs: [] };

/** The marks of a cell saying `text`, with these ranges formatted. */
const formatted = (text: string, at: NonNullable<CellMeta["runs"]>["at"]): CellMeta => ({
    runs: { of: hashText(text), at },
});

describe("reading a cell's formatting", () => {
    it("reads the ranges made for its text, and whole-cell bold", () => {
        expect(formatOf({ bold: true, ...formatted(TEXT, [[3, 7, "u"]]) }, TEXT)).toEqual({
            bold: true,
            runs: [[3, 7, "u"]],
        });
    });

    it("ignores ranges made for a text the cell no longer says", () => {
        // An older ebb changes the text and hands these back untouched.
        expect(formatOf(formatted(TEXT, [[3, 7, "u"]]), "No impact")).toEqual(PLAIN);
    });

    it("ignores what a partner could send that is not a list of ranges", () => {
        for (const runs of [5, "u", { of: hashText(TEXT) }, { of: hashText(TEXT), at: [[1]] }]) {
            expect(formatOf({ runs } as unknown as CellMeta, TEXT)).toEqual(PLAIN);
        }
    });

    it("clips ranges a partner sent past the end of the text", () => {
        expect(formatOf(formatted(TEXT, [[3, 900, "u"]]), TEXT).runs).toEqual([[3, 7, "u"]]);
    });
});

describe("writing a cell's formatting", () => {
    it("saves the ranges with a hash of the text, and keeps the other marks", () => {
        const marks = withFormat({ card: true }, TEXT, { bold: false, runs: [[3, 7, "i"]] });

        expect(marks).toEqual({ card: true, runs: { of: hashText(TEXT), at: [[3, 7, "i"]] } });
    });

    it("saves bold on all of the text as the mark an older ebb reads", () => {
        expect(withFormat({}, TEXT, { bold: false, runs: [[0, 7, "b"]] })).toEqual({ bold: true });
    });

    it("saves nothing for a cell with no formatting left", () => {
        const marks: CellMeta = { bold: true, kicked: true, ...formatted(TEXT, [[3, 7, "u"]]) };

        expect(withFormat(marks, TEXT, PLAIN)).toEqual({ kicked: true });
    });
});

describe("formatting part of a text", () => {
    it("puts the mark on the words, and takes it off again", () => {
        const on = toggleInText(PLAIN, TEXT.length, 3, 7, "u");
        expect(on).toEqual({ bold: false, runs: [[3, 7, "u"]] });
        expect(toggleInText(on, TEXT.length, 3, 7, "u")).toEqual(PLAIN);
    });

    it("takes bold off some words of a bold cell and leaves it on the rest", () => {
        expect(toggleInText({ bold: true, runs: [] }, TEXT.length, 3, 7, "b")).toEqual({
            bold: false,
            runs: [[0, 3, "b"]],
        });
    });

    it("formats all of it when no words are selected", () => {
        expect(toggleInText(PLAIN, TEXT.length, 4, 4, "i").runs).toEqual([[0, 7, "i"]]);
        expect(toggleInText(PLAIN, TEXT.length, 4, 4, "b")).toEqual({ bold: true, runs: [] });
    });

    it("turns bold on ahead of the text in an empty cell", () => {
        expect(toggleInText(PLAIN, 0, 0, 0, "b")).toEqual({ bold: true, runs: [] });
        expect(toggleInText(PLAIN, 0, 0, 0, "u")).toEqual(PLAIN);
    });
});

describe("formatting a whole text", () => {
    it("knows a text that has the mark all the way across", () => {
        expect(hasFormat({ bold: true, runs: [] }, 7, "b")).toBe(true);
        expect(hasFormat({ bold: false, runs: [[0, 7, "u"]] }, 7, "u")).toBe(true);
        expect(hasFormat({ bold: false, runs: [[0, 6, "u"]] }, 7, "u")).toBe(false);
        expect(hasFormat(PLAIN, 0, "u")).toBe(false);
    });

    it("clears the mark off the words that had it, not only off all of it", () => {
        const some: Format = {
            bold: false,
            runs: [
                [0, 2, "i"],
                [3, 7, "u"],
            ],
        };

        expect(formatWhole(some, 7, "u", false).runs).toEqual([[0, 2, "i"]]);
        expect(formatWhole(some, 7, "u", true).runs).toEqual([
            [0, 2, "i"],
            [0, 7, "u"],
        ]);
    });
});
