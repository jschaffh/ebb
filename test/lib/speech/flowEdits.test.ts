import { describe, expect, it, vi } from "vitest";

import { seedDoc } from "@/lib/collab/doc";
import type { CollabOp } from "@/lib/collab/ops";
import type { FlowRound } from "@/lib/model/flow";
import { editFlow, type Cell } from "@/lib/speech/flowEdits";
import { mergeSpeech } from "@/lib/speech/mergeSpeech";
import { readDoc, type DocLine } from "@/lib/speech/readDoc";
import { speechLines, type SpeechLine, type SpeechSettings } from "@/lib/speech/speechLines";
import type { TakenOff } from "@/lib/speech/syncMemory";

import { asDoc, randomFrom, typed } from "../../support/speechDoc";
import {
    diceFrom,
    phrase,
    randomRound,
    replicaWith,
    withOps,
    type Dice,
} from "../../support/speechFlow";
import { roundOf, settingsFor, TYPED } from "../../support/speechRound";

vi.setConfig({ testTimeout: 60_000 });

const cellsOf = (lines: readonly SpeechLine[]) =>
    lines
        .filter(({ role }) => !role)
        .map(({ id, parent, text }) => `${parent.slice(-3)} > ${id.slice(-3)}: ${text}`)
        // The order of the answers is the doc's own.
        .sort((a, b) => (a.split(" > ")[0] < b.split(" > ")[0] ? -1 : 1));

interface Synced {
    round: FlowRound;
    lines: SpeechLine[];
    merged: SpeechLine[];
    taken: Record<string, TakenOff>;
    blocked: boolean;
}

/** Has the doc go from the flow's lines to `change`d ones, and puts that on the flow. */
function follow(
    round: FlowRound,
    change: (doc: DocLine[]) => DocLine[],
    {
        settings = settingsFor(round),
        taken = {},
        editing = [],
        shared = false,
    }: {
        settings?: SpeechSettings;
        taken?: Record<string, TakenOff>;
        editing?: Cell[];
        shared?: boolean;
    } = {},
): Synced {
    const base = speechLines(round, "block", settings, []);
    const doc = change(asDoc(base));
    const merged = mergeSpeech(base, base, readDoc(doc, base, base).lines);
    const edited = editFlow({
        round,
        speechId: "block",
        settings,
        from: base,
        to: merged,
        doc: new Map(doc.map((line) => [line.id, line])),
        title: "Speech 2NC",
        cites: new Map(),
        taken,
        editing,
        shared,
    });
    const gone = new Set(
        base.filter(({ id, role }) => role && !merged.some((l) => l.id === id)).map((l) => l.id),
    );
    const next = withOps(round, edited.ops);
    const lines = speechLines(next, "block", { ...settings, gone }, merged);
    if (shared) expectOnlyNewCells(round, edited.ops);
    return { round: next, lines, merged, taken: edited.taken, blocked: edited.blocked };
}

/**
 * That nothing was put in a cell a partner could be writing in: every cell the flow
 * had is still there, and says what it did, or nothing, or has its own line reworded.
 */
function expectOnlyNewCells(round: FlowRound, ops: readonly CollabOp[]): void {
    const before = seedDoc(round);
    const after = replicaWith(round, ops);
    for (const [sheetId, sheet] of Object.entries(before.sheets)) {
        for (const [key, was] of Object.entries(sheet.cells)) {
            const now = after.sheets[sheetId].cells[key];
            expect(now.deleted, `${key} is there`).toBeNull();
            if (now.text === null || now.text === was.text) continue;
            expect(was.text, `${key} was blank`).not.toBeNull();
            expect(now.meta.id, `${key} is another line`).toBe(was.meta.id);
        }
    }
}

const off = (rows: string) => roundOf({ title: "DA", group: "neg", rows });
const column = ({ sheets }: FlowRound, col = 2) => sheets[1].data.map((row) => row[col] ?? null);
const marks = ({ sheets }: FlowRound, row: number) => sheets[1].meta[`${row},2`] ?? {};
const insertAfter =
    (id: string, ...lines: DocLine[]) =>
    (doc: DocLine[]) =>
        doc.toSpliced(doc.findIndex((line) => line.id === id) + 1, 0, ...lines);

