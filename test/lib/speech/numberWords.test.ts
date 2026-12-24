import { describe, expect, it } from "vitest";

import { headingFrom, numberMark, numberTitle, NumberWords } from "@/lib/speech/numberWords";

const reader = (format = "", rest: { after?: string; heading?: string | null } = {}) =>
    new NumberWords({ format, speech: "2AC", after: "[xxx]", heading: null, ...rest });

describe("an answer's number", () => {
    it.each([
        ["", "2AC #1", "2AC #1"],
        ["%Speech% #%Number%:", "2AC #1:", "2AC #1"],
        ["%Number%. ", "1.", "1"],
        ["(%Number%)", "(1)", "(1)"],
        ["%Number%)", "1)", "1"],
        ["%Number%", "1", "1"],
        ["#", "#1", "#1"],
    ])("in the format '%s' is '%s', and '%s' in a heading", (format, mark, title) => {
        expect(numberMark(format, "2AC", "1")).toBe(mark);
        expect(numberTitle(format, "2AC", "1")).toBe(title);
    });
});

describe("a heading of the debater's own", () => {
    const words = { speech: "2AC", number: "1", argument: "No link", block: "2NC" };

    it.each([
        ["", "AT: 2AC #1---2NC"],
        ["AT: %argument%", "AT: No link"],
        ["%Block% to %Speech% %Number%-%Argument%", "2NC to 2AC 1-No link"],
        ["Just words", "Just words"],
        ["100% of %Number%", "100% of 1"],
    ])("from '%s' is '%s'", (template, said) => {
        expect(headingFrom(template, words)).toBe(said);
    });

    it("leaves out what there is nothing for, with what sets it off", () => {
        expect(headingFrom("", { ...words, block: "" })).toBe("AT: 2AC #1");
        expect(headingFrom("%Block%---%Argument%", { ...words, block: "" })).toBe("No link");
        expect(headingFrom("%Block%", { ...words, block: "" })).toBe("");
    });
});

describe("reading a number back", () => {
    it.each([
        ["", "2AC #1", "2AC #1"],
        ["", "2AC #2-3 [xxx]", "2AC #2-3 [xxx]"],
        ["", "2AC #1 [start here]", "2AC #1 [xxx]"],
        ["%Number%.", "4.", "4."],
        ["(%Number%)", "(4) slow down", "(4) [xxx]"],
        // From before the format was changed, or another computer's.
        ["%Number%.", "2AC #1: [xxx]", "2AC #1: [xxx]"],
        ["%Number%.", "2AC 1 [xxx]", "2AC 1 [xxx]"],
    ])(
        "in the format '%s' takes '%s' for one, and '%s' for what ebb wrote",
        (format, said, made) => {
            expect(reader(format).plain(said)).toBe(made);
        },
    );

    it.each([
        ["", "50 states fail"],
        ["", "1NC #1 No link"],
        ["", "2AC #1st answer"],
        ["", "2AC wins"],
        ["%Number%.", "1.5 degrees"],
        ["(%Number%)", "1. Extend"],
        ["$%Number%^", "1 state"],
    ])("in the format '%s' takes '%s' for no number", (format, said) => {
        expect(reader(format).plain(said)).toBeNull();
    });

    it("is sure of one only where nobody would have typed it", () => {
        expect(reader("%Number%").isSure("50")).toBe(false);
        expect(reader("%Number%").isSure("50 [xxx]")).toBe(true);
        expect(reader().isSure("2AC #1")).toBe(true);
        expect(reader().isMarked("2AC #1")).toBe(false);
        expect(reader().isSure("2AC #1 is wrong")).toBe(false);
    });

    it("finds the number in a heading, however that is written", () => {
        expect(reader().numberIn("AT: 2AC #2-3---2NC", true)).toBe("2-3");
        expect(reader("%Number%.").numberIn("AT: 4---2NC", true)).toBe("4");
        // One that names no speech can be anybody's.
        expect(reader("%Number%.").numberIn("4. Extend", false)).toBeNull();
        const own = reader("", { heading: "%Block% on %Argument% (%Number%)" });
        expect(own.numberIn("2NC on No link (12)", true)).toBe("12");
        expect(reader("", { heading: "On %Argument%" }).numberIn("On No link", true)).toBeNull();
        expect(reader("", { heading: "" }).numberIn("AT: 2AC #3", true)).toBe("3");
    });

    it("puts any number alike", () => {
        expect(reader().unnumbered("AT: 2AC #12---2NC")).toBe("AT: 2AC ##---2NC");
        expect(reader().unnumbered("2AC #3 [xxx] No link")).toBe("2AC ## [xxx] No link");
        expect(reader().isOnlyNumber("2AC #3")).toBe(true);
        expect(reader().isOnlyNumber("2AC #3 is")).toBe(false);
    });

    it("reads nothing where a speech answers none by number", () => {
        const none = new NumberWords({ format: "", speech: null, after: "", heading: null });
        expect(none.plain("2AC #1")).toBeNull();
        expect(none.numberIn("AT: 2AC #1", true)).toBeNull();
    });
});
