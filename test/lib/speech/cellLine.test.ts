import { describe, expect, it } from "vitest";

import { hashText } from "@/lib/collab/hash";
import type { TextRun } from "@/lib/grid/textRuns";
import type { CellMeta } from "@/lib/model/flow";
import {
    MOST_CHARS,
    runsInDoc,
    textInDoc,
    unlabelled,
    withCite,
    withTextFromDoc,
} from "@/lib/speech/cellLine";

const CARD: CellMeta = { card: true };

describe("a cell's text in the doc", () => {
    it("is on one line, without the number typed in front of it", () => {
        expect(textInDoc("2AC #1  No   link\nat all ", {}, 7)).toBe("No link at all");
    });

    it("is cut at a word where CardMirror would not take it", () => {
        const long = "word ".repeat(3000);
        const line = textInDoc(long, {});
        expect(line.length).toBeLessThanOrEqual(MOST_CHARS);
        expect(line.endsWith("word")).toBe(true);
    });
});

describe("the doc's text put back in a cell", () => {
    it("touches only the words that changed", () => {
        expect(withTextFromDoc("2AC #1 No link\nto the plan", {}, "No link to our plan", 7)).toBe(
            "2AC #1 No link\nto our plan",
        );
    });

    it("leaves the cite and the notes under a tag alone", () => {
        expect(withTextFromDoc("Arms sales\nSmith 24\nnote", CARD, "Arms sales resolve")).toBe(
            "Arms sales resolve\nSmith 24\nnote",
        );
    });

    it("says what it was given, whatever the two were", () => {
        const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];
        const text = () =>
            Array.from({ length: 1 + Math.floor(Math.random() * 6) }, () => pick(["a", "b", "c d"]))
                .join(pick([" ", "  ", "\n"]))
                .concat(pick(["", " ", "\n"]));
        for (let i = 0; i < 1000; i++) {
            const [cell, line] = [text(), textInDoc(text(), {})];
            for (const marks of [{}, CARD]) {
                expect(textInDoc(withTextFromDoc(cell, marks, line), marks)).toBe(line);
            }
        }
    });

    it("changes a cite and no other line", () => {
        expect(withCite("Arms sales", "Smith 24")).toBe("Arms sales\nSmith 24");
        expect(withCite("Arms sales\nSmith 24\nnote", "Jones 25")).toBe(
            "Arms sales\nJones 25\nnote",
        );
        expect(withCite("Arms sales\nSmith 24", "")).toBe("Arms sales");
    });
});

describe("formatting", () => {
    const marks = (text: string, at: TextRun[]): CellMeta => ({ runs: { of: hashText(text), at } });

    it("follows its letters onto the line", () => {
        const text = "2AC #1  a\n\n big link ";
        const big = text.indexOf("big");
        expect(textInDoc(text, {}, 7)).toBe("a big link");
        expect(runsInDoc(text, marks(text, [[big, big + 3, "u"]]), 7)).toEqual([[2, 5, "u"]]);
    });

    it("is all of a bold cell, and none of a heading that is bold to stand out", () => {
        expect(runsInDoc("No link", { bold: true })).toEqual([[0, 7, "b"]]);
        expect(runsInDoc("Link", { bold: true, kind: "block" })).toBeUndefined();
        expect(runsInDoc("No link", {})).toBeUndefined();
    });
});

describe("a label in front of the cell's text", () => {
    const cut = (line: string) => unlabelled("Extend 1NC 1:", "No solvency", line);

    it.each([
        ["the text reworded", "Extend 1NC 1: Zero solvency", "Extend 1NC 1:", "Zero solvency"],
        [
            "words added in front of it",
            "Extend 1NC 1: Still no solvency",
            "Extend 1NC 1:",
            "Still no solvency",
        ],
        ["the label reworded", "Extend their 1: No solvency", "Extend their 1:", "No solvency"],
        ["the label deleted", "No solvency", undefined, "No solvency"],
    ])("is told from it with %s", (_, line, label, text) => {
        expect(cut(line)).toEqual({ label, text });
    });

    it("gives words changed across both to the cell", () => {
        expect(cut("Extend 1NC first point")).toEqual({
            label: "Extend 1NC",
            text: "first point",
        });
    });
});
