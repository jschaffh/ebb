/**
 * What two people do to one column at once, or apart, on real grids.
 *
 * A line that goes missing here goes missing without a word, so every test ends
 * on what is on each screen.
 */

import { act } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    connected,
    pause,
    seated,
    settle,
    until,
    type App,
    type AppName,
    type start,
} from "./apps";
import { createNet } from "./net";

const HOST = "a".repeat(64);
const GUEST = "b".repeat(64);

const LINES = ["one", "two", "three", "four"];

/** What the corner has said since the test began. */
let said: string[] = [];
beforeEach(() => {
    said = [];
    vi.spyOn(toast, "warning").mockImplementation((message) => {
        said.push(String(message));
        return "";
    });
});
afterEach(() => void vi.restoreAllMocks());

/** A column's lines, without the blanks under the last of them. */
function lines(app: App, col = 0): (string | null)[] {
    const all = app.column(col).map((text) => text || null);
    return all.slice(0, all.findLastIndex((text) => text !== null) + 1);
}

/** Two people in one round with four lines in it. */
async function together(seat: typeof start, hosting: AppName, joining: AppName) {
    const net = createNet();
    const a = await seat(hosting, HOST, net);
    const b = await seat(joining, GUEST, net);
    const mine = await a.create();
    for (const [row, line] of LINES.entries()) await a.type(row, 0, line);
    const theirs = await b.join(await a.share());
    await connected(a, b);
    await settle(net);
    said = [];
    return { net, a, b, mine, theirs };
}

const PAIRS = [
    ["plus", "plus"],
    ["plus", "ebb"],
    ["ebb", "plus"],
] as const;

describe("a line opened between two that were typed at one place", () => {
    it.each(PAIRS)("goes on neither of them, by %s with %s", (one, other) =>
        seated(async (seat) => {
            const { net, a, b } = await together(seat, one, other);
            net.hold();
            await a.type(4, 0, "five, by A");
            await b.type(4, 0, "five, by B");
            net.letGo();
            await settle(net);
            const five = lines(a).slice(4);
            expect(five.toSorted()).toEqual(["five, by A", "five, by B"]);

            await a.run("cell.insert", 5, 0);
            await a.type(5, 0, "between");
            await a.run("row.insertAbove", 5, 0);
            await a.type(5, 0, "and a row");
            await settle(net);
            const all = [...LINES, five[0], "and a row", "between", five[1]];
            for (const app of [a, b]) expect(lines(app)).toEqual(all);
        }),
    );
});

describe("a cell moved while the partner is in the column", () => {
    /** Picks up the cell and takes it down, without putting it down yet. */
    async function carry(app: App, row: number, down: number): Promise<void> {
        await app.run("cell.move", row, 0);
        for (let i = 0; i < down; i++) await app.press("ArrowDown");
    }

    it.each([
        ["plus", "plus"],
        ["plus", "ebb"],
    ] as const)("costs neither a line, moved in %s with %s", (one, other) =>
        seated(async (seat) => {
            const { net, a, b } = await together(seat, one, other);
            net.hold();
            await carry(a, 0, 2);
            await a.press("Enter");
            await b.type(1, 0, "two, by B");
            await b.type(4, 0, "five, by B");
            net.letGo();
            await settle(net);
            const all = ["two, by B", "three", "one", "four", "five, by B"];
            for (const app of [a, b]) expect(lines(app)).toEqual(all);
            // Nothing of theirs was lost, so there is nothing to tell them.
            expect(said).toEqual([]);
        }),
    );

    it.each([
        ["put down", "Enter", "plus"],
        ["put down", "Enter", "ebb"],
        ["let go", "Escape", "plus"],
    ] as const)("keeps what they typed before it was %s (%s, with %s)", (_, key, other) =>
        seated(async (seat) => {
            const { net, a, b } = await together(seat, "plus", other);
            await carry(a, 0, 1);
            await b.type(4, 0, "five, by B");
            await b.type(2, 0, "three, by B");
            await settle(net);
            await a.press(key);
            await settle(net);
            const top = key === "Enter" ? ["two", "one"] : ["one", "two"];
            for (const app of [a, b]) {
                expect(lines(app)).toEqual([...top, "three, by B", "four", "five, by B"]);
            }
        }),
    );
});

