/**
 * An answer's number in the speech doc: that it looks as it does on the flow, that the
 * debater's own words are after it, and that neither ends up in the other whatever is
 * done to the two at once.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));

import { cardmirrorLive } from "@/lib/bridge/enabled";
import { sharing } from "@/lib/speech/sharing";
import type { SpeechSync } from "@/lib/speech/syncSpeech";
import { useFlowStore } from "@/lib/store/useFlowStore";
import { useSpeechSync } from "@/lib/store/useSpeechSync";

import type { FakeCardMirror } from "../../support/fakeCardMirror";
import { TYPED } from "../../support/speechRound";
import { column, line, loadPages, marksAt, settle, startSync, write } from "../../support/syncing";

vi.mock("@/lib/bridge/enabled", () => ({ cardmirrorLive: vi.fn(() => true) }));

const running: SpeechSync[] = [];
const start = (...args: Parameters<typeof startSync>) => {
    const syncing = startSync(...args);
    running.push(syncing.sync);
    return syncing;
};
const status = () => useSpeechSync.getState().status;

beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
    vi.mocked(cardmirrorLive).mockReturnValue(true);
});
afterEach(() => {
    for (const sync of running.splice(0)) sync.stop();
    useFlowStore.setState({ round: null, speechHeadings: "number", speechNumberLine: "own" });
    useFlowStore.setState({ speechAfterNumber: "[xxx]", speechHeadingText: "", argMarker: "" });
    vi.useRealTimers();
});

const off = (rows: string, title = "DA") => ({ title, group: "neg" as const, rows });
const PAGE = off(`| No link   | Signal, not intent
                  |           | It turns the case
                  | No impact | Empirics prove`);

type Settings = Partial<ReturnType<typeof useFlowStore.getState>>;

async function synced(page = PAGE, settings: Settings = {}) {
    loadPages(page);
    useFlowStore.setState({ speechNumberLine: "own", speechAfterNumber: "", ...settings });
    const syncing = start();
    await settle();
    expect(status().state).toBe("synced");
    return syncing;
}

/** Changes the line that says `text` in the doc. */
const retype = (fake: FakeCardMirror, text: string, to: string) =>
    fake.edit((lines) => {
        lines.find((l) => l.text === text)!.text = to;
    });
const without = (fake: FakeCardMirror, text: string) =>
    fake.edit((lines) => lines.filter((l) => l.text !== text));

describe("an answer's number in the doc", () => {
    it("is in front of the first cell's words, in the format of the flow", async () => {
        const { fake } = await synced(PAGE, { argMarker: "%Speech% #%Number%:" });
        expect(fake.texts()).toEqual([
            "hat: DA",
            "block: AT: 2AC #1---2NC",
            "analytic: 2AC #1: Signal, not intent",
            "analytic: It turns the case",
            "block: AT: 2AC #2---2NC",
            "analytic: 2AC #2: Empirics prove",
        ]);
    });

    it("follows the format when that is changed", async () => {
        const { fake } = await synced();
        useFlowStore.setState({ argMarker: "%Number%." });
        await settle();
        expect(fake.texts()).toContain("analytic: 1. Signal, not intent");
        expect(fake.texts()).toContain("block: AT: 2---2NC");
        expect(column("DA")).toEqual(["Signal, not intent", "It turns the case", "Empirics prove"]);
    });

    it("has a line of its own over a card, whose tag stays as it is", async () => {
        const { fake } = await synced(
            off(`| No link   | Arms sales {card}
                 |           | Signal, not intent`),
            { speechAfterNumber: "[xxx]" },
        );
        expect(fake.texts().slice(2)).toEqual([
            "analytic: 2AC #1 [xxx]",
            "tag: Arms sales",
            "analytic: Signal, not intent",
        ]);
    });

    it("goes under a header, in front of the first line there", async () => {
        const { fake } = await synced(
            off(`| No link   | Link---Signal {block} {block=b}
                 |           | Signal, not intent {block=b}`),
        );
        expect(fake.texts()).toEqual([
            "hat: DA",
            "block: Link---Signal",
            "analytic: 2AC #1 Signal, not intent",
        ]);
    });

    it("moves to the cell that comes to be first, with nothing left on the other", async () => {
        const { fake } = await synced();
        write("DA", 0, "Overview of the link", {});
        write("DA", 1, "Signal, not intent", { ...marksAt("DA", 0), num: "=" });
        await settle();
        expect(fake.texts()).toContain("analytic: 2AC #1 Overview of the link");
        expect(fake.texts()).toContain("analytic: Signal, not intent");
    });

    it("can be with the argument it answers instead, or with nothing", async () => {
        const { fake } = await synced(PAGE, { speechNumberLine: "argument" });
        expect(fake.texts()).toContain("analytic: 2AC #1 No link");
        useFlowStore.setState({ speechNumberLine: "none" });
        await settle();
        expect(fake.texts()).toContain("analytic: 2AC #1");
        expect(fake.texts()).toContain("analytic: Signal, not intent");
        useFlowStore.setState({ speechNumberLine: "own" });
        await settle();
        expect(fake.texts().slice(2, 4)).toEqual([
            "analytic: 2AC #1 Signal, not intent",
            "analytic: It turns the case",
        ]);
    });
});

