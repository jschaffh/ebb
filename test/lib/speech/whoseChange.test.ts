import { describe, expect, it } from "vitest";

import type { SpeechLine } from "@/lib/speech/speechLines";
import { changedBetween, onlyThese } from "@/lib/speech/whoseChange";

const line = (id: string, text = id, rest: Partial<SpeechLine> = {}): SpeechLine => ({
    id,
    parent: "x",
    page: "P",
    kind: "analytic",
    text,
    ...rest,
});
const said = (lines: SpeechLine[]) => lines.map(({ id, text }) => (id === text ? id : text));

describe("only some of the changes", () => {
    const doc = [line("h", "h", { role: "head" }), line("a"), line("b"), line("c"), line("d")];

    it("leaves every other line as the doc has it", () => {
        // b was reworded, c deleted, e put in, and d moved up.
        const merged = [doc[0], line("d"), line("a"), line("b", "b!"), line("e")];
        const only = (...ids: string[]) => said(onlyThese(doc, merged, new Set(ids)));
        expect(only()).toEqual(["h", "a", "b", "c", "d"]);
        expect(only("b")).toEqual(["h", "a", "b!", "c", "d"]);
        expect(only("c")).toEqual(["h", "a", "b", "d"]);
        expect(only("e")).toEqual(["h", "a", "b", "e", "c", "d"]);
        expect(only("d")).toEqual(["h", "d", "a", "b", "c"]);
        expect(only("b", "c", "d", "e")).toEqual(said(merged));
    });

    it("takes a new heading along when all that is under it is one of them", () => {
        const head = line("H", "H", { role: "head", parent: "n" });
        const [mine, theirs] = [line("m", "m", { parent: "n" }), line("t", "t", { parent: "n" })];
        const merged = [...doc, head, theirs];
        expect(said(onlyThese(doc, merged, new Set(["t"])))).toContain("H");
        expect(said(onlyThese(doc, merged, new Set(["t"]), false))).not.toContain("H");
        // One of this side's is under it too, so it goes with that.
        const both = said(onlyThese(doc, [...merged, mine], new Set(["t"])));
        expect(both).toEqual(["h", "a", "b", "c", "d", "t"]);
    });
});

describe("what one side changed", () => {
    it("is what was put in, reworded, moved or deleted", () => {
        const before = [line("a"), line("b"), line("c"), line("d")];
        const after = [line("c"), line("a"), line("b", "b!"), line("e")];
        expect(changedBetween(before, after).toSorted()).toEqual(["b", "c", "d", "e"]);
    });
});
