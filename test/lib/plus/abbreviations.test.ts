import { describe, expect, it } from "vitest";

import {
    type Abbreviations,
    DEFAULT_ABBREVIATIONS,
    expansionAt,
    MAX_TRIGGER,
} from "@/lib/plus/abbreviations";

/** The text a space at the `|` leaves behind, before the space itself. */
function expand(marked: string, table: Abbreviations = DEFAULT_ABBREVIATIONS): string {
    const caret = marked.indexOf("|");
    const text = marked.slice(0, caret) + marked.slice(caret + 1);
    const found = expansionAt(text, caret, table);
    if (!found) return marked;
    const upTo = text.slice(0, found.from) + found.words;
    return `${upTo}|${text.slice(found.to)}`;
}

describe("the word before the caret", () => {
    it.each(Object.entries(DEFAULT_ABBREVIATIONS))("turns %s into its words", (trigger, words) => {
        expect(expand(`${trigger}|`)).toBe(`${words}|`);
    });

    it("is a whole word or nothing", () => {
        for (const text of ["data|", "impact/t/|", "xdta|", "dtas|", "1.t/|", "-t/|", "don't/|"]) {
            expect(expand(text)).toBe(text);
        }
    });

    it("starts after any white space", () => {
        expect(expand("they say dta|")).toBe("they say drop the argument|");
        expect(expand("first\nt/|")).toBe("first\nTurn:|");
        expect(expand("tab\tt/|")).toBe("tab\tTurn:|");
        expect(expand("nbsp\u00a0t/|")).toBe("nbsp\u00a0Turn:|");
    });

    it("starts after an opening bracket or quote", () => {
        expect(expand("(dta|")).toBe("(drop the argument|");
        expect(expand("[{t/|")).toBe("[{Turn:|");
        expect(expand('say "dta|')).toBe('say "drop the argument|');
        expect(expand("\u201cdta|")).toBe("\u201cdrop the argument|");
        expect(expand("('dta|")).toBe("('drop the argument|");
    });

    it("does not start after a quote that closes one or is an apostrophe", () => {
        expect(expand('"x"dta|')).toBe('"x"dta|');
        expect(expand("they'dta|")).toBe("they'dta|");
    });

    it("leaves what follows the caret where it is", () => {
        expect(expand("a t/|because b")).toBe("a Turn:|because b");
        expect(expand("a t|/ b")).toBe("a t|/ b");
    });

    it("is nothing at the start of the text or after a space", () => {
        expect(expand("|t/")).toBe("|t/");
        expect(expand("t/ |")).toBe("t/ |");
        expect(expand("|")).toBe("|");
    });
});

describe("which entry a word stands for", () => {
    it("ignores case, and carries a capital at the front over", () => {
        expect(expand("dTA|")).toBe("drop the argument|");
        expect(expand("Dta|")).toBe("Drop the argument|");
        expect(expand("DTA|")).toBe("Drop the argument|");
        expect(expand("T/|")).toBe("Turn:|");
    });

    it("carries the capital over from a trigger that has one of its own", () => {
        expect(expand("NFU|", { NFU: "no first use" })).toBe("No first use|");
        expect(expand("nfu|", { NFU: "no first use" })).toBe("no first use|");
    });

    it("takes the entry spelled in the same case over one that only matches", () => {
        const table = { us: "we", US: "United States" };
        expect(expand("us|", table)).toBe("we|");
        expect(expand("US|", table)).toBe("United States|");
        expect(expand("Us|", table)).toBe("We|");
    });

    it("capitalizes a letter that is more than one code unit, and nothing that has no case", () => {
        expect(expand("X|", { x: "\u{10428}bc" })).toBe("\u{10400}bc|");
        expect(expand("X|", { x: "2nd line" })).toBe("2nd line|");
    });

    it("takes the longest entry when a bracket is part of one", () => {
        const table = { "t/": "Turn:", "(t/": "(their turn:" };
        expect(expand("(t/|", table)).toBe("(their turn:|");
        expect(expand("[t/|", table)).toBe("[Turn:|");
    });

    it("leaves a word that is already what it stands for", () => {
        const table = { usfg: "USFG", "(t/": "(t/", "t/": "Turn:" };
        expect(expand("USFG|", table)).toBe("USFG|");
        expect(expand("usfg|", table)).toBe("USFG|");
        expect(expand("(t/|", table)).toBe("(t/|");
    });

    it("leaves room for the one space that asked for it", () => {
        expect(expand("x|", { x: "Turn: " })).toBe("Turn:|");
        expect(expand("x|", { x: "  " })).toBe("x|");
    });

    it("never answers with something every object has", () => {
        for (const word of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
            expect(expand(`${word}|`)).toBe(`${word}|`);
            expect(expand(`${word}|`, {})).toBe(`${word}|`);
        }
        expect(expand("constructor|", { constructor: "the builder" } as never)).toBe(
            "the builder|",
        );
    });

    it("looks no further back than the longest trigger there can be", () => {
        const longest = "a".repeat(MAX_TRIGGER);
        expect(expand(`${longest}|`, { [longest]: "ok" })).toBe("ok|");
        expect(expand(`a${longest}|`, { [longest]: "ok", [`a${longest}`]: "no" })).toBe(
            `a${longest}|`,
        );
    });
});
