import { describe, expect, it } from "vitest";

import { sheetNumbers, storedCells } from "@/lib/grid/answerNumbers";
import type { NumberSettings } from "@/lib/grid/numberRules";
import { makeFlowRound, makeFlowSheet, type CellMeta } from "@/lib/model/flow";

// An offcase page: the block answers the 2AC, and the 1AR extends it.
const AC2 = 1;
const BLOCK = 2;
const AR1 = 3;

const SETTINGS: NumberSettings = {
    argNumbering: "automatic",
    argMarker: "%Number%",
    number2acAnswers: true,
    numberBlockAnswers: true,
    label1arExtensions: true,
    labelBlockExtensions: true,
    extensionMarker: "e%Number%",
};

type Cell = string | [text: string, marks: CellMeta];

/** What a column draws, a dot for a cell that draws nothing. Blank text is a dot too. */
function drawn(col: number, columns: Record<number, Cell[]>, settings = SETTINGS): string {
    const round = makeFlowRound();
    const sheet = makeFlowSheet({ title: "DA", group: "neg", order: 0 });
    const rows = Math.max(...Object.values(columns).map((c) => c.length));
    sheet.data = Array.from({ length: rows }, () => [null, null, null, null]);
    for (const [c, cells] of Object.entries(columns)) {
        cells.forEach((cell, r) => {
            const [text, marks] = typeof cell === "string" ? [cell, undefined] : cell;
            sheet.data[r][Number(c)] = text === "." ? null : text;
            if (marks) sheet.meta[`${r},${c}`] = marks;
        });
    }
    const numbers = sheetNumbers(round, sheet, storedCells(sheet), settings).get(col);
    return Array.from({ length: rows }, (_, r) => numbers?.[r]?.text ?? ".").join(" ");
}

const group = (text: string): Cell => [text, { group: true }];
const inBlock = (text: string, block = "b1", kind?: CellMeta["kind"]): Cell => [
    text,
    { block, ...(kind && { kind }) },
];

describe("their arguments", () => {
    const answers: Cell[] = ["a", "b", "c", "d", "e"];

    it("counts each filled cell", () => {
        expect(drawn(BLOCK, { [AC2]: ["x", ".", "y", "z"], [BLOCK]: answers })).toBe("1 1 2 3 3");
    });

    it("counts the cells under one bar as one, blank ones included", () => {
        const theirs: Cell[] = [group("x"), group("."), group("y"), "z"];
        expect(drawn(BLOCK, { [AC2]: theirs, [BLOCK]: answers })).toBe("1 1 1 2 2");
    });

    it("counts a bar that opens on a blank row from its text", () => {
        const theirs: Cell[] = ["w", group("."), group("x"), group("y"), "z"];
        expect(drawn(BLOCK, { [AC2]: theirs, [BLOCK]: answers })).toBe("1 1 2 2 3");
    });

    it("counts a subpoint as part of the argument above it", () => {
        const sub = (text: string): Cell => [text, { num: "=" }];
        const theirs: Cell[] = ["x", sub("a"), sub("b"), "y", "z"];
        expect(drawn(BLOCK, { [AC2]: theirs, [BLOCK]: answers })).toBe("1 1 1 2 3");
        // It is drawn as one, in front of what they said.
        expect(drawn(AC2, { [AC2]: theirs, [BLOCK]: answers })).toBe(". - - . .");
    });

    it("counts a subpoint with nothing above it as an argument", () => {
        const theirs: Cell[] = [".", ["x", { num: "=" }], "y"];
        expect(drawn(BLOCK, { [AC2]: theirs, [BLOCK]: answers })).toBe(". 1 2 2 2");
        expect(drawn(AC2, { [AC2]: theirs, [BLOCK]: answers })).toBe(". . . . .");
    });

    it("counts a whole bar as a subpoint", () => {
        const theirs: Cell[] = ["x", ["y", { group: true, num: "=" }], group("z"), "w"];
        expect(drawn(BLOCK, { [AC2]: theirs, [BLOCK]: answers })).toBe("1 1 1 2 2");
        expect(drawn(AC2, { [AC2]: theirs, [BLOCK]: answers })).toBe(". - . . .");
    });

    it("goes by the markers they typed, whatever the cells between them say", () => {
        const theirs: Cell[] = ["overview", "2AC #3 no link", "warrant", "2AC#5 perm"];
        expect(drawn(BLOCK, { [AC2]: theirs, [BLOCK]: answers })).toBe(". 3 3 5 5");
    });

    it("reads a plain marker when the template draws numbers another way", () => {
        const theirs: Cell[] = ["2AC #4 no link", "2AC #6. perm"];
        const settings = { ...SETTINGS, argMarker: "%Speech% #%Number%." };
        expect(drawn(BLOCK, { [AC2]: theirs, [BLOCK]: ["a", "b"] }, settings)).toBe(
            "2AC #4. 2AC #6.",
        );
    });

    it("counts your own answers when they said nothing", () => {
        expect(drawn(BLOCK, { [AC2]: ["."], [BLOCK]: ["a", ".", "b"] })).toBe("1 . 2");
    });
});

