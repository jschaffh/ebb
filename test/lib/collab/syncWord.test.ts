import { describe, expect, it } from "vitest";

import { parseWireMessage } from "@/lib/collab/peerLink";
import type { Decided } from "@/lib/collab/syncWord";

const DECIDED: Decided = {
    speech: "block",
    style: {
        numbers: {
            argNumbering: "typed",
            argMarker: "",
            extensionMarker: "",
            number2acAnswers: true,
            numberBlockAnswers: true,
            label1arExtensions: false,
            labelBlockExtensions: false,
        },
        headings: "argument",
        numberLine: "none",
        afterNumber: "",
        speechName: "1NR",
    },
    pages: ["p"],
    out: ["q"],
    left: [],
    gone: ["g"],
    names: { "page:p": "u1" },
};

const parse = (message: unknown) => parseWireMessage(JSON.parse(JSON.stringify(message)));

describe("the message about who syncs a doc", () => {
    it.each([
        { type: "sync", host: false, doc: null },
        { type: "sync", host: false, doc: "room", decided: DECIDED },
        { type: "sync", host: true, doc: "room", picked: { doc: "room", id: "b", name: "Sam" } },
        { type: "sync", host: true, doc: null, picked: { doc: "r", id: "b", decided: DECIDED } },
        { type: "sync", host: false, doc: "room", missing: ["one", "two"], lacks: [] },
        { type: "sync", host: false, doc: "room", tookOut: ["one"], plain: { two: "stamp" } },
        {
            type: "sync",
            host: true,
            doc: "room",
            decided: { ...DECIDED, worked: ["one"], owed: ["two"], plain: { three: "stamp" } },
        },
    ])("is read as it was sent: %o", (message) => {
        expect(parse(message)).toEqual(message);
    });

    it.each([
        ["no word on hosting", { doc: null }],
        ["a doc that is no name", { host: true, doc: 7 }],
        ["a name longer than any", { host: true, doc: "x".repeat(300) }],
        ["a pick of nobody", { host: true, doc: null, picked: { doc: "room" } }],
        [
            "a list with no end",
            { host: true, doc: "r", decided: { ...DECIDED, left: Array(3000).fill("x") } },
        ],
        ["pages that are no list", { host: true, doc: "r", decided: { ...DECIDED, pages: "p" } }],
        [
            "a way of numbering there is none of",
            {
                host: true,
                doc: "r",
                decided: {
                    ...DECIDED,
                    style: {
                        ...DECIDED.style,
                        numbers: { ...DECIDED.style.numbers, argNumbering: "x" },
                    },
                },
            },
        ],
        ["missing lines that are no list", { host: true, doc: "r", missing: "one" }],
        ["stamps that are no words", { host: true, doc: "r", plain: { one: 7 } }],
        ["stamps in a list", { host: true, doc: "r", decided: { ...DECIDED, plain: ["one"] } }],
        ["lines it lacks that are no names", { host: true, doc: "r", lacks: [7] }],
        ["no style", { host: true, doc: "r", decided: { ...DECIDED, style: undefined } }],
    ])("is dropped whole for %s", (_, word) => {
        expect(parse({ type: "sync", ...word })).toBeNull();
    });

    /** What is read of the style in a message, or null where the message cannot be. */
    const style = (changes: Record<string, unknown>) => {
        const decided = { ...DECIDED, style: { ...DECIDED.style, ...changes } };
        const word = parse({ type: "sync", host: true, doc: "r", decided });
        return word?.type === "sync" ? word.decided?.style : null;
    };

    it("has a heading of the debater's own beside the kinds an older build knows", () => {
        const headingText = "On %Argument%";
        expect(style({ headings: "number", headingText })).toMatchObject({
            headings: "number",
            headingText,
        });
    });

    it("is read without a newer part of the style that cannot be", () => {
        expect(style({ headingText: "x".repeat(300) })).not.toHaveProperty("headingText");
        expect(style({ headingText: 7 })).not.toHaveProperty("headingText");
        expect(style({ numberLine: "upside down" })?.numberLine).toBe("argument");
    });

    it("has the argument after the number from a build that says nothing of it", () => {
        expect(style({ numberLine: undefined })?.numberLine).toBe("argument");
    });

    it("carries nothing it was not meant to", () => {
        const message = { type: "sync", host: true, doc: "r", title: "My doc", extra: { a: 1 } };
        expect(parse(message)).toEqual({ type: "sync", host: true, doc: "r" });
    });
});
