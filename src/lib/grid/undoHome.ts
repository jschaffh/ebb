/**
 * Which sheet each undo step belongs to.
 *
 * A pane shows every sheet on one grid, so it has one undo history, and
 * Handsontable's steps hold grid coordinates and no sheet. Each step is given
 * its home here as it is pushed, and undo and redo turn the pane to that sheet
 * before the step runs, so it can never write over another one.
 *
 * The history is one list in the order things were done: undo takes back the
 * last thing done, wherever that was. In a split each pane keeps its own, and
 * a sheet's steps go with it to whichever pane shows it, because a step left
 * behind would replay over what the other pane has done to the sheet since.
 */

import type Handsontable from "handsontable";

import { cellEdits, type CellEdit } from "@/lib/collab/gridPatch";
import { structuralForSheet } from "@/lib/collab/remoteApply";
import type { CollabDoc } from "@/lib/collab/types";
import type { StructuralChange, UndoAction } from "@/lib/collab/undoRebase";
import { useFlowStore } from "@/lib/store/useFlowStore";

import { modelCol, toGridCol } from "./colSpace";
import { spacerCount } from "./flowColumns";
import { getHotContext } from "./hotInstance";
import { amendUndoStacks, rebaseUndoStacks, steppingAction, type StepWay } from "./metaUndo";

interface Home {
    sheetId: string;
    /** The pad the sheet was drawn with, which the step's columns count. */
    spacers: number;
    /** Where the step comes among every step made, in either pane. */
    order: number;
}

interface History {
    doneActions: UndoAction[];
    undoneActions: UndoAction[];
    undo(): void;
    redo(): void;
}

const STACK = { undo: "doneActions", redo: "undoneActions" } as const;

const homes = new WeakMap<object, Home>();
let made = 0;

/**
 * For each moved piece, the steps that have been corrected for its rows. Those
 * are the ones another pane held when it moved, and they are right for the rows
 * as they are. The rest wait under it: they hold the rows from before it, and
 * are right only once it has been undone.
 */
const corrected = new WeakMap<object, WeakSet<object>>();

/** The grids on screen, which is one, or two in split view. */
const panes = new Set<Handsontable>();

/** How many rows a sheet had on the grid when a pane last left it. */
const heights = new Map<string, number>();

/** The step the pane is turning to its sheet to run. */
let waiting: { hot: Handsontable; action: object; way: StepWay } | null = null;

const historyOf = (hot: Handsontable) => hot.getPlugin("undoRedo") as unknown as History;

const isOn = (sheetId: string) => (action: object) => homes.get(action)?.sheetId === sheetId;

/** Whether a step is right only while it is in one history with a piece's step. */
function waitsOn(way: StepWay, step: UndoAction, piece: UndoAction): boolean {
    // A piece finds its own rows, whatever has happened to them.
    if (!piece.sheets || step.sheets || corrected.get(piece)?.has(step)) return false;
    const [mine, its] = [homes.get(step), homes.get(piece)];
    if (!mine || !its || !piece.sheets.includes(mine.sheetId)) return false;
    return way === "undo" ? mine.order < its.order : mine.order > its.order;
}

/** The pad a sheet is drawn with now, or null for one the round does not hold. */
function padOf(sheetId: string): number | null {
    const { round, alignSpeeches } = useFlowStore.getState();
    if (!round?.sheets.some((s) => s.id === sheetId)) return null;
    return spacerCount(round, sheetId, alignSpeeches);
}

/**
 * Whether a step still names cells. One made under another pad is a column off,
 * and one on a deleted sheet has nowhere to run.
 */
function canRun(action: object): boolean {
    const home = homes.get(action);
    return !home || padOf(home.sheetId) === home.spacers;
}

const WAYS = ["undo", "redo"] as const;

