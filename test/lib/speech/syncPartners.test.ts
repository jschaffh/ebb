/**
 * What the rules for a speech doc two people share say, one at a time, on two
 * whole copies of ebb.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CollabOp } from "@/lib/collab/ops";
import type { CellMeta } from "@/lib/model/flow";

import { randomFrom } from "../../support/speechDoc";
import { diceFrom } from "../../support/speechFlow";
import { roundOf, type PageSource } from "../../support/speechRound";
import { flowCells } from "../../support/syncChaos";
import { pairOf, type Computer, type Pair } from "../../support/twoComputers";

vi.setConfig({ testTimeout: 30_000 });

const off = (title: string, rows: string): PageSource => ({ title, group: "neg", rows });
const DA = off(
    "DA",
    `| No link | Signal, not intent
     | Turn    | `,
);

let pair: Pair;
let a: Computer;
let b: Computer;

const pass = (ms = 6_000) => vi.advanceTimersByTimeAsync(ms);

async function open(...pages: PageSource[]): Promise<void> {
    pair = await pairOf(roundOf(...(pages.length > 0 ? pages : [DA])), diceFrom(randomFrom(1)));
    ({ a, b } = pair);
}

beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
});
afterEach(async () => {
    a.stop();
    b.stop();
    vi.useRealTimers();
    vi.doUnmock("sonner");
    vi.doUnmock("@/lib/speech/syncMemory");
    vi.resetModules();
});

function put(
    who: Computer,
    sheetId: string,
    row: number,
    text: string | null,
    meta: CellMeta = {},
) {
    const at = { sheetId, col: 2, row };
    const ops: CollabOp[] = [
        { kind: "cellText", ...at, text },
        { kind: "cellMeta", ...at, meta },
    ];
    who.chaos.flow(ops);
}

const SPEECH = [
    "hat: DA",
    "block: AT: 2AC 1---2NC",
    "analytic: 2AC 1 [xxx] No link",
    "analytic: Signal, not intent",
];
const column = (who: Computer) => flowCells(who.desk).map(({ text }) => text);
const cardMarks = (ref: string): CellMeta => ({
    card: true,
    source: { app: "cardmirror", token: "", key: "", ref },
});
const CARD = {
    kind: "tag",
    text: "Arms sales signal",
    cite: "Smith 24",
    body: "evidence",
} as const;

describe("who syncs a shared doc", () => {
    it("is whoever turned it on first, and the other says whose it is", async () => {
        await open();
        b.start();
        await pass();
        a.start();
        await pass();
        expect([a.status(), b.status()]).toEqual(["standby", "synced"]);
        expect(a.by()).toBe("B");
        expect(b.fake.texts()).toEqual(SPEECH);
        expect(a.fake.texts()).toEqual(SPEECH);
        expect(a.fake.applied).toEqual([]);
    });

    it("is the other one once the first stops", async () => {
        await open();
        a.start();
        await pass();
        b.start();
        await pass();
        a.stop();
        await pass();
        expect(b.status()).toBe("synced");
        put(a, "DA", 1, "typed by the one that stopped");
        await pass();
        expect(b.fake.texts()).toContain("analytic: typed by the one that stopped");
        expect(a.fake.texts()).toEqual(b.fake.texts());
    });

    it("is each for their own doc when the docs are not one", async () => {
        await open(DA, off("K", "| Perm | "));
        a.fake.doc = { ...a.fake.doc, shared: undefined };
        b.fake.doc = { ...b.fake.doc, shared: undefined };
        pair.dropDoc();
        a.start();
        b.start();
        await pass();
        put(b, "K", 0, "Severance");
        await pass();
        expect([a.status(), b.status()]).toEqual(["synced", "synced"]);
        // Each has the pages written on from its own computer, and no other's.
        expect(b.fake.texts()).toContain("analytic: Severance");
        expect(a.fake.texts().join()).not.toContain("Severance");
    });

    it("is asked of nobody who only views the flow", async () => {
        await open();
        b.view();
        b.start();
        await pass();
        expect(b.status()).toBe("off");
        expect(b.toasts.join()).toContain("You are viewing this round");
        expect(b.fake.applied).toEqual([]);
    });
});

describe("a computer cut off from the flow", () => {
    it("waits, while the one hosting it goes on", async () => {
        await open();
        b.start();
        await pass();
        a.start();
        await pass();
        pair.dropEbb();
        await pass(12_000);
        expect([a.status(), b.status()]).toEqual(["synced", "paused"]);
        put(b, "DA", 1, "typed while cut off");
        await pass();
        expect(b.fake.texts().join()).not.toContain("typed while cut off");
        pair.mendEbb();
        await pass(12_000);
        expect([a.status(), b.status()]).toEqual(["synced", "standby"]);
        expect(a.fake.texts()).toContain("analytic: typed while cut off");
        expect(column(a)).toEqual(column(b));
    });

    it("goes on when it is told to, with the host gone for good", async () => {
        await open();
        a.start();
        await pass();
        b.start();
        await pass();
        a.stop();
        pair.dropEbb();
        await pass(12_000);
        expect(b.status()).toBe("paused");
        b.takeOver();
        put(b, "DA", 1, "on my own now");
        await pass();
        expect(b.status()).toBe("synced");
        expect(b.fake.texts()).toContain("analytic: on my own now");
    });
});

describe("a page", () => {
    it("joins a shared speech whoever writes on it", async () => {
        await open(DA, off("K", "| Perm | "));
        a.start();
        await pass();
        b.start();
        await pass();
        put(b, "K", 0, "Severance");
        await pass();
        expect(a.fake.texts().slice(4)).toEqual([
            "hat: K",
            "block: AT: 2AC 1---2NC",
            "analytic: 2AC 1 [xxx] Perm",
            "analytic: Severance",
        ]);
    });

    it("stays out when it was taken out, after another computer takes the sync over", async () => {
        await open(DA, off("K", "| Perm | Severance"));
        a.start();
        await pass();
        b.start();
        await pass();
        a.sync!.setPage("K", false);
        await pass(15_000);
        expect(a.fake.texts()).toEqual(SPEECH);
        a.stop();
        await pass(15_000);
        expect(b.status()).toBe("synced");
        expect(b.fake.texts()).toEqual(SPEECH);
        expect(column(b)).toEqual(["Signal, not intent", "Severance"]);
    });
});

describe("a card from a file", () => {
    it("is put in by the computer that has the file", async () => {
        await open();
        a.start();
        await pass();
        b.start();
        await pass();
        b.fake.files.set("r", CARD);
        put(b, "DA", 1, "Arms sales signal\nSmith 24", cardMarks("r"));
        await pass();
        for (const { fake } of [a, b]) {
            expect(fake.texts().slice(4)).toEqual([
                "block: AT: 2AC 2---2NC",
                "analytic: 2AC 2 [xxx] Turn",
                "tag: Arms sales signal",
            ]);
            expect(fake.lines.at(-1)!.body).toBe("evidence");
        }
        expect(a.fake.refused).toEqual([]);
        expect(b.fake.applied).toHaveLength(1);
    });

    it("goes in as its tag after five seconds, and it is said whose computer has it", async () => {
        await open();
        a.start();
        await pass();
        // Their sync is off, so nothing there will put it in.
        put(b, "DA", 1, "Arms sales signal\nSmith 24", cardMarks("r"));
        await pass(4_000);
        expect(a.fake.texts().join()).not.toContain("Arms sales signal");
        await pass(4_000);
        expect(a.fake.texts().at(-1)).toBe("tag: Arms sales signal");
        expect(a.toasts).toContain("A card went in as its tag. Its text is on B's computer.");
    });

    it("goes in as its tag at once in a doc that is this computer's alone", async () => {
        await open();
        a.fake.doc = { ...a.fake.doc, shared: undefined };
        a.start();
        await pass();
        put(b, "DA", 1, "Arms sales signal\nSmith 24", cardMarks("r"));
        await pass(2_000);
        expect(a.fake.texts().at(-1)).toBe("tag: Arms sales signal");
        expect(a.fake.refused).toEqual([]);
    });
});

describe("undo in the doc", () => {
    it("never takes back what a partner did on the flow", async () => {
        await open();
        a.start();
        await pass();
        put(a, "DA", 0, "Signal, reworded here", {
            ...flowCells(a.desk)[0].marks,
        });
        put(b, "DA", 1, "typed by a partner");
        await pass();
        expect(a.fake.texts()).toContain("analytic: Signal, reworded here");
        const theirs = a.fake.applied.filter(({ undo }) => !undo);
        expect(JSON.stringify(theirs)).toContain("typed by a partner");
        expect(JSON.stringify(theirs)).not.toContain("reworded here");

        a.fake.undo();
        await pass();
        expect(a.fake.texts()).toContain("analytic: typed by a partner");
        expect(a.fake.texts()).toContain("analytic: Signal, not intent");
        expect(column(a)).toEqual(["Signal, not intent", "typed by a partner"]);
    });
});

describe("a line that is there twice", () => {
    it("loses the copy without its card", async () => {
        await open();
        a.fake.files.set("r", CARD);
        a.start();
        await pass();
        put(a, "DA", 1, "Arms sales signal\nSmith 24", cardMarks("r"));
        await pass();
        const { id } = a.fake.lines.at(-1)!;
        a.fake.edit((lines) => [
            ...lines.slice(0, 4),
            { id, kind: "tag", text: "Arms sales signal" },
            ...lines.slice(4),
        ]);
        await pass();
        const left = a.fake.lines.filter((line) => line.id === id);
        expect(left.map(({ body }) => body)).toEqual(["evidence"]);
        expect(column(a)).toHaveLength(2);
    });
});
