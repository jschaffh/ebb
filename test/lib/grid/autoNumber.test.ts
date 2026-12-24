import { describe, expect, it } from "vitest";

import { autoNumbers, type AnswerNumber } from "@/lib/grid/autoNumber";

const words = (line: string) => line.split(" ");

/** "1 . 3" as the numbers their arguments start at, a dot for a row that starts none. */
const starts = (line: string) => words(line).map((w) => (w === "." ? null : Number(w)));

/** "r2 = r4 7" as what is set by hand on each row, counting rows from 1. */
function byHand(line: string, rows: number): (string | undefined)[] {
    const set: (string | undefined)[] = Array.from({ length: rows }, () => undefined);
    const pairs = line ? words(line) : [];
    for (let i = 0; i < pairs.length; i += 2) set[Number(pairs[i].slice(1)) - 1] = pairs[i + 1];
    return set;
}

const show = (n: AnswerNumber) => {
    if (n === null) return ".";
    if (n === "none") return "-";
    return n.from === n.to ? `${n.from}` : `${n.from}-${n.to}`;
};

describe("autoNumbers", () => {
    // Each line reads down the rows. A dot is an empty cell.
    it.each([
        ["1 2 3 4", "x x . x", "", "1 2 . 4"],
        ["1 . . 2 3", "x x x x x", "", "1 1 1 2 3"],
        ["1 2 3 4 .", "x x x x x", "", "1 2 3 4 4"],
        ["1 2 3 4 .", "x x x x x", "r2 =", "1 1 2 3 4"],
        ["1 2 3 4 .", "x x x x x", "r3 7", "1 2 7 8 8"],
        ["1 2 3 4 .", "x x x x x", "r3 -", "1 2 - 4 4"],
        ["1 2 3 4 .", "x x x x x", "r3 3-4", "1 2 3-4 3-4 3-4"],
        ["1 2 3 4 . .", "x x x x x x", "r2 = r3 = r4 =", "1 1 1 1 2 3"],
        [". . . .", "x x x .", "", "1 2 3 ."],
        [". . . .", "x x x x", "r2 =", "1 1 2 3"],
        ["1 3 4", "x x x", "", "1 3 4"],
    ])("their %s, mine %s, set by hand '%s', gives %s", (theirs, mine, set, result) => {
        const filled = words(mine).map((w) => w === "x");
        const numbers = autoNumbers({
            theirs: starts(theirs),
            mine: filled,
            set: byHand(set, filled.length),
        });
        expect(numbers.map(show).join(" ")).toBe(result);
    });

    it("moves nothing for a line that went in where there was room", () => {
        const numbers = autoNumbers({
            theirs: starts("1 2 3 4 ."),
            mine: [true, true, true, true, true],
            set: byHand("r2 =", 5),
            still: [false, true, false, false, false],
        });
        expect(numbers.map(show).join(" ")).toBe("1 1 3 4 4");
    });
});
