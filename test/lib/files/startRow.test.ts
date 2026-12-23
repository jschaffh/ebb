import { describe, expect, it } from "vitest";

import type { FileEntry } from "@/lib/bridge/live";
import { listFiles, matchingFile, startLine } from "@/lib/files/startRow";

import { outlineOf } from "../../support/outline";

const file = (name: string, more: Partial<FileEntry> = {}): FileEntry => ({
    file: `cmfile1.${name}`,
    name,
    folder: "",
    modified: 0,
    pinned: false,
    ...more,
});

describe("the line to start on", () => {
    const lines = outlineOf(`
        hat: Links
        block: AT: No Link
        tag: No link, the plan is defensive | Smith 24
        block: AT: Link Turn
        tag: The plan is seen as weakness
    `);

    it("shares the most words with the argument", () => {
        expect(startLine(lines, "No link - plan is defensive")).toBe(2);
        expect(startLine(lines, "Link turn: alliances")).toBe(3);
    });

    it("is the first of several that share as many", () => {
        expect(startLine(outlineOf("block: Econ Impact\nblock: Impact Econ"), "econ impact")).toBe(
            0,
        );
    });

    it("is the top when no line shares two words", () => {
        expect(startLine(lines, "Perm do both")).toBe(0);
        expect(startLine(lines, "link")).toBe(0);
        expect(startLine(lines, "")).toBe(0);
        expect(startLine([], "link turn")).toBe(0);
    });

    it("counts neither a word every tag has nor the argument's number", () => {
        expect(startLine(lines, "The case is the")).toBe(0);
        expect(startLine(outlineOf("hat: X\nblock: 2 of 3"), "3. 2 cards")).toBe(0);
    });

    it("reads a curly apostrophe as a straight one", () => {
        expect(
            startLine(outlineOf("hat: X\nblock: China won\u2019t escalate"), "won't escalate"),
        ).toBe(1);
    });
});

describe("the file that goes with a page", () => {
    it("is the one whose name shares the most words with the page's", () => {
        const files = [file("Case Neg"), file("Deterrence Core"), file("Deterrence DA")];
        expect(matchingFile(files, "Deterrence DA")?.name).toBe("Deterrence DA");
    });

    it("is the closer name when two share as many", () => {
        const files = [file("Deterrence DA Updates Round 4"), file("Deterrence DA")];
        expect(matchingFile(files, "deterrence da")?.name).toBe("Deterrence DA");
    });

    it("is none for a page that has only a number, or a name no file shares", () => {
        expect(matchingFile([file("1 Heg")], "1.")).toBeNull();
        expect(matchingFile([file("Heg")], "Politics")).toBeNull();
    });

    it("finds a one-letter page", () => {
        expect(matchingFile([file("Heg"), file("T - Subsets")], "T")?.name).toBe("T - Subsets");
    });
});

describe("the file list", () => {
    const recent = [
        file("Pinned", { pinned: true }),
        file("Newest"),
        file("Deterrence DA"),
        file("Oldest"),
    ];

    it("is the pinned files, the page's file, then the recent ones", () => {
        const { files, start } = listFiles(recent, [], "Deterrence");
        expect(files.map(({ name }) => name)).toEqual([
            "Pinned",
            "Deterrence DA",
            "Newest",
            "Oldest",
        ]);
        expect(start).toBe(1);
    });

    it("has the page's file even when it is not a recent one, and once", () => {
        const found = [file("Politics DA"), file("Newest")];
        const { files, start } = listFiles(recent, found, "Politics");
        expect(files.map(({ name }) => name)).toEqual([
            "Pinned",
            "Politics DA",
            "Newest",
            "Deterrence DA",
            "Oldest",
        ]);
        expect(start).toBe(1);
    });

    it("leaves a pinned match among the pins, and starts there", () => {
        const pins = [file("A", { pinned: true }), file("Heg", { pinned: true }), file("B")];
        const { files, start } = listFiles(pins, [], "Heg");
        expect(files.map(({ name }) => name)).toEqual(["A", "Heg", "B"]);
        expect(start).toBe(1);
    });

    it("starts on the file just left when the page has none, and else at the top", () => {
        expect(listFiles(recent, [], "1.", "cmfile1.Oldest").start).toBe(3);
        expect(listFiles(recent, [], "Deterrence", "cmfile1.Oldest").start).toBe(1);
        expect(listFiles(recent, [], "1.").start).toBe(0);
        expect(listFiles([], [], "Heg")).toEqual({ files: [], start: 0 });
    });
});
