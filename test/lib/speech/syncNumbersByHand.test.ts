/**
 * What somebody writes around an answer's number in the speech doc, and what undo, a
 * paste or an older save does to it. None of their words go, and the number stays right.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));
vi.mock("@/lib/bridge/enabled", () => ({ cardmirrorLive: vi.fn(() => true) }));

import type { SpeechSync } from "@/lib/speech/syncSpeech";
import { useFlowStore } from "@/lib/store/useFlowStore";
import { useSpeechSync } from "@/lib/store/useSpeechSync";

import type { FakeCardMirror } from "../../support/fakeCardMirror";
import { column, line, loadPages, marksAt, settle, startSync, write } from "../../support/syncing";

const running: SpeechSync[] = [];
const start = (...args: Parameters<typeof startSync>) => {
    const syncing = startSync(...args);
    running.push(syncing.sync);
    return syncing;
};

beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
});
afterEach(() => {
    for (const sync of running.splice(0)) sync.stop();
    useFlowStore.setState({ round: null, speechHeadings: "number", speechNumberLine: "own" });
    useFlowStore.setState({ speechAfterNumber: "[xxx]", speechHeadingText: "", argMarker: "" });
    vi.useRealTimers();
});

const off = (rows: string) => ({ title: "DA", group: "neg" as const, rows });
const PAGE = off(`| No link   | Signal, not intent
                  |           | It turns the case
                  | No impact | Empirics prove`);
type Settings = Partial<ReturnType<typeof useFlowStore.getState>>;

async function synced(page = PAGE, settings: Settings = {}) {
    loadPages(page);
    useFlowStore.setState({ speechNumberLine: "own", speechAfterNumber: "", ...settings });
    const syncing = start();
    await settle();
    expect(useSpeechSync.getState().status.state).toBe("synced");
    return syncing;
}
const retype = (fake: FakeCardMirror, text: string, to: string) =>
    fake.edit((lines) => {
        lines.find((l) => l.text === text)!.text = to;
    });
const said = (fake: FakeCardMirror) => fake.texts().join("\n");
/** Puts a new cell over the first one of the answer, on the flow. */
async function overview() {
    write("DA", 0, "Overview", {});
    write("DA", 1, "Signal, not intent", { ...marksAt("DA", 0), num: "=" });
    await settle();
}

describe("words typed in front of a line that once had a number", () => {
    it("are not deleted", async () => {
        const { fake } = await synced();
        await overview();
        retype(fake, "Signal, not intent", "They concede that Signal, not intent");
        await settle();
        expect(said(fake)).toContain("They concede that Signal, not intent");
        expect(column("DA")).toContain("They concede that Signal, not intent");
    });
    it("are not deleted once the setting puts the number on a line of its own", async () => {
        const { fake } = await synced();
        useFlowStore.setState({ speechNumberLine: "none" });
        await settle();
        retype(fake, "Signal, not intent", "They concede that Signal, not intent");
        await settle();
        expect(said(fake)).toContain("They concede that Signal, not intent");
        expect(column("DA")).toContain("They concede that Signal, not intent");
    });
    it("reach the flow where the number was taken out by hand", async () => {
        const { fake } = await synced();
        retype(fake, "2AC #1 Signal, not intent", "Signal, not intent");
        await settle();
        retype(fake, "Signal, not intent", "They concede that Signal, not intent");
        await settle();
        expect(column("DA")).toContain("They concede that Signal, not intent");
    });
});

describe("a cell that starts with what ebb puts, or once put, in front", () => {
    it("keeps its first word while After the number is typed", async () => {
        await synced(off(`| No link   | A shift in tone is no link`));
        for (const text of ["A", "Answer"]) {
            useFlowStore.setState({ speechAfterNumber: text });
            await settle(1_500);
        }
        await settle();
        expect(column("DA")).toEqual(["A shift in tone is no link"]);
    });
    it("keeps what was typed there by hand since the setting was emptied", async () => {
        await synced(PAGE, { speechAfterNumber: "[start]" });
        useFlowStore.setState({ speechAfterNumber: "" });
        await settle();
        write("DA", 0, "[start] Signal, not intent", marksAt("DA", 0));
        await settle();
        expect(column("DA")[0]).toBe("[start] Signal, not intent");
    });
    it("keeps a number typed on a cell that is not first any more", async () => {
        await synced(PAGE, { argMarker: "%Number%." });
        await overview();
        write("DA", 1, "1. Signal, not intent", marksAt("DA", 1));
        await settle();
        expect(column("DA")).toContain("1. Signal, not intent");
    });
});

