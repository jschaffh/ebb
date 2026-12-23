import { describe, expect, it } from "vitest";

import {
    cleanRuns,
    isCellRuns,
    rebaseRuns,
    textPieces,
    toggleRun,
    trimRuns,
    type TextRun,
} from "@/lib/grid/textRuns";

/** Reads "No [link]" as the text "No link" with "link" underlined. */
function marked(source: string): { text: string; runs: TextRun[] } {
    let text = "";
    let from = 0;
    const runs: TextRun[] = [];
    for (const char of source) {
        if (char === "[") from = text.length;
        else if (char === "]") runs.push([from, text.length, "u"]);
        else text += char;
    }
    return { text, runs };
}

/** The same notation, the other way. */
function show(text: string, runs: readonly TextRun[]): string {
    return textPieces(text, runs)
        .map((piece) => (piece.marks.length > 0 ? `[${piece.text}]` : piece.text))
        .join("");
}

/** The same sequence of numbers on every run, so a failure can be repeated. */
function seeded(seed: number): (below: number) => number {
    let state = seed;
    return (below) => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return Math.floor((state / 2 ** 32) * below);
    };
}

describe("rebaseRuns", () => {
    it.each([
        ["typing before the word", "No [link]", "Well, No link", "Well, No [link]"],
        ["typing inside the word", "No [link]", "No liXnk", "No [liXnk]"],
        ["typing after the word", "No [link]", "No link at all", "No [link] at all"],
        ["typing against its front", "No [link]", "No Xlink", "No X[link]"],
        ["typing against its back", "No [link] here", "No linkX here", "No [link]X here"],
        ["typing over the word", "No [link] here", "No impact here", "No [impact] here"],
        ["changing its last letter", "No [link]", "No lint", "No [lint]"],
        ["deleting the word", "No [link] here", "No here", "No here"],
        ["deleting its end and more", "No [link] here", "No liere", "No [li]ere"],
        ["deleting its start and more", "No [link] here", "Nnk here", "N[nk] here"],
        ["typing over a formatted cell", "[No link]", "Turn", "[Turn]"],
        ["emptying the cell", "[No] link", "", ""],
        ["typing between two words", "[No] [link]", "No big link", "[No] big [link]"],
        ["changing nothing", "No [link]", "No link", "No [link]"],
    ])("%s", (_name, before, after, expected) => {
        const { text, runs } = marked(before);

        expect(show(after, rebaseRuns(text, after, runs))).toBe(expected);
    });

    it("never ends a range in the middle of a character", () => {
        // Both faces open with the same half, so a comparison by code unit
        // finds the difference inside the character.
        const { text, runs } = marked("x[\u{1F600}y]z");

        for (const after of ["x\u{1F601}qz", "x\u{1F601}\u{1F600}yz", "\u{1F601}z"]) {
            for (const piece of textPieces(after, rebaseRuns(text, after, runs))) {
                expect(piece.text.isWellFormed(), `${after} as ${piece.text}`).toBe(true);
            }
        }
    });

    it("keeps every range inside the text and apart from its own kind, over 1,000 edits", () => {
        const pick = seeded(7);
        let text = "Perm do both solves the link";
        let runs: TextRun[] = [];
        for (let n = 0; n < 1000; n++) {
            // Few letters, so the edits land beside text that looks like them.
            const from = pick(text.length + 1);
            const to = Math.min(from + pick(4) * pick(4), text.length);
            const put = Array.from({ length: pick(9) }, () => "ab "[pick(3)]).join("");
            const after = text.slice(0, from) + put + text.slice(to);
            runs = rebaseRuns(text, after, runs);
            text = after;
            const a = pick(text.length + 1);
            const b = pick(text.length + 1);
            runs = toggleRun(
                runs,
                Math.min(a, b),
                Math.max(a, b),
                (["b", "i", "u"] as const)[n % 3],
            );

            for (const mark of ["b", "i", "u"]) {
                let end = -1;
                for (const [start, stop] of runs.filter((run) => run[2] === mark)) {
                    expect(start, `edit ${n}`).toBeGreaterThan(end);
                    expect(stop, `edit ${n}`).toBeGreaterThan(start);
                    expect(stop, `edit ${n}`).toBeLessThanOrEqual(text.length);
                    end = stop;
                }
            }
        }
    });

    it("leaves every letter an edit did not touch as it was, over 1,000 edits", () => {
        const pick = seeded(11);
        // No letter is used twice, so each one can be followed by itself.
        let next = 0x4e00;
        const fresh = (count: number) =>
            Array.from({ length: count }, () => String.fromCharCode(next++)).join("");
        const lined = (text: string, runs: readonly TextRun[]) =>
            new Set(
                textPieces(text, runs)
                    .filter((piece) => piece.marks.length > 0)
                    .flatMap((piece) => [...piece.text]),
            );
        for (let n = 0; n < 1000; n++) {
            const text = fresh(1 + pick(20));
            const a = pick(text.length + 1);
            const b = pick(text.length + 1);
            const runs = toggleRun([], Math.min(a, b), Math.max(a, b), "u");
            const from = pick(text.length + 1);
            const to = from + pick(text.length - from + 1);
            const after = text.slice(0, from) + fresh(pick(6)) + text.slice(to);

            const was = lined(text, runs);
            const now = lined(after, rebaseRuns(text, after, runs));

            for (const letter of text.slice(0, from) + text.slice(to)) {
                expect(now.has(letter), `edit ${n}`).toBe(was.has(letter));
            }
        }
    });
});