describe("a flow that was sent over and flowed on before it was shared", () => {
    it.each(["plus", "ebb"] as const)("is the host's round on both screens, hosted on %s", (one) =>
        seated(async (seat) => {
            const net = createNet();
            const a = await seat(one, HOST, net);
            const b = await seat("plus", GUEST, net);
            for (const app of [a, b]) app.sharing(false);
            const path = await a.create();
            for (const [row, line] of LINES.entries()) await a.type(row, 0, line);
            await a.type(0, 1, "answer to one");
            await a.close();
            b.files.set(path, a.files.get(path)!);
            await b.open(path);
            await b.type(4, 0, "only in B's copy");
            await b.close();

            await a.open(path);
            await a.type(1, 1, "answer to two");
            await a.run("cell.insert", 1, 0);
            await a.type(1, 0, "between");
            await a.close();
            for (const app of [a, b]) app.sharing(true);
            await a.open(path);
            const joined = await b.join(await a.share());
            await connected(a, b);
            await settle(net);

            const flowed = ["one", "between", "two", "three", "four"];
            for (const app of [a, b]) {
                expect(lines(app)).toEqual(flowed);
                expect(lines(app, 1)).toEqual(["answer to one", "answer to two"]);
            }
            await b.type(3, 0, "three, by B");
            await settle(net);
            expect(lines(a)).toEqual(["one", "between", "two", "three, by B", "four"]);
            // What was only in the copy B had is still in it.
            expect(joined).not.toBe(path);
            expect(b.files.get(path)).toContain("only in B's copy");
        }),
    );
});

describe("a flow closed to the start screen and opened again", () => {
    it.each(["plus", "ebb"] as const)("has what a partner on %s typed meanwhile", (other) =>
        seated(async (seat) => {
            const { net, a, b, mine } = await together(seat, "plus", other);
            await a.toStart();
            await settle(net);
            expect(b.peers()).toHaveLength(0);
            await b.type(4, 0, "typed while A was out");
            await a.open(mine);
            await connected(a, b);
            await settle(net);
            await b.type(5, 0, "and after");
            await settle(net);
            const all = [...LINES, "typed while A was out", "and after"];
            for (const app of [a, b]) expect(lines(app)).toEqual(all);
        }),
    );
});

describe("two rounds started from one flow", () => {
    it.each(["plus", "ebb"] as const)("stay two with one partner, who is on %s", (other) =>
        seated(async (seat) => {
            const net = createNet();
            const a = await seat("plus", HOST, net);
            const b = await seat(other, GUEST, net);
            const start = await a.create();
            await a.type(0, 0, "Same shell every round");
            await a.save();

            const paths = ["/flows/round 1.ebb", "/flows/round 2.ebb"];
            for (const [i, path] of paths.entries()) {
                await a.openAlone(start);
                await a.saveAs(path);
                await a.type(1, 0, `Typed in round ${i + 1}`);
                const theirs = await b.join(await a.share());
                await connected(a, b);
                await b.type(2, 0, `By B in round ${i + 1}`);
                await settle(net);
                for (const app of [a, b]) {
                    const words = [`Typed in round ${i + 1}`, `By B in round ${i + 1}`];
                    expect(lines(app)).toEqual(["Same shell every round", ...words]);
                }
                await b.close();
                await a.close();
                paths[i] = theirs;
            }
            expect(paths[0]).not.toBe(paths[1]);
            expect(b.files.get(paths[0])).not.toContain("round 2");
            expect(a.files.get(start)).not.toContain("Typed in");
        }),
    );

    it("stay two where both files had one id to begin with", () =>
        seated(async (seat) => {
            const { net, a, b, mine } = await together(seat, "plus", "ebb");
            await a.save();
            await b.close();
            await a.toStart();
            // A copy made in Finder, or by an ebb, which is then worked on by itself.
            const copy = "/flows/copy.ebb";
            a.files.set(copy, a.files.get(mine)!.replace("three", "third, in the copy"));
            await a.open(copy);
            await a.type(4, 0, "only in the copy");
            await b.join(await a.share());
            await connected(a, b);
            await settle(net);
            const all = ["one", "two", "third, in the copy", "four", "only in the copy"];
            for (const app of [a, b]) expect(lines(app)).toEqual(all);
            await a.save();
            await a.toStart();
            await a.openAlone(mine);
            expect(lines(a)).toEqual(LINES);
        }));
});

