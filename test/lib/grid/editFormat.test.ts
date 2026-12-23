import { beforeEach, describe, expect, it } from "vitest";

import {
    beginEdit,
    editedFormat,
    followEdit,
    heldEdit,
    resumeEdit,
    saveEdit,
    toggleInEdit,
    type EditCell,
} from "@/lib/grid/editFormat";
import { textPieces } from "@/lib/grid/textRuns";

/** Stands in for the grid the editor is open on, which is only ever a key here. */
let grid: object;
const CELL: EditCell = { row: 2, col: 1 };

beforeEach(() => {
    grid = {};
});

/** What the cell holds once the editor closes on `text`, with [ ] around the underlined. */
function closed(text: string, cell = CELL): string {
    saveEdit(grid);
    const format = editedFormat(grid, cell, text)!;
    return textPieces(text, format.runs)
        .map((piece) => (piece.marks.length > 0 ? `[${piece.text}]` : piece.text))
        .join("");
}

/** Opens the editor on "No link here" with "link" underlined. */
const open = () => beginEdit(grid, CELL, "No link here", { bold: false, runs: [[3, 7, "u"]] });

describe("the formatting of a cell being edited", () => {
    it("follows typing on both sides of a word in one edit", () => {
        open();
        followEdit(grid, "WNo link here");
        followEdit(grid, "WeNo link here");
        followEdit(grid, "WeNo link hereX");
        followEdit(grid, "WeNo link hereXY");

        expect(closed("WeNo link hereXY")).toBe("WeNo [link] hereXY");
    });

    it("formats all of what is typed over a word", () => {
        open();
        // The word is selected, so the first letter replaces it.
        for (const typed of ["i", "im", "impact"]) followEdit(grid, `No ${typed} here`);

        expect(closed("No impact here")).toBe("No [impact] here");
    });

    it("formats the words selected in the editor, before the cell says them", () => {
        beginEdit(grid, CELL, "", { bold: false, runs: [] });
        followEdit(grid, "No link");

        toggleInEdit(grid, "No link", 3, 7, "u");
        followEdit(grid, "No link here");

        expect(closed("No link here")).toBe("No [link] here");
    });

    it("counts the spaces the grid trims off the ends when it saves", () => {
        beginEdit(grid, CELL, "", { bold: false, runs: [] });
        toggleInEdit(grid, "  No link ", 5, 9, "u");

        expect(closed("No link")).toBe("No [link]");
    });

    it("picks up a change of text that no keystroke announced", () => {
        open();

        expect(closed("2AC #1. No link here")).toBe("2AC #1. No [link] here");
    });

    it("answers for the cell the editor is on and no other", () => {
        open();
        saveEdit(grid);

        expect(editedFormat(grid, { row: 3, col: 1 }, "No link here")).toBeNull();
        expect(editedFormat({}, CELL, "No link here")).toBeNull();
    });

    it("has nothing to say for an edit that was abandoned, or one already saved", () => {
        open();
        expect(editedFormat(grid, CELL, "No link here")).toBeNull();

        expect(closed("No link here")).toBe("No [link] here");
        expect(editedFormat(grid, CELL, "No link here")).toBeNull();
    });

    it("goes along when a partner's row moves the cell under the editor", () => {
        open();
        const held = heldEdit(grid)!;
        // Reopening on the row the cell moved to starts an edit of its own.
        beginEdit(grid, { row: 3, col: 1 }, "No link here", { bold: false, runs: [] });
        resumeEdit(grid, held, { row: 3, col: 1 });

        expect(closed("No link here", { row: 3, col: 1 })).toBe("No [link] here");
    });
});
