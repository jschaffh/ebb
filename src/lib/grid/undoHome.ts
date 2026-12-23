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

import { structuralForSheet } from "@/lib/collab/remoteApply";
import type { CollabDoc } from "@/lib/collab/types";
import type { StructuralChange, UndoAction } from "@/lib/collab/undoRebase";
import { useFlowStore } from "@/lib/store/useFlowStore";

import { modelCol, toGridCol } from "./colSpace";
import { spacerCount } from "./flowColumns";
import { getHotContext } from "./hotInstance";
import { rebaseUndoStacks, steppingAction, type StepWay } from "./metaUndo";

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

/** The grids on screen, which is one, or two in split view. */
const panes = new Set<Handsontable>();

/** How many rows a sheet had on the grid when a pane last left it. */
const heights = new Map<string, number>();

/** The step the pane is turning to its sheet to run. */
let waiting: { hot: Handsontable; action: object; way: StepWay } | null = null;

const historyOf = (hot: Handsontable) => hot.getPlugin("undoRedo") as unknown as History;

const isOn = (sheetId: string) => (action: object) => homes.get(action)?.sheetId === sheetId;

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

function dropSteps(hot: Handsontable, which: (action: object) => boolean): void {
    const history = historyOf(hot);
    for (const key of Object.values(STACK)) {
        const kept = history[key].filter((action) => !which(action));
        history[key].splice(0, history[key].length, ...kept);
    }
}

/** Moves steps to another pane's history, in among its own by when they were made. */
function moveSteps(
    from: Handsontable,
    to: Handsontable,
    which: (action: object) => boolean = () => true,
): void {
    const order = (action: object) => homes.get(action)?.order ?? 0;
    for (const [way, key] of Object.entries(STACK)) {
        const moving = historyOf(from)[key].filter(which);
        const stack = historyOf(to)[key];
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
    // The command that asked was answered before the pane turned, and a row put
    // back announces no change of its own.
    getHotContext(hot)?.mutated?.();
    hot.scrollToFocusedCell();
}

/** Corrects one sheet's steps on a pane for a partner's row changes to it. */
export function rebaseSteps(
    hot: Handsontable,
    sheetId: string,
    changes: readonly StructuralChange[],
): void {
    if (changes.length === 0) return;
    const here = isOn(sheetId);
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
 * The same, for the sheets no pane is showing. One that is on screen is left to
 * its pane, which corrects the steps as it writes the change to the grid.
 */
export function rebaseHiddenSteps(before: CollabDoc, after: CollabDoc): void {
    const shown = new Set([...panes].map((hot) => getHotContext(hot)?.sheetId));
    for (const [sheetId, sheet] of Object.entries(after.sheets)) {
        const was = before.sheets[sheetId];
        if (!was || was === sheet || shown.has(sheetId)) continue;
        const changes = structuralForSheet(was, sheet);
        for (const hot of panes) rebaseSteps(hot, sheetId, changes);
    }
}
