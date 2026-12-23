import { act, render, waitFor } from "@testing-library/react";
import type Handsontable from "handsontable";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({
    toast: Object.assign(() => {}, {
        warning: () => {},
        error: () => {},
        success: () => {},
        info: () => {},
    }),
}));

import HotGrid from "@/components/flow/HotGrid";
import { seedDoc } from "@/lib/collab/doc";
import { hashText } from "@/lib/collab/hash";
import { applyOp, type CollabOp, type OpContext } from "@/lib/collab/ops";
import { getReplica } from "@/lib/collab/replica";
import { applyRemoteDoc } from "@/lib/collab/runtime";
import { createClock } from "@/lib/collab/stamp";
import type { CollabDoc } from "@/lib/collab/types";
import { executeCommand } from "@/lib/commands/commands";
import { getActiveHot, textareaOf } from "@/lib/grid/hotInstance";
import { setCursorHandler, type HeldCell } from "@/lib/grid/presenceBridge";
import type { TextRun } from "@/lib/grid/textRuns";
import { makeFlowRound, makeFlowSheet, type FlowRound } from "@/lib/model/flow";
import { useFlowStore } from "@/lib/store/useFlowStore";

// A real Handsontable over a 250-row sheet, twice per test. Slow on purpose,
// and slower under a parallel suite, so the ceiling reflects the work.
vi.setConfig({ testTimeout: 30_000 });

let round: FlowRound;
let sheetId: string;

/** What the partner sends: their replica of the same file, plus their writes. */
function fromSam(...ops: CollabOp[]): CollabDoc {
    let t = 5_000;
    const ctx: OpContext = { actor: "sam", clock: createClock("sam", () => t++) };
    let doc = seedDoc(round);
    for (const op of ops) doc = applyOp(doc, op, ctx);
    return doc;
}

async function mount() {
    render(<HotGrid sheetId={sheetId} pane={1} />);
    await waitFor(() => expect(getActiveHot()).not.toBeNull());
    const hot = getActiveHot()!;
    await waitFor(() => expect(hot.getDataAtCell(0, 0)).toBe("perm"));
    return hot;
}

beforeEach(() => {
    round = makeFlowRound({});
    const sheet = round.sheets.find((s) => s.kind !== "cx")!;
    sheet.data = [
        ["perm", "link"],
        ["cap bad", "turn"],
    ];
    sheetId = sheet.id;
    useFlowStore.setState({ collabEnabled: true });
    useFlowStore.getState().loadRound(round, { activeSheetId: sheetId });
});

