/**
 * Changes to a numbered line in the speech doc that come apart: a key taken back, a change
 * CardMirror refuses half way, the two sides changed in the same second, and a line that
 * goes to another answer or page.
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

type Page = Parameters<typeof loadPages>[0];
async function synced(page: Page | Page[] = PAGE, settings: Settings = {}) {
    loadPages(...[page].flat());
    useFlowStore.setState({ speechNumberLine: "own", speechAfterNumber: "", ...settings });
    const syncing = startSync();
    running.push(syncing.sync);
    await settle();
    expect(useSpeechSync.getState().status.state).toBe("synced");
    return syncing;
}
const retype = (fake: FakeCardMirror, text: string, to: string) =>
    fake.edit((lines) => {
        lines.find((l) => l.text === text)!.text = to;
    });

describe("Enter after a number and then taken back", () => {
    const split = (fake: FakeCardMirror) =>
        fake.edit((lines) => {
            const at = lines.findIndex(({ text }) => text === "2AC #1 Signal, not intent");
            lines[at].text = "2AC #1";
            lines.splice(at + 1, 0, line(crypto.randomUUID(), "Signal, not intent"));
        });
    it("leaves the cell on the flow with Backspace", async () => {
        const { fake } = await synced();
        split(fake);
        await settle(1_000);
        fake.edit((lines) => {
            const at = lines.findIndex(({ text }) => text === "2AC #1");
            lines[at].text = "2AC #1 Signal, not intent";
            lines.splice(at + 1, 1);
        });
        await settle();
        expect(fake.texts()).toContain("analytic: 2AC #1 Signal, not intent");
        expect(column("DA")).toContain("Signal, not intent");
    });
    it("leaves the cell on the flow with undo", async () => {
        const { fake } = await synced();
        split(fake);
        await settle(1_000);
        fake.undo();
        await settle();
        expect(fake.texts()).toContain("analytic: 2AC #1 Signal, not intent");
        expect(column("DA")).toContain("Signal, not intent");
    });
});

describe("the space after a number deleted in the doc", () => {
    /** Has the first line of the answer say each of these, with a pause after it. */
    async function typed(fake: FakeCardMirror, ...texts: [string, number][]) {
        const { id } = fake.lines.find(({ text }) => text === "2AC #1 Signal, not intent")!;
        for (const [text, pause] of texts) {
            fake.edit((lines) => {
                lines.find((l) => l.id === id)!.text = text;
            });
            await settle(pause);
        }
    }
    it("and put back brings no number into the cell", async () => {
        const { fake } = await synced();
        await typed(
            fake,
            ["2AC #1Signal, not intent", 1_000],
            ["2AC #1 Signal, not intent", 8_000],
        );
        expect(fake.texts()).toContain("analytic: 2AC #1 Signal, not intent");
        expect(column("DA")[0]).toBe("Signal, not intent");
    });
    it("and then the rest of the number leaves none of it", async () => {
        const { fake } = await synced();
        // Backspace held down waits about half a second after the first letter.
        await typed(fake, ["2AC #1Signal, not intent", 450], ["Signal, not intent", 8_000]);
        expect(column("DA")[0]).toBe("Signal, not intent");
        expect(fake.texts().join("\n")).not.toContain("analytic: 2AC Signal");
    });
});

