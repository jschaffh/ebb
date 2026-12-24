/**
 * ebb+'s marks in the file, where they are beside the sheet's `meta`, and
 * everywhere else, where they are on their cells as they always were.
 */

import { beforeEach, describe, expect, it } from "vitest";

import { seedDoc } from "@/lib/collab/doc";
import { hashText } from "@/lib/collab/hash";
import { makeFlowRound, type CellMeta, type FlowRound, type FlowSheet } from "@/lib/model/flow";
import { MAX_FLOW_BYTES, parseFlowFile, serializeFlow } from "@/lib/persistence/flowFile";
import { PLUS_MARKS } from "@/lib/plus/ebbCompat";

import { makePrng } from "../collab/random";

const OURS: CellMeta = {
    starred: true,
    dropped: true,
    impact: true,
    kind: "analytic",
    id: "arg-1",
    replyTo: "arg-0",
    extendOf: "arg-9",
    num: "2-3",
    // Nothing after the number, which is not the same as no mark at all.
    mark: "",
    block: "block-1",
    runs: { of: hashText("cap bad"), at: [[4, 7, "b"]] },
};

/** What a blank with nothing around it is known by. */
const BLANK = `between ${hashText(JSON.stringify(["", ""]))}`;

let round: FlowRound;
let sheet: FlowSheet;

beforeEach(() => {
    round = makeFlowRound({});
    sheet = round.sheets[1];
    sheet.data = [["perm", "yes"], ["cap bad"], [null, "no link"], ["no link"]];
    sheet.meta = {
        "3,0": { starred: true },
        "1,0": { ...OURS, bold: true, card: true },
        "0,1": { highlight: true },
        "2,0": { replyTo: "arg-1" },
    };
});

/** What the file holds for the sheet. */
const stored = (r = round) => JSON.parse(serializeFlow(r)).round.sheets[1];
/** The file after ebb had it open and changed the sheet: the rest comes along. */
function editedInEbb(change: (sheet: FlowSheet) => void): FlowSheet {
    const file = JSON.parse(serializeFlow(round));
    change(file.round.sheets[1]);
    return parseFlowFile(JSON.stringify(file)).sheets[1];
}

describe("the file", () => {
    it("has nothing in a cell's marks that ebb does not know", () => {
        expect(Object.keys(OURS).sort()).toEqual([...PLUS_MARKS].sort());
        expect(stored().meta).toEqual({
            "1,0": { bold: true, card: true },
            "0,1": { highlight: true },
        });
        expect(JSON.stringify(stored().plusMarks)).toContain('"block-1"');
    });

    it("reads back as the round it was, and writes back as the file it was", () => {
        const text = serializeFlow(round);
        const read = parseFlowFile(text);
        expect(read).toEqual(round);
        expect(serializeFlow(read)).toBe(text);
        // The replica is made from the round, and would send a field it found.
        expect(seedDoc(read)).toEqual(seedDoc(round));
    });

    it("says nothing extra for a flow with none of these marks", () => {
        sheet.meta = { "0,0": { bold: true } };
        expect(stored()).not.toHaveProperty("plusMarks");
    });

    it("is read as it always was, where the marks are still in the cells", () => {
        const old = JSON.stringify({ version: 3, round });
        expect(parseFlowFile(old)).toEqual(round);
    });

    it("drops what a shared round brought back from ebb, and keeps what is on the cells", () => {
        const back = { ...sheet, plusMarks: [[0, 0, hashText("perm"), { starred: true }]] };
        const carried = { ...round, sheets: [round.sheets[0], back as FlowSheet] };
        expect(stored(carried)).toEqual(stored());
        sheet.meta = {};
        back.meta = {};
        expect(stored(carried)).not.toHaveProperty("plusMarks");
    });

    it("comes through any set of marks unchanged", () => {
        for (let seed = 1; seed <= 100; seed++) {
            const rng = makePrng(seed);
            const pick = <T>(from: readonly T[]) => from[Math.floor(rng() * from.length)];
            sheet.data = Array.from({ length: 12 }, () =>
                Array.from({ length: 3 }, () => pick(["perm", "no link", "turn", "", null])),
            );
            sheet.meta = {};
            for (let i = 0; i < 15; i++) {
                const at = `${Math.floor(rng() * 14)},${Math.floor(rng() * 3)}`;
                sheet.meta[at] = pick<CellMeta>([
                    { starred: true },
                    { bold: true, num: "3" },
                    { card: true },
                    { replyTo: "a" },
                    {},
                ]);
            }
            const text = serializeFlow(round);
            expect(parseFlowFile(text), `seed ${seed}`).toEqual(round);
            expect(serializeFlow(parseFlowFile(text)), `seed ${seed}`).toBe(text);
        }
    });
});