describe("a line that is added in the doc", () => {
    const round = off(`| a | one {id=x}
                       | b | two {id=y}
                       | c |`);

    it("opens a row where their next argument is right below, and moves nothing off its row", () => {
        const { round: next } = follow(round, insertAfter("x", typed("n", "new")));
        expect(column(next)).toEqual(["one", "new", "two", null]);
        expect(column(next, 1)).toEqual(["a", null, "b", "c"]);
        expect(marks(next, 1)).toMatchObject({ id: "n", kind: "analytic", num: "=" });
    });

    it("goes on the blank row under it where there is one", () => {
        const gap = off("| a | one {id=x}\n| | \n| b | two {id=y}");
        const { round: next } = follow(gap, insertAfter("x", typed("n", "new")));
        expect(column(next)).toEqual(["one", "new", "two"]);
    });

    it("takes the first one's place beside the argument when it goes above it", () => {
        const linked = off(
            "| a {id=arg} | one {id=x} {num=1} {mark=!!} {replyTo=arg}\n| b | two {id=y}",
        );
        const { round: next, lines } = follow(linked, (doc) =>
            doc.toSpliced(
                doc.findIndex(({ id }) => id === "x"),
                0,
                typed("n", "new"),
            ),
        );
        expect(column(next)).toEqual(["new", "one", "two"]);
        expect(marks(next, 0)).toMatchObject({ num: "1", mark: "!!", replyTo: "arg" });
        expect(marks(next, 1)).toEqual({ id: "x", num: "=" });
        expect(lines.filter(({ role }) => role === "num")).toHaveLength(2);
    });

    it("brings its cite, and says where it came from", () => {
        const card = { ...typed("n", "Arms sales", "tag"), cite: "Smith 24" };
        const { round: next } = follow(round, insertAfter("x", card));
        expect(column(next)[1]).toBe("Arms sales\nSmith 24");
        expect(marks(next, 1)).toMatchObject({
            card: true,
            source: { app: "cardmirror", token: "src:n", title: "Speech 2NC" },
        });
    });

    it("is in the block it is put under, and a new block is one with its cards", () => {
        const block = off("| a | Link {block} {block=k} {id=x}\n| | Card {card} {block=k} {id=y}");
        const { round: next } = follow(
            block,
            insertAfter(
                "y",
                typed("n", "more"),
                typed("m", "Turn", "block"),
                typed("o", "T", "tag"),
            ),
        );
        expect(marks(next, 2).block).toBe("k");
        expect(marks(next, 3).block).toBeTruthy();
        expect(marks(next, 3).block).not.toBe("k");
        expect(marks(next, 4).block).toBe(marks(next, 3).block);
    });
});

describe("a line that is deleted in the doc", () => {
    it("closes its row only when nothing else is on it", () => {
        const round = off("| a | one {id=x}\n| | more {id=y}\n| b | two {id=z}");
        const without = (id: string) => (doc: DocLine[]) => doc.filter((line) => line.id !== id);
        expect(column(follow(round, without("y")).round)).toEqual(["one", "two"]);
        expect(column(follow(round, without("z")).round)).toEqual(["one", "more", null]);
    });

    it("leaves the number it gave its answer to the next cell of it", () => {
        const round = off("| a | \n| b | one {id=x} {num=1} {mark=!!}\n| | more {id=y} {num==}");
        const { round: next, lines } = follow(round, (doc) => doc.filter(({ id }) => id !== "x"));
        expect(marks(next, 2)).toMatchObject({ num: "1", mark: "!!" });
        expect(lines.find(({ id }) => id === "y")?.num).toBe("1");
    });

    it("comes back with its labels when the doc brings it back", () => {
        const round = off(
            "| a | one / Smith 24 {id=x} {card} {starred} {impact}\n| b | two {id=y}",
        );
        const first = follow(round, (doc) => doc.filter(({ id }) => id !== "x"));
        expect(column(first.round)).toEqual([null, "two"]);
        const again = editFlow({
            round: first.round,
            speechId: "block",
            settings: settingsFor(round),
            from: first.lines,
            to: speechLines(round, "block", settingsFor(round), []),
            doc: new Map([["x", typed("x", "one", "tag")]]),
            title: "",
            cites: new Map(),
            taken: first.taken,
            editing: [],
        });
        const back = withOps(first.round, again.ops);
        expect(column(back)).toEqual(["one\nSmith 24", "two"]);
        expect(marks(back, 0)).toMatchObject({ card: true, starred: true, impact: true });
    });
});