describe("a change refused half way", () => {
    it("leaves every answer its number when the setting for them changes", async () => {
        const { fake } = await synced(PAGE, { speechNumberLine: "argument" });
        useFlowStore.setState({ speechNumberLine: "own" });
        await settle(300);
        retype(fake, "Signal, not intent", "Signal now, not intent");
        await settle(30_000);
        expect(fake.texts()).toContain("analytic: 2AC #1 Signal now, not intent");
        expect(fake.texts()).toContain("analytic: 2AC #2 Empirics prove");
    });
    it("leaves an answer its number when the card on top of it is deleted on the flow", async () => {
        const { fake } = await synced(
            off(`| No link   | Arms sales {card}
                 |           | Signal, not intent`),
        );
        expect(fake.texts()).toContain("analytic: 2AC #1");
        write("DA", 0, null);
        await settle(300);
        retype(fake, "Signal, not intent", "Signal now, not intent");
        await settle(30_000);
        expect(fake.texts()).toContain("analytic: 2AC #1 Signal now, not intent");
    });
    it("does not take back words typed in the doc", async () => {
        const { fake } = await synced(
            off(`| No link   | Signal, not intent
                 | No impact | Empirics prove
                 | Not key   | It is key`),
        );
        // The answers go up by one on the flow as the debater writes in the doc.
        write("DA", 1, "Empirics prove", { ...marksAt("DA", 1), num: "3" });
        retype(fake, "2AC #2 Empirics prove", "2AC #2 Empirics prove it is slow");
        await settle(255);
        fake.edit((lines) => {
            const last = lines.at(-1)!;
            last.text += " to them";
        });
        await settle(30_000);
        expect(fake.texts().join("\n")).toContain("Empirics prove it is slow");
        expect(column("DA")).toContain("Empirics prove it is slow");
    });
    it("does not take back a line typed over in the doc", async () => {
        const { fake } = await synced();
        retype(fake, "2AC #1 Signal, not intent", "Perm do both");
        let calls = 0;
        fake.trouble = () => (++calls === 1 ? "refuse" : null);
        await settle(30_000);
        expect(fake.texts().join("\n")).toContain("Perm do both");
        expect(column("DA")).toContain("Perm do both");
    });
});

describe("words typed over a number", () => {
    it("are not gone when that answer joins the one above it", async () => {
        const { fake } = await synced();
        retype(fake, "2AC #2 Empirics prove", "They conceded that Empirics prove");
        await settle();
        expect(column("DA")[2]).toBe("They conceded that Empirics prove");
        expect(fake.texts()).toContain("analytic: 2AC #2 They conceded that Empirics prove");
        write("DA", 2, column("DA")[2], { ...marksAt("DA", 2), num: "=" });
        await settle();
        expect(fake.texts()).toContain("analytic: They conceded that Empirics prove");
    });
});

describe("a numbered line taken out from under a header made on the flow", () => {
    it("goes to the answer it was put in and takes nothing of that", async () => {
        const { fake } = await synced(
            off(`| No link   | Signal, not intent
                 |           | It turns the case
                 | No impact | Impact defense {block} {block=own-b}
                 |           | Empirics prove {block=own-b}
                 |           | Impact is slow {block=own-b}`),
        );
        fake.edit((lines) => {
            const at = (words: string) => lines.findIndex(({ text }) => text === words);
            const [cut] = lines.splice(at("2AC #2 Empirics prove"), 1);
            lines.splice(at("2AC #1 Signal, not intent") + 1, 0, cut);
        });
        await settle();
        expect(fake.texts()).toEqual([
            "hat: DA",
            "block: AT: 2AC #1---2NC",
            "analytic: 2AC #1 Signal, not intent",
            "analytic: Empirics prove",
            "analytic: It turns the case",
            "block: Impact defense",
            "analytic: 2AC #2 Impact is slow",
        ]);
    });
});

describe("a first line reworded in the doc and crossed out on the flow", () => {
    it("does not leave the answer's number there twice", async () => {
        const { fake } = await synced();
        retype(fake, "2AC #1 Signal, not intent", "2AC #1 Signal now, not intent");
        await settle();
        write("DA", 0, "Signal now, not intent", { ...marksAt("DA", 0), kicked: true });
        await settle();
        expect(fake.texts().filter((text) => text.startsWith("analytic: 2AC #1"))).toHaveLength(1);
    });
});

describe("words written after an answer's number in the doc", () => {
    const TWO = off(`| No link   | Signal, not intent
                     |           | It turns the case
                     | No impact | Empirics prove
                     |           | Impact is slow`);
    const said = "2AC #2 they conceded this Empirics prove";
    it("are not gone once the line is dragged under another answer there", async () => {
        const { fake } = await synced(PAGE, { speechAfterNumber: "[xxx]" });
        retype(fake, "2AC #2 [xxx] Empirics prove", said);
        await settle();
        fake.edit((lines) => {
            const at = lines.findIndex(({ text }) => text === said);
            const [cut] = lines.splice(at, 1);
            lines.splice(at - 1, 0, cut);
        });
        await settle();
        expect(column("DA").join()).toContain("Empirics prove");
        expect(fake.texts().join("\n") + column("DA").join()).toContain("they conceded this");
    });
    it("nor where the answer is joined to the one above it in the same second", async () => {
        const { fake } = await synced(TWO, { speechAfterNumber: "[xxx]" });
        retype(fake, "2AC #2 [xxx] Empirics prove", said);
        write("DA", 2, "Empirics prove", { ...marksAt("DA", 2), num: "=" });
        await settle();
        expect(fake.texts().join("\n") + column("DA").join()).toContain("they conceded this");
    });
});

