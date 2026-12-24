/**
 * Working on a mounted flow and in the speech doc at once, at random, with a
 * CardMirror that refuses and times out: typing, dragging, undoing and moving
 * between pages on one side, and writing, deleting and undoing on the other.
 */

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({
    toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), info: vi.fn() }),
}));

import HotGrid from "@/components/flow/HotGrid";
import type { CollabOp } from "@/lib/collab/ops";
import { driftedSheetIds } from "@/lib/collab/replica";
import { executeCommand } from "@/lib/commands/commands";
import { commitMarks } from "@/lib/commands/markCommands";
import type { CommandId } from "@/lib/commands/registry";
import { readMarks } from "@/lib/grid/cellMarks";
import { gridCol } from "@/lib/grid/colSpace";
import { getActiveHot } from "@/lib/grid/hotInstance";
import { sameMarks } from "@/lib/grid/metaUndo";
import { useFlowStore } from "@/lib/store/useFlowStore";
import { useSpeechSync } from "@/lib/store/useSpeechSync";

import { handOn, LOWER, transfer, UPPER } from "../../support/dragging";
import { FakeCardMirror, type Trouble } from "../../support/fakeCardMirror";
import { unmountNumbers } from "../../support/numberedPage";
import { randomFrom } from "../../support/speechDoc";
import { diceFrom, type Dice } from "../../support/speechFlow";
import {
    Chaos,
    expectSame,
    flowCells,
    isSame,
    numbersFor,
    tokensIn,
} from "../../support/syncChaos";
import { loadPages, round, settle, startSync } from "../../support/syncing";

const FROM = Number(process.env.FROM ?? 0);
const SEEDS = Number(process.env.SEEDS ?? 4);

vi.setConfig({ testTimeout: 60_000 + SEEDS * 10_000 });
/** The block's column on an offcase page. */
const COL = 2;

const page = (title: string) => ({
    title,
    group: "neg" as const,
    rows: `| No link   | first #${title}0
           | No impact |
           |           | second #${title}1 {card}
           | Turn      | third #${title}2`,
});

function Page() {
    const id = useFlowStore((s) => s.activeSheetId);
    return id ? <HotGrid sheetId={id} pane={1} /> : null;
}

/** Lets time go by with the grid drawing as it does. */
const pass = (ms: number) => act(() => settle(ms));

const grid = () => getActiveHot()!;

async function show(sheetId: string): Promise<void> {
    if (useFlowStore.getState().activeSheetId === sheetId) return;
    act(() => useFlowStore.getState().setActiveSheet(sheetId));
    await pass(50);
}

/** Makes the ops the way a debater would, by what they do on the grid. */
function byHand(ops: CollabOp[]): void {
    act(() => {
        for (const op of ops) {
            if (op.kind === "insertRow") {
                grid().alter("insert_row_above", op.row, 1);
            } else if (op.kind === "cellText") {
                while (op.row >= grid().countRows()) {
                    grid().alter("insert_row_below", grid().countRows() - 1, 1);
                }
                grid().selectCell(op.row, COL);
                grid().setDataAtCell(op.row, COL, op.text, "edit");
            } else if (op.kind === "cellMeta") {
                const meta = readMarks(grid(), op.row, gridCol(COL));
                if (!sameMarks(meta, op.meta)) {
                    commitMarks(grid(), [[op.row, gridCol(COL), op.meta]]);
                }
            }
        }
    });
}

