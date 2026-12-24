import { describe, expect, it } from "vitest";

import { cellId, headingKey, uuidFrom } from "@/lib/speech/lineIds";
import { NumberWords } from "@/lib/speech/numberWords";
import type { DocLine } from "@/lib/speech/readDoc";
import { headingCopies, pastedAs, putInTwice } from "@/lib/speech/sameLine";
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
        expect(pastedAs([pasted], [{ ...was, or: ["No link at all"] }]).get("one")).toBe(pasted.id);
    });

    it("is one line for each that went", () => {
        expect(pastedAs([doc("No link"), doc("No link")], gone).size).toBe(1);
    });

    it("is not known by a word or two where it may never have been cut", () => {
        const [was] = gone;
        expect(pastedAs([doc("No link")], [{ ...was, unsure: true }]).size).toBe(0);
        const long = { ...was, line: line("one", "Severance is illegitimate"), unsure: true };
        expect(pastedAs([doc("Severance is illegitimate")], [long]).size).toBe(1);
    });

    it("has to be a card or a heading of ebb's to come in for one that ebb put back", () => {
        const [was, card] = gone;
        const here = new Set(["one", "two"]);
        const same = { ...was, stamp: "No link" };
        // Whoever wrote that can well have written it twice.
        expect(pastedAs([doc("No link")], [same], here).size).toBe(0);
        const heading = { ...same, line: { ...was.line, role: "num" as const } };
        expect(pastedAs([doc("No link")], [heading], here).size).toBe(1);
        const pasted = doc("Arms sales", { kind: "tag", cite: "Smith 24", stamp: "highlighted" });
        expect(pastedAs([pasted], [card], here).size).toBe(1);
        expect(pastedAs([pasted], [{ ...card, unsure: true }], here).size).toBe(0);
    });
});

const READER = new NumberWords({ format: "", speech: "2AC", after: "[xxx]", heading: null });

describe("a copy of a heading of ebb's", () => {
    const known = [
        number("2AC #1 [xxx] No link"),
        line("head", "AT: 2AC #1---2NC", { role: "head", kind: "block" }),
        line("cell", "Signal, not intent"),
    ];
    const isCopy = (text: string, kind: DocLine["kind"] = "analytic") =>
        headingCopies([doc(text, { kind })], known, {}, READER).length === 1;

    it("says what one does, whatever number it has", () => {
        expect(isCopy("2AC #1 [xxx] No link")).toBe(true);
        expect(isCopy("2AC #3 [xxx] No link")).toBe(true);
        expect(isCopy("AT: 2AC #1---2NC", "block")).toBe(true);
        expect(isCopy("AT: 2AC #12---2NC", "block")).toBe(true);
    });

    it("can say what one did before its number changed", () => {
        const copy = doc("2AC #4 [xxx] Condo", { kind: "analytic" });
        const [first] = known;
        expect(headingCopies([copy], known, {}, READER)).toEqual([]);
        const said = { [first.id]: ["2AC #4 [xxx] Condo", "2AC #1 [xxx] No link"] };
        expect(headingCopies([copy], known, said, READER)).toEqual([copy]);
    });

    it("is nothing a debater wrote", () => {
        expect(isCopy("2AC #1 no link is wrong")).toBe(false);
        expect(isCopy("2AC #1 dropped No link")).toBe(false);
        expect(isCopy("2AC #3 is wrong about this")).toBe(false);
        expect(isCopy("2AC #3 [xxx] No offense means you vote neg")).toBe(false);
        expect(isCopy("1AR 3 [xxx] Turn")).toBe(false);
        expect(isCopy("Signal, not intent")).toBe(false);
        expect(isCopy("AT: Link---2NC", "block")).toBe(false);
    });
});

describe("one line put in by two computers", () => {
    const twins = (lines: DocLine[], mine: string[]) =>
        putInTwice(
            lines,
            (id) => mine.includes(id),
            ({ id }) => id.startsWith("new-"),
        ).map(({ mine: one, other }) => [one.id, other.id]);
    const own = (text: string, id: string, rest: Partial<DocLine> = {}) =>
        doc(text, { id, ...rest });

    it("stands right under the other", () => {
        const copy = doc("Severance is illegitimate");
        const lines = [doc("Signal", { id: "known" }), own(copy.text, "a"), copy];
        expect(twins(lines, ["a"])).toEqual([["a", copy.id]]);
        expect(twins([copy, own(copy.text, "a")], ["a"])).toEqual([["a", copy.id]]);
    });

    it("is one of a whole run that is there twice, whatever each says", () => {
        const texts = ["AT: 2AC #2---2NC", "2AC #2 [xxx] Turn", "Conceded", "Turn"];
        const copies = texts.map((text) => doc(text));
        const lines = [...texts.map((text, i) => own(text, `a${i}`)), ...copies];
        expect(twins(lines, ["a0", "a1", "a2", "a3"])).toEqual(
            copies.map(({ id }, i) => [`a${i}`, id]),
        );
    });

    it("is not a word or two that somebody wrote again", () => {
        expect(twins([own("Conceded", "a"), doc("Conceded")], ["a"])).toEqual([]);
    });

    it("is not one that is anywhere else, or that this computer did not put in", () => {
        const text = "Severance is illegitimate";
        const between = doc("Signal", { id: "known" });
        expect(twins([own(text, "a"), between, doc(text)], ["a"])).toEqual([]);
        expect(twins([own(text, "a"), doc(text)], [])).toEqual([]);
    });

    it("can be the card where the other has its tag, but not another with more under it", () => {
        const tag = { kind: "tag" } as const;
        const card = doc("Extinction", { ...tag, cite: "Smith 24", stamp: "whole" });
        expect(twins([own("Extinction", "a", tag), card], ["a"])).toEqual([["a", card.id]]);
        const worked = doc("Severance is illegitimate", { stamp: "highlighted" });
        expect(twins([own(worked.text, "a"), worked], ["a"])).toEqual([]);
    });
});
