import { beforeEach, describe, expect, it } from "vitest";

import {
    changeMemory,
    findMark,
    panelWidth,
    readMemory,
    rememberLine,
} from "@/lib/files/panelMemory";

beforeEach(() => localStorage.clear());

describe("where the panel was left", () => {
    it("is nowhere, at the usual width, before it has been opened", () => {
        expect(readMemory()).toEqual({ file: null, lines: {}, width: 360 });
    });

    it("is read back as it was stored", () => {
        changeMemory((memory) => {
            memory.file = { file: "f", name: "Heg" };
            memory.width = 420;
        });
        rememberLine("f", { ref: "r", at: 12 });
        expect(readMemory()).toEqual({
            file: { file: "f", name: "Heg" },
            lines: { f: { ref: "r", at: 12 } },
            width: 420,
        });
    });

    it("survives anything that was put there by hand", () => {
        for (const text of [
            "{",
            "null",
            "7",
            '{"file":3,"lines":{"f":null,"g":{"ref":1}},"width":"x"}',
        ]) {
            localStorage.setItem("ebb:files", text);
            expect(readMemory()).toEqual({ file: null, lines: {}, width: 360 });
        }
    });

    it("forgets the file opened longest ago once there are many", () => {
        for (let i = 0; i < 60; i++) rememberLine(`f${i}`, { ref: "r", at: i });
        rememberLine("f0", { ref: "r", at: 1 });
        rememberLine("new", { ref: "r", at: 1 });
        const { lines } = readMemory();
        expect(Object.keys(lines)).toHaveLength(60);
        expect(lines.f0).toBeDefined();
        expect(lines.f1).toBeUndefined();
    });

    it("keeps the width between 280 and 560", () => {
        expect([100, 280, 415.4, 900].map(panelWidth)).toEqual([280, 280, 415, 560]);
        expect(panelWidth(NaN)).toBe(360);
    });
});

describe("the remembered line", () => {
    const lines = ["a", "same", "b", "same", "c"].map((ref) => ({ ref }));

    it("is found by its ref wherever it went", () => {
        expect(findMark(lines, { ref: "c", at: 0 })).toBe(4);
    });

    it("is the nearest of two that share a ref", () => {
        expect(findMark(lines, { ref: "same", at: 3 })).toBe(3);
        expect(findMark(lines, { ref: "same", at: 0 })).toBe(1);
    });

    it("is the same place in the file when the line is gone", () => {
        expect(findMark(lines, { ref: "gone", at: 2 })).toBe(2);
        expect(findMark(lines, { ref: "gone", at: 40 })).toBe(4);
        expect(findMark([], { ref: "gone", at: 3 })).toBe(0);
    });
});
