import { describe, expect, it } from "vitest";

import { numberRule, type NumberSettings } from "@/lib/grid/numberRules";
import type { FlowSheet } from "@/lib/model/flow";

type Page = Pick<FlowSheet, "group" | "kind" | "startSpeechId">;

const CASE: Page = { group: "aff", kind: "flow" };
const OFFCASE: Page = { group: "neg", kind: "flow" };

const DEFAULTS: NumberSettings = {
    argNumbering: "automatic",
    argMarker: "",
    number2acAnswers: true,
    numberBlockAnswers: true,
    label1arExtensions: false,
    labelBlockExtensions: false,
    extensionMarker: "",
};
const LABELS_ON = { ...DEFAULTS, label1arExtensions: true, labelBlockExtensions: true };

describe("numberRule", () => {
    // One line per cell of the table: speech, page, by default, with extension labels on.
    it.each([
        ["2ac", CASE, "answers", "answers"],
        ["2ac", OFFCASE, null, null],
        ["block", CASE, null, "extensions"],
        ["block", OFFCASE, "answers", "answers"],
        ["1ar", CASE, null, null],
        ["1ar", OFFCASE, null, "extensions"],
        ["2nr", CASE, null, null],
        ["2nr", OFFCASE, null, null],
        ["2ar", CASE, null, null],
        ["2ar", OFFCASE, null, null],
        ["1ac", CASE, null, null],
        ["1nc", CASE, null, null],
        ["1nc", OFFCASE, null, null],
    ])("%s on %o is %s, or %s with labels on", (speech, page, byDefault, labelled) => {
        expect(numberRule("policy", page, speech, DEFAULTS)).toBe(byDefault);
        expect(numberRule("policy", page, speech, LABELS_ON)).toBe(labelled);
    });

    it("turns each one off by its own switch", () => {
        const off = { ...LABELS_ON };
        off.number2acAnswers = false;
        expect(numberRule("policy", CASE, "2ac", off)).toBeNull();
        expect(numberRule("policy", OFFCASE, "block", off)).toBe("answers");
        off.numberBlockAnswers = false;
        expect(numberRule("policy", OFFCASE, "block", off)).toBeNull();
        expect(numberRule("policy", CASE, "block", off)).toBe("extensions");
    });

    it("numbers nothing in Typed mode", () => {
        const typed = { ...LABELS_ON, argNumbering: "typed" as const };
        for (const page of [CASE, OFFCASE])
            for (const speech of ["2ac", "block", "1ar"])
                expect(numberRule("policy", page, speech, typed)).toBeNull();
    });

    it("numbers nothing in another event", () => {
        for (const [event, speeches] of [
            ["ld", ["1ar", "2nr"]],
            ["pf", ["ar", "nr"]],
            ["parli", ["mgc", "block", "pmr"]],
        ] as const)
            for (const page of [CASE, OFFCASE])
                for (const speech of speeches)
                    expect(numberRule(event, page, speech, LABELS_ON)).toBeNull();
    });

    it("goes by the speech a page starts with, whatever side it is on", () => {
        expect(numberRule("policy", { ...OFFCASE, startSpeechId: "1ac" }, "2ac", DEFAULTS)).toBe(
            "answers",
        );
        // A page that starts later answers no numbered list.
        const late = { ...CASE, startSpeechId: "2ac" };
        expect(numberRule("policy", late, "block", LABELS_ON)).toBeNull();
        expect(numberRule("policy", late, "1ar", LABELS_ON)).toBeNull();
    });

    it("leaves the cross-ex sheet alone", () => {
        expect(numberRule("policy", { ...CASE, kind: "cx" }, "2ac", LABELS_ON)).toBeNull();
    });
});