describe("undo in the doc", () => {
    it("of a line typed on top of an answer takes it out and leaves the number", async () => {
        const { fake } = await synced();
        const at = fake.lines.findIndex(({ text }) => text.startsWith("AT: 2AC #1")) + 1;
        fake.edit((lines) => {
            lines.splice(at, 0, line(crypto.randomUUID(), "Their evidence is old"));
        });
        await settle();
        for (let i = 0; i < 6; i++) {
            fake.undo();
            await settle(3_000);
            expect(said(fake), `undo ${i + 1}`).toContain("analytic: 2AC #1 ");
            if (!said(fake).includes("Their evidence is old")) return;
        }
        expect(said(fake)).not.toContain("Their evidence is old");
    });
    it("ever gets past what ebb did to the numbers", async () => {
        const { fake } = await synced();
        fake.edit((lines) => void lines.splice(2, 2, lines[3], lines[2]));
        await settle();
        for (let i = 0; i < 8; i++) {
            fake.undo();
            await settle(3_000);
        }
        expect(column("DA")[0]).toBe("Signal, not intent");
    });
    it("nor does an older save opened by CardMirror lose the number", async () => {
        const { fake } = await synced();
        const saved = structuredClone(fake.lines);
        const [one, two] = [marksAt("DA", 0).id!, marksAt("DA", 1).id!];
        write("DA", 0, "It turns the case", { id: two });
        write("DA", 1, "Signal, not intent", { id: one });
        await settle();
        expect(fake.texts()).toContain("analytic: 2AC #1 It turns the case");
        fake.quit();
        await settle(1_000);
        fake.restart(saved);
        await settle();
        expect(said(fake)).toContain("analytic: 2AC #1 ");
    });
    it("nor brings back their words for good, right after the setting was changed", async () => {
        const { fake } = await synced(PAGE, { speechNumberLine: "argument" });
        useFlowStore.setState({ speechNumberLine: "own" });
        await settle();
        fake.undo();
        await settle();
        expect(said(fake)).toContain("analytic: 2AC #1 Signal, not intent");
    });
});

describe("a line taken to another answer in the doc", () => {
    const HEADED = off(`| No link   | Signal, not intent
                        |           | It turns the case
                        | No impact | Impact defense {block} {block=b}
                        |           | Empirics prove {block=b}`);
    it("stays under a header made on the flow", async () => {
        const { fake } = await synced(HEADED);
        fake.edit((lines) => {
            const at = lines.findIndex(({ text }) => text === "It turns the case");
            lines.push(...lines.splice(at, 1));
        });
        await settle();
        expect(fake.texts().at(-1)).toBe("analytic: It turns the case");
        expect(column("DA").at(-1)).toBe("It turns the case");
    });
    it("stays there when it was cut and pasted", async () => {
        const { fake } = await synced(HEADED);
        const cut = fake.lines.find(({ text }) => text === "It turns the case")!;
        fake.edit((lines) => lines.filter(({ id }) => id !== cut.id));
        await settle(3_000);
        fake.edit((lines) => void lines.push({ ...cut, id: crypto.randomUUID() }));
        await settle();
        expect(fake.texts().at(-1)).toBe("analytic: It turns the case");
    });
    it("stays there with headings set to None", async () => {
        const { fake } = await synced(PAGE, { speechHeadings: "none" });
        fake.edit((lines) => {
            const at = lines.findIndex(({ text }) => text === "It turns the case");
            lines.push(...lines.splice(at, 1));
        });
        await settle();
        expect(fake.texts().at(-1)).toBe("analytic: It turns the case");
    });
});

