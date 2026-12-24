/**
 * Decoration and provenance undo. Handsontable's undo stack records
 * `setDataAtCell` and ignores `setCellMeta`, so a shift that moves text and
 * meta together comes apart on undo: the text returns and the meta stays where
 * the shift put it.
 *
 * The fix pairs each pushed undo action with a `{before, after}` snapshot of
 * the touched columns' cell meta. It uses documented hooks only, so if a future
 * Handsontable stops firing the stack-change hooks the meta undo silently
 * no-ops and text undo keeps working.
 */

import {
    MARKS_ACTION,
    rebaseActions,
    rebaseRow,
    structuralAffectsColumn,
    type StructuralChange,
    type UndoAction,
} from "@/lib/collab/undoRebase";
import type { CellMeta } from "@/lib/model/flow";

import { changeMarks, differingKeys, readMarks, writeMarks } from "./cellMarks";
import type { CellGrid } from "./cellShift";
import { gridCol } from "./colSpace";

/** One cell worth of carried meta: where it is, and every mark it holds. */
export type MarkEntry = [row: number, col: number, marks: CellMeta];

export interface MetaUndoEffects {
    col: number;
    row: number;
    /** The effect rewrites every identity from `row` down, so it cannot be split. */
    requiresContiguousSuffix?: boolean;
    beforeUndo?(row: number): void;
    beforeRedo?(row: number): void;
    afterRedo?(row: number): void;
}

export interface MetaSnapshot {
    /** The columns the snapshots cover; restoring clears these in full first. */
    cols: number[];
    before: MarkEntry[];
    after: MarkEntry[];
    effects?: MetaUndoEffects;
    /**
     * The step moved no cell. `before` and `after` then name the same cells in
     * the same order, and restoring puts back only the marks that differ
     * between them, so a link a send left on the cell since is not undone too.
     */
    marksOnly?: true;
    /**
     * Cells outside `cols` whose marks the step changed, such as an argument an
     * extension gave a name. Put back mark by mark, as `marksOnly` is.
     */
    beside?: { before: MarkEntry[]; after: MarkEntry[] };
    /** Set where the step took a block past other cells of its columns. */
    moved?: MovedBlock;
}

/** A block of `height` cells that went `by` rows down, or up where that is negative. */
interface MovedBlock {
    height: number;
    by: number;
}

/** One cell whose marks a step changed. */
export interface MarkChange {
    row: number;
    col: number;
    before: CellMeta;
    after: CellMeta;
}

/** Hears of each cell whose marks an undo or a redo changed. */
export type MarksRestored = (row: number, col: number) => void;

/** The grid `pushMarksUndo` writes to, where it keeps a history at all. */
export interface UndoGrid extends CellGrid {
    getPlugin?(key: "undoRedo"): unknown;
}

// The stack-change hooks hand out the live action objects, so a WeakMap keyed on
// them collects its records for free when the redo stack is cleared. The action
// afterUndo and afterRedo receive is a deepClone, useless as a key, so the
// action under an undo or redo is captured from the stack move that precedes it:
// undoing pushes onto the redo stack, redoing pushes back onto the undo stack.
const snapshots = new WeakMap<object, MetaSnapshot>();
let lastPushed: object | null = null;
let lastUndone: object | null = null;
let lastUndoing: object | null = null;
let lastRedoing: object | null = null;

/** Records the marked cells of `cols`, top to bottom. */
export function snapshotClasses(grid: CellGrid, cols: number[]): MarkEntry[] {
    const entries: MarkEntry[] = [];
    for (let r = 0; r < grid.countRows(); r++) {
        for (const c of cols) {
            const marks = readMarks(grid, r, gridCol(c));
            if (Object.keys(marks).length > 0) entries.push([r, c, marks]);
        }
    }
    return entries;
}

function applyClasses(grid: CellGrid, cols: number[], entries: MarkEntry[]): void {
    for (let r = 0; r < grid.countRows(); r++) {
        for (const c of cols) writeMarks(grid, r, gridCol(c), {});
    }
    for (const [r, c, marks] of entries) writeMarks(grid, r, gridCol(c), marks);
}