describe("after ebb has changed the sheet", () => {
    it("has the marks on the lines they were on, wherever those went", () => {
        const read = editedInEbb((s) => {
            s.data = [["new"], ...s.data.slice(0, 2), ["another"], ...s.data.slice(2)];
            s.meta = { "2,0": { bold: true, card: true }, "1,1": { highlight: true } };
        });
        expect(read.meta["2,0"]).toEqual({ ...OURS, bold: true, card: true });
        expect(read.meta["5,0"]).toEqual({ starred: true });
        expect(read.meta["1,1"]).toEqual({ highlight: true });
    });

    it("has none on a line that was rewritten, or on whatever is there now", () => {
        const read = editedInEbb((s) => {
            s.data[1] = ["cap good"];
            s.data[3] = [null];
            s.meta = {};
        });
        expect(read.meta["1,0"]).toBeUndefined();
        expect(read.meta["3,0"]).toBeUndefined();
    });

    it("keeps to the nearer of two lines alike, and gives each its own", () => {
        sheet.data = [["no link"], ["a"], ["b"], ["no link"]];
        sheet.meta = { "0,0": { num: "1" }, "3,0": { num: "9" } };
        const read = editedInEbb((s) => (s.data = [["x"], ...s.data]));
        expect(read.meta).toEqual({ "1,0": { num: "1" }, "4,0": { num: "9" } });
    });
});

describe("a field that is not what this writes", () => {
    it.each([
        ["not a list", "starred"],
        ["not entries", [7, null, ["0", 0, "x", {}], [0, 0, "x"]]],
        ["marks nobody has", [[0, 0, hashText("perm"), { sparkle: true, constructor: true }]]],
        ["a mark no file can hold", [[0, 1, hashText("yes"), { starred: "very" }]]],
        ["another prototype", JSON.parse('[[0,0,"x",{"__proto__":{"starred":true}}]]')],
    ])("is passed over: %s", (_, field) => {
        const read = editedInEbb((s) => Object.assign(s, { plusMarks: field }));
        expect(read.data).toEqual(sheet.data);
        expect(read).not.toHaveProperty("plusMarks");
        expect(read.meta).toEqual({
            "1,0": { bold: true, card: true },
            "0,1": { highlight: true },
        });
    });

    it("costs a cell the mark that is wrong and none of its others", () => {
        const marks = { num: "4", starred: "very", sparkle: true };
        const read = editedInEbb((s) =>
            Object.assign(s, { plusMarks: [[0, 1, hashText("yes"), marks]] }),
        );
        expect(read.meta["0,1"]).toEqual({ highlight: true, num: "4" });
    });
});

// The word for a mark in `KNOWN_TO` changes when a release of ebb takes it up,
// and every flow saved until then has it in here. `kicked` is one ebb knows.
describe("a mark ebb has taken up since the flow was saved", () => {
    const written = { kicked: true, num: "4" };
    const saved = (change: (sheet: FlowSheet) => void = () => {}) =>
        editedInEbb((s) => {
            Object.assign(s, { plusMarks: [[3, 0, hashText("no link"), written]] });
            change(s);
        });

    it("is still on its cell, with the others that were there", () => {
        const read = saved();
        expect(read.meta["3,0"]).toEqual(written);
        round.sheets[1] = read;
        expect(stored().meta["3,0"]).toEqual({ kicked: true });
        expect(parseFlowFile(serializeFlow(round)).sheets[1].meta["3,0"]).toEqual(written);
    });

    it("is what ebb last made it", () => {
        const read = saved((s) => (s.meta["3,0"] = { kicked: false }));
        expect(read.meta["3,0"]).toEqual({ kicked: false, num: "4" });
    });
});

describe("how much room it takes", () => {
    // In a round shared from ebb this is one value, and ebb hears no message
    // with a megabyte of value in it.
    it("is not more than a message can carry", () => {
        sheet.data = Array.from({ length: 3_000 }, (_, row) => [`line ${row}`]);
        sheet.meta = Object.fromEntries(
            sheet.data.map((_, row) => [`${row},0`, { ...OURS, num: "1" } as CellMeta]),
        );
        expect(stored()).not.toHaveProperty("plusMarks");
        expect(parseFlowFile(serializeFlow(round))).toEqual(round);
    });

    // A flow someone sent sits in the recent flows, which the start screen reads
    // at every launch.
    it.each([
        ["a mark for each of many rows, on none of them", 1, (i: number) => [i, 0, "x"]],
        ["a mark for each of many blanks", 1, (i: number) => [i, 0, BLANK]],
        ["a mark in each of many columns", 1, (i: number) => [0, i, "x"]],
        ["the same over a wide sheet", 300, (i: number) => [i, i % 300, BLANK]],
    ])("is read in no time: %s", (_, width, at) => {
        sheet.data = Array.from({ length: 6_000 }, () => Array(width).fill(null));
        const entries = Array.from({ length: 6_000 }, (__, i) => [...at(i), { num: "1" }]);
        const began = performance.now();
        const read = editedInEbb((s) => Object.assign(s, { plusMarks: entries }));
        expect(performance.now() - began).toBeLessThan(5_000);
        expect(read.data).toHaveLength(6_000);
    });

    it("is passed over when it is more than this ever writes", () => {
        const entry = [0, 0, hashText("perm"), { num: "x".repeat(300_000) }];
        const read = editedInEbb((s) => Object.assign(s, { plusMarks: [entry] }));
        expect(read.meta["0,0"]).toBeUndefined();
    });

    // Every mark on it was written by someone else in the round.
    it("never keeps a round from being saved", () => {
        const sheets = Array.from({ length: 400 }, (_, i) => ({
            ...sheet,
            id: `s${i}`,
            data: [["x"]],
            meta: { "0,0": { num: "x".repeat(100_000), bold: true } },
        }));
        const full = { ...round, sheets: [round.sheets[0], ...sheets] };
        const text = serializeFlow(full);
        expect(text.length).toBeLessThan(MAX_FLOW_BYTES);
        expect(parseFlowFile(text)).toEqual(full);
    });
});