describe("an answer of several cells", () => {
    const theirs: Cell[] = ["w", "x", "y", "z", "."];

    it("is one number under a bar", () => {
        const mine: Cell[] = [group("a"), group("b"), group("c"), "d", "e"];
        expect(drawn(BLOCK, { [AC2]: theirs, [BLOCK]: mine })).toBe("1 . . 2 3");
    });

    it("is one number in a block, blank rows and all", () => {
        const mine: Cell[] = [
            inBlock("Link", "b1", "block"),
            inBlock("card"),
            ".",
            inBlock("card"),
            "e",
        ];
        expect(drawn(BLOCK, { [AC2]: theirs, [BLOCK]: mine })).toBe("1 . . . 2");
    });

    it("takes in a line typed between two cards of a block, which has no name of its own", () => {
        const mine: Cell[] = [
            inBlock("Link", "b1", "block"),
            inBlock("card"),
            "typed",
            inBlock("card"),
            "e",
        ];
        expect(drawn(BLOCK, { [AC2]: theirs, [BLOCK]: mine })).toBe("1 . . . 2");
    });

    it("ends a block at any heading, and at its own last card", () => {
        const mine: Cell[] = [
            inBlock("Link", "b1", "block"),
            ["A hat", { kind: "hat" }],
            inBlock("card"),
            "after",
        ];
        expect(drawn(BLOCK, { [AC2]: theirs, [BLOCK]: mine })).toBe("1 2 3 4 .");
    });

    it("starts over at the next block, even a copy of the same one", () => {
        const mine: Cell[] = [
            inBlock("Link", "b1", "block"),
            inBlock("card"),
            inBlock("Link", "b1", "block"),
            inBlock("card"),
            inBlock("Turn", "b2", "block"),
        ];
        expect(drawn(BLOCK, { [AC2]: theirs, [BLOCK]: mine })).toBe("1 . 2 . 3");
    });

    it("takes a number set on its first cell and ignores one set inside it", () => {
        const mine: Cell[] = [
            ["a", { group: true, num: "4" }],
            ["b", { group: true, num: "9" }],
            "c",
        ];
        expect(drawn(BLOCK, { [AC2]: theirs, [BLOCK]: mine })).toMatch(/^4 \. 5/);
    });

    it("says its number on its first line of text, not on a blank cell above it", () => {
        const mine: Cell[] = [
            [".", { num: "=" }],
            ["b", { num: "=" }],
            ["c", { num: "=" }],
        ];
        expect(drawn(BLOCK, { [AC2]: ["w"], [BLOCK]: mine })).toBe(". 1 .");
    });

    it("is not two cells that only sit beside the same argument", () => {
        const mine: Cell[] = ["a", "b", "c"];
        expect(drawn(BLOCK, { [AC2]: ["w", ".", "x"], [BLOCK]: mine })).toBe("1 1 2");
    });
});

describe("a cell added to an answer", () => {
    it("counts before it has any text, so the answers below keep their numbers", () => {
        const mine: Cell[] = ["a", "b", [".", { num: "=" }], "c", "d"];
        expect(drawn(BLOCK, { [AC2]: ["w", "x", "y", "z"], [BLOCK]: mine })).toBe("1 2 . 3 4");
    });
});

describe("an answer with no number", () => {
    const theirs: Cell[] = ["w", "x", "y", "z"];

    it("leaves its whole bar without one", () => {
        const mine: Cell[] = [["a", { group: true, num: "-" }], group("b"), "c", "d"];
        expect(drawn(BLOCK, { [AC2]: theirs, [BLOCK]: mine })).toBe(". . 3 4");
    });

    it("leaves the cells that belong to it without one", () => {
        const mine: Cell[] = [["a", { num: "-" }], ["b", { num: "=" }], "c"];
        expect(drawn(BLOCK, { [AC2]: theirs, [BLOCK]: mine })).toBe(". . 3 .");
    });
});