const flowTokens = () => flowCells().flatMap(({ text }) => text.match(/#[A-Za-z]\w*/g) ?? []);

const KEYS: CommandId[] = [
    "edit.undo",
    "edit.undo",
    "edit.redo",
    "cell.insertBelow",
    "cell.numberArg",
    "format.toggleKicked",
    "format.toggleCard",
    "number.raise",
    "number.same",
    "number.none",
    "row.delete",
];

/** Something only a mounted grid can do. */
async function gesture(dice: Dice, chaos: Chaos): Promise<void> {
    await show(dice.pick(["A", "B"]));
    const cells = flowCells().filter(
        ({ sheetId }) => sheetId === useFlowStore.getState().activeSheetId,
    );
    if (cells.length === 0) return;
    const { row, text } = dice.pick(cells);
    const before = flowTokens();
    const same = () => flowCells().filter((cell) => isSame(cell.text)).length;
    const had = same();
    if (dice.chance(0.3)) {
        const to = dice.upTo(Math.min(grid().countRows(), 9));
        const hand = handOn(grid());
        chaos.log.push(`drag "${text}" to ${to}`);
        if (hand.td(row, COL) && hand.td(to, COL)) {
            const dt = hand.grab(row, COL, transfer());
            hand.drop(dt, to, COL, dice.chance(0.5) ? UPPER : LOWER);
        }
        vi.restoreAllMocks();
    } else if (dice.chance(0.25)) {
        chaos.log.push(`open "${text}"`);
        // What is typed goes over whatever was changed there since it was opened.
        for (const token of tokensIn(text)) chaos.anyWords.add(token);
        act(() => {
            grid().selectCell(row, COL);
            grid().getActiveEditor()!.beginEditing();
            grid().getActiveEditor()!.setValue(`${text} typed`);
        });
        await pass(dice.upTo(3_000));
        chaos.log.push("close");
        act(() => grid().getActiveEditor()!.finishEditing(dice.chance(0.3)));
    } else {
        const key = dice.pick(KEYS);
        const said = new Map(flowCells().map((cell) => [tokensIn(cell.text)[0], cell.text]));
        chaos.log.push(`${key} on "${text}"`);
        act(() => {
            grid().selectCell(row, COL);
            executeCommand(key);
        });
        if (key === "edit.undo") {
            for (const cell of flowCells()) {
                const [token] = tokensIn(cell.text);
                if (token && said.get(token) !== cell.text) chaos.anyWords.add(token);
            }
        }
    }
    await pass(50);
    const after = flowTokens();
    for (const token of before) if (!after.includes(token)) chaos.deleted.add(token);
    // Undoing half of a move leaves the cell in both places, which is two lines.
    const twice = after.filter((token, i) => after.indexOf(token) < i);
    for (const token of twice) chaos.twice.add(token);
    // One was undone, crossed out or deleted, or came in from the doc just now.
    if (same() !== had) chaos.same = null;
}

beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
});
afterEach(() => {
    cleanup();
    unmountNumbers();
    vi.useRealTimers();
});

describe("a mounted flow and a speech doc edited at once", () => {
    it("end up the same, with no line lost or doubled", async () => {
        for (let seed = FROM; seed < FROM + SEEDS; seed++) {
            const dice = diceFrom(randomFrom(seed));
            window.localStorage.clear();
            act(() => {
                loadPages(page("A"), page("B"));
                useFlowStore.setState(numbersFor(seed, false));
                useFlowStore.setState({ activeSheetId: "A", splitSheetId: null });
            });
            render(<Page />);
            await pass(200);
            const fake = new FakeCardMirror();
            const chaos = new Chaos(dice, fake);
            chaos.flow = byHand;
            fake.trouble = () =>
                dice.chance(0.3)
                    ? dice.pick<Trouble>(["refuse", "timeout", "silent", "busy"])
                    : null;
            const { sync } = startSync(fake);
            await pass(dice.upTo(2_000));
            for (let step = 0; step < 12; step++) {
                if (dice.chance(0.4)) await gesture(dice, chaos);
                else if (dice.chance(0.5)) {
                    const sheetId = dice.pick(["A", "B"]);
                    await show(sheetId);
                    act(() => chaos.onFlow(sheetId));
                } else act(() => chaos.inDoc());
                if (dice.chance(0.7)) await pass(dice.upTo(900));
                act(() => chaos.answer(sync));
            }
            fake.trouble = () => null;
            act(() => chaos.paste());
            for (let i = 0; i < 12; i++) {
                await pass(5_000);
                if (!useSpeechSync.getState().question) break;
                act(() => chaos.answer(sync));
            }
            await pass(10_000);
            expect(useSpeechSync.getState().status.state, `seed ${seed}`).toBe("synced");
            expectSame(chaos, fake, `seed ${seed}`);
            expect(driftedSheetIds(round()), `seed ${seed}`).toEqual([]);
            act(() => sync.stop());
            cleanup();
        }
    });
});