describe("a change to one of the two", () => {
    it("of the words goes to the cell, without the number", async () => {
        const { fake } = await synced();
        retype(fake, "2AC #1 Signal, not intent", "2AC #1 Signal matters most");
        await settle();
        expect(column("DA")[0]).toBe("Signal matters most");
    });

    it("of what is in front stays in the doc, and goes along when the number changes", async () => {
        const { fake } = await synced(PAGE, { speechAfterNumber: "[xxx]" });
        retype(fake, "2AC #1 [xxx] Signal, not intent", "2AC #1 [start here] Signal, not intent");
        await settle();
        expect(column("DA")[0]).toBe("Signal, not intent");
        write("DA", 0, "Signal, not intent", { ...marksAt("DA", 0), num: "3" });
        await settle();
        expect(fake.texts()).toContain("analytic: 2AC #3 [start here] Signal, not intent");
        // It is the answer's, so it stays when another cell comes first.
        write("DA", 0, "Overview", { num: "3" });
        write("DA", 1, "Signal, not intent", { ...marksAt("DA", 0), num: "=" });
        await settle();
        expect(fake.texts()).toContain("analytic: 2AC #3 [start here] Overview");
    });

    it("that takes the number out is not undone", async () => {
        const { fake } = await synced();
        retype(fake, "2AC #1 Signal, not intent", "Signal, not intent");
        await settle();
        write("DA", 0, "Signal, not intent at all", marksAt("DA", 0));
        await settle();
        expect(fake.texts()).toContain("analytic: Signal, not intent at all");
    });

    it("that types the whole line over leaves it its number", async () => {
        const { fake } = await synced();
        retype(fake, "2AC #1 Signal, not intent", "They have no link");
        await settle();
        expect(column("DA")[0]).toBe("They have no link");
        expect(fake.texts()).toContain("analytic: 2AC #1 They have no link");
    });

    it("that leaves only the number waits for the words", async () => {
        const { fake } = await synced();
        retype(fake, "2AC #1 Signal, not intent", "2AC #1");
        await settle();
        // Other changes go on meanwhile, and none of them ends the sync.
        for (const text of ["one", "two", "three", "four", "five", "six"]) {
            write("DA", 2, `Empirics ${text}`, marksAt("DA", 2));
            await settle(3_000);
        }
        expect(status().state).toBe("synced");
        expect(column("DA")[0]).toBe("Signal, not intent");
        expect(fake.texts()).toContain("analytic: 2AC #1");
        retype(fake, "2AC #1", "2AC #1 Signal is key");
        await settle();
        expect(column("DA")[0]).toBe("Signal is key");
    });
});