/** Takes steps out of a history, and with a piece's step the ones that wait on it. */
function dropSteps(hot: Handsontable, which: (action: object) => boolean): void {
    for (const way of WAYS) {
        const stack = historyOf(hot)[STACK[way]];
        const gone = stack.filter(which);
        const kept = stack.filter(
            (action) => !which(action) && !gone.some((piece) => waitsOn(way, action, piece)),
        );
        stack.splice(0, stack.length, ...kept);
    }
}

/**
 * Moves steps to another pane's history, in among its own by when they were
 * made. One that waits on a piece whose step stays behind is dropped: nothing
 * would put its rows back before it ran.
 */
function moveSteps(
    from: Handsontable,
    to: Handsontable,
    which: (action: object) => boolean = () => true,
): void {
    const order = (action: object) => homes.get(action)?.order ?? 0;
    for (const way of WAYS) {
        const all = historyOf(from)[STACK[way]];
        const staying = all.filter((action) => !which(action));
        const moving = all.filter(
            (action) => which(action) && !staying.some((piece) => waitsOn(way, action, piece)),
        );
        const stack = historyOf(to)[STACK[way]];
        stack.push(...moving);
        // The top of a stack is its end: the newest step to undo, and the
        // oldest to redo.
        stack.sort((a, b) => (way === "undo" ? order(a) - order(b) : order(b) - order(a)));
    }
    dropSteps(from, which);
}

/** `afterUndoStackChange`: gives a step pushed onto the history its home. */
export function noteStep(done: readonly object[], sheetId: string | null, spacers: number): void {
    const newest = done[done.length - 1];
    if (!newest || !sheetId || homes.has(newest)) return;
    homes.set(newest, { sheetId, spacers, order: made++ });
}

/**
 * A pane is about to show `to`: brings the sheet's steps to it, and answers with
 * how many rows the sheet had. The grid has to give it as many, since a deleted
 * row is put back by its place in the grid's whole row order.
 */
export function changeSheet(hot: Handsontable, from: string | null, to: string): number {
    panes.add(hot);
    if (from) heights.set(from, hot.countRows());
    for (const other of panes) {
        if (other === hot) continue;
        moveSteps(other, hot, isOn(to));
        if (getHotContext(other)?.sheetId === to) heights.set(to, other.countRows());
    }
    return heights.get(to) ?? 0;
}

/** A pane is going away: leaves its steps with the one that stays, if there is one. */
export function closePane(hot: Handsontable): void {
    panes.delete(hot);
    if (waiting?.hot === hot) waiting = null;
    const [stays] = panes;
    if (!stays) heights.clear();
    if (!stays || hot.isDestroyed) return;
    const shown = getHotContext(hot)?.sheetId;
    if (shown) heights.set(shown, hot.countRows());
    moveSteps(hot, stays);
}

/**
 * `beforeUndo` and `beforeRedo`: whether the step just taken off the history can
 * run where the pane is. When its sheet is not the one showing it goes back on,
 * the pane turns, and `finishTurn` runs it there. When it can no longer run at
 * all, it goes with the rest of its sheet's steps and the next one runs instead.
 */
export function atHome(hot: Handsontable, way: StepWay): boolean {
    const action = steppingAction(way);
    const home = action && homes.get(action);
    if (!home) return true;
    const history = historyOf(hot);
    if (!canRun(action)) {
        // Back on first, so what waits on it is dropped with it.
        history[STACK[way]].push(action as UndoAction);
        dropSteps(hot, isOn(home.sheetId));
        history[way]();
        return false;
    }
    if (home.sheetId === getHotContext(hot)?.sheetId) return true;
    history[STACK[way]].push(action as UndoAction);
    waiting = { hot, action, way };
    useFlowStore.getState().setActiveSheet(home.sheetId);
    return false;
}

/** A pane has loaded a sheet: runs the step it turned there for, and shows it. */
export function finishTurn(hot: Handsontable): void {
    const step = waiting;
    waiting = null;
    if (step?.hot !== hot) return;
    const history = historyOf(hot);
    const newest = history[STACK[step.way]].at(-1);
    // Anything else the turn led to is not what was asked for.
    if (newest !== step.action) return;
    if (homes.get(newest)?.sheetId !== getHotContext(hot)?.sheetId) return;
    history[step.way]();
    hot.scrollToFocusedCell();
}