describe("words written after a number in the doc", () => {
    it("are not gone when that answer joins the one above it", async () => {
        const { fake } = await synced(PAGE, { speechAfterNumber: "[xxx]" });
        retype(fake, "2AC #2 [xxx] Empirics prove", "2AC #2 they conceded this Empirics prove");
        await settle();
        write("DA", 2, "Empirics prove", { ...marksAt("DA", 2), num: "=" });
        await settle();
        expect(said(fake) + column("DA").join()).toContain("they conceded this");
    });
});

describe("Enter pressed after a number in the doc", () => {
    it("does not put the line on the flow a second time", async () => {
        const { fake } = await synced();
        fake.edit((lines) => {
            const at = lines.findIndex(({ text }) => text === "2AC #1 Signal, not intent");
            lines[at].text = "2AC #1";
            lines.splice(at + 1, 0, line(crypto.randomUUID(), "Signal, not intent"));
        });
        await settle(60_000);
        expect(column("DA").filter((text) => text === "Signal, not intent")).toHaveLength(1);
    });
});

describe("a line whose number and words were both typed over in the doc", () => {
    it.each([
        ["2AC #5 They have no link", "They have no link"],
        ["2AC 1: They have no link", "They have no link"],
    ])("has no piece of the number in the cell: %s", async (text, words) => {
        const { fake } = await synced();
        retype(fake, "2AC #1 Signal, not intent", text);
        await settle();
        expect(column("DA")[0]).toBe(words);
    });
});

describe("a line somebody starts with just a number, under a card", () => {
    it.each([
        ["", "2AC #1", "2AC #1 and it turns the case"],
        ["%Number%.", "1.", "1. It turns the case"],
    ])("gets on the flow once it has words, format '%s'", async (argMarker, first, whole) => {
        const { fake } = await synced(off(`| No link   | Arms sales {card}`), { argMarker });
        const id = crypto.randomUUID();
        fake.edit((lines) => void lines.push(line(id, first)));
        await settle(1_500);
        fake.edit((lines) => {
            lines.find((l) => l.id === id)!.text = whole;
        });
        await settle(30_000);
        expect(column("DA").join("\n")).toMatch(/turns the case/);
    });
});

describe("a number line from before that ebb leaves in the doc", () => {
    const numbered = (fake: FakeCardMirror) =>
        fake.lines.filter(({ kind, text }) => kind === "analytic" && /^2AC #?1\b/.test(text));
    it("does not have the number there twice, with no memory of the doc", async () => {
        // As the version before wrote it: "2AC 1 [xxx] No link".
        const old = { speechNumberLine: "argument", speechAfterNumber: "[xxx]" } as const;
        const { fake, sync } = await synced(PAGE, { ...old, argMarker: "%Speech% %Number%" });
        sync.stop();
        window.localStorage.clear();
        useFlowStore.setState({ speechNumberLine: "own", argMarker: "" });
        start(fake);
        await settle();
        expect(numbered(fake).map(({ text }) => text)).toHaveLength(1);
    });
    it("nor where it was highlighted", async () => {
        const { fake } = await synced(PAGE, { speechNumberLine: "argument" });
        fake.edit((lines) => {
            lines.find(({ text }) => text === "2AC #1 No link")!.highlighted = true;
        });
        await settle();
        useFlowStore.setState({ speechNumberLine: "own" });
        await settle();
        expect(numbered(fake).map(({ text }) => text)).toHaveLength(1);
    });
});

describe("a first line emptied in the doc and typed again", () => {
    it("still has its number after a pause", async () => {
        const { fake } = await synced();
        const { id } = fake.lines.find(({ text }) => text === "2AC #1 Signal, not intent")!;
        const say = (text: string) =>
            fake.edit((lines) => {
                lines.find((l) => l.id === id)!.text = text;
            });
        say("");
        await settle(1_500);
        say("Perm do both");
        await settle();
        expect(fake.at(id).text).toBe("2AC #1 Perm do both");
    });
});
