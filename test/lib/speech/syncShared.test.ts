/**
 * Two debaters on one flow and one speech doc, each writing on both, with a
 * CardMirror that refuses and times out and two links that drop.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Trouble } from "../../support/fakeCardMirror";
import { everySeed } from "../../support/seeds";
import { randomFrom } from "../../support/speechDoc";
import { diceFrom } from "../../support/speechFlow";
import { roundOf } from "../../support/speechRound";
import {
    expectSame,
    flowCells,
    isSame,
    numbersFor,
    startingPage,
    together,
    tokensIn,
} from "../../support/syncChaos";
import { pairOf } from "../../support/twoComputers";

const FROM = Number(process.env.FROM ?? 0);
const SEEDS = Number(process.env.SEEDS ?? 25);

vi.setConfig({ testTimeout: 60_000 + SEEDS * 1_000 });

beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
});
afterEach(() => {
    vi.useRealTimers();
    vi.doUnmock("sonner");
    vi.doUnmock("@/lib/speech/syncMemory");
    vi.resetModules();
});

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** One stretch of the two of them at work, and what has to be true at the end of it. */
async function work(seed: number): Promise<void> {
    const dice = diceFrom(randomFrom(seed));
    window.localStorage.clear();
    const isTyped = dice.chance(0.3);
    const pages = [startingPage("A", isTyped), startingPage("B", isTyped)];
    const pair = await pairOf(roundOf(...pages), dice, isTyped, numbersFor(seed, isTyped));
    const { a, b } = pair;
    const both = [a, b];
    b.chaos.written = a.chaos.written;
    a.chaos.partner = { ...b.desk, fake: b.fake };
    b.chaos.partner = { ...a.desk, fake: a.fake };
    const trouble = () =>
        dice.chance(0.2) ? dice.pick<Trouble>(["refuse", "timeout", "silent", "busy"]) : null;
    const apart = new Set<string>();
    const noteApart = () => {
        for (const line of a.fake.lines) {
            const other = b.fake.lines.find(({ text }) =>
                tokensIn(text).some((token) => tokensIn(line.text).includes(token)),
            );
            if (!other || other.key === line.key) continue;
            for (const token of tokensIn(line.text)) apart.add(token);
        }
    };
    const log: string[] = [];
    for (const { fake, chaos, name } of both) {
        fake.trouble = trouble;
        chaos.files = true;
        chaos.typed = isTyped;
        chaos.log.push = (...lines) => log.push(...lines.map((l) => `${name}: ${l}`));
    }
    const met = new Set<string>();
    /** Two that say the same in one answer are one line to a computer that first meets them. */
    const start = (one: typeof a) => {
        const isInDoc = one.fake.lines.some(({ text }) => isSame(text));
        if (!met.has(one.name) && isInDoc) for (const { chaos } of both) chaos.same = null;
        one.start();
    };
    const [early, late] = dice.chance(0.5) ? [a, b] : [b, a];
    start(early);
    await pass(dice.upTo(3_000));
    start(late);
    await pass(dice.upTo(2_000));
    for (let step = 0; step < 16; step++) {
        const one = dice.pick(both);
        const lost = both.find((other) => other.status() === "paused" && !pair.ebb.up);
        if (lost && dice.chance(0.2)) {
            log.push(`${lost.name}: sync from here`);
            lost.takeOver();
            await pass(dice.upTo(4_000));
            continue;
        }
        const what = dice.upTo(13);
        if (what === 0) (log.push("ebb link drops"), pair.dropEbb());
        else if (what === 1) (log.push("ebb link mends"), pair.mendEbb());
        else if (what === 2) (log.push("doc link drops"), pair.dropDoc());
        else if (what === 3) (log.push("doc link mends"), pair.mendDoc());
        else if (what === 4) {
            log.push(`${one.name}: ${one.sync ? "stops" : "starts"} syncing`);
            if (one.sync) one.stop();
            else start(one);
        } else if (dice.chance(0.1)) one.chaos.kick();
        else if (what < 9) one.chaos.onFlow();
        else one.chaos.inDoc();
        if (dice.chance(0.8)) await pass(dice.upTo(2_500));
        if (dice.chance(0.03)) await pass(dice.pick([70_000, 11 * 60_000]));
        noteApart();
        for (const one of both) {
            if (["synced", "standby"].includes(one.status())) met.add(one.name);
        }
        for (const { chaos, sync } of both) if (sync) chaos.answer(sync);
    }
    log.push("everything mends");
    pair.mendEbb();
    pair.mendDoc();
    for (const one of both) {
        one.chaos.unkick();
        one.fake.trouble = () => null;
        one.chaos.paste();
        if (!one.sync) start(one);
    }
    for (let i = 0; i < 12; i++) {
        await pass(8_000);
        if (!both.some(({ desk }) => desk.question())) break;
        for (const { chaos, sync } of both) if (sync) chaos.answer(sync);
    }
    await pass(20_000);

    const why = `seed ${seed}`;
    const said = `${why}\n${log.join("\n")}`;
    expect(both.map((one) => one.status()).toSorted(), said).toEqual(["standby", "synced"]);
    expect(a.fake.texts(), said).toEqual(b.fake.texts());
    const cells = both.map(({ desk }) =>
        flowCells(desk).map(({ sheetId, row, id, text }) => [sheetId, row, id, text]),
    );
    expect(cells[0], said).toEqual(cells[1]);
    for (const text of both.flatMap(({ toasts }) => toasts)) {
        // Kept both, and said so.
        const isTwice = text.includes("is in the doc twice");
        // Off the flow and still in the doc, and said so.
        const isLeft = text.includes("still in the speech doc");
        for (const token of tokensIn(text)) {
            if (isTwice) a.chaos.twice.add(token);
            if (isLeft) a.chaos.deleted.add(token);
        }
    }
    // The ones the fake gave another id, for there being two with one.
    const again = a.fake.lines.filter(({ id }) => id.startsWith("dddddddd"));
    for (const { id, text } of again) {
        for (const token of tokensIn(text)) apart.add(token);
        // A number line that was reworded in one copy of the doc is one of the debater's.
        a.chaos.asked.add(id);
    }
    const sameTwice = again.filter(({ text }) => isSame(text)).length;
    const chaos = together(
        log,
        both.map((one) => one.chaos),
    );
    for (const { fake, desk } of both) expectSame({ ...chaos, apart, sameTwice }, fake, why, desk);
    for (const one of both) one.stop();
    await pass(30_000);
}

describe("a flow and a speech doc shared by two", () => {
    it("end up the same on both, with no line lost or doubled", async () => {
        await everySeed(FROM, SEEDS, work, [1128, 6203139]);
    });
});
