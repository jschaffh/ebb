import { beforeEach, describe, expect, it } from "vitest";

import type { SpeechLine } from "@/lib/speech/speechLines";
import {
    agreeOn,
    blankMemory,
    noteWords,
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
        noteWords(memory, "b", "On its way to the doc");
        rememberVanished("round", memory);
        const known = recall("round", "doc")!;
        expect(known.lines).toEqual([line("a", "One")]);
        expect(known.lately.slice(-2)).toEqual([
            { id: "a", text: "Two" },
            { id: "b", text: "On its way to the doc" },
        ]);
        expect(known.said).toEqual({ a: ["One", "Two"], b: ["On its way to the doc"] });
    });

    it("is read without what cannot be", () => {
        const memory = blankMemory("doc", "block");
        remember("round", memory);
        const key = "ebb:sync:round";
        const [stored] = JSON.parse(window.localStorage.getItem(key)!) as Record<string, unknown>[];
        const odd = { ...stored, lately: [7, { id: "a" }], said: { a: ["One", 7] }, run: "x" };
        window.localStorage.setItem(key, JSON.stringify([odd]));
        const known = recall("round", "doc")!;
        expect(known).toMatchObject({ lately: [], said: { a: ["One"] } });
        expect(known.run).toBeUndefined();
    });
});
