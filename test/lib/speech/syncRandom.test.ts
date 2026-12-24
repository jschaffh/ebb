import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({
    toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

import { useFlowStore } from "@/lib/store/useFlowStore";
import { useSpeechSync } from "@/lib/store/useSpeechSync";

import { FakeCardMirror, type FakeLine, type Trouble } from "../../support/fakeCardMirror";
import { everySeed } from "../../support/seeds";
import { randomFrom } from "../../support/speechDoc";
import { diceFrom } from "../../support/speechFlow";
import { TYPED } from "../../support/speechRound";
import { Chaos, expectSame, numbersFor, startingPage } from "../../support/syncChaos";
import { loadPages, round, settle, startSync } from "../../support/syncing";

// A longer run can be split over several at once.
const FROM = Number(process.env.FROM ?? 0);
const SEEDS = Number(process.env.SEEDS ?? 80);
const KNOWN = [
    112, 122, 160, 352, 353, 363, 375, 379, 383, 389, 6000198, 6003080, 6004090, 6005044,
];

vi.setConfig({ testTimeout: 60_000 + SEEDS * 1_000 });

beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
});
afterEach(() => {
    vi.useRealTimers();
    useFlowStore.setState({ round: null });
});

function begin(seed: number) {
    const dice = diceFrom(randomFrom(seed));
    window.localStorage.clear();
    const isTyped = dice.chance(0.3);
    loadPages(startingPage("A", isTyped), startingPage("B", isTyped));
    if (isTyped) useFlowStore.setState({ ...TYPED });
    useFlowStore.setState(numbersFor(seed, isTyped));
    const fake = new FakeCardMirror();
    const chaos = new Chaos(dice, fake);
    chaos.files = dice.chance(0.5);
    chaos.typed = isTyped;
    fake.trouble = () =>
        dice.chance(0.3) ? dice.pick<Trouble>(["refuse", "timeout", "silent", "busy"]) : null;
    return { dice, fake, chaos, sync: startSync(fake).sync };
}

/** Lets everything arrive with nothing going wrong, and answers what is asked. */
async function finish(
    sync: ReturnType<typeof begin>["sync"],
    { fake, chaos }: { fake: FakeCardMirror; chaos: Chaos },
) {
    fake.trouble = () => null;
    chaos.paste();
    for (let i = 0; i < 12; i++) {
        await settle(5_000);
        if (!useSpeechSync.getState().question) break;
        chaos.answer(sync);
    }
    await settle(10_000);
}

describe("both sides edited at once", () => {
    it("end up the same, with no line lost or doubled", async () => {
        await everySeed(
            FROM,
            SEEDS,
            async (seed) => {
                const { dice, fake, chaos, sync } = begin(seed);
                /** Takes a page out of the speech, or puts it back in. */
                const turnPage = (page: string) => {
                    const isIn = useSpeechSync.getState().pages.includes(page);
                    chaos.turned(`page ${page} ${isIn ? "out" : "in"}`);
                    sync.setPage(page, !isIn);
                };
                await settle(dice.upTo(2_000));
                for (let step = 0; step < 14; step++) {
                    if (dice.chance(0.12)) chaos.kick();
                    else if (dice.chance(0.12)) turnPage(dice.pick(["A", "B"]));
                    else if (dice.chance(0.5)) chaos.onFlow();
                    else chaos.inDoc();
                    if (dice.chance(0.7)) await settle(dice.upTo(900));
                    if (dice.chance(0.03)) await settle(dice.pick([70_000, 11 * 60_000]));
                    chaos.answer(sync);
                }
                // Only what is in the speech is on both sides.
                chaos.turned("everything goes back in");
                chaos.unkick();
                for (const page of ["A", "B"]) {
                    if (!useSpeechSync.getState().pages.includes(page)) sync.setPage(page, true);
                }
                await finish(sync, { fake, chaos });
                expect(useSpeechSync.getState().status.state, `seed ${seed}`).toBe("synced");
                expect(
                    fake.refused.filter((why) => why.startsWith("bad")),
                    `seed ${seed}`,
                ).toEqual([]);
                expectSame(chaos, fake, `seed ${seed}`);
                // And stays so, with nothing more to say.
                const sent = fake.applied.length;
                await settle(30_000);
                const more = JSON.stringify(fake.applied.slice(sent), null, 1);
                expect(fake.applied.length, `seed ${seed} ${more} ${chaos.log.join("\n")}`).toBe(
                    sent,
                );
                sync.stop();
            },
            KNOWN,
        );
    });
});

describe("either app quitting in the middle", () => {
    it("loses nothing that was saved and doubles nothing", async () => {
        await everySeed(
            FROM,
            SEEDS,
            async (seed) => {
                const { dice, fake, chaos, sync: first } = begin(seed);
                let sync = first;
                await settle(dice.upTo(4_000));
                /** What was typed after the last save goes with the app. */
                const forget = (before: Set<string>) => {
                    for (const token of before) chaos.deleted.add(token);
                };
                const tokens = () =>
                    new Set(
                        JSON.stringify([round().sheets, fake.lines]).match(/#[A-Za-z]\w*/g) as
                            | string[]
                            | null,
                    );
                for (let step = 0; step < 12; step++) {
                    const saved = structuredClone(round());
                    const lines: FakeLine[] = structuredClone(fake.lines);
                    const before = tokens();
                    if (dice.chance(0.5)) chaos.onFlow();
                    else chaos.inDoc();
                    await settle(dice.upTo(900));
                    chaos.answer(sync);
                    const what = dice.upTo(12);
                    if (what > 1) continue;
                    const since = new Set([...tokens()].filter((token) => !before.has(token)));
                    if (what === 0) {
                        chaos.log.push("ebb crashes");
                        const stored = { ...window.localStorage };
                        sync.stop();
                        window.localStorage.clear();
                        for (const [key, value] of Object.entries(stored)) {
                            window.localStorage.setItem(key, value);
                        }
                        forget(since);
                        useFlowStore.getState().loadRound(saved);
                        chaos.quit();
                        ({ sync } = startSync(fake));
                    } else {
                        chaos.log.push("CardMirror crashes");
                        fake.quit();
                        await settle(dice.upTo(5_000));
                        forget(since);
                        fake.restart(lines);
                        chaos.crashed();
                    }
                }
                await finish(sync, { fake, chaos });
                expect(useSpeechSync.getState().status.state, `seed ${seed}`).toBe("synced");
                expectSame(chaos, fake, `seed ${seed}`);
                sync.stop();
            },
            KNOWN,
        );
    });
});
