import { describe, expect, it } from "vitest";

import { fileCells } from "@/lib/files/fileCells";

import { outlineOf } from "../../support/outline";

const LINES = outlineOf(`
    hat: Links
    block: Link---Signaling
    tag: Arms sales signal resolve | Smith 24
    analytic: Extend this
    block: AT: Link Turn
    tag: No turn
    hat: Impacts
`);

const FILE = "Deterrence DA";

describe("a line on its way to the flow", () => {
    it("brings its cards when it is a block, with the cite under each tag", () => {
        expect(fileCells(LINES, 1, FILE).map(({ text }) => text)).toEqual([
            "Link---Signaling",
            "Arms sales signal resolve\nSmith 24",
            "Extend this",
        ]);
    });

    it("saves the ref, the kind and one block name on every cell of it", () => {
        const cells = fileCells(LINES, 1, FILE).map(({ meta }) => meta);
        const { block } = cells[0];
        expect(block).toMatch(/^[0-9a-f-]{36}$/);
        const source = (ref: string) => ({
            app: "cardmirror",
            token: "",
            key: "",
            ref,
            title: FILE,
        });
        expect(cells).toEqual([
            { bold: true, kind: "block", block, source: source(LINES[1].ref) },
            { card: true, block, source: source(LINES[2].ref) },
            { kind: "analytic", block, source: source(LINES[3].ref) },
        ]);
    });

    it("is a block of its own each time", () => {
        const name = () => fileCells(LINES, 1, FILE)[0].meta.block;
        expect(name()).not.toBe(name());
    });

    it("is one cell for a card, in no block", () => {
        const [card, ...rest] = fileCells(LINES, 2, FILE);
        expect(rest).toEqual([]);
        expect(card.meta).toMatchObject({ card: true, source: { ref: LINES[2].ref } });
        expect(card.meta.block).toBeUndefined();
    });

    it("names a block even when nothing is under it", () => {
        const [only] = fileCells(outlineOf("block: AT: Perm"), 0, FILE);
        expect(only.meta).toMatchObject({ kind: "block", block: expect.any(String) });
    });

    it("brings everything under a hat, each block with a name of its own", () => {
        const cells = fileCells(LINES, 0, FILE);
        expect(cells.map(({ text }) => text.split("\n")[0])).toEqual([
            "Links",
            "Link---Signaling",
            "Arms sales signal resolve",
            "Extend this",
            "AT: Link Turn",
            "No turn",
        ]);
        const blocks = cells.map(({ meta }) => meta.block);
        expect(blocks[0]).toBeUndefined();
        expect(new Set(blocks.slice(1, 4)).size).toBe(1);
        expect(new Set(blocks.slice(4)).size).toBe(1);
        expect(blocks[1]).not.toBe(blocks[4]);
        expect(cells[0].meta).toMatchObject({ kind: "hat", bold: true });
    });

    it("keeps a tag on the first line, whatever breaks the heading has in it", () => {
        const lines = outlineOf("tag: x | y");
        lines[0].text = "  Cuts signal\n\nweakness ";
        lines[0].cite = "Smith\n24";
        expect(fileCells(lines, 0, FILE)[0].text).toBe("Cuts signal weakness\nSmith 24");
    });

    it("leaves out a heading with no words, and still keeps its block together", () => {
        const lines = outlineOf("block: x\ntag: one\nanalytic: y\ntag: two\nblock: z\ntag: three");
        lines[0].text = " ";
        lines[2].text = "";
        const cells = fileCells(lines, 0, FILE);
        expect(cells.map(({ text }) => text)).toEqual(["one", "two"]);
        expect(cells[0].meta.block).toBeDefined();
        expect(cells[0].meta.block).toBe(cells[1].meta.block);
        expect(fileCells(lines, 2, FILE)).toEqual([]);
    });

    it("keeps a card that has a cite and no tag", () => {
        const lines = outlineOf("tag: x | Smith 24");
        lines[0].text = "";
        expect(fileCells(lines, 0, FILE)[0].text).toBe("\nSmith 24");
    });
});