describe("a line that is given its own answer's number in the doc", () => {
    it.each([
        ["", "2AC #1 It turns the case"],
        ["%Number%.", "1. It turns the case"],
    ])("has it once on the flow, format '%s'", async (argMarker, text) => {
        const { fake } = await synced(PAGE, { argMarker });
        retype(fake, "It turns the case", text);
        await settle();
        expect(column("DA")[1]).toBe(text);
        retype(fake, text, `${text} for them`);
        await settle();
        expect(column("DA")[1]).toBe(`${text} for them`);
    });
    it("does not take back what is written in the cell after that", async () => {
        const settings = { speechNumberLine: "argument", speechAfterNumber: "[xxx]" } as const;
        const { fake } = await synced(PAGE, settings);
        retype(fake, "Signal, not intent", "2AC #1 they dropped Signal, not intent");
        await settle(300);
        write("DA", 0, `${column("DA")[0]} at all`, marksAt("DA", 0));
        await settle();
        expect(fake.texts().join("\n") + column("DA").join()).toContain("at all");
    });
});

describe("Enter after a number, and a word written on the new line at once", () => {
    it("does not leave the line on the flow a second time", async () => {
        const { fake } = await synced();
        fake.edit((lines) => {
            const at = lines.findIndex(({ text }) => text === "2AC #1 Signal, not intent");
            lines[at].text = "2AC #1";
            lines.splice(at + 1, 0, line(crypto.randomUUID(), "Extend Signal, not intent"));
        });
        await settle(60_000);
        expect(column("DA").filter((text) => text.includes("Signal, not intent"))).toHaveLength(1);
    });
});

describe("what an extension is called in the doc", () => {
    const CASE = (more: string) => ({
        title: "DA",
        group: "aff" as const,
        rows: `adv | No solvency {id=a1} | Yes | Extend solvency {extended} {extendOf=a1} {id=e1}${more}`,
    });
    const other = "\nx | No link {id=a2} | No | Extend link {extended} {extendOf=a2} {id=e2}";
    it.each([
        ["alone", ""],
        ["beside another", other],
    ])("stays out once it is deleted there, %s", async (_, more) => {
        const { fake } = await synced(CASE(more), { labelBlockExtensions: true });
        retype(fake, "Extend 1NC #1: Extend solvency", "Extend solvency");
        await settle();
        expect(fake.texts()).toContain("analytic: Extend solvency");
        useFlowStore.setState({ labelBlockExtensions: false });
    });
});

describe("a line written in the doc and made a header on the flow", () => {
    it("is there in place of the heading over the answer", async () => {
        const { fake } = await synced();
        fake.edit((lines) => void lines.splice(2, 0, line(crypto.randomUUID(), "Link block")));
        await settle();
        expect(fake.texts()).toContain("block: AT: 2AC #1---2NC");
        write("DA", 0, "Link block", { ...marksAt("DA", 0), kind: "block", block: "own-1" });
        write("DA", 1, "Signal, not intent", { ...marksAt("DA", 1), block: "own-1" });
        await settle();
        const headings = fake.texts().filter((text) => text.startsWith("block: "));
        expect(headings).toHaveLength(2);
    });
});

describe("the first line of an answer dragged to another page, with headings set to None", () => {
    it("is on that page on the flow, and takes no other line along in the doc", async () => {
        const CP = { title: "CP", group: "neg" as const };
        const { fake } = await synced(
            [
                PAGE,
                { ...CP, rows: "| Perm | Perm fails\n | | It links more\n | No solve | It solves" },
            ],
            { speechHeadings: "none" },
        );
        fake.edit((lines) => {
            const at = (words: string) => lines.findIndex(({ text }) => text === words);
            const [cut] = lines.splice(at("2AC #1 Perm fails"), 1);
            lines.splice(at("2AC #1 Signal, not intent") + 1, 0, cut);
        });
        await settle();
        const texts = fake.texts();
        expect(texts.findIndex((text) => text.includes("It links more"))).toBeGreaterThan(
            texts.indexOf("hat: CP"),
        );
        expect(column("DA")).toContain("Perm fails");
    });
});