describe("a cell somebody is typing in", () => {
    const round = off("| a | one {id=x}\n| | \n| b | two {id=y}");
    const at = (row: number) => ({ editing: [{ sheetId: "DA", row }] });

    it("is said to be in the way of a change to it", () => {
        const reword = (doc: DocLine[]) =>
            doc.map((line) => (line.id === "x" ? { ...line, text: "1" } : line));
        expect(follow(round, reword, at(0)).blocked).toBe(true);
        expect(follow(round, reword, at(2)).blocked).toBe(false);
    });

    it("is not taken for a blank one, and nothing goes on it", () => {
        const { round: next, blocked } = follow(round, insertAfter("x", typed("n", "new")), at(1));
        expect(blocked).toBe(false);
        expect(column(next)).toEqual(["one", "new", null, "two"]);
    });
});

// A longer run can be split over several at once.
const FROM = Number(process.env.FROM ?? 0);
const SEEDS = Number(process.env.SEEDS ?? 800);

/** Something a debater might do to the doc. Answers with the ids it deleted. */
function shuffle(dice: Dice, doc: DocLine[], made: () => string): void {
    const { chance, upTo, pick } = dice;
    if (doc.length === 0) return;
    const at = upTo(doc.length);
    const what = upTo(5);
    if (what === 0) {
        const kind = pick(["analytic", "tag", "block"] as const);
        const cite = kind === "tag" && chance(0.7) ? { cite: "Lee 25" } : {};
        doc.splice(at + 1, 0, { ...typed(made(), phrase(dice), kind), ...cite });
    } else if (what === 1) doc[at] = { ...doc[at], text: phrase(dice) };
    else if (what === 2) doc.splice(at, 1);
    else {
        const [line] = doc.splice(at, 1);
        if (line.kind === "hat" && chance(0.8)) doc.splice(at, 0, line);
        else doc.splice(upTo(doc.length + 1), 0, line);
    }
}

describe.each([
    ["drawn", false, false],
    ["typed", true, false],
    ["drawn, on a flow partners have too", false, true],
    ["typed, on a flow partners have too", true, true],
])("anything done to the doc, with numbers %s", (_, isTyped, shared) => {
    it("is what the flow says after, and no other speech loses a cell or its place", () => {
        for (let seed = FROM; seed < FROM + SEEDS; seed++) {
            const dice = diceFrom(randomFrom(seed));
            const round = randomRound(dice, isTyped);
            const settings = settingsFor(round, isTyped ? { numbers: TYPED } : {});
            let made = 0;
            const {
                lines,
                merged,
                round: next,
            } = follow(
                round,
                (doc) => {
                    for (let n = 1 + dice.upTo(4); n > 0; n--) {
                        shuffle(dice, doc, () => `00000000-0000-4000-9000-new${made++}`);
                    }
                    return doc;
                },
                { settings, shared },
            );
            // A number typed in the doc would be read as the answer's on the flow.
            const said = (all: SpeechLine[]) =>
                cellsOf(all).map((line) => (isTyped ? line.replace(/: (2AC #\d )+/, ": ") : line));
            expect(said(lines), `seed ${seed}`).toEqual(said(merged));
            // What the other speeches say, top to bottom, is as it was.
            round.sheets.forEach((sheet, i) => {
                const col = sheet.group === "aff" ? 3 : 2;
                const others = (s: typeof sheet) =>
                    [0, 1, 2, 3, 4]
                        .filter((c) => c !== col)
                        .map((c) => s.data.map((row) => row[c]).filter((text) => text));
                expect(others(next.sheets[i]), `seed ${seed}`).toEqual(others(sheet));
            });
        }
    });
});
