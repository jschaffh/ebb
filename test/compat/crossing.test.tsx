/**
 * What two people do to one column at once, or apart, on real grids.
 *
 * A line that goes missing here goes missing without a word, so every test ends
 * on what is on each screen.
 */

import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { connected, seated, settle, type App, type AppName, type start } from "./apps";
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