describe("both at once", () => {
    it("an undo in the doc brings no number into a cell", async () => {
        const { fake } = await synced(PAGE, { speechAfterNumber: "[xxx]" });
        write("DA", 0, "Overview", {});
        write("DA", 1, "Signal, not intent", { ...marksAt("DA", 0), num: "=" });
        await settle();
        fake.undo();
        await settle();
        for (const said of column("DA")) expect(said).not.toMatch(/2AC|xxx/);
        const numbered = fake.texts().filter((text) => text.includes("2AC #1 [xxx]"));
        expect(numbered).toHaveLength(1);
        expect(numbered[0]).not.toContain("[xxx] [xxx]");
    });

    it("a line deleted in the doc stays so though its number has just changed", async () => {
        const { fake } = await synced();
        // The number goes up on the flow, and the doc has not heard of it yet.
        write("DA", 2, "Empirics prove", { ...marksAt("DA", 2), num: "4" });
        without(fake, "2AC #2 Empirics prove");
        await settle();
        expect(column("DA")).toEqual(["Signal, not intent", "It turns the case"]);
        expect(fake.texts().join()).not.toContain("Empirics");
    });

    it("an answer deleted line by line from the top is gone", async () => {
        const { fake } = await synced();
        without(fake, "2AC #1 Signal, not intent");
        await settle(700);
        fake.edit((lines) => lines.filter(({ text }) => !text.includes("It turns the case")));
        await settle();
        expect(column("DA")).toEqual(["Empirics prove"]);
        expect(fake.texts().join()).not.toContain("turns the case");
    });

    it("a first line typed in the doc with a pause in it has its number at the end", async () => {
        const { fake } = await synced();
        const at = fake.lines.findIndex(({ text }) => text.startsWith("AT: 2AC #1")) + 1;
        const id = crypto.randomUUID();
        fake.edit((lines) => void lines.splice(at, 0, line(id, "Thei")));
        await settle(900);
        fake.edit((lines) => {
            const mine = lines.find((l) => l.id === id)!;
            mine.text = mine.text.replace("Thei", "Their evidence is old");
        });
        await settle();
        expect(column("DA")).toContain("Their evidence is old");
        expect(fake.at(id).text).toBe("2AC #1 Their evidence is old");
        expect(fake.texts()).toContain("analytic: Signal, not intent");
    });

    it("what somebody types that looks like a number is their words", async () => {
        const typed = ["2AC #3 is conceded", "1. Extend the perm", "50 states fail"];
        for (const argMarker of ["", "%Number%.", "(%Number%)", "%Number%"]) {
            const { fake, sync } = await synced(PAGE, { argMarker });
            typed.forEach((text) => {
                fake.edit((lines) => void lines.push(line(crypto.randomUUID(), text)));
            });
            await settle();
            for (const text of typed) {
                expect(column("DA"), argMarker).toContain(text);
                expect(fake.texts().join(), argMarker).toContain(text);
            }
            sync.stop();
            window.localStorage.clear();
        }
    });

    it("a copy of a numbered line has the words alone on the flow", async () => {
        const { fake } = await synced();
        fake.edit(
            (lines) => void lines.push(line(crypto.randomUUID(), "2AC #1 Signal, not intent")),
        );
        await settle();
        expect(column("DA").filter((said) => said === "Signal, not intent")).toHaveLength(2);
    });

    it("a cut and a paste move the cell, and the number stays with the answer", async () => {
        const { fake } = await synced();
        const cut = fake.lines.find(({ text }) => text === "2AC #1 Signal, not intent")!;
        without(fake, cut.text);
        await settle(1_000);
        fake.edit((lines) => void lines.push({ ...cut, id: crypto.randomUUID() }));
        await settle();
        expect(column("DA").filter((said) => said === "Signal, not intent")).toHaveLength(1);
        expect(fake.texts()).toContain("analytic: 2AC #1 It turns the case");
        expect(fake.texts()).toContain("analytic: Signal, not intent");
    });
});

describe("a doc from before", () => {
    it("has its number lines go into the lines under them", async () => {
        const { fake, sync } = await synced(PAGE, { speechNumberLine: "argument" });
        sync.stop();
        useFlowStore.setState({ speechNumberLine: "own" });
        start(fake);
        await settle();
        expect(fake.texts()).toEqual([
            "hat: DA",
            "block: AT: 2AC #1---2NC",
            "analytic: 2AC #1 Signal, not intent",
            "analytic: It turns the case",
            "block: AT: 2AC #2---2NC",
            "analytic: 2AC #2 Empirics prove",
        ]);
    });

    it("keeps a number line somebody wrote on, and only that", async () => {
        const { fake, sync } = await synced(PAGE, { speechNumberLine: "argument" });
        retype(fake, "2AC #1 No link", "2AC #1 read this slowly");
        await settle();
        sync.stop();
        useFlowStore.setState({ speechNumberLine: "own" });
        start(fake);
        await settle();
        expect(fake.texts().slice(2, 4)).toEqual([
            "analytic: 2AC #1 read this slowly",
            "analytic: Signal, not intent",
        ]);
    });

    it("is known on a computer that has no memory of it", async () => {
        const { fake, sync } = await synced(PAGE, { argMarker: "%Speech% #%Number%:" });
        sync.stop();
        window.localStorage.clear();
        useFlowStore.setState({ argMarker: "%Number%." });
        start(fake);
        await settle();
        expect(fake.texts()).toContain("analytic: 1. Signal, not intent");
        expect(column("DA")).toEqual(["Signal, not intent", "It turns the case", "Empirics prove"]);
    });

    it("opened by CardMirror as it was saved has its numbers put right", async () => {
        const { fake } = await synced();
        const saved = structuredClone(fake.lines);
        for (const num of ["3", "4", "5"]) {
            write("DA", 2, "Empirics prove", { ...marksAt("DA", 2), num });
            await settle();
        }
        fake.quit();
        await settle(1_000);
        fake.restart(saved);
        await settle();
        expect(fake.texts()).toContain("analytic: 2AC #5 Empirics prove");
        expect(column("DA")).toHaveLength(3);
    });
});

