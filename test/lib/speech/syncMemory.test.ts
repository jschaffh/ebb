import { beforeEach, describe, expect, it } from "vitest";

import type { SpeechLine } from "@/lib/speech/speechLines";
import {
    agreeOn,
    blankMemory,
    noteLabel,
    noteSent,
    recall,
    remember,
    rememberVanished,
} from "@/lib/speech/syncMemory";

const line = (id: string, text: string): SpeechLine => ({
    id,
    parent: "page",
    page: "page",
    kind: "analytic",
    text,
});

beforeEach(() => window.localStorage.clear());

describe("what a line is known to have said", () => {
    it("has the newest last, and nothing twice", () => {
        const memory = blankMemory("doc", "block");
        for (const text of ["One", "Two", "One", "One", "Three"])
            agreeOn(memory, [line("a", text)]);
        expect(memory.said).toEqual({ a: ["Two", "One", "Three"] });
        expect(memory.lines).toEqual([line("a", "Three")]);
    });

    it("is there after a crash, though the lines are as they were written down before", () => {
        const memory = blankMemory("doc", "block");
        agreeOn(memory, [line("a", "One")]);
        remember("round", { ...memory, lately: [] });
        agreeOn(memory, [line("a", "Two")]);
        noteSent(memory, "a", "On its way to the doc");
        rememberVanished("round", memory);
        const known = recall("round", "doc")!;
        expect(known.lines).toEqual([line("a", "One")]);
        expect(known.lately.at(-1)).toEqual({ id: "a", text: "Two" });
        expect(known.said).toEqual({ a: ["One", "Two"] });
        expect(known.sent).toEqual({ a: ["On its way to the doc"] });
        // Once the two have it alike there is nothing on its way.
        agreeOn(known, [line("a", "On its way to the doc")]);
        expect(known.sent).toEqual({});
    });

    it("is read without what cannot be", () => {
        const memory = blankMemory("doc", "block");
        remember("round", memory);
        const key = "ebb:sync:round";
        const [stored] = JSON.parse(window.localStorage.getItem(key)!) as Record<string, unknown>[];
        const odd = {
            ...stored,
            lately: [7, { id: "a" }],
            said: { a: ["One", 7] },
            sent: 7,
            run: "x",
        };
        window.localStorage.setItem(key, JSON.stringify([odd]));
        const known = recall("round", "doc")!;
        expect(known).toMatchObject({ lately: [], said: { a: ["One"] }, sent: {} });
        expect(known.run).toBeUndefined();
    });
});

describe("what is in front of a line's words", () => {
    it("is written down at once with what ebb wrote there, the last one last", () => {
        const memory = blankMemory("doc", "block");
        remember("round", memory);
        const [one, two] = ["2AC #1", "2AC #2"].map((label) => ({ label, made: label }));
        for (const label of [one, two, one]) noteLabel(memory, "a", label);
        rememberVanished("round", memory);
        expect(recall("round", "doc")!.labels).toEqual({ a: [two, one] });
    });

    it("is apart from them, however the line was written down", () => {
        const memory = blankMemory("doc", "block");
        const [label, made] = ["Extend their 1:", "Extend 1NC #1:"];
        const own = { ...line("a", "No solvency"), label, made };
        const old = { ...own, text: `${label} No solvency` };
        const vanished = { a: { line: old, at: 1 } };
        remember("round", { ...memory, lines: [old], retired: { a: old }, vanished });
        const key = "ebb:sync:round";
        // Written down now, it is read as it is.
        expect(recall("round", "doc")!.lines).toEqual([old]);
        const [{ way: _way, ...stored }] = JSON.parse(window.localStorage.getItem(key)!);
        window.localStorage.setItem(key, JSON.stringify([stored]));
        const known = recall("round", "doc")!;
        expect(known.lines).toEqual([own]);
        expect(known.retired).toEqual({ a: own });
        expect(known.vanished.a.line).toEqual(own);
    });
});