/** Corrects one sheet's steps on a pane, or `here` of them, for row changes to it. */
export function rebaseSteps(
    hot: Handsontable,
    sheetId: string,
    changes: readonly StructuralChange[],
    here: (action: object) => boolean = isOn(sheetId),
): void {
    if (changes.length === 0) return;
    dropSteps(hot, (action) => here(action) && !canRun(action));
    const history = historyOf(hot);
    const own = {
        doneActions: history.doneActions.filter(here),
        undoneActions: history.undoneActions.filter(here),
    };
    const pad = padOf(sheetId) ?? 0;
    for (const change of changes) {
        const { scope } = change;
        rebaseUndoStacks(
            own,
            scope.kind === "row"
                ? change
                : {
                      ...change,
                      scope: { kind: "column", col: toGridCol(modelCol(scope.col), pad) },
                  },
        );
    }
    const kept = new Set<object>([...own.doneActions, ...own.undoneActions]);
    dropSteps(hot, (action) => here(action) && !kept.has(action));
}

/**
 * Tells a sheet's steps that the grid is taller than it was when they were made,
 * by rows somebody else needed. Undone as recorded, one would cut them off again
 * with whatever is on them.
 */
export function growSteps(hot: Handsontable, sheetId: string, by: number): void {
    if (by <= 0) return;
    const { doneActions, undoneActions } = historyOf(hot);
    for (const step of [...doneActions, ...undoneActions].filter(isOn(sheetId))) {
        if (typeof step.countRows === "number") step.countRows += by;
    }
}

/**
 * Puts what somebody else has done to a sheet's cells into the steps that would
 * write over it, so undoing one takes back only what this side did.
 */
export function amendSteps(hot: Handsontable, sheetId: string, edits: readonly CellEdit[]): void {
    if (edits.length === 0) return;
    const history = historyOf(hot);
    const pad = padOf(sheetId) ?? 0;
    const here = isOn(sheetId);
    amendUndoStacks(
        {
            doneActions: history.doneActions.filter(here),
            undoneActions: history.undoneActions.filter(here),
        },
        edits.map(({ row, col, was, now }) => ({ row, col: toGridCol(col, pad), was, now })),
    );
}

/**
 * Corrects the steps of a sheet for a row a piece's step opened or closed on it,
 * whether it was moving there, coming back, or going again. The ones in `pane`'s
 * history wait on the piece's and are left, unless another pane had them once.
 */
export function rebaseAroundPiece(
    piece: object,
    pane: Handsontable,
    sheetId: string,
    change: StructuralChange,
): void {
    const known = corrected.get(piece) ?? new WeakSet();
    corrected.set(piece, known);
    const here = isOn(sheetId);
    for (const hot of panes) {
        if (hot !== pane) {
            const { doneActions, undoneActions } = historyOf(hot);
            for (const step of [...doneActions, ...undoneActions].filter(here)) known.add(step);
        }
        rebaseSteps(hot, sheetId, [change], (step) => here(step) && known.has(step));
    }
}

/**
 * `rebaseSteps` for the sheets no pane is showing. One that is on screen is left to
 * its pane, which corrects the steps as it writes the change to the grid.
 */
export function rebaseHiddenSteps(before: CollabDoc, after: CollabDoc): void {
    const shown = new Set([...panes].map((hot) => getHotContext(hot)?.sheetId));
    for (const [sheetId, sheet] of Object.entries(after.sheets)) {
        const was = before.sheets[sheetId];
        if (!was || was === sheet || shown.has(sheetId)) continue;
        const changes = structuralForSheet(was, sheet);
        const edits = cellEdits(was, sheet);
        for (const hot of panes) {
            rebaseSteps(hot, sheetId, changes);
            amendSteps(hot, sheetId, edits);
        }
    }
}