describe("a partner whose ebb knows nothing of numbers in front of words", () => {
    it("has the number on a line of its own for as long as they have the doc", async () => {
        const older = vi.spyOn(sharing, "hasOlder").mockReturnValue(true);
        const { fake } = await synced();
        expect(fake.texts()).toContain("analytic: 2AC #1 No link");
        expect(fake.texts()).toContain("analytic: Signal, not intent");
        older.mockRestore();
        write("DA", 2, "Empirics prove it");
        await settle();
        expect(fake.texts()).toContain("analytic: 2AC #1 Signal, not intent");
        expect(fake.texts()).toContain("analytic: 2AC #2 Empirics prove it");
        expect(fake.texts()).not.toContain("analytic: 2AC #1 No link");
        expect(column("DA")).toEqual([
            "Signal, not intent",
            "It turns the case",
            "Empirics prove it",
        ]);
    });
});

describe("numbers that are typed", () => {
    const typed = (rows: string) => synced(off(rows), TYPED);

    it("are in the doc as they are in the cell, naming either speech", async () => {
        const { fake } = await typed(`| 2AC #1 No link   | 2AC #1 Signal, not intent
                                      | 2AC #2 No impact | Block #2 Empirics prove`);
        expect(fake.texts()).toContain("analytic: 2AC #1 Signal, not intent");
        expect(fake.texts()).toContain("analytic: Block #2 Empirics prove");
        expect(fake.texts()).toContain("block: AT: 2AC #2---2NC");
    });

    it("have a header made on the flow in place of the heading over them", async () => {
        const { fake } = await typed(`| 2AC #1 No link | Link block {block=own-1} {block}
                                      |                | 2AC #1 Signal, not intent {block=own-1}`);
        expect(fake.texts()).toEqual([
            "hat: DA",
            "block: Link block",
            "analytic: 2AC #1 Signal, not intent",
        ]);
    });
});

describe("what goes after one answer's number", () => {
    it("goes over what the doc was given before that", async () => {
        const { fake } = await synced(PAGE, { speechAfterNumber: "[xxx]" });
        retype(fake, "2AC #1 [xxx] Signal, not intent", "2AC #1 [slow] Signal, not intent");
        await settle();
        write("DA", 0, "Signal, not intent", { ...marksAt("DA", 0), mark: "[fast]" });
        await settle();
        expect(fake.texts()).toContain("analytic: 2AC #1 [fast] Signal, not intent");
        // And what the doc is given after that stays.
        retype(fake, "2AC #1 [fast] Signal, not intent", "2AC #1 [slower] Signal, not intent");
        await settle();
        write("DA", 2, "Empirics prove it", marksAt("DA", 2));
        await settle();
        expect(fake.texts()).toContain("analytic: 2AC #1 [slower] Signal, not intent");
    });

    it("is known for ebb's in a copy of the line", async () => {
        const { fake } = await synced(
            off("| No link | Signal, not intent {mark=slowly}\n| No impact | Empirics prove"),
            { speechAfterNumber: "[xxx]" },
        );
        const copy = "2AC #1 slowly Signal matters the most";
        fake.edit((lines) => void lines.push(line(crypto.randomUUID(), copy)));
        await settle();
        expect(column("DA")).toContain("Signal matters the most");
    });
});

describe("the heading over an answer", () => {
    it.each([
        ["", "AT: 2AC #1---2NC"],
        ["%Block% %Speech% %Number%", "2NC 2AC 1"],
        ["They say: %Argument%", "They say: No link"],
        ["Block to %Argument% (%Number%)", "Block to No link (1)"],
    ])("is written from the debater's own words '%s'", async (speechHeadingText, said) => {
        const { fake } = await synced(PAGE, { speechHeadings: "custom", speechHeadingText });
        expect(fake.texts()[1]).toBe(`block: ${said}`);
        // It still follows the number.
        write("DA", 0, "Signal, not intent", { ...marksAt("DA", 0), num: "2" });
        await settle();
        expect(column("DA")).toHaveLength(3);
        expect(status().state).toBe("synced");
    });

    it("leaves the dashes out with what they are for", async () => {
        const { fake } = await synced(PAGE, {
            speechHeadings: "custom",
            speechBlockName: "none",
        });
        expect(fake.texts()[1]).toBe("block: AT: 2AC #1");
    });
});
