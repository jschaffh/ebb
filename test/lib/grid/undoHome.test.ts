/**
 * Whose steps are whose, across two panes. The grids here are only their
 * histories; `HotGridUndoSheets` runs the same rules on real ones.
 */

import type Handsontable from "handsontable";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { UndoAction } from "@/lib/collab/undoRebase";
import { registerHot } from "@/lib/grid/hotInstance";
import { changeSheet, closePane, noteStep, rebaseSteps } from "@/lib/grid/undoHome";
import { makeFlowRound, makeFlowSheet } from "@/lib/model/flow";
import { useFlowStore } from "@/lib/store/useFlowStore";

const A = "sheet-a";
const B = "sheet-b";

type Pane = ReturnType<typeof pane>;
let left: Pane;
let right: Pane;

function pane(rows = 250) {
    const history = { doneActions: [] as UndoAction[], undoneActions: [] as UndoAction[] };
    const hot = {
        isDestroyed: false,
        countRows: () => rows,
        getPlugin: () => history,
    } as unknown as Handsontable;
    let showing: string | null = null;
    return {
        hot,
        history,
        show(sheetId: string) {
            const height = changeSheet(hot, showing, sheetId);
            showing = sheetId;
            registerHot(hot, null, sheetId, 0);
            return height;
        },
        /** A change to one cell of the sheet showing. */
        step(row: number, col = 0) {
            const action: UndoAction = { actionType: "change", changes: [[row, col, null, "x"]] };
            history.doneActions.push(action);
            noteStep(history.doneActions, showing, 0);
            return action;
        },
        /** Takes the last step back, the way the plugin does. */
        undo: () => void history.undoneActions.push(history.doneActions.pop()!),
    };
}

const rows = (actions: UndoAction[]) => actions.map((action) => action.changes![0][0]);

beforeEach(() => {
    const round = makeFlowRound();
    round.sheets = [
        { ...makeFlowSheet({ title: "1.", group: "aff", order: 0 }), id: A },
        { ...makeFlowSheet({ title: "2.", group: "aff", order: 1 }), id: B },
    ];
    useFlowStore.setState({ round, alignSpeeches: false });
    left = pane();
    right = pane(300);
});

afterEach(() => {
    closePane(left.hot);
    closePane(right.hot);
    useFlowStore.setState({ round: null });
});

describe("a sheet turning up in the other pane", () => {
    it("brings its steps, in the order they were made, and leaves the rest", () => {
        left.show(A);
        const a1 = left.step(1);
        right.show(B);
        const b1 = right.step(1);
        const a2 = left.step(2);
        left.show(B);
        expect(left.history.doneActions).toEqual([a1, b1, a2]);
        expect(right.history.doneActions).toEqual([]);

        right.show(A);

        // The objects themselves, which the mark snapshots are keyed on.
        expect(left.history.doneActions[0]).toBe(b1);
        expect(right.history.doneActions[0]).toBe(a1);
        expect(right.history.doneActions[1]).toBe(a2);
    });

    it("brings what was undone too, the oldest first to be done again", () => {
        left.show(A);
        const a1 = left.step(1);
        right.show(B);
        const b1 = right.step(1);
        const a2 = left.step(2);
        left.undo();
        left.undo();
        right.undo();

        left.show(B);

        // The top of the stack is its end.
        expect(left.history.undoneActions).toEqual([a2, b1, a1]);
    });

    it("answers with the rows it had there, or when it was last left", () => {
        expect(left.show(A)).toBe(0);
        right.show(B);
        expect(left.show(B)).toBe(300);
        expect(right.show(A)).toBe(250);
    });
});

it("leaves its steps with the pane that stays when a pane closes", () => {
    left.show(A);
    const a1 = left.step(1);
    right.show(B);
    const b1 = right.step(1);

    closePane(right.hot);

    expect(left.history.doneActions).toEqual([a1, b1]);
});

describe("a partner's row change", () => {
    const insertAt = (at: number) =>
        [{ kind: "insertRow", at, amount: 1, scope: { kind: "row" } }] as const;

    it("moves the steps of its own sheet and no other", () => {
        left.show(A);
        left.step(3);
        left.show(B);
        left.step(3);

        rebaseSteps(left.hot, A, insertAt(0));

        expect(rows(left.history.doneActions)).toEqual([4, 3]);
    });

    it("drops what it cannot correct and the sheet's steps beneath, and no other", () => {
        left.show(A);
        left.step(1);
        left.step(3);
        left.show(B);
        left.step(3);
        left.show(A);
        left.step(5);

        rebaseSteps(left.hot, A, [{ kind: "removeRow", at: 3, amount: 1, scope: { kind: "row" } }]);

        expect(rows(left.history.doneActions)).toEqual([3, 4]);
    });

    it("drops the steps of a sheet drawn under another pad by now", () => {
        useFlowStore.setState({ alignSpeeches: true });
        const { round } = useFlowStore.getState();
        useFlowStore.setState({
            round: {
                ...round!,
                sheets: round!.sheets.map((s) => (s.id === A ? { ...s, group: "neg" } : s)),
            },
        });
        left.show(A);
        left.step(3);

        rebaseSteps(left.hot, A, insertAt(0));

        expect(left.history.doneActions).toEqual([]);
    });
});