describe("a partner's change on the live grid", () => {
    it("shows their text without being asked to reload", async () => {
        const hot = await mount();
        applyRemoteDoc(
            round,
            fromSam({ kind: "cellText", sheetId, col: 1, row: 1, text: "no turn" }),
        );
        await waitFor(() => expect(hot.getDataAtCell(1, 1)).toBe("no turn"));
        expect(hot.getDataAtCell(0, 0)).toBe("perm");
    });

    it("does not push the grid back over the replica it came from", async () => {
        const hot = await mount();
        applyRemoteDoc(
            round,
            fromSam({ kind: "cellText", sheetId, col: 0, row: 0, text: "theirs" }),
        );
        await waitFor(() => expect(hot.getDataAtCell(0, 0)).toBe("theirs"));

        const sheet = useFlowStore.getState().round!.sheets.find((s) => s.id === sheetId)!;
        expect(sheet.data[0][0]).toBe("theirs");
        // The write must not have been recorded as this machine's own edit, or
        // the partner would get their own text back stamped by us.
        const cells = Object.values(getReplica()!.sheets[sheetId].cells);
        expect(cells.find((c) => c.text === "theirs")!.textStamp.actor).toBe("sam");
    });

    it("carries a partner's row insert down the column", async () => {
        const hot = await mount();
        applyRemoteDoc(
            round,
            fromSam(
                { kind: "insertCell", sheetId, col: 0, row: 0 },
                { kind: "cellText", sheetId, col: 0, row: 0, text: "extend" },
            ),
        );
        await waitFor(() => expect(hot.getDataAtCell(0, 0)).toBe("extend"));
        expect(hot.getDataAtCell(1, 0)).toBe("perm");
        expect(hot.getDataAtCell(2, 0)).toBe("cap bad");
        // The neighbouring column never moved.
        expect(hot.getDataAtCell(0, 1)).toBe("link");
    });

    it("leaves the cell under an open editor alone", async () => {
        const hot = await mount();
        hot.selectCell(0, 0);
        hot.getActiveEditor()!.beginEditing();
        hot.getActiveEditor()!.setValue("mine, still typing");

        applyRemoteDoc(
            round,
            fromSam(
                { kind: "cellText", sheetId, col: 0, row: 0, text: "theirs" },
                { kind: "cellText", sheetId, col: 0, row: 1, text: "also theirs" },
            ),
        );
        await waitFor(() => expect(hot.getDataAtCell(1, 0)).toBe("also theirs"));
        expect(hot.getActiveEditor()!.getValue()).toBe("mine, still typing");
    });

    /**
     * Holding a cell back under an open editor is only half the rule: the text
     * has to land once the editor is gone. Escape is what proves it, because
     * it abandons the edit and moves nothing, so nothing else announces the
     * close. Left held, the grid keeps the line that was there before the
     * partner wrote, and the next snapshot pushes that back over their text.
     */
    it("lands a held-back cell the moment the editor is abandoned", async () => {
        const hot = await mount();
        hot.selectCell(0, 0);
        hot.getActiveEditor()!.beginEditing();
        hot.getActiveEditor()!.setValue("mine, still typing");

        applyRemoteDoc(
            round,
            fromSam(
                { kind: "cellText", sheetId, col: 0, row: 0, text: "theirs" },
                { kind: "cellText", sheetId, col: 0, row: 1, text: "also theirs" },
            ),
        );
        await waitFor(() => expect(hot.getDataAtCell(1, 0)).toBe("also theirs"));

        // Escape, as the grid hears it: the edit is abandoned and the
        // selection stays put, so nothing but the key itself can flush.
        const target = document.activeElement ?? hot.rootElement;
        target.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        );
        await waitFor(() => expect(hot.getActiveEditor()!.isOpened()).toBe(false));
        await waitFor(() => expect(hot.getDataAtCell(0, 0)).toBe("theirs"));
        expect(hot.getSelectedLast()?.[0]).toBe(0);

        // And an unrelated edit reads the grid back into the store, which is
        // where their line would have been lost.
        hot.setDataAtCell(1, 1, "my later note");
        await waitFor(() => expect(hot.getDataAtCell(1, 1)).toBe("my later note"));
        const st = useFlowStore.getState().round!.sheets.find((s) => s.id === sheetId)!;
        expect(st.data[0][0]).toBe("theirs");
    });

    /**
     * A partner inserting a row above the editor moves the cell under it
     * down one. The editor is the grid's, and it belongs to a row index: left
     * where it is, what the debater types commits into the row the partner
     * just inserted, and their own line is what gets painted over.
     */
    it("moves an open editor with the cell a partner shifted, text and all", async () => {
        const hot = await mount();
        hot.selectCell(1, 0);
        hot.getActiveEditor()!.beginEditing();
        hot.getActiveEditor()!.setValue("cap bad, and mine");

        applyRemoteDoc(
            round,
            fromSam(
                { kind: "insertCell", sheetId, col: 0, row: 0 },
                { kind: "cellText", sheetId, col: 0, row: 0, text: "extend" },
            ),
        );
        await waitFor(() => expect(hot.getDataAtCell(0, 0)).toBe("extend"));
        expect(hot.getSelectedLast()?.[0]).toBe(2);
        expect(hot.getActiveEditor()!.isOpened()).toBe(true);
        expect(hot.getActiveEditor()!.getValue()).toBe("cap bad, and mine");

        hot.getActiveEditor()!.finishEditing();
        await waitFor(() => expect(hot.getDataAtCell(2, 0)).toBe("cap bad, and mine"));
        expect(hot.getDataAtCell(1, 0)).toBe("perm");
        const st = useFlowStore.getState().round!.sheets.find((s) => s.id === sheetId)!;
        expect(st.data.map((r) => r[0])).toEqual(["extend", "perm", "cap bad, and mine"]);
    });

    it("keeps the words formatted in an editor a partner's row moved", async () => {
        const hot = await mount();
        hot.selectCell(1, 0);
        hot.getActiveEditor()!.beginEditing();
        hot.getActiveEditor()!.setValue("cap bad, and mine");
        const box = textareaOf(hot.getActiveEditor()!)!;
        box.setSelectionRange(4, 7);
        executeCommand("format.toggleUnderline");

        applyRemoteDoc(
            round,
            fromSam(
                { kind: "insertCell", sheetId, col: 0, row: 0 },
                { kind: "cellText", sheetId, col: 0, row: 0, text: "extend" },
            ),
        );
        await waitFor(() => expect(hot.getDataAtCell(0, 0)).toBe("extend"));
        hot.getActiveEditor()!.finishEditing();

        await waitFor(() => expect(hot.getDataAtCell(2, 0)).toBe("cap bad, and mine"));
        const st = useFlowStore.getState().round!.sheets.find((s) => s.id === sheetId)!;
        expect(st.meta).toEqual({
            "2,0": { runs: { of: hashText("cap bad, and mine"), at: [[4, 7, "u"]] } },
        });
    });

    it("lands the formatting of a held-back cell with its text", async () => {
        const hot = await mount();
        hot.selectCell(0, 0);
        hot.getActiveEditor()!.beginEditing();
        const runs = { of: hashText("theirs"), at: [[0, 5, "i"]] satisfies TextRun[] };

        applyRemoteDoc(
            round,
            fromSam(
                { kind: "cellText", sheetId, col: 0, row: 0, text: "theirs" },
                { kind: "cellMeta", sheetId, col: 0, row: 0, meta: { runs } },
                { kind: "cellText", sheetId, col: 0, row: 1, text: "also theirs" },
            ),
        );
        await waitFor(() => expect(hot.getDataAtCell(1, 0)).toBe("also theirs"));
        hot.getActiveEditor()!.finishEditing(true);
        hot.selectCell(3, 0);

        await waitFor(() => expect(hot.getDataAtCell(0, 0)).toBe("theirs"));
        expect(hot.getCell(0, 0)!.querySelector(".flow-run-i")).toHaveTextContent("their");
    });
});

