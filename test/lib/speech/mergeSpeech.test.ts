import { describe, expect, it } from "vitest";

import { changesTo } from "@/lib/speech/mergeLines";
import { agreedOn, mergeSpeech } from "@/lib/speech/mergeSpeech";
import { readDoc, type DocLine } from "@/lib/speech/readDoc";
import { speechLines, type SpeechLine } from "@/lib/speech/speechLines";

import { asDoc, typed } from "../../support/speechDoc";
import { roundOf, settingsFor, shown } from "../../support/speechRound";

const page = (rows: string, title = "DA") => ({ title, group: "neg" as const, rows });
const of = (...pages: Parameters<typeof roundOf>) => {
    const round = roundOf(...pages);
    return speechLines(round, "block", settingsFor(round), []);
};

const BASE = of(
    page(`| No link   | One {id=a}
          |           | One more {id=b}
          | No impact | Signal {block} {block=k} {id=c}
          |           | Card {card} {block=k} {id=d}`),
    page("| Will pass | Two {id=e}", "Politics"),
);
const HEAD_A = 1;
const NUM_A = 2;

const at = (id: string) => BASE.findIndex((line) => line.id === id);
/** The lines of `doc` read, and merged with the flow as it was. */
const merge = (doc: DocLine[], flow: SpeechLine[] = BASE) =>
    mergeSpeech(BASE, flow, readDoc(doc, BASE, flow).lines);
/** What the merge changes on the flow, in the lines that have cells. */
const onFlow = (merged: SpeechLine[], flow = BASE) =>
    changesTo(
        flow.filter(({ role }) => !role),
        merged.filter(({ role }) => !role),
    ).map((change) => ({
        do: change.do,
        id: "line" in change ? change.line.id : change.id,
        ...("line" in change && { parent: change.line.parent, after: change.after }),
        ...("text" in change && { text: change.text }),
    }));

describe("reading the doc", () => {
    it("finds every line where it was put", () => {
        const { lines, fresh, stray } = readDoc(asDoc(BASE), BASE, BASE);
        expect(lines).toEqual(BASE);
        expect([fresh, stray]).toEqual([[], []]);
    });

    it("puts a new line in the answer of the line above it", () => {
        const doc = asDoc(BASE).toSpliced(at("a") + 1, 0, typed("n", "New"));
        expect(onFlow(merge(doc))).toEqual([{ do: "insert", id: "n", parent: "a", after: "a" }]);
    });

    it("puts one right under an answer's number first in the answer", () => {
        const doc = asDoc(BASE).toSpliced(NUM_A + 1, 0, typed("n", "New"));
        expect(onFlow(merge(doc))).toEqual([{ do: "insert", id: "n", parent: "a", after: null }]);
    });

    it("leaves alone what is under a hat that is no page", () => {
        const doc = [...asDoc(BASE), typed("h", "Notes", "hat"), typed("u", "Under it")];
        const reading = readDoc(doc, BASE, BASE);
        expect(reading.lines).toEqual(BASE);
        expect(reading.stray).toEqual(["u"]);
    });

    it("takes a line above the first hat for one of that page, and leaves it there", () => {
        const doc = [typed("t", "Before we start"), ...asDoc(BASE)];
        const merged = merge(doc);
        expect(merged.map(({ id }) => id)).toEqual(doc.map(({ id }) => id));
        expect(onFlow(merged)).toEqual([{ do: "insert", id: "t", parent: "DA", after: null }]);
    });

    it("keeps a line it knows in its answer when a hat is put over it", () => {
        const doc = asDoc(BASE).toSpliced(at("b"), 0, typed("h", "Notes", "hat"));
        expect(readDoc(doc, BASE, BASE).lines).toEqual(BASE);
    });

    it("reads a tag with no words in it as it was, for as long as it has none", () => {
        const doc = asDoc(BASE);
        doc[at("d")] = { ...doc[at("d")], text: " " };
        const { lines, blank } = readDoc(doc, BASE, BASE);
        expect(lines).toEqual(BASE);
        expect([...blank]).toEqual(["d"]);
    });
});

