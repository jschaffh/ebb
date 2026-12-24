import { describe, expect, it } from "vitest";

import { cellId, headingKey, uuidFrom } from "@/lib/speech/lineIds";
import type { DocLine } from "@/lib/speech/readDoc";
import { headingCopies, pastedAs, twinsIn, type TwinsOf } from "@/lib/speech/sameLine";
import type { SpeechLine } from "@/lib/speech/speechLines";

let made = 0;
const doc = (text: string, rest: Partial<DocLine> = {}): DocLine => ({
    id: `new-${made++}`,
    kind: "analytic",
    text,
    stamp: text,
    source: "",
    ...rest,
});
const line = (id: string, text: string, rest: Partial<SpeechLine> = {}): SpeechLine => ({
    id,
    parent: "answer",
    page: "DA",
    kind: "analytic",
    text,
    ...rest,
});
const number = (text: string, id = uuidFrom(headingKey("num", "answer"))) =>
    line(id, text, { role: "num", made: text });

describe("a line that was cut and pasted", () => {
    const gone = [
        { line: line("one", "No link"), cite: "", at: 0 },
        { line: line("two", "Arms sales", { kind: "tag" }), cite: "Smith 24", at: 0 },
    ];

    it("is the one that says the same, with the same cite", () => {
        const [first, second] = [
            doc("No  link"),
            doc("Arms sales", { kind: "tag", cite: "Smith 24" }),
        ];
        expect([...pastedAs([second, first], gone)]).toEqual([
            ["two", second.id],
            ["one", first.id],
        ]);
    });

    it("is not one with another cite or of another kind", () => {
        const others = [
            doc("Arms sales", { kind: "tag", cite: "Jones 25" }),
            doc("No link", { kind: "tag" }),
            doc("No link to us"),
        ];
        expect(pastedAs(others, gone).size).toBe(0);
    });

    it("can say what the flow does, where ebb was cut off and does not know", () => {
        const [was] = gone;
        const pasted = doc("No link at all");
        expect(pastedAs([pasted], [{ ...was, or: "No link at all" }]).get("one")).toBe(pasted.id);
    });

    it("is one line for each that went", () => {
        expect(pastedAs([doc("No link"), doc("No link")], gone).size).toBe(1);
    });

    it("is a heading of ebb's though it was reworded, by the number it opens with", () => {
        const was = [{ line: number("2AC 1 [xxx] No link"), at: 0 }];
        expect(pastedAs([doc("2AC 1 [start] No link")], was).size).toBe(1);
        expect(pastedAs([doc("2AC 2 [xxx] No link")], was).size).toBe(0);
    });
});

describe("a copy of a heading of ebb's", () => {
    const known = [
        number("2AC 1 [xxx] No link"),
        line("head", "AT: 2AC 1---2NC", { role: "head", kind: "block" }),
        line("cell", "Signal, not intent"),
    ];
    const isCopy = (text: string, kind: DocLine["kind"] = "analytic", after = "[xxx]") =>
        headingCopies([doc(text, { kind })], known, after).length === 1;

    it("says what one does, whatever number it has", () => {
        expect(isCopy("2AC 1 [xxx] No link")).toBe(true);
        expect(isCopy("AT: 2AC 1---2NC", "block")).toBe(true);
        expect(isCopy("AT: 2AC 12---2NC", "block")).toBe(true);
    });

    it("is known for a number line by what goes after the number", () => {
        expect(isCopy("2AC 3 [xxx] Turn")).toBe(true);
        expect(isCopy("2AC 3 [xxx]")).toBe(true);
        expect(isCopy("2AC 3 Turn", "analytic", "")).toBe(false);
    });

    it("can have had a word changed", () => {
        expect(isCopy("2AC 1 [start] No link")).toBe(true);
        expect(isCopy("2AC 1 [start] No impact")).toBe(false);
        expect(isCopy("2AC 2 [start] No link")).toBe(false);
    });

    it("is nothing a debater wrote", () => {
        expect(isCopy("2AC 1 no link is wrong")).toBe(false);
        expect(isCopy("2AC 3 is wrong about this")).toBe(false);
        expect(isCopy("1AR 3 [xxx] Turn")).toBe(false);
        expect(isCopy("Signal, not intent")).toBe(false);
        expect(isCopy("AT: Link---2NC", "block")).toBe(false);
    });
});

describe("one line put in by two computers", () => {
    const heading = number("2AC 1 [xxx] No link");
    const over = doc(heading.text, { id: heading.id });
    const twins = (lines: DocLine[], known: SpeechLine[], more: Partial<TwinsOf> = {}) => {
        const ids = new Set(known.map(({ id }) => id));
        return twinsIn({
            doc: lines,
            unknown: lines.filter(({ id }) => !ids.has(id)),
            known: new Map(known.map((one) => [one.id, one])),
            put: new Set(),
            said: () => [],
            citeOf: () => "",
            copyOf: new Map(),
            ...more,
        }).map(({ known: one, other, isReworded }) => [one.id, other.id, isReworded]);
    };
    const id = cellId("DA|0");

    it("is there twice in one answer", () => {
        const [mine, copy] = [doc("Turn", { id }), doc("Turn")];
        const known = [heading, line(id, "Turn")];
        expect(twins([over, mine, copy], known)).toEqual([[id, copy.id, false]]);
        // One that somebody wrote can well say the same as another of a word or two.
        const [byHand, other] = [doc("Turn", { id: "hand" }), doc("Turn")];
        expect(twins([over, byHand, other], [heading, line("hand", "Turn")])).toEqual([]);
    });

    it("is not one that is in another answer", () => {
        const second = number("2AC 2 [xxx] Turn", uuidFrom(headingKey("num", "second")));
        const known = [heading, line(id, "Turn"), { ...second, parent: "second" }];
        const lines = [over, doc("Turn", { id }), doc(second.text, { id: second.id }), doc("Turn")];
        expect(twins(lines, known)).toEqual([]);
    });

    it("can say what the line did before it was reworded", () => {
        const [mine, copy] = [doc("Turn, reworded", { id }), doc("Turn")];
        const said = () => ["Turn"];
        const known = [heading, line(id, "Turn, reworded")];
        expect(twins([over, mine, copy], known, { said })).toEqual([[id, copy.id, false]]);
    });

    it("is known anywhere by its cite, when only its tag is where ebb has it", () => {
        const tag = { kind: "tag" } as const;
        const mine = doc("Arms sales", { id, ...tag });
        const card = doc("Arms sales", { cite: "Smith 24", ...tag });
        const lines = [card, over, mine];
        const known = [heading, line(id, "Arms sales", tag)];
        expect(twins(lines, known, { citeOf: () => "Smith 24" })).toEqual([[id, card.id, false]]);
        expect(twins(lines, known, { citeOf: () => "Jones 25" })).toEqual([]);
    });

    it("says so when the card from the file has other words than its tag here", () => {
        const tag = { kind: "tag" } as const;
        const mine = doc("Arms sales, reworded", { id, ...tag });
        const card = doc("Arms sales", { cite: "Smith 24", ...tag });
        const known = [heading, line(id, mine.text, { ...tag, ref: "r1" })];
        expect(twins([over, mine, card], known)).toEqual([[id, card.id, true]]);
    });
});