describe("two people who write in one blank cell while they are not connected", () => {
    it.each(PAIRS)("keep both lines, %s hosting %s", (hosting, joining) =>
        seated(async (seat) => {
            const { net, a, b, mine, theirs } = await together(seat, hosting, joining);
            // The rows over it are blank cells that both of them have.
            await a.type(2, 1, "answer to three");
            await settle(net);
            await b.close();
            await a.close();
            await a.openAlone(mine);
            await a.type(0, 1, "no link, says A");
            await a.close();
            await b.openAlone(theirs);
            await b.type(0, 1, "turn the impact");
            await b.type(3, 0, "four, reworded");
            await b.close();

            said = [];
            await a.open(mine);
            await b.open(theirs);
            await connected(a, b);
            await settle(net);
            for (const app of [a, b]) {
                expect(lines(app, 1).toSorted()).toEqual(
                    ["answer to three", "no link, says A", "turn the impact", null].toSorted(),
                );
                expect(lines(app)).toEqual(["one", "two", "three", "four, reworded"]);
            }
            expect(lines(a, 1)).toEqual(lines(b, 1));
            expect(said.join()).toContain("both wrote in one cell");

            // It is settled, and coming back again adds nothing.
            net.cut(HOST, GUEST);
            await connected(a, b);
            await settle(net);
            for (const app of [a, b]) expect(lines(app, 1)).toHaveLength(4);
        }),
    );
});

describe("two versions of one file, with a partner on ebb", () => {
    /** One flow on both machines, before anybody has shared it. */
    async function sentOver(seat: typeof start) {
        const net = createNet();
        const a = await seat("plus", HOST, net);
        const b = await seat("ebb", GUEST, net);
        for (const app of [a, b]) app.sharing(false);
        const path = await a.create();
        for (const [row, line] of LINES.entries()) await a.type(row, 0, line);
        await a.type(1, 1, "answer to two");
        await a.save();
        await a.toStart();
        b.files.set(path, a.files.get(path)!);
        const share = async () => {
            for (const app of [a, b]) app.sharing(true);
            // ebb connects only where the round was on screen when the code was typed.
            await b.openAlone(path);
            await a.openAlone(path);
            await b.join(await a.share());
            await settle(net);
        };
        return { net, a, b, path, share };
    }

    it.each(["a", "b"] as const)("are one again where only one was flowed on: %s", (who) =>
        seated(async (seat) => {
            const { net, a, b, path, share } = await sentOver(seat);
            const on = who === "a" ? a : b;
            await on.open(path);
            await on.type(4, 0, "flowed on");
            await on.type(0, 1, "answer to one");
            await on.save();
            await on.close();
            await share();
            await connected(a, b);
            await settle(net);
            for (const app of [a, b]) {
                expect(lines(app)).toEqual([...LINES, "flowed on"]);
                expect(lines(app, 1)).toEqual(["answer to one", "answer to two"]);
            }
            await b.type(5, 0, "together");
            await settle(net);
            expect(lines(a)).toEqual([...LINES, "flowed on", "together"]);
        }),
    );

    it("are not shared where a line is different, and the host is told", () =>
        seated(async (seat) => {
            const { a, b, path, share } = await sentOver(seat);
            await b.open(path);
            await b.run("cell.insert", 1, 0);
            await b.type(1, 0, "between, by B");
            await b.save();
            await b.close();
            await share();
            await pause(300);
            expect(said.join()).toContain("has another version of this flow");
            expect(a.peers()).toHaveLength(0);
            expect(b.peers()).toHaveLength(0);
            expect(lines(a)).toEqual(LINES);
            expect(lines(b)).toEqual(["one", "between, by B", "two", "three", "four"]);

            // With their own copy out of the way they get the round.
            await b.close();
            const own = b.files.get(path)!;
            b.files.delete(path);
            const joined = await b.join(await a.share());
            await b.openAlone(joined);
            await b.join(await a.share());
            await connected(a, b);
            await settle(createNet());
            expect(lines(b)).toEqual(LINES);
            expect(own).toContain("between, by B");
        }));
});

describe("a round taken from ebb to ebb+ while a partner on ebb still has it open", () => {
    it("says what they have to do, and connects them once they have", () =>
        seated(async (seat) => {
            const { net, a, b, mine } = await together(seat, "ebb", "ebb");
            await a.close();
            await settle(net);
            const me = await seat("plus", "c".repeat(64), net, a);
            await me.openAlone(mine);
            await b.join(await me.share());
            await until(() => said.length > 0);
            expect(said.join()).toContain("press End session in ebb");
            await act(() => b.at.runtime.endSession());
            await b.join(await me.share());
            await connected(me, b);
            await b.type(4, 0, "and on");
            await settle(net);
            expect(lines(me)).toEqual([...LINES, "and on"]);
        }));
});