describe("a linked answer", () => {
    const named: Cell[] = ["w", ["x", { id: "x" }], "y", "z"];

    it("takes its argument's number from another row, and moves nothing below it", () => {
        const mine: Cell[] = ["a", "b", "c", ["d", { replyTo: "x" }], ["e", { num: "=" }], "f"];
        expect(drawn(BLOCK, { [AC2]: named, [BLOCK]: mine })).toBe("1 2 3 2 . 4");
    });

    it("counts like any other beside its argument, so a longer answer still pushes on", () => {
        const mine: Cell[] = ["a", ["b", { replyTo: "x" }], ["c", { num: "=" }], "d", "e"];
        expect(drawn(BLOCK, { [AC2]: [...named, "."], [BLOCK]: mine })).toBe("1 2 . 3 4");
    });

    it("takes the number of the argument its cell falls in", () => {
        const theirs: Cell[] = ["w", group("x"), ["x2", { group: true, id: "x2" }], "y"];
        const mine: Cell[] = [".", ".", ".", ["a", { replyTo: "x2" }]];
        expect(drawn(BLOCK, { [AC2]: theirs, [BLOCK]: mine })).toBe(". . . 2");
    });

    it("goes by where it sits once the argument is gone, or on another speech", () => {
        const mine: Cell[] = [
            ["a", { replyTo: "gone" }],
            ["b", { replyTo: "own" }],
        ];
        const columns = { 0: [".", ["n", { id: "own" }] as Cell], [AC2]: named, [BLOCK]: mine };
        expect(drawn(BLOCK, columns)).toBe("1 2 . .");
    });

    it("yields to a number set by hand", () => {
        const mine: Cell[] = [["a", { replyTo: "x", num: "7" }], "b"];
        expect(drawn(BLOCK, { [AC2]: named, [BLOCK]: mine })).toBe("7 8 . .");
    });
});

describe("a number typed on an answer", () => {
    it("counts as set by hand, and is not drawn a second time", () => {
        const theirs: Cell[] = ["w", "x", "y"];
        const mine: Cell[] = ["2AC #2 turn", "b", ["2AC #9 c", { num: "4" }]];
        expect(drawn(BLOCK, { [AC2]: theirs, [BLOCK]: mine })).toBe(". 3 4");
    });

    it("ignores what no key could have set", () => {
        const mine: Cell[] = [
            ["a", { num: "first" }],
            ["b", { num: "1000" }],
        ];
        expect(drawn(BLOCK, { [AC2]: ["w", "x"], [BLOCK]: mine })).toBe("1 2");
    });
});

describe("an extension", () => {
    const theirs: Cell[] = ["w", ["x", { id: "x" }], ["y", { id: "y" }]];

    it("names the argument by the number the answers beside it use", () => {
        const mine: Cell[] = ["a", "b", "c"];
        const ext: Cell[] = [".", ".", "new", ["y", { extended: true, extendOf: "y" }]];
        const columns = { [AC2]: theirs, [BLOCK]: mine, [AR1]: ext };
        expect(drawn(BLOCK, columns)).toBe("1 2 3 .");
        expect(drawn(AR1, columns)).toBe(". . . e3");
    });

    it("has no label once its argument has no number, or its arrow is off", () => {
        const before: Cell[] = [["overview", { id: "o" }], "2AC #1 no link"];
        const ext: Cell[] = [
            ["overview", { extended: true, extendOf: "o" }],
            ["no link", { extendOf: "o" }],
            ["from an older ebb", { extended: true }],
        ];
        expect(drawn(AR1, { [AC2]: before, [AR1]: ext })).toBe(". . .");
    });
});

describe("Typed mode", () => {
    it("draws nothing anywhere", () => {
        const typed = { ...SETTINGS, argNumbering: "typed" as const };
        const columns = { [AC2]: ["w", "x"], [BLOCK]: ["a", ["b", { num: "4" }] as Cell] };
        for (const col of [AC2, BLOCK, AR1]) expect(drawn(col, columns, typed)).toBe(". .");
    });
});
