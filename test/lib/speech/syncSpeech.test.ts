import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { toast } = vi.hoisted(() => ({
    toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));
vi.mock("sonner", () => ({ toast }));

import { hashText } from "@/lib/collab/hash";
import { recall } from "@/lib/speech/syncMemory";
import type { SpeechSync } from "@/lib/speech/syncSpeech";
import { useFlowStore } from "@/lib/store/useFlowStore";
import { useSpeechSync } from "@/lib/store/useSpeechSync";

import { FakeCardMirror, type FakeLine } from "../../support/fakeCardMirror";
import {
    column,
    doOps,
    line,
    loadPages,
    marksAt,
    round,
    rowOf,
    settle,
    sheetOf,
    startSync,
    write,
} from "../../support/syncing";

const off = (rows: string, title = "DA") => ({ title, group: "neg" as const, rows });

let running: SpeechSync[] = [];
const start = (...args: Parameters<typeof startSync>) => {
    const syncing = startSync(...args);
    running.push(syncing.sync);
    return syncing;
};
const status = () => useSpeechSync.getState().status;
const question = () => useSpeechSync.getState().question;

beforeEach(() => {
    vi.useFakeTimers();
    toast.mockClear();
    window.localStorage.clear();
});
afterEach(() => {
    for (const sync of running) sync.stop();
    running = [];
    vi.useRealTimers();
    useFlowStore.setState({
        round: null,
        speechHeadings: "number",
        speechAfterNumber: "[xxx]",
        speechNumberLine: "argument",
    });
});

const PAGE = off(`| No link   | Signal, not intent
                  | No impact | Link---Signaling {block} {block=k} {ref=r0}
                  |           | Arms sales / Smith 24 {card} {block=k} {ref=r1}`);
const BLOCK = { kind: "block", text: "Link---Signaling", body: "", under: 1 } as const;
const FILE = { kind: "tag", text: "Arms sales", cite: "Smith 24", body: "evidence" } as const;

/** A synced speech, with a card from a file in it. */
async function synced(...pages: ReturnType<typeof off>[]) {
    loadPages(...(pages.length > 0 ? pages : [PAGE]));
    const fake = new FakeCardMirror();
    fake.files.set("r0", BLOCK);
    fake.files.set("r1", FILE);
    const syncing = start(fake);
    await settle();
    expect(status().state).toBe("synced");
    const idOf = (text: string) => fake.lines.find((l) => l.text === text)!.id;
    return { ...syncing, idOf };
}

describe("connecting", () => {
    it("puts the speech in an empty doc, with the whole card from its file", async () => {
        const { fake } = await synced();
        expect(fake.texts()).toEqual([
            "hat: DA",
            "block: AT: 2AC #1---2NC",
            "analytic: 2AC #1 [xxx] No link",
            "analytic: Signal, not intent",
            "block: Link---Signaling",
            "analytic: 2AC #2 [xxx] No impact",
            "tag: Arms sales",
        ]);
        expect(fake.lines.at(-1)!.body).toBe("evidence");
        expect(status()).toEqual({ state: "synced", title: "Speech 2NC" });
        expect(fake.refused).toEqual([]);
    });

    it("saves each cell's id with it, so the link outlives a restart", async () => {
        const { fake } = await synced();
        const ids = [0, 1, 2].map((row) => marksAt("DA", row).id);
        expect(new Set(ids).size).toBe(3);
        for (const id of ids) expect(fake.lines.some((l) => l.id === id)).toBe(true);
    });

    it("asks which speech a doc is for when its name does not say, and once", async () => {
        loadPages(PAGE);
        const fake = new FakeCardMirror();
        fake.doc.title = "Round 3.cmir";
        const { sync } = start(fake);
        await settle();
        expect(question()).toMatchObject({ ask: "speech", title: "Round 3" });
        expect(fake.calls.apply).toBe(0);
        sync.answer({ ask: "speech", speech: "block" });
        await settle();
        expect(fake.texts()).toContain("analytic: Signal, not intent");
        sync.stop();
        start(fake);
        await settle();
        expect(question()).toBeNull();
        expect(status().state).toBe("synced");
    });

    it("moves to another doc when that one is marked", async () => {
        const { fake } = await synced();
        const first = fake.lines;
        fake.mark({ id: "d2", title: "Speech 1NR 12-23 2-05PM.cmir" });
        await settle();
        expect(status()).toEqual({ state: "synced", title: "Speech 1NR" });
        expect(fake.texts()).toContain("block: AT: 2AC #1---1NR");
        expect(fake.lines.map(({ id }) => id)).toEqual(first.map(({ id }) => id));
    });

    it("says why when CardMirror cannot sync, after one hello", async () => {
        loadPages(PAGE);
        const fake = new FakeCardMirror();
        fake.fork = false;
        start(fake);
        await settle();
        expect(fake.calls).toEqual({ hello: 1, watch: 0, apply: 0 });
        expect(toast).toHaveBeenCalledWith("This CardMirror can't sync with ebb+.");
        expect(status().state).toBe("off");
    });

    it("pauses while CardMirror is closed and goes on when it is back", async () => {
        const { fake } = await synced();
        fake.quit();
        await settle();
        expect(status()).toMatchObject({ state: "paused", why: "closed" });
        write("DA", 0, "Signal, reworded", marksAt("DA", 0));
        await settle();
        fake.restart();
        await settle();
        expect(status().state).toBe("synced");
        expect(fake.texts()).toContain("analytic: Signal, reworded");
    });

    it("waits for a doc that is in read mode", async () => {
        const { fake } = await synced();
        fake.doc = { ...fake.doc, locked: true };
        fake.stir();
        write("DA", 0, "Signal, reworded", marksAt("DA", 0));
        await settle();
        expect(status()).toMatchObject({ state: "paused", why: "locked" });
        fake.doc = { ...fake.doc, locked: false };
        fake.stir();
        await settle();
        expect(fake.texts()).toContain("analytic: Signal, reworded");
    });
});

describe("a doc that already has lines", () => {
    const open = async () => {
        loadPages(PAGE);
        const fake = new FakeCardMirror();
        fake.files.set("r1", FILE);
        fake.lines = [
            line("00000000-0000-4000-8000-00000000000a", "Overview"),
            line("00000000-0000-4000-8000-00000000000b", "da", { kind: "hat" }),
            line("00000000-0000-4000-8000-00000000000c", "Turns case", { kind: "tag", body: "x" }),
        ];
        const syncing = start(fake);
        await settle();
        return syncing;
    };

    it("asks about lines of another page too, before anything is put in", async () => {
        loadPages(PAGE);
        const fake = new FakeCardMirror();
        fake.lines = [line("h", "Another round", { kind: "hat" }), line("l", "Not on this flow")];
        const { sync } = start(fake);
        await settle();
        expect(question()).toMatchObject({ ask: "lines", count: 1 });
        expect(fake.calls.apply).toBe(0);
        sync.answer({ ask: "lines", add: true });
        await settle();
        expect(status().state).toBe("synced");
        expect(fake.texts()).toContain("analytic: Not on this flow");
        expect(column("DA")).not.toContain("Not on this flow");
    });

    it("asks before adding them, and changes nothing until it is told", async () => {
        const { fake } = await open();
        expect(question()).toEqual({ ask: "lines", title: "Speech 2NC", count: 2 });
        expect(fake.calls.apply).toBe(0);
        expect(column("DA")).toHaveLength(3);
    });

    it("adds them to the page they are under, whose hat it takes for its own", async () => {
        const { fake, sync } = await open();
        sync.answer({ ask: "lines", add: true });
        await settle();
        expect(column("DA")).toEqual(expect.arrayContaining(["Overview", "Turns case"]));
        expect(fake.texts().filter((text) => text.startsWith("hat"))).toEqual(["hat: da"]);
        expect(new Set(fake.lines.map(({ id }) => id)).size).toBe(fake.lines.length);
    });

    it("leaves them out of the flow and in the doc, for good", async () => {
        const { fake, sync } = await open();
        sync.answer({ ask: "lines", add: false });
        await settle();
        expect(column("DA")).toHaveLength(3);
        expect(fake.texts()).toEqual(
            expect.arrayContaining(["analytic: Overview", "tag: Turns case", "tag: Arms sales"]),
        );
        sync.stop();
        start(fake);
        await settle();
        expect(question()).toBeNull();
        expect(column("DA")).toHaveLength(3);
    });

    it("takes a line that says what a cell says for that cell", async () => {
        loadPages(PAGE);
        const fake = new FakeCardMirror();
        fake.files.set("r1", FILE);
        fake.lines = [line("sent-before", "Signal, not intent")];
        start(fake);
        await settle();
        expect(question()).toBeNull();
        expect(fake.texts().filter((text) => text.includes("Signal,"))).toHaveLength(1);
        expect(marksAt("DA", 0).id).toBe("sent-before");
    });
});

describe("a change to the flow", () => {
    it("puts a new answer in its place, half a second after the last one", async () => {
        const { fake } = await synced();
        write("DA", 3, "And no solvency", { num: "3" });
        await vi.advanceTimersByTimeAsync(450);
        expect(fake.texts()).not.toContain("analytic: And no solvency");
        await vi.advanceTimersByTimeAsync(150);
        expect(fake.texts().slice(-3)).toEqual([
            "block: AT: 2AC #3---2NC",
            "analytic: 2AC #3 [xxx]",
            "analytic: And no solvency",
        ]);
    });

    it("is never put off for longer than two seconds", async () => {
        const { fake } = await synced();
        for (let i = 0; i < 12; i++) {
            write("DA", 0, `typing ${i}`, marksAt("DA", 0));
            await vi.advanceTimersByTimeAsync(200);
        }
        expect(fake.lines[3].text).toMatch(/^typing/);
    });

    it("replaces only the words that changed", async () => {
        const { fake, idOf } = await synced();
        const id = idOf("Signal, not intent");
        write("DA", 0, "Signal, not motive", marksAt("DA", 0));
        await settle();
        expect(fake.applied.at(-1)!.changes).toEqual([
            { do: "text", id, was: "Signal, not intent", text: "Signal, not motive" },
        ]);
    });

    it("moves a card with its evidence and its highlighting", async () => {
        const { fake, idOf } = await synced();
        const id = idOf("Arms sales");
        fake.edit((lines) => void (lines.find((l) => l.id === id)!.highlighted = true));
        await settle();
        const marks = marksAt("DA", 2);
        doOps([
            { kind: "insertRow", sheetId: "DA", row: 1 },
            { kind: "cellText", sheetId: "DA", col: 2, row: 1, text: "Arms sales\nSmith 24" },
            {
                kind: "cellMeta",
                sheetId: "DA",
                col: 2,
                row: 1,
                meta: { ...marks, block: undefined },
            },
            { kind: "cellText", sheetId: "DA", col: 2, row: 3, text: null },
            { kind: "cellMeta", sheetId: "DA", col: 2, row: 3, meta: {} },
        ]);
        await settle();
        expect(fake.texts().slice(3, 5)).toEqual([
            "analytic: Signal, not intent",
            "tag: Arms sales",
        ]);
        expect(fake.lines[4]).toMatchObject({ body: "evidence", highlighted: true });
    });

    it("takes a kicked cell out, and puts it back when it is not", async () => {
        const { fake } = await synced();
        write("DA", 0, "Signal, not intent", { ...marksAt("DA", 0), kicked: true });
        await settle();
        expect(fake.texts().slice(0, 2)).toEqual(["hat: DA", "block: Link---Signaling"]);
        const { kicked: _kicked, ...marks } = marksAt("DA", 0);
        write("DA", 0, "Signal, not intent", marks);
        await settle();
        expect(fake.texts()).toContain("analytic: Signal, not intent");
    });

    it("changes the heading and the number line with the number, and moves the answer", async () => {
        const { fake } = await synced();
        write("DA", 0, "Signal, not intent", { ...marksAt("DA", 0), num: "4" });
        write("DA", 1, "Link---Signaling", { ...marksAt("DA", 1), num: "2" });
        await settle();
        expect(fake.texts()).toEqual([
            "hat: DA",
            "block: Link---Signaling",
            "analytic: 2AC #2 [xxx] No impact",
            "tag: Arms sales",
            "block: AT: 2AC #4---2NC",
            "analytic: 2AC #4 [xxx]",
            "analytic: Signal, not intent",
        ]);
    });

    it("sends formatting with the text, and again when only it changed", async () => {
        const { fake } = await synced();
        const text = "Signal, not intent";
        const runs = { of: hashText(text), at: [[0, 6, "u"] as [number, number, "u"]] };
        write("DA", 0, text, { ...marksAt("DA", 0), runs });
        await settle();
        expect(fake.applied.at(-1)!.changes).toMatchObject([{ do: "text", runs: [[0, 6, "u"]] }]);
        const sent = fake.applied.length;
        await settle();
        expect(fake.applied).toHaveLength(sent);
    });

    it("makes a card of an analytic that is marked as one, while nothing is under it", async () => {
        const { fake } = await synced();
        const { id } = marksAt("DA", 0);
        write("DA", 0, "Signal, not intent", { ...marksAt("DA", 0), card: true });
        await settle();
        expect(fake.at(id!).kind).toBe("tag");
        // Something has been put under it since, so it is left as it is.
        fake.edit((lines) => void (lines.find((l) => l.id === id)!.body = "pasted"));
        await settle();
        const { card: _card, ...marks } = marksAt("DA", 0);
        write("DA", 0, "Signal, not intent", marks);
        await settle();
        expect(fake.at(id!)).toMatchObject({ kind: "tag", body: "pasted" });
    });
});

describe("a change to the doc", () => {
    const put = (fake: FakeCardMirror, after: string, ...lines: FakeLine[]) =>
        fake.edit((all) => all.toSpliced(all.findIndex(({ id }) => id === after) + 1, 0, ...lines));

    it("rewords the cell, and the block's name", async () => {
        const { fake, idOf } = await synced();
        const [tag, block] = [idOf("Arms sales"), idOf("Link---Signaling")];
        fake.edit((lines) => {
            lines.find(({ id }) => id === tag)!.text = "Arms sales resolve";
            lines.find(({ id }) => id === block)!.text = "Link---Resolve";
        });
        await settle();
        expect(column("DA")).toEqual([
            "Signal, not intent",
            "Link---Resolve",
            "Arms sales resolve\nSmith 24",
        ]);
    });

    it("adds a cell under the line above it, in the same answer", async () => {
        const { fake, idOf } = await synced();
        put(
            fake,
            idOf("Signal, not intent"),
            line("n1", "New card", { kind: "tag", cite: "Lee 25" }),
        );
        await settle();
        expect(column("DA").slice(0, 2)).toEqual(["Signal, not intent", "New card\nLee 25"]);
        expect(column("DA", 1)).toEqual(["No link", "No impact"]);
        expect(rowOf("DA", "Link---Signaling")).toBe(rowOf("DA", "No impact", 1));
    });

    it("moves the cell beside the argument its line went to", async () => {
        const { fake, idOf } = await synced();
        const [card, signal] = [idOf("Arms sales"), idOf("Signal, not intent")];
        fake.edit((lines) => {
            const [moved] = lines.splice(
                lines.findIndex(({ id }) => id === card),
                1,
            );
            lines.splice(lines.findIndex(({ id }) => id === signal) + 1, 0, moved);
        });
        await settle();
        expect(column("DA")).toEqual([
            "Signal, not intent",
            "Arms sales\nSmith 24",
            "Link---Signaling",
        ]);
    });

    it("takes the cell off, and an undo there brings it back with its labels", async () => {
        const { fake, idOf } = await synced();
        const row = rowOf("DA", "Signal, not intent");
        write("DA", row, "Signal, not intent", { ...marksAt("DA", row), starred: true });
        await settle();
        const id = idOf("Signal, not intent");
        fake.edit((lines) => lines.filter((l) => l.id !== id));
        await settle();
        expect(column("DA")).not.toContain("Signal, not intent");
        fake.undo();
        await settle();
        expect(marksAt("DA", rowOf("DA", "Signal, not intent"))).toMatchObject({
            starred: true,
            id,
        });
    });

    it("changes the second line with the cite", async () => {
        const { fake, idOf } = await synced();
        const id = idOf("Arms sales");
        fake.edit((lines) => void (lines.find((l) => l.id === id)!.cite = "Smith 25"));
        await settle();
        expect(column("DA")[2]).toBe("Arms sales\nSmith 25");
    });

    it("of highlighting or a heading's words changes nothing on the flow", async () => {
        const { fake, idOf } = await synced();
        const before = structuredClone(round().sheets);
        const [num, card] = [idOf("2AC #1 [xxx] No link"), idOf("Arms sales")];
        fake.edit((lines) => {
            lines.find(({ id }) => id === num)!.text = "2AC #1 [start here] No link";
            lines.find(({ id }) => id === card)!.highlighted = true;
        });
        await settle();
        expect(round().sheets).toEqual(before);
        expect(fake.texts()).toContain("analytic: 2AC #1 [start here] No link");
        // And the words stay when the number changes.
        write("DA", 0, "Signal, not intent", { ...marksAt("DA", 0), num: "3" });
        await settle();
        expect(fake.texts()).toContain("analytic: 2AC #3 [start here]");
    });

    it("that deletes a heading is not undone, and its lines stay in their answer", async () => {
        const { fake, idOf } = await synced();
        const gone = [idOf("AT: 2AC #1---2NC"), idOf("2AC #1 [xxx] No link")];
        fake.edit((lines) => lines.filter(({ id }) => !gone.includes(id)));
        await settle();
        write("DA", 0, "Signal, reworded", marksAt("DA", 0));
        await settle();
        expect(fake.texts().slice(0, 2)).toEqual(["hat: DA", "analytic: Signal, reworded"]);
        expect(column("DA")).toHaveLength(3);
    });

    it("leaves a tag alone while it is being retyped", async () => {
        const { fake, idOf } = await synced();
        const id = idOf("Arms sales");
        fake.edit((lines) => void (lines.find((l) => l.id === id)!.text = ""));
        await settle();
        expect(column("DA")[2]).toBe("Arms sales\nSmith 24");
        expect(fake.at(id)).toMatchObject({ text: "", body: "evidence" });
        fake.edit((lines) => void (lines.find((l) => l.id === id)!.text = "Sales resolve"));
        await settle();
        expect(column("DA")[2]).toBe("Sales resolve\nSmith 24");
    });
});

describe("when both sides change", () => {
    it("keeps both changes to different words, and the doc's to the same ones", async () => {
        const { fake } = await synced();
        const { id } = marksAt("DA", 0);
        fake.edit(
            (lines) => void (lines.find((l) => l.id === id)!.text = "Signal, not real intent"),
        );
        write("DA", 0, "Signals, not intent", marksAt("DA", 0));
        await settle();
        expect(column("DA")[0]).toBe("Signals, not real intent");
        fake.edit((lines) => void (lines.find((l) => l.id === id)!.text = "Doc's words"));
        write("DA", 0, "Flow's words", marksAt("DA", 0));
        await settle();
        expect(column("DA")[0]).toBe("Doc's words");
        expect(fake.at(id!).text).toBe("Doc's words");
    });

    it("keeps a line one side deletes and the other has just reworded", async () => {
        const { fake } = await synced();
        const { id } = marksAt("DA", 0);
        fake.edit((lines) => void (lines.find((l) => l.id === id)!.text = "Reworded there"));
        write("DA", 0, null);
        await settle();
        expect(column("DA")).toContain("Reworded there");
        expect(fake.at(id!).text).toBe("Reworded there");
    });

    it("keeps a card that was highlighted while ebb was rewording it", async () => {
        const { fake, idOf } = await synced();
        const id = idOf("Arms sales");
        const row = rowOf("DA", "Arms sales");
        const apply = fake.apply.bind(fake);
        fake.apply = async (...args) => {
            const answer = await apply(...args);
            fake.edit((lines) => void (lines.find((l) => l.id === id)!.highlighted = true));
            fake.apply = apply;
            return answer;
        };
        write("DA", row, "Arms sales now\nSmith 24", marksAt("DA", row));
        await settle();
        expect(fake.at(id).text).toBe("Arms sales now");
        write("DA", row, null);
        await settle();
        expect(fake.at(id).highlighted).toBe(true);
        expect(toast).toHaveBeenCalledWith(
            '"Arms sales now" is still in the speech doc.',
            expect.anything(),
        );
    });

    it("keeps a card that was highlighted, and says so once with a way to delete it", async () => {
        const { fake, idOf } = await synced();
        const id = idOf("Arms sales");
        fake.edit((lines) => void (lines.find((l) => l.id === id)!.highlighted = true));
        await settle();
        toast.mockClear();
        write("DA", 2, null);
        await settle();
        expect(fake.at(id).highlighted).toBe(true);
        expect(column("DA")).toHaveLength(2);
        expect(toast).toHaveBeenCalledTimes(1);
        const [message, { action }] = toast.mock.calls[0];
        expect(message).toBe('"Arms sales" is still in the speech doc.');
        expect(action.label).toBe("Delete it there too");
        action.onClick();
        await settle();
        expect(fake.lines.some((l) => l.id === id)).toBe(false);
        expect(toast).toHaveBeenCalledTimes(1);
    });

    /** A synced speech with a card in it that was written in the doc. */
    async function withCard() {
        const syncing = await synced();
        const card = line("00000000-0000-4000-8000-0000000000aa", "Made there", {
            kind: "tag",
            body: "only copy",
        });
        syncing.fake.edit((lines) => [...lines, card]);
        await settle();
        const row = rowOf("DA", "Made there");
        return { ...syncing, id: card.id, row, marks: marksAt("DA", row) };
    }

    it("never deletes a card whose text is only in the doc without being asked to", async () => {
        const { fake, id, row, marks } = await withCard();
        write("DA", row, null);
        await settle();
        expect(fake.at(id).body).toBe("only copy");
        expect(toast).toHaveBeenLastCalledWith(
            '"Made there" is still in the speech doc.',
            expect.anything(),
        );
        // Undone here, it is on both again with nothing lost.
        write("DA", row, "Made there", marks);
        await settle();
        expect(fake.at(id).body).toBe("only copy");
        expect(fake.texts().filter((text) => text.includes("Made there"))).toHaveLength(1);
        expect(column("DA")).toContain("Made there");
    });

    it("deletes it there too when told to, and says how to get its text back", async () => {
        const { fake, idOf, id, row, marks } = await withCard();
        write("DA", row, null);
        await settle();
        const { action } = toast.mock.lastCall![1] as { action: { onClick: () => void } };
        action.onClick();
        await settle();
        expect(() => idOf("Made there")).toThrow();
        write("DA", row, "Made there", marks);
        await settle();
        expect(fake.at(id).body).toBeUndefined();
        expect(toast).toHaveBeenCalledWith(expect.stringContaining("Undo in CardMirror"));
        fake.undo();
        fake.undo();
        await settle();
        expect(fake.at(id).body).toBe("only copy");
        expect(column("DA")).toContain("Made there");
    });

    it("keeps the cite on the cell when a card goes back in the doc as its tag", async () => {
        const { fake, id } = await withCard();
        fake.edit((lines) => void (lines.at(-1)!.cite = "Lee 25"));
        await settle();
        expect(column("DA")).toContain("Made there\nLee 25");
        const row = rowOf("DA", "Made there");
        fake.edit((lines) => lines.filter((one) => one.id !== id));
        write("DA", row, "Made there now\nLee 25", marksAt("DA", row));
        await settle();
        expect(fake.at(id)).toMatchObject({ text: "Made there now" });
        expect(column("DA")).toContain("Made there now\nLee 25");
    });

    it("has a card cut here and pasted beside another argument move with its text", async () => {
        const { fake, id, row, marks } = await withCard();
        write("DA", row, null);
        await settle();
        const { id: _id, num: _num, ...pasted } = marks;
        write("DA", rowOf("DA", "Signal, not intent") + 1, null);
        doOps([{ kind: "insertRow", sheetId: "DA", row: 1 }]);
        write("DA", 1, "Made there", pasted);
        await settle();
        expect(fake.at(id).body).toBe("only copy");
        expect(marksAt("DA", 1).id).toBe(id);
        const texts = fake.texts();
        expect(texts.indexOf("tag: Made there")).toBe(
            texts.indexOf("analytic: Signal, not intent") + 1,
        );
    });
});

describe("a cut and a paste in the doc, which gives every line another id", () => {
    /** Cuts some lines out and pastes them somewhere else, as CardMirror does. */
    async function paste(fake: FakeCardMirror, from: number, count: number, to: number) {
        const cut = fake.lines.slice(from, from + count);
        fake.edit((lines) => lines.toSpliced(from, count));
        await settle();
        fake.edit((lines) => {
            const again = cut.map(({ key: _key, ...one }) => ({ ...one, id: crypto.randomUUID() }));
            return lines.toSpliced(to, 0, ...again);
        });
        await settle();
        return cut;
    }

    it("moves an answer with its headings, which are not lines of the flow", async () => {
        const { fake } = await synced();
        const before = fake.texts();
        // The second answer, over the first.
        await paste(fake, 4, 3, 1);
        expect(fake.texts()).toEqual([before[0], ...before.slice(4), ...before.slice(1, 4)]);
        expect(column("DA").toSorted()).toEqual(
            ["Signal, not intent", "Link---Signaling", "Arms sales\nSmith 24"].toSorted(),
        );
        expect(fake.lines.find(({ text }) => text === "Arms sales")!.body).toBe("evidence");
        const { id } = marksAt("DA", rowOf("DA", "Arms sales"));
        expect(fake.at(id!).text).toBe("Arms sales");
        // Its number still changes with the flow, so it is known for ebb's own.
        const row = rowOf("DA", "Link---Signaling");
        write("DA", row, "Link---Signaling", { ...marksAt("DA", row), num: "1" });
        await settle();
        expect(fake.texts().filter((text) => text.includes("2AC #2"))).toEqual([]);
    });

    it("keeps the marks of the cell a line comes back to", async () => {
        const { fake } = await synced();
        const row = rowOf("DA", "Signal, not intent");
        write("DA", row, "Signal, not intent", { ...marksAt("DA", row), num: "2" });
        await settle();
        const at = fake.lines.findIndex(({ text }) => text === "Signal, not intent");
        await paste(fake, at, 1, at);
        const marks = marksAt("DA", rowOf("DA", "Signal, not intent"));
        expect(marks.num).toBe("2");
        expect(column("DA")).toHaveLength(3);
    });

    it("is the whole card again though its cell was reworded in the meantime", async () => {
        const { fake, idOf } = await synced();
        const at = fake.lines.findIndex(({ text }) => text === "Arms sales");
        fake.lines[at].highlighted = true;
        const [card] = fake.lines.splice(at, 1);
        fake.stir();
        const row = rowOf("DA", "Arms sales");
        write("DA", row, "Arms sales now\nSmith 24", marksAt("DA", row));
        await settle();
        expect(fake.at(idOf("Arms sales now")).highlighted).toBeUndefined();
        fake.edit((lines) => [...lines, { ...card, key: undefined, id: crypto.randomUUID() }]);
        await settle();
        const cards = fake.lines.filter(({ text }) => text.startsWith("Arms sales"));
        expect(cards).toMatchObject([
            { text: "Arms sales now", body: "evidence", highlighted: true },
        ]);
        expect(column("DA").filter((text) => text.startsWith("Arms"))).toEqual([
            "Arms sales now\nSmith 24",
        ]);
    });

    it("is taken back by an undo of both, with every line where it was", async () => {
        const { fake } = await synced();
        const before = fake.lines.map(({ id, text }) => [id, text]);
        const row = rowOf("DA", "Arms sales");
        await paste(fake, 0, 1, 3);
        fake.undo();
        await settle();
        fake.undo();
        await settle();
        fake.edit((lines) => [...lines, line(crypto.randomUUID(), "Under the hat again")]);
        await settle();
        expect(fake.lines.slice(0, -1).map(({ id, text }) => [id, text])).toEqual(before);
        expect(rowOf("DA", "Arms sales")).toBe(row);
        expect(column("DA")).toContain("Under the hat again");
    });

    it("is not taken from under a line that says the same, a minute later", async () => {
        const { fake, idOf } = await synced();
        const id = idOf("Signal, not intent");
        fake.edit((lines) => lines.filter((one) => one.id !== id));
        write("DA", 0, "Signal, not intent at all", marksAt("DA", 0));
        await settle();
        write("DA", 0, "Signal, not intent", marksAt("DA", 0));
        await settle(61_000);
        fake.edit((lines) => [...lines, line(crypto.randomUUID(), "Signal, not intent")]);
        await settle();
        expect(fake.texts().filter((text) => text.includes("Signal, not intent"))).toHaveLength(2);
        expect(column("DA").filter((text) => text.includes("Signal, not intent"))).toHaveLength(2);
    });

    it("takes nothing out when the paste is undone in the meantime", async () => {
        const { fake, idOf } = await synced();
        const id = idOf("Signal, not intent");
        const [cut] = fake.lines.filter((one) => one.id === id);
        fake.edit((lines) => lines.filter((one) => one.id !== id));
        write("DA", 0, "Signal, not intent at all", marksAt("DA", 0));
        await settle();
        const apply = fake.apply.bind(fake);
        fake.apply = async (...args) => {
            fake.apply = apply;
            fake.undo();
            return apply(...args);
        };
        fake.edit((lines) => [...lines, { ...cut, key: undefined, id: crypto.randomUUID() }]);
        await settle();
        expect(fake.texts()).toContain("analytic: Signal, not intent at all");
        expect(column("DA")).toContain("Signal, not intent at all");
    });

    it("is as highlighted as it was, so deleting its cell leaves it there", async () => {
        const { fake, idOf } = await synced();
        const at = fake.lines.findIndex(({ text }) => text === "Arms sales");
        fake.edit((lines) => void (lines[at].highlighted = true));
        await settle();
        await paste(fake, at, 1, at);
        write("DA", rowOf("DA", "Arms sales"), null);
        await settle();
        expect(fake.at(idOf("Arms sales")).highlighted).toBe(true);
    });

    it("leaves a copied heading in the doc and off the flow", async () => {
        const { fake } = await synced();
        const copy = { ...fake.lines[2], key: undefined, id: crypto.randomUUID() };
        fake.edit((lines) => [...lines, copy]);
        await settle();
        expect(fake.at(copy.id).text).toBe("2AC #1 [xxx] No link");
        expect(column("DA")).toHaveLength(3);
    });
});

describe("most of a speech going from the doc at once", () => {
    it("takes nothing off the flow until the debater says so", async () => {
        const { fake, sync } = await synced();
        const before = column("DA");
        fake.edit(() => []);
        await settle(60_000);
        expect(question()).toEqual({ ask: "gone", title: "Speech 2NC", count: 3 });
        expect(column("DA")).toEqual(before);
        sync.answer({ ask: "gone", remove: true });
        await settle();
        expect(column("DA")).toEqual([]);
    });

    it("can be put back instead, with the card from its file", async () => {
        const { fake, sync } = await synced();
        const before = fake.texts();
        fake.edit(() => []);
        await settle();
        sync.answer({ ask: "gone", remove: false });
        await settle();
        expect(fake.texts()).toEqual(before);
        expect(fake.lines.at(-1)!.body).toBe("evidence");
        expect(column("DA")).toHaveLength(3);
    });

    it("is no longer asked about once an undo there has put it back", async () => {
        const { fake } = await synced();
        fake.edit(() => []);
        await settle();
        fake.undo();
        await settle();
        expect(question()).toBeNull();
        expect(status().state).toBe("synced");
        expect(column("DA")).toHaveLength(3);
    });

    it("is not one card being deleted", async () => {
        const { fake, idOf } = await synced();
        const id = idOf("Arms sales");
        fake.edit((lines) => lines.filter((l) => l.id !== id));
        await settle();
        expect(question()).toBeNull();
        expect(column("DA")).toHaveLength(2);
    });
});

describe("which pages go in", () => {
    const SECOND = off("| Will pass |", "Politics");

    it("a page joins when something is put on it, and not before", async () => {
        const { fake } = await synced(PAGE, SECOND);
        expect(fake.texts()).not.toContain("hat: Politics");
        write("Politics", 0, "It passes");
        await settle();
        expect(fake.texts().slice(-4)).toEqual([
            "hat: Politics",
            "block: AT: 2AC #1---2NC",
            "analytic: 2AC #1 [xxx] Will pass",
            "analytic: It passes",
        ]);
    });

    it("one that was emptied in the doc has its hat again with its next line", async () => {
        const { fake } = await synced();
        fake.edit(() => []);
        await settle();
        running.at(-1)!.answer({ ask: "gone", remove: true });
        await settle();
        expect(fake.texts()).toEqual([]);
        write("DA", 0, "Back again");
        await settle();
        expect(fake.texts()).toContain("hat: DA");
        expect(fake.texts()).toContain("analytic: Back again");
    });

    it("one whose hat was deleted over its lines does not get it back", async () => {
        const { fake } = await synced();
        fake.edit((lines) => lines.slice(1));
        await settle();
        write("DA", 0, "Signal, not intent, reworded");
        await settle();
        expect(fake.texts()).not.toContain("hat: DA");
        expect(fake.texts()).toContain("analytic: Signal, not intent, reworded");
    });

    it("one taken out by hand stays out until it is put back", async () => {
        const { fake, sync } = await synced(PAGE, off("| Will pass | It passes", "Politics"));
        sync.setPage("Politics", false);
        await settle();
        expect(fake.texts()).not.toContain("hat: Politics");
        write("Politics", 1, "Another");
        await settle();
        expect(fake.texts()).not.toContain("hat: Politics");
        sync.setPage("Politics", true);
        await settle();
        expect(fake.texts()).toContain("analytic: Another");
    });
});

describe("calls that are refused or not answered", () => {
    it.each(["refuse", "timeout", "silent", "busy"] as const)(
        "a %s is got over with every line in the doc once",
        async (trouble) => {
            const { fake } = await synced();
            let times = 3;
            fake.trouble = () => (times-- > 0 ? trouble : null);
            write("DA", 3, "And no solvency", { num: "3" });
            await settle(30_000);
            const texts = fake.texts();
            expect(texts.filter((text) => text.includes("no solvency"))).toHaveLength(1);
            expect(new Set(fake.lines.map(({ id }) => id)).size).toBe(texts.length);
            expect(column("DA")).toHaveLength(4);
        },
    );

    it("a card no longer in its file goes in by its tag, and ebb says so", async () => {
        loadPages(PAGE);
        const { fake } = start(new FakeCardMirror());
        await settle();
        expect(fake.texts()).toContain("tag: Arms sales");
        expect(fake.lines.at(-1)!.body).toBeUndefined();
        expect(toast).toHaveBeenCalledWith(
            expect.stringContaining("no longer in its file"),
            expect.anything(),
        );
    });

    it("a tag reworded on the flow before it went in keeps its new words", async () => {
        loadPages(off("| No link | Arms sales, reworded / Smith 24 {card} {ref=r1}"));
        const fake = new FakeCardMirror();
        fake.files.set("r1", FILE);
        start(fake);
        await settle();
        expect(fake.lines.at(-1)).toMatchObject({ text: "Arms sales, reworded", body: "evidence" });
        expect(column("DA")).toEqual(["Arms sales, reworded\nSmith 24"]);
    });

    it("a card is got from its file at the next start, once file search is on", async () => {
        loadPages(PAGE);
        const fake = new FakeCardMirror();
        const { sync } = start(fake);
        await settle();
        expect(fake.lines.at(-1)!.body).toBeUndefined();
        sync.stop();
        fake.files.set("r1", FILE);
        start(fake);
        await settle();
        expect(fake.lines.filter(({ text }) => text === "Arms sales")).toMatchObject([
            { body: "evidence" },
        ]);
    });

    it("words CardMirror is changing itself are waited for, however long it takes", async () => {
        const { fake } = await synced();
        const apply = fake.apply.bind(fake);
        const refuse = vi.fn(async () => ({ ok: false, refused: "locked" }) as const);
        fake.apply = refuse;
        write("DA", 0, "Signal, not intent, reworded");
        await settle(60_000);
        expect(refuse.mock.calls.length).toBeGreaterThan(12);
        expect(status()).toMatchObject({ state: "paused", why: "locked" });
        fake.apply = apply;
        await settle();
        expect(status().state).toBe("synced");
        expect(fake.texts()).toContain("analytic: Signal, not intent, reworded");
    });

    it("formatting that a card from a file does not have is sent once it is in", async () => {
        const text = "Arms sales\nSmith 24";
        const runs = { of: hashText(text), at: [[0, 4, "u"] as [number, number, "u"]] };
        loadPages(off("| No link | Arms sales / Smith 24 {card} {ref=r1}"));
        write("DA", 0, text, { ...marksAt("DA", 0), runs });
        const fake = new FakeCardMirror();
        fake.files.set("r1", FILE);
        start(fake);
        await settle();
        const texts = fake.applied.flatMap(({ changes }) => changes).filter((c) => c.do === "text");
        expect(texts).toMatchObject([{ text: "Arms sales", runs: [[0, 4, "u"]] }]);
    });
});

/** Ends a sync the way a crash does, with nothing written down on the way out. */
function crash(sync: SpeechSync): void {
    const stored = { ...window.localStorage };
    sync.stop();
    window.localStorage.clear();
    for (const [key, value] of Object.entries(stored)) window.localStorage.setItem(key, value);
}

describe("quitting in the middle of a change", () => {
    it("loses and doubles nothing when ebb had not saved the flow", async () => {
        const { fake, sync, idOf } = await synced();
        const saved = structuredClone(round());
        const added = line("00000000-0000-4000-8000-0000000000bb", "From the doc");
        fake.edit((lines) => [...lines, added]);
        write("DA", 0, "Signal, reworded", marksAt("DA", 0));
        await settle(1_500);
        const id = idOf("Signal, reworded");
        expect(column("DA")).toContain("From the doc");
        crash(sync);
        useFlowStore.getState().loadRound(saved);
        const again = start(fake);
        await settle();
        // The line may be one that was deleted here, so it is asked about.
        expect(question()).toMatchObject({ ask: "lines", count: 1 });
        again.sync.answer({ ask: "lines", add: true });
        await settle();
        expect(column("DA")).toContain("From the doc");
        expect(fake.texts()).toContain("analytic: From the doc");
        expect(fake.at(id).text).toBe("Signal, reworded");
        expect(new Set(fake.lines.map((l) => l.id)).size).toBe(fake.lines.length);
    });

    it("loses and doubles nothing when the cells' ids were not saved", async () => {
        loadPages(PAGE);
        const saved = structuredClone(round());
        const fake = new FakeCardMirror();
        fake.files.set("r1", FILE);
        const { sync } = start(fake);
        await settle();
        const texts = fake.texts();
        sync.stop();
        window.localStorage.clear();
        useFlowStore.getState().loadRound(saved);
        start(fake);
        await settle();
        expect(question()).toBeNull();
        expect(fake.texts()).toEqual(texts);
        expect(column("DA")).toHaveLength(3);
    });

    it("loses nothing when CardMirror had not saved the doc", async () => {
        const { fake } = await synced();
        const saved = fake.lines;
        write("DA", 3, "And no solvency", { num: "3" });
        await settle();
        fake.quit();
        await settle();
        fake.restart(saved);
        await settle();
        expect(question()).toBeNull();
        expect(column("DA")).toContain("And no solvency");
        expect(fake.texts()).toContain("analytic: And no solvency");
    });

    it("loses nothing when CardMirror opens again in the middle of a call", async () => {
        const { fake } = await synced();
        const saved = structuredClone(fake.lines);
        write("DA", 3, "Put in, and not saved");
        await settle();
        const apply = fake.apply.bind(fake);
        let calls = 0;
        // The first try is never answered, and the next is to the CardMirror after.
        fake.apply = async (...args) => {
            if (calls++ > 0) return apply(...args);
            setTimeout(() => fake.quit(), 100);
            setTimeout(() => fake.restart(saved), 200);
            await new Promise((resolve) => setTimeout(resolve, 2_000));
            return { ok: false, refused: null, problem: "no-answer" };
        };
        write("DA", 0, "Signal, not intent, reworded");
        await settle(30_000);
        expect(calls).toBeGreaterThan(1);
        expect(column("DA")).toContain("Put in, and not saved");
        expect(fake.texts()).toContain("analytic: Put in, and not saved");
        expect(fake.texts()).toContain("analytic: Signal, not intent, reworded");
    });

    it("gives a cell typed after a crash a line of its own", async () => {
        const { sync, fake } = await synced();
        const saved = structuredClone(round());
        write("DA", 3, "Put in and lost here");
        await settle(1_500);
        crash(sync);
        useFlowStore.getState().loadRound(saved);
        write("DA", 3, "Typed there since");
        start(fake);
        await settle();
        running.at(-1)!.answer({ ask: "lines", add: true });
        await settle();
        for (const text of ["Put in and lost here", "Typed there since"]) {
            expect(column("DA")).toContain(text);
            expect(fake.texts()).toContain(`analytic: ${text}`);
        }
    });

    it("gives a cell another name than one CardMirror made that it would not take back", async () => {
        loadPages(PAGE);
        write("DA", 0, "Signal, not intent", { id: "crdt-heal-7" });
        write("DA", 1, "Link---Signaling", { ...marksAt("DA", 1), replyTo: "crdt-heal-7" });
        const { fake } = start();
        await settle();
        expect(status().state).toBe("synced");
        const { id } = marksAt("DA", 0);
        expect(id).not.toBe("crdt-heal-7");
        expect(marksAt("DA", 1).replyTo).toBe(id);
        expect(fake.at(id!).text).toBe("Signal, not intent");
    });
});

describe("stopping", () => {
    it("ends every call and every timer", async () => {
        const { fake, sync } = await synced();
        write("DA", 0, "Unsent", marksAt("DA", 0));
        sync.stop();
        const calls = { ...fake.calls };
        write("DA", 0, "Later", marksAt("DA", 0));
        fake.edit((lines) => void (lines[3].text = "Theirs"));
        await settle(120_000);
        expect(fake.calls).toEqual(calls);
        expect(column("DA")[0]).toBe("Later");
        expect(status()).toEqual({ state: "off" });
        expect(vi.getTimerCount()).toBe(0);
    });

    it("keeps what was agreed on under the round's own key, and out of the flow file", async () => {
        const { fake } = await synced();
        expect(window.localStorage.getItem(`ebb:sync:${round().id}`)).toBeTruthy();
        expect(recall(round().id, fake.doc.id)!.lines).toHaveLength(7);
        expect(JSON.stringify(sheetOf("DA"))).not.toContain("stamp");
    });
});

describe("the same few words, written again", () => {
    const ROWS = off(`| No link | Conceded
                      | Turn    | Not unique
                      | Perm    | Arms sales / Smith 24 {card} {ref=r1}`);
    const typeIn = (
        fake: FakeCardMirror,
        after: string,
        text: string,
        rest: Partial<FakeLine> = {},
    ) =>
        fake.edit((lines) =>
            lines.toSpliced(lines.findIndex((one) => one.text === after) + 1, 0, {
                id: crypto.randomUUID(),
                kind: "analytic",
                text,
                ...rest,
            }),
        );
    const count = (texts: string[], text: string) =>
        texts.filter((one) => one.endsWith(text)).length;
    /** Has the whole speech go in another doc, and the first try at it refused. */
    async function movedOn(fake: FakeCardMirror) {
        let tries = 0;
        fake.trouble = () => (tries++ === 0 ? "refuse" : null);
        fake.mark({ id: "d2", title: "Speech 2NC 12-23 2-05PM.cmir" });
        await settle();
        fake.trouble = () => null;
        expect(fake.texts()).toHaveLength(10);
    }

    it("are another line after the first went in on a second try", async () => {
        const { fake } = await synced(ROWS);
        await movedOn(fake);
        typeIn(fake, "Not unique", "Conceded");
        await settle();
        expect(count(fake.texts(), "Conceded")).toBe(2);
        expect(count(column("DA"), "Conceded")).toBe(2);
    });

    it("are another card, and the first one keeps its text", async () => {
        const { fake } = await synced(ROWS);
        await movedOn(fake);
        await settle(5 * 60_000);
        const jones = { kind: "tag", cite: "Jones 25", body: "jones" } as const;
        typeIn(fake, "Conceded", "Arms sales", jones);
        await settle();
        const bodies = fake.lines.flatMap(({ body }) => body ?? []);
        expect(bodies).toEqual(["jones", "evidence"]);
        expect(column("DA")).toContain("Arms sales\nJones 25");
        expect(column("DA")).toContain("Arms sales\nSmith 24");
    });

    it("are another line after one was put back at the next start", async () => {
        const { fake, sync, idOf } = await synced(ROWS);
        const id = idOf("Conceded");
        sync.stop();
        fake.edit((lines) => lines.filter((one) => one.id !== id));
        start(fake);
        await settle();
        const before = count(fake.texts(), "Conceded");
        typeIn(fake, "Not unique", "Conceded");
        await settle();
        expect(count(fake.texts(), "Conceded")).toBe(before + 1);
        expect(count(column("DA"), "Conceded")).toBe(2);
    });

    it("are another line after CardMirror opened from before the first", async () => {
        const { fake } = await synced(ROWS);
        const saved = structuredClone(fake.lines);
        write("DA", 3, "They dropped it", {});
        await settle();
        fake.quit();
        await settle(1_000);
        fake.restart(saved);
        await settle();
        expect(count(fake.texts(), "They dropped it")).toBe(1);
        typeIn(fake, "Conceded", "They dropped it");
        await settle();
        expect(count(fake.texts(), "They dropped it")).toBe(2);
        expect(count(column("DA"), "They dropped it")).toBe(2);
    });

    it("are two lines when each side got one while nothing was synced", async () => {
        const { fake, sync } = await synced(ROWS);
        sync.stop();
        write("DA", 3, "Dropped", {});
        typeIn(fake, "Conceded", "Dropped");
        start(fake);
        await settle();
        if (question()) running.at(-1)!.answer({ ask: "lines", add: true });
        await settle();
        expect(count(fake.texts(), "Dropped")).toBe(2);
        expect(count(column("DA"), "Dropped")).toBe(2);
    });

    it("are a line of the flow though they open as a number line does", async () => {
        const { fake } = await synced(off("| Condo | Counterinterp"));
        for (const text of ["2AC #1 dropped Condo", "2AC #1 is conceded"]) {
            typeIn(fake, "Counterinterp", text);
            await settle();
            expect(column("DA")).toContain(text);
        }
    });
});

describe("a flow that changes while CardMirror is putting lines in", () => {
    /** Has every change take a while to be made, as a block of cards from a file does. */
    const slow = (fake: FakeCardMirror) => {
        const apply = fake.apply.bind(fake);
        fake.apply = async (...args) => {
            await new Promise((resolve) => setTimeout(resolve, 1_500));
            return apply(...args);
        };
    };
    const cardFrom = (ref: string) => ({
        card: true,
        source: { app: "cardmirror", token: "", key: "", ref } as const,
    });

    it("keeps a cell that was deleted off it, and what another was reworded to", async () => {
        const { fake } = await synced(
            off(
                `| No link | Signal
                 | Turn    | `,
            ),
        );
        for (const i of [0, 1, 2]) {
            const text = `Card number ${i}`;
            fake.files.set(`c${i}`, { kind: "tag", text, cite: `Au${i} 24`, body: `body ${i}` });
        }
        slow(fake);
        for (const i of [0, 1, 2]) {
            write("DA", 1 + i, `Card number ${i}\nAu${i} 24`, cardFrom(`c${i}`));
        }
        await settle(1_200);
        write("DA", 1, null);
        write("DA", 2, "Card one, my words\nAu1 24", marksAt("DA", 2));
        await settle(20_000);
        expect(column("DA")).toEqual([
            "Signal",
            "Card one, my words\nAu1 24",
            "Card number 2\nAu2 24",
        ]);
        const cards = fake.lines.filter(({ body }) => body);
        expect(cards.map(({ text }) => text)).toEqual(["Card one, my words", "Card number 2"]);
    });

    it("keeps the words a cell was given while another one was deleted", async () => {
        const { fake } = await synced(
            off(
                `| No link | Signal
                 | Turn    | Not unique
                 | Perm    | `,
            ),
        );
        slow(fake);
        write("DA", 2, "Perm do both", {});
        write("DA", 3, "Severance is fine", {});
        await settle(1_200);
        write("DA", 2, null);
        write("DA", 3, "Severance is a voter", marksAt("DA", 3));
        await settle(20_000);
        const texts = ["Signal", "Not unique", "Severance is a voter"];
        expect(column("DA")).toEqual(texts);
        const analytics = fake.lines.filter(({ text }) => texts.includes(text));
        expect(analytics.map(({ text }) => text)).toEqual(texts);
    });
});

describe("a hat with an id CardMirror would not take from ebb", () => {
    it("is put in under another once it has gone", async () => {
        loadPages(off("| Condo | Counterinterp"));
        const fake = new FakeCardMirror();
        fake.lines = [{ id: "docx-7", kind: "hat", text: "DA" }];
        start(fake);
        await settle();
        expect(status().state).toBe("synced");
        fake.edit(() => []);
        await settle();
        if (question()) running.at(-1)!.answer({ ask: "gone", remove: true });
        await settle();
        write("DA", 0, "Counterinterp again", {});
        await settle();
        expect(status().state).toBe("synced");
        expect(fake.texts()).toContain("hat: DA");
        expect(fake.texts()).toContain("analytic: Counterinterp again");
    });
});

describe("a line that goes out of the speech and comes back", () => {
    const DA_PAGE = off(
        `| No link | Signal, not intent
         | Turn    | Not unique at all
         | Perm    | `,
    );
    const K_PAGE = off(
        `| Condo     | Counterinterp solves
         | Framework | Our interp first`,
        "K",
    );
    const under = (fake: FakeCardMirror, after: string, one: Partial<FakeLine>) =>
        fake.edit((lines) =>
            lines.toSpliced(lines.findIndex(({ text }) => text === after) + 1, 0, {
                id: crypto.randomUUID(),
                kind: "analytic",
                text: "",
                ...one,
            }),
        );
    const change = (fake: FakeCardMirror, text: string, to: Partial<FakeLine>) =>
        fake.edit(
            (lines) =>
                void Object.assign(
                    lines.find((one) => one.text === text)!,
                    to,
                ),
        );
    /** Crosses a cell out, or puts it back. */
    const kick = (sheet: string, row: number, kicked: boolean) => {
        const { kicked: _kicked, ...marks } = marksAt(sheet, row);
        const text = round().sheets.find(({ id }) => id === sheet)!.data[row][2]!;
        write(sheet, row, text, kicked ? { ...marks, kicked } : marks);
    };
    const bodies = (fake: FakeCardMirror) => fake.lines.flatMap(({ body }) => body ?? []);
    /** Each way for the first line of the K to go out and come back. */
    const WAYS: [string, (sync: SpeechSync, isOut: boolean) => void][] = [
        ["crossed out", (_, isOut) => kick("K", 0, isOut)],
        ["on a page taken out", (sync, isOut) => sync.setPage("K", !isOut)],
    ];

    for (const [how, turn] of WAYS) {
        it(`has the text under it still, ${how}`, async () => {
            const { fake, sync } = await synced(DA_PAGE, K_PAGE);
            change(fake, "Counterinterp solves", { body: "prose of the debater's" });
            change(fake, "2AC #1 [xxx] Condo", { text: "2AC #1 they dropped it Condo" });
            await settle();
            for (const isOut of [true, false]) {
                turn(sync, isOut);
                await settle();
                expect(bodies(fake)).toEqual(["prose of the debater's"]);
                expect(fake.texts()).toContain("analytic: 2AC #1 they dropped it Condo");
            }
            expect(fake.texts()).toHaveLength(14);
            expect(column("K")).toEqual(["Counterinterp solves", "Our interp first"]);
        });

        it(`says what it was reworded to in the doc meanwhile, ${how}`, async () => {
            const { fake, sync } = await synced(DA_PAGE, K_PAGE);
            change(fake, "Counterinterp solves", { highlighted: true });
            await settle();
            turn(sync, true);
            await settle();
            change(fake, "Counterinterp solves", { text: "Counterinterp solves all of it" });
            await settle();
            turn(sync, false);
            await settle();
            expect(fake.texts()).toContain("analytic: Counterinterp solves all of it");
            expect(column("K")).toEqual(["Counterinterp solves all of it", "Our interp first"]);
        });

        it(`is one cell still when an undo in the doc brings its line back, ${how}`, async () => {
            const { fake, sync } = await synced(DA_PAGE, K_PAGE);
            turn(sync, true);
            await settle();
            expect(fake.texts()).not.toContain("analytic: Counterinterp solves");
            fake.undo();
            await settle(20_000);
            expect(status().state).toBe("synced");
            expect(column("K")).toEqual(["Counterinterp solves", "Our interp first"]);
            expect(fake.texts()).toContain("analytic: Counterinterp solves");
            turn(sync, false);
            await settle();
            expect(fake.texts()).toHaveLength(14);
        });
    }

    it("keeps prose that is under a heading ebb would take out", async () => {
        const { fake } = await synced(DA_PAGE);
        change(fake, "AT: 2AC #1---2NC", { body: "prose of the debater's" });
        await settle();
        useFlowStore.setState({ speechHeadings: "none" });
        await settle();
        expect(bodies(fake)).toEqual(["prose of the debater's"]);
        expect(fake.texts()).not.toContain("block: AT: 2AC #2---2NC");
    });

    it("stays in the doc when it was written there, and goes when that is asked for", async () => {
        const { fake } = await synced(DA_PAGE);
        under(fake, "Signal, not intent", { text: "Written in the doc" });
        await settle();
        write("DA", rowOf("DA", "Written in the doc"), null);
        await settle();
        expect(fake.texts()).toContain("analytic: Written in the doc");
        const [said, { action }] = toast.mock.calls.at(-1)!;
        expect(said).toBe('"Written in the doc" is still in the speech doc.');
        action.onClick();
        await settle();
        expect(fake.texts()).not.toContain("analytic: Written in the doc");
    });

    it("does not come on another page's answer for being typed under one that is out", async () => {
        const { fake, sync } = await synced(DA_PAGE, K_PAGE);
        under(fake, "Counterinterp solves", { text: "They dropped this too" });
        sync.setPage("K", false);
        await settle();
        expect(fake.texts()).toContain("analytic: They dropped this too");
        expect([...column("DA"), ...column("K")]).not.toContain("They dropped this too");
        sync.setPage("K", true);
        await settle();
        expect(column("K")).toContain("They dropped this too");
        expect(fake.texts()).toHaveLength(15);
    });

    it("is asked about when an undo of another speech being picked takes others", async () => {
        const { fake, sync } = await synced(
            off(
                `| No link | Signal, not intent | Extend signal
                 | Turn    | Not unique at all  | Extend uniqueness`,
            ),
        );
        sync.setSpeech("1ar");
        await settle();
        expect(column("DA", 3)).toHaveLength(2);
        fake.undo();
        await settle();
        expect(question()).toMatchObject({ ask: "gone", count: 2 });
        sync.answer({ ask: "gone", remove: false });
        await settle();
        expect(status().state).toBe("synced");
        expect(column("DA")).toEqual(["Signal, not intent", "Not unique at all"]);
        expect(column("DA", 3)).toEqual(["Extend signal", "Extend uniqueness"]);
        expect(fake.texts()).toContain("analytic: Extend signal");
    });

    it("is not taken out for what it said before ebb reworded it", async () => {
        const { fake } = await synced(DA_PAGE);
        write("DA", 0, "Signal matters", marksAt("DA", 0));
        while (!fake.texts().includes("analytic: Signal matters")) await settle(20);
        change(fake, "Signal matters", { text: "Signal matters most" });
        kick("DA", 0, true);
        await settle();
        expect(fake.texts()).toContain("analytic: Signal matters most");
    });
});

describe("words that only one side has the newer of", () => {
    const PAIR = off(
        `| No link | Signal, not intent
         | Turn    | Not unique at all`,
    );
    const NEW = "Signal matters more than intent does";

    it("are the flow's when CardMirror opens the doc as it was before", async () => {
        const { fake } = await synced(PAIR);
        const saved = structuredClone(fake.lines);
        write("DA", 0, NEW, marksAt("DA", 0));
        await settle();
        fake.quit();
        await settle(1_000);
        fake.restart(saved);
        await settle();
        expect(column("DA")[0]).toBe(NEW);
        expect(fake.texts()).toContain(`analytic: ${NEW}`);
    });

    it("are the flow's when CardMirror opens a line as it was in the middle of typing it", async () => {
        const { fake } = await synced(PAIR);
        const said = "Not unique at all, and the link turns it";
        fake.edit((lines) =>
            lines.map((line) =>
                line.text === "Not unique at all" ? { ...line, text: said } : line,
            ),
        );
        await settle();
        expect(column("DA")[1]).toBe(said);
        const saved = fake.lines.map((line) =>
            line.text === said ? { ...line, text: "Not unique at all, and the li" } : line,
        );
        fake.quit();
        await settle(1_000);
        fake.restart(saved);
        await settle();
        expect(column("DA")[1]).toBe(said);
        expect(fake.texts()).toContain(`analytic: ${said}`);
    });

    it("are the doc's when it was cut short there while ebb was not looking", async () => {
        const { fake, sync } = await synced(PAIR);
        sync.stop();
        fake.edit((lines) =>
            lines.map((line) =>
                line.text === "Not unique at all" ? { ...line, text: "Not unique" } : line,
            ),
        );
        start(fake);
        await settle();
        expect(column("DA")[1]).toBe("Not unique");
    });

    it("are the flow's when it was reworded while a question was open", async () => {
        loadPages(PAIR);
        const fake = new FakeCardMirror();
        fake.lines = [
            { id: crypto.randomUUID(), kind: "hat", text: "DA" },
            { id: crypto.randomUUID(), kind: "analytic", text: "Signal, not intent" },
            { id: crypto.randomUUID(), kind: "analytic", text: "Something from the coach" },
        ];
        const { sync } = start(fake);
        await settle();
        expect(question()?.ask).toBe("lines");
        write("DA", 0, NEW, marksAt("DA", 0));
        await settle();
        sync.answer({ ask: "lines", add: true });
        await settle();
        expect(column("DA")).toContain(NEW);
        expect(column("DA")).not.toContain("Signal, not intent");
    });

    it("stay beside the others where nothing says which are newer", async () => {
        const { fake, sync } = await synced(PAIR);
        sync.stop();
        window.localStorage.clear();
        write("DA", 0, NEW, marksAt("DA", 0));
        start(fake);
        await settle();
        running.at(-1)!.answer({ ask: "lines", add: true });
        await settle();
        for (const text of [NEW, "Signal, not intent"]) {
            expect(column("DA")).toContain(text);
            expect(fake.texts()).toContain(`analytic: ${text}`);
        }
        expect(column("DA")).toHaveLength(3);
    });

    it("are the flow's after ebb never heard that the doc took the ones before", async () => {
        const { fake } = await synced(PAIR);
        const apply = fake.apply.bind(fake);
        // It is made, and every answer to that is lost.
        fake.apply = async (...args) => {
            await apply(...args);
            return { ok: false, refused: null, problem: "no-answer" };
        };
        write("DA", 0, "Signal matters", marksAt("DA", 0));
        await settle(5_000);
        expect(fake.texts()).toContain("analytic: Signal matters");
        write("DA", 0, NEW, marksAt("DA", 0));
        await settle(30_000);
        fake.apply = apply;
        await settle(20_000);
        expect(column("DA")).toEqual([NEW, "Not unique at all"]);
        expect(fake.texts()).toContain(`analytic: ${NEW}`);
        expect(fake.texts()).toHaveLength(7);
    });

    it("are both sides' when the doc was changed as it refused the flow's", async () => {
        const { fake, idOf } = await synced(PAIR);
        const id = idOf("Signal, not intent");
        let tries = 0;
        fake.trouble = () => {
            if (tries++ > 0) return null;
            fake.edit((lines) => {
                lines.find((one) => one.id === id)!.text = "Signal, not intent ever";
            });
            return "refuse";
        };
        write("DA", 0, "The signal, not intent", marksAt("DA", 0));
        await settle();
        expect(tries).toBeGreaterThan(1);
        expect(column("DA")[0]).toBe("The signal, not intent ever");
        expect(fake.texts()).toContain("analytic: The signal, not intent ever");
    });
});