describe("toggleRun", () => {
    it("adds the mark to the range", () => {
        expect(toggleRun([], 3, 7, "u")).toEqual([[3, 7, "u"]]);
    });

    it("fills in a range that has it in part", () => {
        expect(toggleRun([[3, 5, "u"]], 3, 7, "u")).toEqual([[3, 7, "u"]]);
    });

    it("takes it off when all of the range has it", () => {
        expect(toggleRun([[3, 7, "u"]], 3, 7, "u")).toEqual([]);
        expect(toggleRun([[0, 9, "u"]], 3, 7, "u")).toEqual([
            [0, 3, "u"],
            [7, 9, "u"],
        ]);
    });

    it("leaves the other marks alone", () => {
        expect(toggleRun([[0, 9, "b"]], 3, 7, "i")).toEqual([
            [0, 9, "b"],
            [3, 7, "i"],
        ]);
        expect(
            toggleRun(
                [
                    [3, 7, "b"],
                    [3, 7, "i"],
                ],
                3,
                7,
                "i",
            ),
        ).toEqual([[3, 7, "b"]]);
    });

    it("changes nothing for an empty range", () => {
        expect(toggleRun([[3, 7, "u"]], 5, 5, "u")).toEqual([[3, 7, "u"]]);
    });
});

describe("cleanRuns", () => {
    it("sorts, joins, clips to the text, and drops what is empty", () => {
        expect(
            cleanRuns(10, [
                [8, 14, "u"],
                [2, 2, "u"],
                [4, 6, "u"],
                [-3, 1, "i"],
                [6, 7, "u"],
                [12, 15, "b"],
                [5, 6, "b"],
                [1, 5, "u"],
            ]),
        ).toEqual([
            [0, 1, "i"],
            [1, 7, "u"],
            [5, 6, "b"],
            [8, 10, "u"],
        ]);
    });
});

describe("trimRuns", () => {
    it("fits the ranges to the text without the spaces around it", () => {
        const { text, runs } = marked("  [ No] link [ ]");

        expect(show(text.trim(), trimRuns(text, runs))).toBe("[No] link");
    });
});

describe("textPieces", () => {
    it("cuts the text wherever the formatting changes", () => {
        expect(
            textPieces("No link here", [
                [0, 7, "b"],
                [3, 12, "u"],
            ]),
        ).toEqual([
            { text: "No ", marks: ["b"] },
            { text: "link", marks: ["b", "u"] },
            { text: " here", marks: ["u"] },
        ]);
    });

    it("hands plain text back whole", () => {
        expect(textPieces("No link", [])).toEqual([{ text: "No link", marks: [] }]);
        expect(textPieces("", [])).toEqual([]);
    });
});

describe("isCellRuns", () => {
    it("takes what ebb writes", () => {
        expect(isCellRuns({ of: "811c9dc5", at: [[0, 4, "u"]] })).toBe(true);
        expect(isCellRuns({ of: "811c9dc5", at: [] })).toBe(true);
    });

    it.each([
        [null],
        ["u"],
        [{}],
        [{ of: 7, at: [] }],
        [{ of: "x", at: "u" }],
        [{ of: "x", at: [null] }],
        [{ of: "x", at: [[0, 4]] }],
        [{ of: "x", at: [[0, 4, "s"]] }],
        [{ of: "x", at: [["0", 4, "u"]] }],
        [{ of: "x", at: [[0, 4.5, "u"]] }],
        [{ of: "x", at: [[0, 4, "u", 1]] }],
    ])("refuses %j", (value) => {
        expect(isCellRuns(value)).toBe(false);
    });
});