/** Whether two sets of marks hold the same ones. */
export function sameMarks(a: CellMeta, b: CellMeta): boolean {
    return differingKeys(a, b).length === 0;
}

/** The cells two snapshots disagree on, top to bottom. */
function differingCells(from: MarkEntry[], to: MarkEntry[]): [row: number, col: number][] {
    const key = (row: number, col: number) => `${row},${col}`;
    const was = new Map(from.map(([r, c, marks]) => [key(r, c), marks]));
    const now = new Map(to.map(([r, c, marks]) => [key(r, c), marks]));
    const cells = new Map(
        [...from, ...to].map(([r, c]) => [key(r, c), [r, c] as [number, number]]),
    );
    return [...cells]
        .filter(([at]) => differingKeys(was.get(at), now.get(at)).length > 0)
        .map(([, cell]) => cell)
        .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

/** Puts back the marks that differ between two sides of the same cells. */
function restoreMarks(grid: CellGrid, from: MarkEntry[], to: MarkEntry[]): void {
    to.forEach(([row, col, target], index) => {
        const marks = readMarks(grid, row, gridCol(col));
        writeMarks(grid, row, gridCol(col), changeMarks(marks, from[index][2], target));
    });
}

/** Takes the grid from one side of a step to the other. */
function restore(
    grid: CellGrid,
    snap: MetaSnapshot,
    [from, to]: ["before", "after"] | ["after", "before"],
    restored?: MarksRestored,
): void {
    if (snap.marksOnly) restoreMarks(grid, snap[from], snap[to]);
    else applyClasses(grid, snap.cols, snap[to]);
    if (snap.beside) restoreMarks(grid, snap.beside[from], snap.beside[to]);
    if (!restored) return;
    for (const [row, col] of differingCells(snap.beside?.[from] ?? [], snap.beside?.[to] ?? [])) {
        restored(row, col);
    }
    // A step with effects describes the column it rewrote to the replica itself.
    if (snap.effects) return;
    for (const [row, col] of differingCells(snap[from], snap[to])) restored(row, col);
}

/**
 * `afterUndoStackChange`: remembers a pushed action for attachment or redo,
 * and a popped action whose before-undo effect is about to run.
 */
export function onUndoStackChange(before: readonly object[], after: readonly object[]): void {
    lastPushed = after.length > before.length ? (after[after.length - 1] ?? null) : null;
    lastUndoing = after.length < before.length ? (before[before.length - 1] ?? null) : null;
}

/** `afterRedoStackChange`: remembers an undone action or one about to be redone. */
export function onRedoStackChange(before: readonly object[], after: readonly object[]): void {
    lastUndone = after.length > before.length ? (after[after.length - 1] ?? null) : null;
    lastRedoing = after.length < before.length ? (before[before.length - 1] ?? null) : null;
}

/**
 * Binds a meta snapshot to the action the preceding `setDataAtCell`
 * pushed. Call it after that write, never before: until the write lands there is
 * no action to key on. Clearing the reference keeps a write that pushed nothing
 * from stealing the previous action's snapshot.
 */
export function attachMetaUndo(snap: MetaSnapshot): void {
    if (!lastPushed) return;
    snapshots.set(lastPushed, snap);
    lastPushed = null;
}

/** The snapshot of a step that changed the marks of some cells and moved none. */
export function marksSnapshot(changes: readonly MarkChange[]): MetaSnapshot {
    return {
        cols: [],
        before: changes.map(({ row, col, before }) => [row, col, before]),
        after: changes.map(({ row, col, after }) => [row, col, after]),
        marksOnly: true,
    };
}

/** Pushes an action of ebb's own. Whether it went on: an open move refuses it. */
function pushStep(grid: UndoGrid, action: () => object): boolean {
    const plugin = grid.getPlugin?.("undoRedo") as
        | { done(action: () => object, source?: string): void }
        | undefined;
    let pushed = false;
    plugin?.done(() => {
        pushed = true;
        return action();
    });
    return pushed;
}

/** Pushes a step that puts everything back by itself, marks included. */
export function pushOwnUndo(grid: UndoGrid, action: object): void {
    // Nothing is to be attached to it, by this call or by the next write's.
    if (pushStep(grid, () => action)) lastPushed = null;
}

/**
 * Makes a change of marks one undo step. Handsontable records text alone, so a
 * change that writes none pushes an action of ebb's own for the snapshot to
 * bind to. Call it once the marks are on the grid.
 */
export function pushMarksUndo(grid: UndoGrid, changes: readonly MarkChange[]): void {
    if (changes.length === 0) return;
    const pushed = pushStep(grid, () => {
        // The cursor goes back to the change, as it does for a change of text.
        const show = function (
            this: UndoAction,
            hot: { selectCell(...at: unknown[]): unknown },
            done: () => void,
        ) {
            const [row, col] = this.changes![0];
            hot.selectCell(row, col, row, col, true, false);
            done();
        };
        return {
            actionType: MARKS_ACTION,
            changes: changes.map(({ row, col }) => [row, col, null, null]),
            undo: show,
            redo: show,
        };
    });
    // Refused while a move is open, and then the last action pushed is not this.
    if (!pushed) return;
    attachMetaUndo(marksSnapshot(changes));
}

export type StepWay = "undo" | "redo";

/**
 * The action an undo or a redo has taken off its stack and not yet run. The
 * hooks that come before it hand out a clone, so this is the only way to it.
 */
export function steppingAction(way: StepWay): object | null {
    return way === "undo" ? lastUndoing : lastRedoing;
}

/** `beforeUndo`: runs the structural effect bound to the action being undone. */
export function runMetaUndoBeforeUndo(): void {
    if (lastUndoing) {
        const effects = snapshots.get(lastUndoing)?.effects;
        if (effects) effects.beforeUndo?.(effects.row);
    }
    lastUndoing = null;
}

/** `beforeRedo`: runs the structural effect bound to the action being redone. */
export function runMetaUndoBeforeRedo(): void {
    if (lastRedoing) {
        const effects = snapshots.get(lastRedoing)?.effects;
        if (effects) effects.beforeRedo?.(effects.row);
    }
    lastRedoing = null;
}

/** `afterUndo`. Returns whether a snapshot was found and restored. */
export function restoreMetaUndo(grid: CellGrid, restored?: MarksRestored): boolean {
    const snap = lastUndone && snapshots.get(lastUndone);
    if (!snap) return false;
    restore(grid, snap, ["after", "before"], restored);
    return true;
}

/** `afterRedo`. Returns whether a snapshot was found and restored. */
export function restoreMetaRedo(grid: CellGrid, restored?: MarksRestored): boolean {
    const snap = lastPushed && snapshots.get(lastPushed);
    if (!snap) return false;
    restore(grid, snap, ["before", "after"], restored);
    if (snap.effects) snap.effects.afterRedo?.(snap.effects.row);
    return true;
}

/** Drops the pending action references. Tests call this between grids. */
export function resetMetaUndo(): void {
    lastPushed = null;
    lastUndone = null;
    lastUndoing = null;
    lastRedoing = null;
}

/** The parts of Handsontable's undo plugin this has to correct. */
export interface UndoPluginLike {
    doneActions?: UndoAction[];
    undoneActions?: UndoAction[];
}

/** Shifts a decoration snapshot's rows the same way the text stack moved. */
function rebaseEntries(entries: MarkEntry[], change: StructuralChange): MarkEntry[] | null {
    const out: MarkEntry[] = [];
    for (const [row, col, marks] of entries) {
        const moved = rebaseRow(row, change, col);
        if (moved === null) return null;
        out.push([moved, col, marks]);
    }
    return out;
}

/**
 * As `rebaseEntries`, for the cells beside a step. One a partner removed took
 * its marks with it, which leaves nothing to put back and the step still whole.
 */
function rebaseBeside(
    beside: MetaSnapshot["beside"],
    change: StructuralChange,
): MetaSnapshot["beside"] {
    if (!beside) return undefined;
    const before = rebaseEntries(beside.before, change);
    const after = rebaseEntries(beside.after, change);
    return before && after ? { before, after } : undefined;
}

/**
 * Corrects both undo histories for a partner's structural change, dropping
 * from each what it cannot correct.
 *
 * A history is undone from the top, so an entry that cannot be corrected
 * takes with it only what lies beneath it: everything above is still an
 * honest step from the grid as it is now. What one entry cannot do without
 * is its own other half - rebasing its text and not its decorations would
 * leave a bold toggle undoing onto a row its text no longer sits on - so an
 * entry is kept whole or dropped whole. Emptying the whole history for one
 * bad entry was Cmd+Z going dead the moment a partner inserted a row.
 *
 * The action objects are corrected in place rather than replaced, because
 * the decoration snapshots are keyed on their identity.
 */
export function rebaseUndoStacks(
    plugin: UndoPluginLike | undefined,
    change: StructuralChange,
): void {
    if (!plugin) return;

    for (const key of ["doneActions", "undoneActions"] as const) {
        const stack = plugin[key];
        if (!stack || stack.length === 0) continue;

        const rebased = rebaseActions(stack, change);
        const metas = stack.map((action) => snapshots.get(action));
        const rebasedMetas = metas.map((meta) =>
            meta
                ? {
                      before: rebaseEntries(meta.before, change),
                      after: rebaseEntries(meta.after, change),
                      beside: rebaseBeside(meta.beside, change),
                  }
                : null,
        );
        const effectRows = metas.map((meta) => {
            const effects = meta?.effects;
            if (!effects) return undefined;
            if (!structuralAffectsColumn(change, effects.col)) return effects.row;
            if (effects.requiresContiguousSuffix && change.at > effects.row) return null;
            return rebaseRow(effects.row, change, effects.col);
        });

        // The newest entry that cannot be corrected, and nothing beneath it
        // is reachable. The top of the stack is its end.
        let cut = -1;
        for (let index = stack.length - 1; index >= 0; index--) {
            const meta = rebasedMetas[index];
            if (
                rebased[index] === null ||
                (meta && (!meta.before || !meta.after)) ||
                effectRows[index] === null
            ) {
                cut = index;
                break;
            }
        }
        if (cut >= 0) {
            // A pending reference to an action just dropped would hang the
            // next snapshot on an object no stack holds.
            const dropped = new Set<object>(stack.splice(0, cut + 1));
            if (lastPushed && dropped.has(lastPushed)) lastPushed = null;
            if (lastUndone && dropped.has(lastUndone)) lastUndone = null;
            if (lastUndoing && dropped.has(lastUndoing)) lastUndoing = null;
            if (lastRedoing && dropped.has(lastRedoing)) lastRedoing = null;
        }

        for (let index = cut + 1; index < rebased.length; index++) {
            const action = stack[index - cut - 1];
            const next = rebased[index]!;
            if (next.changes) action.changes = next.changes;
            if (typeof next.index === "number") action.index = next.index;
            if (next.removedCellMetas) action.removedCellMetas = next.removedCellMetas;
            const meta = rebasedMetas[index];
            const held = snapshots.get(action);
            if (meta && held) {
                held.before = meta.before as MarkEntry[];
                held.after = meta.after as MarkEntry[];
                held.beside = meta.beside;
                const effectRow = effectRows[index];
                if (held.effects && effectRow !== undefined && effectRow !== null) {
                    held.effects.row = effectRow;
                }
            }
        }
    }
}

// --- What somebody else did to a cell --------------------------------------------

/** A change to one cell that is on no history here: a partner's, or a document's. */
export interface OutsideEdit {
    row: number;
    col: number;
    was: { text: string | null; meta: CellMeta };
    now: { text: string | null; meta: CellMeta };
}

type Change = NonNullable<UndoAction["changes"]>[number];

/** Where a step keeps the text a cell has now, and the text it had on the far side. */
const SIDES = { undo: { near: 3, far: 2 }, redo: { near: 2, far: 3 } } as const;

const same = (a: unknown, b: unknown) => (a ?? "") === (b ?? "");

/**
 * How many places down a column a step slid it, or 0 where it did not. A step
 * that opens a cell writes every cell below it with the text of the one above,
 * and nothing on it says so but the texts themselves.
 */
function slideOf(column: readonly Change[], way: StepWay): number {
    const { near, far } = SIDES[way];
    const sign = way === "undo" ? 1 : -1;
    for (let by = 1; by < column.length; by++) {
        const d = by * sign;
        const slid = column.every((change, i) => {
            const from = column[i - d];
            return !from || same(change[near], from[far]);
        });
        if (slid) return d;
    }
    return 0;
}

/**
 * Which cell of a column a step moved a block in had the text that the one at `at` has
 * now, both by their place among the ones it wrote. The texts cannot say: every line the
 * block went past has slid the other way.
 */
function beforeMove(at: number, { height, by }: MovedBlock, way: StepWay): number {
    const passed = Math.abs(by);
    // The block is under what it passed on one side of the step, and over it on the other.
    const isUnder = by > 0 === (way === "undo");
    const above = isUnder ? passed : height;
    return at < above ? at + (isUnder ? height : passed) : at - above;
}

/**
 * Puts an outside edit into one step, and answers with the row the cell was on
 * before it, or null where the step is what put the cell's text there.
 */
function amendStep(action: UndoAction, way: StepWay, row: number, edit: OutsideEdit) {
    const { near, far } = SIDES[way];
    const { col, was, now } = edit;
    const snap = snapshots.get(action);
    const covered = snap && !snap.marksOnly && snap.cols.includes(col) ? snap : null;
    const setMarks = (side: "before" | "after", at: number) => {
        if (!covered) return;
        const rest = covered[side].filter(([r, c]) => r !== at || c !== col);
        const marked = Object.keys(now.meta).length > 0;
        covered[side] = marked ? [...rest, [at, col, now.meta]] : rest;
    };
    const [nearSide, farSide] =
        way === "undo" ? (["after", "before"] as const) : (["before", "after"] as const);

    if (typeof action.index === "number") {
        // A row that is put in or taken out moves what is under it.
        const amount = action.amount ?? action.data?.length ?? 1;
        const opens = (action.actionType === "insert_row") === (way === "undo");
        if (row < action.index) return row;
        if (!opens) return row + amount;
        return row < action.index + amount ? null : row - amount;
    }
    // The step for a moved piece finds its rows by itself, wherever they are.
    if (action.sheets) return null;
    const column = (action.actionType === MARKS_ACTION ? [] : (action.changes ?? []))
        .filter((change) => change[1] === col)
        .sort((a, b) => a[0] - b[0]);
    const at = column.findIndex((change) => change[0] === row);
    if (at === -1) {
        setMarks(nearSide, row);
        setMarks(farSide, row);
        return row;
    }
    const here = column[at];
    if (!same(here[near], was.text)) return null;

    const moved = covered?.moved;
    const isMove = moved && column.length === moved.height + Math.abs(moved.by);
    const slide = covered && !isMove ? slideOf(column, way) : 0;
    const unmoved = same(here[far], here[near]);
    // Read before anything is written, since a text can be on both sides.
    let from: Change | undefined;
    if (isMove) from = column[beforeMove(at, moved, way)];
    else if (slide !== 0) from = column[at - slide];
    else if (unmoved) from = here;
    else if (was.text) {
        const matches = column.filter((change) => same(change[far], was.text));
        if (matches.length === 1) [from] = matches;
    }
    here[near] = now.text;
    setMarks(nearSide, row);
    if (!from) return null;
    from[far] = now.text;
    setMarks(farSide, from[0]);
    return from[0];
}

/**
 * Keeps what somebody else did to a cell through an undo of what this side did
 * around it.
 *
 * A step that slides a column holds the text of every cell it slid, as it was.
 * Undone as recorded, it would take back a tag reworded since, put back a line
 * deleted since, and blank one that has come in. So each edit is followed back
 * through the history, to wherever the cell was at each step, and written into
 * what the step would put there.
 */
export function amendUndoStacks(plugin: UndoPluginLike, edits: readonly OutsideEdit[]): void {
    for (const [stack, way] of [
        [plugin.doneActions, "undo"],
        [plugin.undoneActions, "redo"],
    ] as const) {
        for (const edit of edits) {
            let row: number | null = edit.row;
            for (let i = (stack?.length ?? 0) - 1; i >= 0 && row !== null; i--) {
                row = amendStep(stack![i], way, row, edit);
            }
        }
    }
}
