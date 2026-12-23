import { describe, expect, it } from "vitest";

import {
    clearNumber,
    joinAbove,
    setNumber,
    shiftNumbers,
    stretchNumber,
    type NumberEdit,
} from "@/lib/grid/answerEdits";
import { answerColumn, spanText, storedCells, type AnswerColumn } from "@/lib/grid/answerNumbers";
import type { NumberSettings } from "@/lib/grid/numberRules";
import { makeFlowRound, makeFlowSheet, type CellMeta } from "@/lib/model/flow";

const AC2 = 1;
const BLOCK = 2;

const SETTINGS: NumberSettings = {
    argNumbering: "automatic",
    argMarker: "",
    number2acAnswers: true,
    numberBlockAnswers: true,
    label1arExtensions: false,
    labelBlockExtensions: false,
    extensionMarker: "",
};

/** `theirs` arguments, one a row, against answers given as their marks; null is a blank cell. */
function answersTo(theirs: number, mine: (CellMeta | null)[]) {
    const round = makeFlowRound();
    const sheet = makeFlowSheet({ title: "DA", group: "neg", order: 0 });
    sheet.data = Array.from({ length: Math.max(theirs, mine.length) }, (_, r) => [
        null,
        r < theirs ? `argument ${r + 1}` : null,
        mine[r] ? `answer ${r + 1}` : null,
    ]);
    if (theirs > 1) sheet.meta[`1,${AC2}`] = { id: "second" };
    mine.forEach((marks, r) => {
        if (marks) sheet.meta[`${r},${BLOCK}`] = marks;
    });
    const read = () => answerColumn(round, sheet, storedCells(sheet), SETTINGS)!;
    return {
        /** Runs a key and shows the numbers after it, a dash for none and a dot for blank. */
        after(edit: (column: AnswerColumn) => NumberEdit[]): string {
            for (const [row, num] of edit(read())) {
                const { num: _was, ...marks } = sheet.meta[`${row},${BLOCK}`] ?? {};
                sheet.meta[`${row},${BLOCK}`] = num === undefined ? marks : { ...marks, num };
            }
            return read()
                .numbers.map((n) => (n === null ? "." : n === "none" ? "-" : spanText(n)))
                .join(" ");
        },
        read,
    };
}

const plain = (n: number): CellMeta[] => Array.from({ length: n }, () => ({}));

describe("setNumber", () => {
    it("moves every answer after it", () => {
        expect(answersTo(4, plain(5)).after((c) => setNumber(c, [2], 7))).toBe("1 2 7 8 8");
    });

    it("makes several cells one answer, past the blank ones", () => {
        const flow = answersTo(4, [{}, null, {}, {}]);
        expect(flow.after((c) => setNumber(c, [0, 1, 2], 1))).toBe("1 . 1 2");
        expect(flow.after((c) => [[2, c.set[2]]])).toBe("1 . 1 2");
    });

    it("gives the same number to cells picked apart from each other", () => {
        expect(answersTo(4, plain(4)).after((c) => setNumber(c, [0, 2], 1))).toBe("1 2 1 2");
    });

    it("sets it on the first cell of a bar, wherever in it the cursor is", () => {
        const bar = { group: true };
        const flow = answersTo(4, [{}, bar, bar, {}]);
        expect(setNumber(flow.read(), [2], 5)).toEqual([[1, "5"]]);
    });

    it("can be set on a blank cell before the answer is typed", () => {
        const flow = answersTo(4, [{}, null]);
        expect(setNumber(flow.read(), [1], 3)).toEqual([[1, "3"]]);
    });
});

describe("clearNumber", () => {
    it("takes the number off, and the same key gives the count back", () => {
        const flow = answersTo(4, [{ num: "7" }, {}]);
        expect(flow.after((c) => clearNumber(c, [0]))).toBe("- 2 . .");
        expect(flow.after((c) => clearNumber(c, [0]))).toBe("1 2 . .");
    });
});

describe("joinAbove", () => {
    it("joins the answer above, and the same key undoes it", () => {
        const flow = answersTo(4, plain(5));
        expect(flow.after((c) => joinAbove(c, [1]))).toBe("1 1 2 3 4");
        expect(flow.after((c) => joinAbove(c, [1]))).toBe("1 2 3 4 4");
    });

    it("has nothing to join at the first answer", () => {
        expect(joinAbove(answersTo(4, [null, {}]).read(), [1])).toEqual([]);
    });
});

describe("shiftNumbers", () => {
    it("moves it and everything after it, set by hand or not", () => {
        const flow = answersTo(5, [{}, {}, { num: "7" }, {}, { num: "9-10" }]);
        expect(flow.after((c) => shiftNumbers(c, 1, 1))).toBe("1 3 8 9 10-11");
        expect(flow.after((c) => shiftNumbers(c, 1, -1))).toBe("1 2 7 8 9-10");
    });

    it("moves a whole answer from any cell of it", () => {
        const flow = answersTo(4, [{}, { num: "=" }, {}, {}]);
        expect(flow.after((c) => shiftNumbers(c, 1, 1))).toBe("2 2 3 4");
    });

    it("stops at 1 and at the most a number can be", () => {
        const flow = answersTo(2, [{}, { num: "999" }]);
        expect(shiftNumbers(flow.read(), 0, -1)).toEqual([]);
        expect(shiftNumbers(flow.read(), 1, 1)).toEqual([]);
    });

    it("leaves an answer with no number alone", () => {
        expect(shiftNumbers(answersTo(2, [{ num: "-" }]).read(), 0, 1)).toEqual([]);
    });

    it("moves what follows a linked answer from where it stands, not to where the link is", () => {
        const flow = answersTo(5, [{}, {}, {}, { replyTo: "second" }, {}]);
        expect(flow.after(() => [])).toBe("1 2 3 2 5");
        expect(flow.after((c) => shiftNumbers(c, 3, 1))).toBe("1 2 3 3 6");
    });
});

describe("stretchNumber", () => {
    it("covers one more argument, then one fewer", () => {
        const flow = answersTo(5, plain(5));
        expect(flow.after((c) => stretchNumber(c, 1, 1))).toBe("1 2-3 2-3 4 5");
        expect(flow.after((c) => stretchNumber(c, 1, 1))).toBe("1 2-4 2-4 2-4 5");
        expect(flow.after((c) => stretchNumber(c, 1, -1))).toBe("1 2-3 2-3 4 5");
        expect(flow.after((c) => stretchNumber(c, 1, -1))).toBe("1 2 3 4 5");
        expect(stretchNumber(flow.read(), 1, -1)).toEqual([]);
    });

    it("moves nothing below a linked answer", () => {
        const flow = answersTo(5, [{}, {}, {}, { replyTo: "second" }, {}]);
        expect(flow.after((c) => stretchNumber(c, 3, 1))).toBe("1 2 3 2-3 5");
    });
});