/**
 * A split mounts a second grid beside the first, and closing it unmounts one
 * while the other stays. Each grid has to go on hearing the partner through
 * both, because a grid that misses a change writes its stale cells back over
 * the partner's on the next edit.
 */
describe("a partner's change with two panes open", () => {
    let otherId: string;
    let samsClock: OpContext["clock"];

    beforeEach(() => {
        const other = makeFlowSheet({ title: "2.", group: "aff", order: 1 });
        other.data = [
            ["case", "solvency"],
            ["no harm", "outweighs"],
        ];
        otherId = other.id;
        round.sheets.push(other);
        useFlowStore.getState().loadRound(round, { activeSheetId: sheetId });
        let t = Date.now() + 5_000;
        samsClock = createClock("sam", () => t++);
    });

    afterEach(() => {
        setCursorHandler(null);
        useFlowStore.setState({ splitSheetId: null, focusedPane: 1 });
    });

    /** Opens the second pane beside the first, focused on the one named. */
    async function mountSplit(focused: 1 | 2 = 1) {
        const left = await mount();
        act(() => useFlowStore.setState({ splitSheetId: otherId }));
        const second = render(<HotGrid sheetId={otherId} pane={2} />);
        await waitFor(() => expect(getActiveHot()).not.toBe(left));
        const right = getActiveHot()!;
        await waitFor(() => expect(right.getDataAtCell(0, 0)).toBe("case"));
        act(() => useFlowStore.getState().focusPane(focused));
        await waitFor(() => expect(getActiveHot()).toBe(focused === 1 ? left : right));
        return { left, right, second };
    }

    /** A partner's ops, applied on top of whatever has already landed. */
    function land(...ops: CollabOp[]) {
        const ctx: OpContext = { actor: "sam", clock: samsClock };
        act(() => {
            applyRemoteDoc(
                round,
                ops.reduce((doc, op) => applyOp(doc, op, ctx), getReplica()!),
            );
        });
    }

    const stored = (id: string) =>
        useFlowStore.getState().round!.sheets.find((s) => s.id === id)!.data;

    it("reaches the first pane while the second is open", async () => {
        const { left } = await mountSplit();
        land({ kind: "cellText", sheetId, col: 1, row: 1, text: "no turn" });
        await waitFor(() => expect(left.getDataAtCell(1, 1)).toBe("no turn"));

        // The next edit reads the whole grid back into the store.
        act(() => left.setDataAtCell(0, 0, "perm do both"));
        expect(stored(sheetId).map((row) => row.slice(0, 2))).toEqual([
            ["perm do both", "link"],
            ["cap bad", "no turn"],
        ]);
    });

    it("reaches the first pane after the second has closed", async () => {
        const { left, second } = await mountSplit();
        second.unmount();
        act(() => useFlowStore.setState({ splitSheetId: null }));

        land({ kind: "cellText", sheetId, col: 1, row: 1, text: "no turn" });
        await waitFor(() => expect(left.getDataAtCell(1, 1)).toBe("no turn"));

        act(() => left.setDataAtCell(0, 0, "perm do both"));
        expect(stored(sheetId).map((row) => row.slice(0, 2))).toEqual([
            ["perm do both", "link"],
            ["cap bad", "no turn"],
        ]);
    });

    it("writes each pane from the sheet it shows and no other", async () => {
        const { left, right } = await mountSplit();
        land(
            { kind: "cellText", sheetId, col: 0, row: 1, text: "cap good" },
            { kind: "cellText", sheetId: otherId, col: 1, row: 1, text: "no offense" },
        );
        await waitFor(() => expect(left.getDataAtCell(1, 0)).toBe("cap good"));
        await waitFor(() => expect(right.getDataAtCell(1, 1)).toBe("no offense"));

        const top = (hot: Handsontable) => hot.getData(0, 0, 1, 1);
        expect(top(left)).toEqual([
            ["perm", "link"],
            ["cap good", "turn"],
        ]);
        expect(top(right)).toEqual([
            ["case", "solvency"],
            ["no harm", "no offense"],
        ]);
    });

    /**
     * Following a shifted cell is a selection, and a selection is what moves
     * the focus between panes. A partner working on the sheet the debater is
     * not in must not take the keyboard there: the next word typed would land
     * on the wrong sheet.
     */
    it.each([1, 2] as const)(
        "keeps the focus in pane %i when the partner writes on the other sheet",
        async (focused) => {
            const { left, right } = await mountSplit(focused);
            const [mine, theirs] = focused === 1 ? [left, right] : [right, left];
            act(() => {
                theirs.selectCell(1, 1);
                mine.selectCell(1, 0);
            });
            expect(useFlowStore.getState()).toMatchObject({ focusedPane: focused });
            const typingIn = document.activeElement;
            const speech = useFlowStore.getState().selectedSpeechId;
            const cursors: HeldCell[] = [];
            setCursorHandler((cell) => cursors.push(cell));

            const id = focused === 1 ? otherId : sheetId;
            land(
                { kind: "insertCell", sheetId: id, col: 1, row: 0 },
                { kind: "cellText", sheetId: id, col: 1, row: 0, text: "extend" },
            );
            await waitFor(() => expect(theirs.getDataAtCell(0, 1)).toBe("extend"));

            expect(useFlowStore.getState().focusedPane).toBe(focused);
            expect(useFlowStore.getState().selectedSpeechId).toBe(speech);
            expect(getActiveHot()).toBe(mine);
            expect(mine.isListening()).toBe(true);
            expect(document.activeElement).toBe(typingIn);
            expect(mine.getSelectedLast()).toEqual([1, 0, 1, 0]);
            // Nor does the partner hear that this side's cursor went anywhere.
            expect(cursors).toEqual([]);
        },
    );

    it("still keeps the cursor on its cell in the focused pane", async () => {
        const { left } = await mountSplit();
        act(() => {
            left.selectCell(1, 0);
        });
        land({ kind: "insertCell", sheetId, col: 0, row: 0 });
        expect(left.getSelectedLast()).toEqual([2, 0, 2, 0]);
        expect(useFlowStore.getState().focusedPane).toBe(1);
    });

    /**
     * The pane the debater is not in cannot follow its cell while they are
     * away, so it does on the way back. The row it was left on is another
     * argument once a partner has inserted above it, and typing would land
     * there.
     */
    it("puts the cursor back on its cell when the pane is focused again", async () => {
        const { right } = await mountSplit();
        act(() => {
            right.selectCell(1, 0);
            useFlowStore.getState().focusPane(1);
        });
        // Twice, so the second is followed from where the first one left it.
        land({ kind: "insertCell", sheetId: otherId, col: 0, row: 0 });
        land({ kind: "insertCell", sheetId: otherId, col: 0, row: 1 });
        expect(right.getDataAtCell(3, 0)).toBe("no harm");
        expect(useFlowStore.getState().focusedPane).toBe(1);

        act(() => useFlowStore.getState().focusPane(2));
        await waitFor(() => expect(right.isListening()).toBe(true));
        expect(right.getSelectedLast()).toEqual([3, 0, 3, 0]);
    });

    /**
     * Leaving a pane by keyboard arrives mid-word. Left open, the editor would
     * sit on a row index while a partner's insert moved its cell, and close
     * over whatever argument that row had become.
     */
    it("keeps a half-typed word on its own cell when the pane is left by keyboard", async () => {
        const { left, right } = await mountSplit();
        act(() => {
            left.selectCell(1, 0);
        });
        left.getActiveEditor()!.beginEditing();
        left.getActiveEditor()!.setValue("cap bad, and mine");

        act(() => useFlowStore.getState().focusPane(2));
        await waitFor(() => expect(right.isListening()).toBe(true));
        land({ kind: "insertCell", sheetId, col: 0, row: 0 });
        act(() => useFlowStore.getState().focusPane(1));
        await waitFor(() => expect(left.getSelectedLast()).toEqual([2, 0, 2, 0]));

        expect(left.getData(0, 0, 2, 0)).toEqual([[null], ["perm"], ["cap bad, and mine"]]);
        expect(stored(sheetId).map((row) => row[0])).toEqual([null, "perm", "cap bad, and mine"]);
    });

    it("puts the cursor back on its cell when the other pane closes", async () => {
        const { left, second } = await mountSplit();
        act(() => {
            left.selectCell(1, 0);
            useFlowStore.getState().focusPane(2);
        });
        land({ kind: "insertCell", sheetId, col: 0, row: 0 });
        expect(useFlowStore.getState().focusedPane).toBe(2);

        second.unmount();
        act(() => useFlowStore.setState({ splitSheetId: null, focusedPane: 1 }));
        expect(left.getDataAtCell(2, 0)).toBe("cap bad");
        expect(left.getSelectedLast()).toEqual([2, 0, 2, 0]);
    });
});

