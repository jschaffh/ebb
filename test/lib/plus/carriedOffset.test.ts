import { describe, expect, it } from "vitest";

import { carriedOffset } from "@/lib/plus/carriedOffset";

/** Moves the "|" from one text to the other. */
function carried(before: string, after: string): string {
    const at = before.indexOf("|");
    const to = carriedOffset(before.replace("|", ""), after, at);
    return `${after.slice(0, to)}|${after.slice(to)}`;
}

describe("a place in a text someone else changed", () => {
    it.each([
        ["1AC - T|\n2AR - ", "1AC - T\n2AR - C", "1AC - T|\n2AR - C"],
        ["1AC - \n2AR - C|", "1AC - Taiwan\n2AR - C", "1AC - Taiwan\n2AR - C|"],
        ["1AC - Taiwan\n2AR - C|", "2AR - C", "2AR - C|"],
        // Somebody else's letter where the caret is goes after it.
        ["ab|", "abc", "ab|c"],
        // The words the caret was in are gone.
        ["one tw|o three", "one 2 three", "one 2| three"],
        ["all of it| here", "", "|"],
    ])("moves %j to fit %j", (before, after, there) => {
        expect(carried(before, after)).toBe(there);
    });
});