describe("changes to the doc", () => {
    it("move a cell when its line is under another answer", () => {
        const doc = asDoc(BASE);
        const [card] = doc.splice(at("d"), 1);
        doc.splice(at("b") + 1, 0, card);
        expect(onFlow(merge(doc))).toEqual([{ do: "move", id: "d", parent: "a", after: "b" }]);
    });

    it("put answers in another order, which changes nothing on the flow and stays", () => {
        const doc = asDoc(BASE);
        const second = doc.splice(at("c"), 3);
        doc.splice(HEAD_A, 0, ...second);
        const merged = merge(doc);
        expect(merged.map(({ id }) => id)).toEqual(doc.map(({ id }) => id));
        expect(onFlow(merged)).toEqual([]);
    });

    it("move an answer under another page, which changes nothing on the flow and stays", () => {
        const doc = asDoc(BASE);
        doc.push(...doc.splice(HEAD_A, 4));
        const merged = merge(doc);
        expect(merged.map(({ id }) => id)).toEqual(doc.map(({ id }) => id));
        expect(onFlow(merged)).toEqual([]);
    });

    it("reword a heading, which nothing on the flow hears of", () => {
        const doc = asDoc(BASE);
        doc[NUM_A] = { ...doc[NUM_A], text: "2AC #1 [start here] No link" };
        const merged = merge(doc);
        expect(merged[NUM_A].text).toBe("2AC #1 [start here] No link");
        expect(onFlow(merged)).toEqual([]);
    });

    it("delete a heading, which leaves its lines in their answer and is not undone", () => {
        for (const gone of [[HEAD_A], [HEAD_A, NUM_A], [0], [at("c") + 1]]) {
            const doc = asDoc(BASE).filter((_, i) => !gone.includes(i));
            const merged = merge(doc);
            expect(merged).toEqual(BASE.filter((_, i) => !gone.includes(i)));
            expect(onFlow(merged)).toEqual([]);
        }
    });

    it("delete a heading and still say where a new line goes", () => {
        const doc = asDoc(BASE).filter((_, i) => i !== HEAD_A && i !== NUM_A);
        doc.splice(2, 0, typed("n", "New"));
        expect(onFlow(merge(doc))).toEqual([{ do: "insert", id: "n", parent: "a", after: "a" }]);
    });
});

describe("changes to the flow", () => {
    const without = (...ids: string[]) => BASE.filter(({ id }) => !ids.includes(id));

    it("take an answer's headings out with its last cell", () => {
        const flow = of(
            page("| No impact | Signal {block} {block=k} {id=c}\n| | Card {card} {block=k} {id=d}"),
            page("| Will pass | Two {id=e}", "Politics"),
        );
        const texts = shown(merge(asDoc(BASE), flow));
        expect(texts.filter((text) => text.includes("One"))).toEqual([]);
        expect(texts.filter((text) => text.startsWith("block: AT"))).toHaveLength(1);
    });

    it("leave the headings of a line the doc has just reworded, and put it back", () => {
        const doc = asDoc(BASE);
        doc[at("e")] = { ...doc[at("e")], text: "Two, in new words" };
        const flow = BASE.filter(({ page: on }) => on !== "Politics");
        const merged = merge(doc, flow);
        expect(merged.map(({ id }) => id)).toEqual(BASE.map(({ id }) => id));
        expect(onFlow(merged, flow)).toMatchObject([{ do: "insert", id: "e" }]);
    });

    it("keep both when each side puts a line in one place", () => {
        const doc = asDoc(BASE).toSpliced(at("a") + 1, 0, typed("n", "From the doc"));
        const line = { ...BASE[at("a")], id: "m", text: "From the flow" };
        const flow = BASE.toSpliced(at("a") + 1, 0, line);
        const ids = merge(doc, flow).map(({ id }) => id);
        expect(ids).toContain("n");
        expect(ids).toContain("m");
        expect(ids).toHaveLength(BASE.length + 2);
    });

    it("lose to the doc where one deletes what the other only left", () => {
        expect(merge(asDoc(BASE), without("b")).map(({ id }) => id)).not.toContain("b");
        expect(merge(asDoc(without("b"))).map(({ id }) => id)).not.toContain("b");
    });
});

describe("what both have by now", () => {
    const at = (parent: string, text: string) => ({
        id: "line",
        parent,
        page: "page",
        kind: "analytic" as const,
        text,
    });

    it("is the words of a line that is in another answer on each side", () => {
        const agreed = agreedOn([at("one", "Old")], [at("two", "New")], [at("three", "New")]);
        expect(agreed).toEqual([at("one", "New")]);
    });

    it("is what was agreed on before where they differ", () => {
        const agreed = agreedOn([at("one", "Old")], [at("one", "New")], [at("one", "Newer")]);
        expect(agreed).toEqual([at("one", "Old")]);
    });
});