/** Both panes as the workspace mounts them, each on the sheet the store names. */
function Panes() {
    const activeSheetId = useFlowStore((s) => s.activeSheetId);
    const splitSheetId = useFlowStore((s) => s.splitSheetId);
    return (
        <>
            {activeSheetId && <HotGrid key="pane1" sheetId={activeSheetId} pane={1} />}
            {splitSheetId && <HotGrid key="pane2" sheetId={splitSheetId} pane={2} />}
        </>
    );
}

/**
 * Loading a sheet puts the cursor on it, and in a split that is the same
 * selection that moves the focus. A pane the debater is not in can be handed
 * another sheet at any moment, by a partner or by a jump, and has to take it
 * without taking the keyboard.
 */
describe("a pane given another sheet while the debater is in the other", () => {
    let secondId: string;
    let thirdId: string;

    beforeEach(() => {
        const [second, third] = ["2.", "3."].map((title, i) =>
            makeFlowSheet({ title, group: "aff", order: i + 1 }),
        );
        second.data = [["case"], ["no harm"]];
        third.data = [["counterplan"], ["net benefit"]];
        [secondId, thirdId] = [second.id, third.id];
        round.sheets.push(second, third);
        useFlowStore.getState().loadRound(round, { activeSheetId: sheetId });
    });

    afterEach(() => {
        useFlowStore.setState({ splitSheetId: null, focusedPane: 1 });
    });

    async function mountPanes(focused: 1 | 2) {
        render(<Panes />);
        await waitFor(() => expect(getActiveHot()?.getDataAtCell(0, 0)).toBe("perm"));
        const left = getActiveHot()!;
        act(() => useFlowStore.setState({ splitSheetId: secondId }));
        await waitFor(() => expect(getActiveHot()?.getDataAtCell(0, 0)).toBe("case"));
        const right = getActiveHot()!;
        act(() => useFlowStore.getState().focusPane(focused));
        const mine = focused === 1 ? left : right;
        await waitFor(() => expect(mine.isListening()).toBe(true));
        return { left, right };
    }

    function land(op: CollabOp) {
        const t = Date.now() + 5_000;
        act(() => {
            applyRemoteDoc(
                round,
                applyOp(getReplica()!, op, {
                    actor: "sam",
                    clock: createClock("sam", () => t),
                }),
            );
        });
    }

    it("leaves them typing when a partner deletes its sheet", async () => {
        const { left, right } = await mountPanes(2);
        act(() => {
            right.selectCell(1, 0);
        });
        right.getActiveEditor()!.beginEditing();
        right.getActiveEditor()!.setValue("no harm, and");
        const typingIn = document.activeElement;

        land({ kind: "removeSheet", sheetId });
        await waitFor(() => expect(left.getDataAtCell(0, 0)).toBe("counterplan"));

        expect(useFlowStore.getState()).toMatchObject({
            activeSheetId: thirdId,
            splitSheetId: secondId,
            focusedPane: 2,
        });
        expect(getActiveHot()).toBe(right);
        expect(right.isListening()).toBe(true);
        expect(document.activeElement).toBe(typingIn);
        expect(right.getActiveEditor()!.isOpened()).toBe(true);
        expect(right.getActiveEditor()!.getValue()).toBe("no harm, and");
        expect(right.getSelectedLast()).toEqual([1, 0, 1, 0]);
    });

    it("lands on the new sheet's own cell when they go to it", async () => {
        const { left } = await mountPanes(1);
        act(() => {
            left.selectCell(1, 1);
            useFlowStore.getState().focusPane(2);
        });
        land({ kind: "removeSheet", sheetId });
        await waitFor(() => expect(left.getDataAtCell(0, 0)).toBe("counterplan"));

        act(() => useFlowStore.getState().focusPane(1));
        await waitFor(() => expect(left.isListening()).toBe(true));
        // Not the row and column the deleted sheet was left on.
        expect(left.getSelectedLast()).toEqual([0, 0, 0, 0]);
    });

    it("leaves them where they are when a partner swaps the speaking order", async () => {
        const { left, right } = await mountPanes(1);
        act(() => {
            right.selectCell(1, 0);
            left.selectCell(1, 1);
        });
        const flipped = round.firstSide === "aff" ? "neg" : "aff";
        land({ kind: "roundField", path: "firstSide", value: flipped });
        expect(useFlowStore.getState().round!.firstSide).toBe(flipped);

        expect(useFlowStore.getState().focusedPane).toBe(1);
        expect(getActiveHot()).toBe(left);
        expect(left.isListening()).toBe(true);
        expect(left.getSelectedLast()).toEqual([1, 1, 1, 1]);
    });

    it("keeps them in the pane they jumped from when the two sheets trade places", async () => {
        const { left, right } = await mountPanes(1);
        act(() => useFlowStore.getState().setActiveSheet(secondId));
        await waitFor(() => expect(right.getDataAtCell(0, 0)).toBe("perm"));

        expect(left.getDataAtCell(0, 0)).toBe("case");
        expect(useFlowStore.getState()).toMatchObject({
            activeSheetId: secondId,
            splitSheetId: sheetId,
            focusedPane: 1,
        });
        expect(getActiveHot()).toBe(left);
        expect(left.isListening()).toBe(true);
    });

    /**
     * The pane has no selection to remember its place by while it is out of
     * focus, so the place it keeps in the meantime is what a sheet it is
     * moved off again has to be remembered at.
     */
    it("remembers a place a partner moved while the pane was out of focus", async () => {
        const { left, right } = await mountPanes(2);
        act(() => {
            left.selectCell(1, 0);
            useFlowStore.getState().focusPane(2);
        });
        land({ kind: "insertCell", sheetId, col: 0, row: 0 });

        // The second pane takes the first one's sheet and hands it back.
        act(() => useFlowStore.getState().setActiveSheet(sheetId));
        await waitFor(() => expect(left.getDataAtCell(0, 0)).toBe("case"));
        act(() => useFlowStore.getState().setActiveSheet(secondId));
        await waitFor(() => expect(left.getDataAtCell(2, 0)).toBe("cap bad"));
        expect(getActiveHot()).toBe(right);

        act(() => useFlowStore.getState().focusPane(1));
        await waitFor(() => expect(left.isListening()).toBe(true));
        expect(left.getSelectedLast()).toEqual([2, 0, 2, 0]);
    });
});
