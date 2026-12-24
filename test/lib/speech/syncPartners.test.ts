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
    "block: AT: 2AC #1---2NC",
    "analytic: 2AC #1 [xxx] No link",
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
            "block: AT: 2AC #1---2NC",
            "analytic: 2AC #1 [xxx] Perm",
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
                "block: AT: 2AC #2---2NC",
                "analytic: 2AC #2 [xxx] Turn",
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

    const cards = ({ fake }: Computer) =>
        fake.lines.filter(({ text }) => text === "Arms sales signal").map(({ body }) => body);

    it("is waited for in a place that another line had before it", async () => {
        await open(
            off(
                "DA",
                `| No link | Signal, not intent
                 | Turn    |
                 | Perm    | `,
            ),
        );
        a.start();
        await pass();
        put(b, "DA", 1, "Uniqueness overwhelms");
        await pass();
        const { marks } = flowCells(b.desk).find(({ row }) => row === 1)!;
        put(b, "DA", 1, null);
        put(b, "DA", 2, "Uniqueness overwhelms", marks);
        await pass();
        b.fake.files.set("r", CARD);
        put(b, "DA", 1, "Arms sales signal\nSmith 24", cardMarks("r"));
        await pass(3_000);
        expect(cards(a)).toEqual([]);
        b.start();
        await pass(10_000);
        for (const who of [a, b]) expect(cards(who)).toEqual(["evidence"]);
        expect(column(a)).toHaveLength(3);
    });

    for (const late of [4_700, 4_900, 5_000, 5_100, 5_300]) {
        it(`is there once when its computer joins ${late} ms after it was put on the flow`, async () => {
            await open();
            a.start();
            await pass();
            b.fake.files.set("r", CARD);
            put(b, "DA", 1, "Arms sales signal\nSmith 24", cardMarks("r"));
            await pass(late);
            b.start();
            await pass(15_000);
            expect(cards(a)).toHaveLength(1);
            expect(cards(b)).toEqual(cards(a));
            expect(column(a)).toHaveLength(2);
            expect(column(b)).toEqual(column(a));
        });
    }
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

    it("nor a line of theirs on a page that was taken out and put back", async () => {
        await open(DA, off("K", "| Perm | "));
        a.start();
        await pass();
        put(b, "K", 0, "Severance");
        a.sync!.setPage("K", true);
        await pass();
        for (const isIn of [false, true]) {
            a.sync!.setPage("K", isIn);
            await pass();
        }
        expect(a.fake.texts()).toContain("analytic: Severance");
        a.fake.undo();
        await pass();
        expect(column(b)).toContain("Severance");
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

const CARD_ROWS = `| No link | Signal, not intent
    | Turn    |
    | Perm    |
    | Condo   | `;

describe("a doc that is apart when another computer takes the sync over", () => {
    const TEXTS = ["Conceded", "Severance is illegitimate", "Conceded"];

    /** Has lines put in by one computer that the other one's copy of the doc has not had. */
    async function apart(name: "a" | "b"): Promise<{ first: Computer; second: Computer }> {
        await open(off("DA", CARD_ROWS));
        const [first, second] = name === "a" ? [a, b] : [b, a];
        first.start();
        await pass();
        second.start();
        await pass();
        pair.dropDoc();
        TEXTS.forEach((text, i) => put(first, "DA", i + 1, text));
        await pass();
        first.stop();
        await pass(90_000);
        return { first, second };
    }
    const lines = ({ fake }: Computer) =>
        fake.texts().filter((text) => TEXTS.some((one) => text.endsWith(one)));

    for (const name of ["a", "b"] as const) {
        it(`waits for it and has every line once, after ${name}`, async () => {
            const { second } = await apart(name);
            expect(lines(second)).toEqual([]);
            expect(second.status()).toBe("paused");
            pair.mendDoc();
            await pass(20_000);
            expect(second.status()).toBe("synced");
            expect(lines(second)).toEqual(TEXTS.map((text) => `analytic: ${text}`));
            expect(column(second)).toEqual(["Signal, not intent", ...TEXTS]);
        });
    }

    it("goes on when it is told to, and still has every line once in the end", async () => {
        const { first, second } = await apart("a");
        second.sync!.goOn();
        await pass();
        expect(second.status()).toBe("synced");
        expect(lines(second)).toHaveLength(3);
        pair.mendDoc();
        await pass(20_000);
        for (const who of [first, second]) expect(lines(who)).toHaveLength(3);
        expect(second.fake.texts()).toHaveLength(13);
        expect(column(second)).toHaveLength(4);
    });

    it("leaves a card to come from the computer that has its file, and says so", async () => {
        await open();
        a.start();
        await pass();
        b.start();
        await pass();
        await pass(40 * 60_000);
        pair.dropDoc();
        b.fake.files.set("r", CARD);
        put(b, "DA", 1, "Arms sales signal\nSmith 24", cardMarks("r"));
        await pass(20_000);
        expect(a.fake.texts()).not.toContain("tag: Arms sales signal");
        expect(a.toasts.join()).toContain("has not reached it here");
        // Nothing else has to wait.
        put(a, "DA", 0, "Signal, reworded", flowCells(a.desk)[0].marks);
        await pass();
        expect(a.fake.texts()).toContain("analytic: Signal, reworded");
        pair.mendDoc();
        await pass(20_000);
        for (const { fake } of [a, b]) {
            const cards = fake.lines.filter(({ text }) => text === "Arms sales signal");
            expect(cards).toMatchObject([{ body: "evidence" }]);
        }
        expect(column(a)).toHaveLength(2);
    });
});

describe("the same words twice in a doc they share", () => {
    const type = ({ fake }: Computer, after: string, text: string) =>
        fake.edit((lines) =>
            lines.toSpliced(lines.findIndex((line) => line.text === after) + 1, 0, {
                id: crypto.randomUUID(),
                kind: "analytic",
                text,
            }),
        );
    const count = ({ fake }: Computer, text: string) =>
        fake.lines.filter((line) => line.text === text).length;
    async function both(...pages: PageSource[]) {
        await open(...pages);
        a.start();
        await pass();
        b.start();
        await pass();
    }

    it("are two lines, whoever writes the second and wherever", async () => {
        await both(
            off(
                "DA",
                `| No link | Conceded
                 | Turn    | Not unique`,
            ),
        );
        type(b, "Not unique", "Conceded");
        await pass();
        type(a, "Conceded", "Conceded");
        await pass(20_000);
        for (const who of [a, b]) {
            expect(count(who, "Conceded")).toBe(3);
            expect(column(who).filter((text) => text === "Conceded")).toHaveLength(3);
        }
    });

    it("are two lines when the first was reworded before the second was written", async () => {
        await both(off("DA", "| Perm | Perm do both"));
        put(b, "DA", 0, "Perm do the counterplan", flowCells(b.desk)[0].marks);
        await pass(60_000);
        type(a, "Perm do the counterplan", "Perm do both");
        await pass(20_000);
        expect(column(a)).toEqual(["Perm do the counterplan", "Perm do both"]);
        expect(column(b)).toEqual(column(a));
    });

    it("are two lines when one opens as a number line of ebb's does", async () => {
        await both(off("DA", "| Condo | Counterinterp"));
        for (const text of ["2AC #1 dropped Condo", "2AC #1 is conceded"]) {
            type(a, "Counterinterp", text);
            await pass();
            expect(column(b)).toContain(text);
        }
    });
});

describe("with numbers typed", () => {
    it("a partner's rewording stays when a line of the doc goes over it", async () => {
        await open(
            off(
                "DA",
                `| 2AC #1 No link | 2AC #1 Signal, not intent
                 | 2AC #2 Turn    | `,
            ),
        );
        a.start();
        await pass();
        const at = a.fake.lines.findIndex(({ text }) => text.startsWith("2AC #1 [xxx]")) + 1;
        pair.dropEbb();
        put(b, "DA", 0, "2AC #1 Signal, reworded", flowCells(b.desk)[0].marks);
        const over = { id: crypto.randomUUID(), kind: "analytic", text: "Put in over it" } as const;
        a.fake.edit((lines) => lines.toSpliced(at, 0, over));
        await pass();
        pair.mendEbb();
        await pass(10_000);
        for (const who of [a, b]) {
            expect(column(who).join()).toContain("Signal, reworded");
            expect(column(who).join()).toContain("Put in over it");
        }
    });
});

describe("a cut undone just as the one syncing stops", () => {
    it("leaves the line in the doc and on the flow", async () => {
        await open();
        b.start();
        await pass();
        a.start();
        await pass();
        expect(a.status()).toBe("standby");
        a.fake.edit((lines) => lines.filter(({ text }) => text !== "Signal, not intent"));
        while (column(a).length > 0) await pass(20);
        a.fake.undo();
        b.stop();
        await pass(12_000);
        expect(a.status()).toBe("synced");
        expect(a.fake.texts()).toEqual(SPEECH);
        expect(column(a)).toEqual(["Signal, not intent"]);
    });
});

describe("a cell a partner is typing in", () => {
    it("keeps what they type when a line of the doc goes in right over it", async () => {
        await open();
        a.start();
        await pass();
        const above = a.fake.lines.findIndex(({ text }) => text === "2AC #1 [xxx] No link");
        pair.dropEbb();
        put(b, "DA", 0, "Signal, reworded by a partner", flowCells(b.desk)[0].marks);
        put(b, "DA", 1, "typed in a blank cell");
        a.fake.edit((lines) =>
            lines.toSpliced(above + 1, 0, {
                id: crypto.randomUUID(),
                kind: "analytic",
                text: "Put in over the first",
            }),
        );
        await pass();
        expect(column(a)[0]).toBe("Put in over the first");
        pair.mendEbb();
        await pass(10_000);
        for (const who of [a, b]) {
            expect(column(who)).toEqual([
                "Put in over the first",
                "Signal, reworded by a partner",
                "typed in a blank cell",
            ]);
        }
        expect(a.fake.texts()).toContain("analytic: typed in a blank cell");
        expect(a.fake.texts()).toContain("analytic: Signal, reworded by a partner");
    });
});

describe("a line that goes out of a speech two share and comes back", () => {
    const K = off(
        "K",
        `| Condo     | Counterinterp solves
         | Framework | Our interp first
         | Perm      | `,
    );
    const TEXT = "Arms sales signal\nSmith 24";
    async function both(): Promise<void> {
        await open(DA, K);
        b.fake.files.set("r", CARD);
        a.start();
        await pass();
        b.start();
        await pass();
    }
    const marksOf = (who: Computer, text: string) =>
        flowCells(who.desk).find((cell) => cell.text === text)!.marks;
    const linesOf = ({ fake }: Computer, text: string) =>
        fake.lines.filter((line) => line.text === text);

    it("has its card again from the computer with the file", async () => {
        await both();
        put(b, "K", 2, TEXT, cardMarks("r"));
        await pass(12_000);
        const marks = marksOf(b, TEXT);
        const ways: ((isOut: boolean) => void)[] = [
            (isOut) => put(b, "K", 2, TEXT, { ...marks, ...(isOut && { kicked: true }) }),
            (isOut) => a.sync!.setPage("K", !isOut),
            (isOut) => put(b, "K", 2, isOut ? null : TEXT, isOut ? {} : marks),
        ];
        for (const turn of ways) {
            turn(true);
            await pass(10_000);
            expect(linesOf(a, "Arms sales signal")).toEqual([]);
            turn(false);
            await pass(20_000);
            for (const who of [a, b]) {
                expect(linesOf(who, "Arms sales signal")).toMatchObject([{ body: "evidence" }]);
            }
        }
    });

    it("was not deleted when it was the other computer that took it out", async () => {
        await both();
        pair.dropDoc();
        pair.dropEbb();
        a.takeOver();
        b.takeOver();
        await pass(12_000);
        const { marks } = flowCells(b.desk).find(({ text }) => text === "Counterinterp solves")!;
        put(b, "K", 0, "Counterinterp solves", { ...marks, kicked: true });
        await pass();
        expect(linesOf(b, "Counterinterp solves")).toEqual([]);
        put(b, "K", 0, "Counterinterp solves", marks);
        pair.mendEbb();
        pair.mendDoc();
        await pass(30_000);
        for (const who of [a, b]) {
            expect(column(who)).toContain("Counterinterp solves");
            expect(linesOf(who, "Counterinterp solves")).toHaveLength(1);
        }
    });

    it("was not deleted however long that takes to come, with nobody there to say so", async () => {
        await both();
        const text = "Counterinterp solves";
        const marks = marksOf(b, text);
        // The one hosting the flow has the other sync the doc, and cannot see its copy.
        a.stop();
        await pass(10_000);
        a.start();
        await pass();
        expect([a.status(), b.status()]).toEqual(["standby", "synced"]);
        pair.dropDoc();
        put(a, "K", 0, text, { ...marks, kicked: true });
        await pass();
        expect(linesOf(b, text)).toEqual([]);
        expect(linesOf(a, text)).toHaveLength(1);
        b.stop();
        put(a, "K", 0, text, marks);
        await pass(15 * 60_000);
        pair.mendDoc();
        await pass(20_000);
        expect(column(a)).toContain(text);
        expect(linesOf(a, text)).toHaveLength(1);
    });

    it("was not deleted when the one that took it out stopped before putting it back", async () => {
        await both();
        const text = "Counterinterp solves";
        const marks = marksOf(a, text);
        pair.dropEbb();
        put(a, "K", 0, text, { ...marks, kicked: true });
        while (linesOf(b, text).length > 0) await pass(50);
        put(a, "K", 0, text, marks);
        pair.mendEbb();
        // Long enough to say so, and not to have put the line in again.
        while (!b.heardOf("tookOut")) await pass(20);
        expect(linesOf(a, text)).toEqual([]);
        a.stop();
        await pass(30_000);
        for (const who of [a, b]) {
            expect(column(who)).toContain(text);
            expect(linesOf(who, text)).toHaveLength(1);
        }
    });

    it("was not deleted when both start at once and only one knows it took the line out", async () => {
        await both();
        const text = "Counterinterp solves";
        const marks = marksOf(b, text);
        a.stop();
        await pass(10_000);
        pair.dropDoc();
        put(b, "K", 0, text, { ...marks, kicked: true });
        await pass();
        expect(linesOf(b, text)).toEqual([]);
        expect(linesOf(a, text)).toHaveLength(1);
        b.stop();
        put(b, "K", 0, text, marks);
        await pass(20_000);
        a.start();
        // The first has gone over the two, and the other has not said anything yet.
        while (a.status() !== "synced") await pass(10);
        pair.mendDoc();
        await pass(600);
        b.start();
        await pass(20_000);
        for (const who of [a, b]) {
            expect(column(who)).toContain(text);
            expect(linesOf(who, text)).toHaveLength(1);
        }
    });

    it("comes on the flow by a paste though its emptied cell was crossed out", async () => {
        await both();
        const text = "Counterinterp solves";
        const marks = marksOf(b, text);
        pair.dropEbb();
        const [cut] = linesOf(a, text);
        a.fake.edit((lines) => lines.filter((line) => line.id !== cut.id));
        while (column(a).includes(text)) await pass(50);
        put(b, "K", 0, text, { ...marks, kicked: true });
        pair.mendEbb();
        await pass(2_000);
        put(b, "K", 0, column(b).includes(text) ? text : null, marks);
        const { key: _key, ...line } = cut;
        a.fake.edit((lines) => [...lines, { ...line, id: crypto.randomUUID() }]);
        await pass(20_000);
        for (const who of [a, b]) {
            expect(linesOf(who, text)).toHaveLength(1);
            expect(column(who).filter((said) => said === text)).toHaveLength(1);
        }
    });

    it("is one cell still after an undo in the doc", async () => {
        await both();
        a.sync!.setPage("K", false);
        await pass(10_000);
        a.fake.undo();
        await pass(30_000);
        for (const who of [a, b]) expect(column(who)).toHaveLength(3);
    });
});

describe("two who write in one place while they are cut off", () => {
    it("have both lines in the doc, and on the flow of each", async () => {
        await open();
        a.start();
        await pass();
        b.start();
        await pass();
        pair.dropEbb();
        await pass(12_000);
        b.takeOver();
        await pass();
        put(a, "DA", 1, "Uniqueness overwhelms");
        put(b, "DA", 1, "Turns the case");
        await pass(20_000);
        for (const { fake } of [a, b]) {
            expect(fake.texts()).toContain("analytic: Uniqueness overwhelms");
            expect(fake.texts()).toContain("analytic: Turns the case");
        }
        pair.mendEbb();
        await pass(30_000);
        for (const who of [a, b]) {
            expect(column(who).toSorted()).toEqual(
                ["Signal, not intent", "Turns the case", "Uniqueness overwhelms"].toSorted(),
            );
        }
        for (const text of ["Uniqueness overwhelms", "Turns the case"]) {
            expect(a.fake.lines.filter((line) => line.text === text)).toHaveLength(1);
        }
    });
});

describe("a doc reworded while nobody was syncing it", () => {
    it("keeps both wordings, when the one that starts has never synced it", async () => {
        await open();
        a.start();
        await pass();
        a.stop();
        await pass();
        b.fake.edit(
            (lines) =>
                void Object.assign(
                    lines.find(({ text }) => text === "Signal, not intent")!,
                    {
                        text: "Signal matters most",
                    },
                ),
        );
        await pass();
        b.start();
        await pass();
        b.sync!.answer({ ask: "lines", add: true });
        await pass(20_000);
        const texts = ["Signal matters most", "Signal, not intent"];
        expect(column(b).toSorted()).toEqual(texts);
        for (const text of texts) expect(b.fake.texts()).toContain(`analytic: ${text}`);
    });
});

describe("a cell reworded before its name got to the other computer", () => {
    it("has its new words, whether or not the old ones stay beside them", async () => {
        await open();
        a.start();
        await pass();
        b.start();
        await pass();
        put(b, "DA", 1, "Perm do both");
        while (!a.fake.texts().includes("analytic: Perm do both")) await pass(10);
        // Its name is on the way, and it goes no further.
        pair.dropEbb();
        await pass(12_000);
        const named = (who: Computer) =>
            flowCells(who.desk).find(({ text }) => text === "Perm do both")!.marks;
        expect(named(b).id).toBeUndefined();
        put(a, "DA", 1, "Perm do the counterplan", named(a));
        a.stop();
        pair.mendEbb();
        await pass(30_000);
        expect(b.status()).toBe("synced");
        for (const who of [a, b]) {
            expect(column(who)).toContain("Perm do the counterplan");
            expect(who.fake.texts()).toContain("analytic: Perm do the counterplan");
        }
    });
});

describe("a number that a partner's ebb changed", () => {
    it("goes on being changed by the next one to sync", async () => {
        const page = off(
            "DA",
            `| No link | Signal, not intent
             | Turn    | Empirics prove`,
        );
        const settings = { speechNumberLine: "own" as const, argMarker: "" };
        pair = await pairOf(roundOf(page), diceFrom(randomFrom(1)), false, settings);
        ({ a, b } = pair);
        const setNumber = (who: Computer, num: string) => {
            const cell = flowCells(who.desk).find(({ text }) => text === "Empirics prove")!;
            put(who, "DA", 1, "Empirics prove", { ...cell.marks, num });
        };
        a.start();
        await pass();
        b.start();
        await pass();
        expect(b.fake.texts()).toContain("analytic: 2AC #2 [xxx] Empirics prove");
        // Its doc has the new one before its flow does.
        pair.dropEbb();
        setNumber(a, "5");
        await pass(20_000);
        expect(b.fake.texts()).toContain("analytic: 2AC #5 [xxx] Empirics prove");
        pair.mendEbb();
        await pass(20_000);
        a.stop();
        await pass();
        expect(b.status()).toBe("synced");
        setNumber(b, "7");
        await pass();
        expect(b.fake.texts()).toContain("analytic: 2AC #7 [xxx] Empirics prove");
        expect(b.fake.texts()).toContain("block: AT: 2AC #7---2NC");
    });
});
