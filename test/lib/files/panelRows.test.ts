import { describe, expect, it } from "vitest";

import {
    closeLine,
    firstMatch,
    keepInView,
    openLine,
    panelKey,
    panelRows,
    readOutline,
    revealLine,
    stepRow,
    type KeyPress,
    type Shown,
} from "@/lib/files/panelRows";

import { longOutline, outlineOf } from "../../support/outline";

const FILE = readOutline(
    outlineOf(`
        pocket: Deterrence DA
        hat: Links
        block: Link---Signaling
        tag: Arms sales signal resolve | Smith 24
        tag: Cuts read as weakness | Jones 23
        block: AT: Link Turn
        analytic: No link turn, plan is a cut
        hat: Impacts
        tag: War goes nuclear | Lee 22
    `),
);

const all: Shown = { depth: 4, opened: new Map(), filter: "" };
const texts = (shown: Shown, outline = FILE) =>
    panelRows(outline, shown).map(({ index }) => outline.lines[index].text);

describe("what the outline shows", () => {
    it("is every line, with what is under a line indented below it", () => {
        const rows = panelRows(FILE, all);
        expect(rows.map(({ index }) => index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
        expect(rows.map(({ indent }) => indent)).toEqual([0, 1, 2, 3, 3, 2, 3, 1, 3]);
        expect(rows.map(({ open }) => open)).toEqual([
            true,
            true,
            true,
            null,
            null,
            true,
            null,
            true,
            null,
        ]);
    });

    it("starts its indent at the shallowest heading the file has", () => {
        const file = readOutline(outlineOf("block: A\ntag: one\nblock: B"));
        expect(panelRows(file, all).map(({ indent }) => indent)).toEqual([0, 1, 0]);
    });

    it("stops at the depth asked for", () => {
        expect(texts({ ...all, depth: 1 })).toEqual(["Deterrence DA"]);
        expect(texts({ ...all, depth: 2 })).toEqual(["Deterrence DA", "Links", "Impacts"]);
        // A card right under a hat is still a card, so BLK hides it too.
        expect(texts({ ...all, depth: 3 })).toEqual([
            "Deterrence DA",
            "Links",
            "Link---Signaling",
            "AT: Link Turn",
            "Impacts",
        ]);
    });

    it("never comes up empty for a file with nothing at that depth", () => {
        const file = readOutline(outlineOf("block: A\ntag: one\nblock: B"));
        expect(texts({ ...all, depth: 1 }, file)).toEqual(["A", "B"]);
        const cards = readOutline(outlineOf("tag: one\ntag: two"));
        expect(texts({ ...all, depth: 3 }, cards)).toEqual(["one", "two"]);
    });

    it("leaves out what is under a closed line, however deep", () => {
        expect(texts({ ...all, opened: new Map([[1, false]]) })).toEqual([
            "Deterrence DA",
            "Links",
            "Impacts",
            "War goes nuclear",
        ]);
    });
});

describe("opening and closing a line", () => {
    const at = (shown: Shown, index: number) =>
        panelRows(FILE, shown).find((row) => row.index === index)!;

    it("shows one block's cards while the rest stay hidden", () => {
        const blocks: Shown = { ...all, depth: 3 };
        const opened = openLine(at(blocks, 2), blocks);
        expect(texts({ ...blocks, opened })).toEqual([
            "Deterrence DA",
            "Links",
            "Link---Signaling",
            "Arms sales signal resolve",
            "Cuts read as weakness",
            "AT: Link Turn",
            "Impacts",
        ]);
    });

    it("shows the cards right under a hat that is open to its blocks", () => {
        const file = readOutline(outlineOf("hat: Links\ntag: loose card\nblock: A\ntag: one"));
        const blocks: Shown = { ...all, depth: 3 };
        const [hat] = panelRows(file, blocks);
        expect(texts(blocks, file)).toEqual(["Links", "A"]);
        expect(texts({ ...blocks, opened: openLine(hat, blocks) }, file)).toEqual([
            "Links",
            "loose card",
            "A",
        ]);
    });

    it("changes nothing on a line with nothing under it, or one already open", () => {
        expect(openLine(at(all, 3), all)).toBe(all.opened);
        expect(openLine(at(all, 2), all)).toBe(all.opened);
        expect(closeLine(at(all, 3), all)).toBe(all.opened);
    });

    it("closes and opens again with the cards of its blocks still showing", () => {
        const closed = { ...all, opened: closeLine(at(all, 1), all) };
        const again = { ...closed, opened: openLine(at(closed, 1), closed) };
        expect(texts(again)).toEqual(texts(all));
    });

    it("opens every line above one that has to be seen", () => {
        const pockets: Shown = { ...all, depth: 1 };
        expect(texts({ ...pockets, opened: revealLine(FILE, pockets, 4) })).toContain(
            "Cuts read as weakness",
        );
    });
});

describe("filtering", () => {
    it("keeps the headings above a match, and drops the rest", () => {
        expect(texts({ ...all, filter: "weakness" })).toEqual([
            "Deterrence DA",
            "Links",
            "Link---Signaling",
            "Cuts read as weakness",
        ]);
    });

    it("finds words in any order, in the heading or the cite, whatever the depth", () => {
        const shown: Shown = { ...all, depth: 3 };
        expect(texts({ ...shown, filter: "24 SIGNAL" }).at(-1)).toBe("Arms sales signal resolve");
        expect(texts({ ...shown, filter: "lee" }).at(-1)).toBe("War goes nuclear");
        expect(texts({ ...shown, filter: "signal weakness" })).toEqual([]);
    });

    it("opens a match to what is under it, without the words", () => {
        const shown: Shown = { ...all, filter: "link turn" };
        const rows = panelRows(FILE, shown);
        const block = rows.find(({ index }) => index === 5)!;
        expect(texts(shown)).toEqual([
            "Deterrence DA",
            "Links",
            "AT: Link Turn",
            "No link turn, plan is a cut",
        ]);
        const at: Shown = { ...all, filter: "at: turn" };
        expect(texts(at).at(-1)).toBe("AT: Link Turn");
        const opened = openLine(panelRows(FILE, at).at(-1)!, at);
        expect(texts({ ...at, opened }).at(-1)).toBe("No link turn, plan is a cut");
        expect(block.open).toBe(true);
    });

    it("starts on the first line that matches, not on a heading above it", () => {
        const shown: Shown = { ...all, filter: "weakness" };
        expect(firstMatch(FILE, panelRows(FILE, shown), "weakness")).toBe(4);
        expect(firstMatch(FILE, [], "nothing")).toBeNull();
    });
});

describe("moving through the lines", () => {
    const rows = panelRows(FILE, all);

    it("goes one line at a time and stops at the ends", () => {
        expect(stepRow(FILE, rows, 2, { by: 1 })).toBe(3);
        expect(stepRow(FILE, rows, 0, { by: -1 })).toBe(0);
        expect(stepRow(FILE, rows, 8, { by: 1 })).toBe(8);
    });

    it("jumps to the next block past the cards, and stays where there is none", () => {
        expect(stepRow(FILE, rows, 2, { by: 1, blocks: true })).toBe(5);
        expect(stepRow(FILE, rows, 4, { by: -1, blocks: true })).toBe(2);
        expect(stepRow(FILE, rows, 5, { by: 1, blocks: true })).toBe(5);
    });

    it("stands on the heading above when its own line is hidden", () => {
        const shown = panelRows(FILE, { ...all, depth: 2 });
        expect(keepInView(FILE, shown, 4)).toBe(1);
        expect(keepInView(FILE, shown, 7)).toBe(7);
        expect(keepInView(FILE, [], 4)).toBeNull();
    });
});

describe("what each key does", () => {
    const press = (key: string, held: Partial<KeyPress> = {}, mac = true) =>
        panelKey(
            {
                key,
                code: key,
                metaKey: false,
                ctrlKey: false,
                altKey: false,
                shiftKey: false,
                ...held,
            },
            mac,
        );

    it.each([
        ["ArrowDown", {}, { do: "step", by: 1 }],
        ["ArrowUp", {}, { do: "step", by: -1 }],
        ["ArrowDown", { metaKey: true }, { do: "step", by: 1, blocks: true }],
        ["ArrowUp", { metaKey: true }, { do: "step", by: -1, blocks: true }],
        ["ArrowRight", {}, { do: "open" }],
        ["ArrowLeft", {}, { do: "close" }],
        ["Enter", {}, { do: "enter" }],
        ["Tab", {}, { do: "flow" }],
        ["Escape", {}, { do: "back" }],
    ])("%s %o", (key, held, action) => {
        expect(press(key, held)).toEqual(action);
    });

    it("reads Alt and a digit by the key, since a Mac types another character", () => {
        expect(press("\u00a1", { altKey: true, code: "Digit1" })).toEqual({ do: "depth", to: 1 });
        expect(press("4", { altKey: true, code: "Digit4" })).toEqual({ do: "depth", to: 4 });
        expect(press("5", { altKey: true, code: "Digit5" })).toBeNull();
    });

    it("takes Ctrl for Mod off a Mac, and only there", () => {
        expect(press("ArrowDown", { ctrlKey: true }, false)).toEqual({
            do: "step",
            by: 1,
            blocks: true,
        });
        expect(press("ArrowDown", { ctrlKey: true }, true)).toBeNull();
    });

    it("leaves letters, and every other chord, to the box and the app", () => {
        expect(press("a")).toBeNull();
        expect(press("Tab", { shiftKey: true })).toBeNull();
        expect(press("]", { metaKey: true })).toBeNull();
        expect(press("Enter", { isComposing: true })).toBeNull();
    });
});

it("works out a file of 5,000 headings well inside one frame", () => {
    const file = readOutline(longOutline(5000));
    const time = (work: () => unknown) => {
        const from = performance.now();
        for (let i = 0; i < 10; i++) work();
        return (performance.now() - from) / 10;
    };
    expect(panelRows(file, all)).toHaveLength(5000);
    expect(panelRows(file, all).at(-1)!.index).toBe(4999);
    expect(time(() => panelRows(file, all))).toBeLessThan(25);
    expect(time(() => panelRows(file, { ...all, filter: "smith 2 resolve" }))).toBeLessThan(25);
});
