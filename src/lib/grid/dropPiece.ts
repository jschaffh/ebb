/**
 * Carrying a move out for real: on whichever grids are showing the two sheets,
 * in the store for one that is not on screen, and in the replica a partner is
 * following.
 *
 * It is one undo step, on the history of the pane it was made in. The step
 * holds the move that puts everything back rather than the text that was there,
 * so it works from any sheet and takes nothing back that a partner has done.
 */

import type Handsontable from "handsontable";
import { toast } from "sonner";

import type { CollabOp } from "@/lib/collab/ops";
import { expire } from "@/lib/collab/presence";
import { recordOp } from "@/lib/collab/replica";
import { findRow, nameRow, type RowRef } from "@/lib/collab/rowRef";
import { PIECE_ACTION } from "@/lib/collab/undoRebase";
import type { CellMeta, FlowSheet } from "@/lib/model/flow";
import { useFlowStore } from "@/lib/store/useFlowStore";

import { carryRows, type CarriedRow, type Carry } from "./carry";
import { changeMarks, differingKeys, readMarks, writeMarks } from "./cellMarks";
import { gridWidth } from "./codec";
import { fromMemoryCol, gridCol, toGridCol, type GridCol } from "./colSpace";
import { columnsForFlowSheet } from "./flowColumns";
import { gridShowing } from "./hotInstance";
import { matchDrop } from "./matchDrop";
import { pushOwnUndo, rebaseUndoStacks, type MarkChange, type UndoPluginLike } from "./metaUndo";
import { getPresences } from "./presenceBridge";
import { sheetGrid, type SheetGrid } from "./sheetGrid";
import { PIECE_WRITE } from "./staleSource";

/** A move that can be made later, with each row it needs named at both ends. */
interface Named {
    carry: Carry;
    rows: { from: RowRef | null; to: RowRef | null }[];
    beside: Beside[];
}

/** A cell the move gives other marks and does not move, such as an argument it names. */
interface Beside {
    sheetId: string;
    row: RowRef | null;
    col: GridCol;
    was: CellMeta;
    now: CellMeta;
}

/** What a move does besides carrying its cells. */
interface Extra {
    beside?: readonly Beside[];
    /**
     * Given for a drop whose number is to be its argument's: whether it lands
     * right under an answer, and so answers what that one does.
     */
    under?: boolean;
}

/** A sheet is replaced and never written to, so what was read off one stands. */
const read = new WeakMap<FlowSheet, SheetGrid>();

/** A sheet of the open round, held in memory. It is shared, so copy it to change it. */
export function sheetInMemory(sheetId: string): SheetGrid | null {
    const { round } = useFlowStore.getState();
    const sheet = round?.sheets.find((s) => s.id === sheetId);
    if (!round || !sheet) return null;
    const width = gridWidth(columnsForFlowSheet(round, sheet), sheet.data);
    const known = read.get(sheet);
    // Swapping the speaking order changes the width and not the sheet.
    if (known?.countCols() === width) return known;
    const grid = sheetGrid(sheet, width);
    read.set(sheet, grid);
    return grid;
}

/** Puts what is on a sheet's grid in the store, an open editor's text included. */
export function settle(sheetId: string): void {
    const shown = gridShowing(sheetId);
    if (!shown) return;
    const editor = shown.hot.getActiveEditor();
    if (editor?.isOpened()) editor.finishEditing();
    shown.context.mutated?.();
}

/** Writes what changed between two states of a sheet to where the sheet lives. */
function write(sheetId: string, before: SheetGrid, after: SheetGrid): void {
    const shown = gridShowing(sheetId);
    if (!shown) {
        const { data, meta } = after.toSheet();
        useFlowStore.getState().updateSheetData(sheetId, data, meta);
        return;
    }
    const { hot, context } = shown;
    const changes: [row: number, col: number, text: string | null][] = [];
    const marked: [row: number, col: GridCol][] = [];
    const onPane = (col: GridCol) => toGridCol(fromMemoryCol(col), context.spacers);
    for (let row = 0; row < after.countRows(); row++) {
        for (let c = 0; c < after.countCols(); c++) {
            const col = gridCol(c);
            const text = after.getDataAtCell(row, col) as string | null;
            if (before.getDataAtCell(row, col) !== text) {
                changes.push([row, onPane(col), text]);
            }
            const marks = readMarks(after, row, col);
            if (differingKeys(readMarks(before, row, col), marks).length > 0) {
                marked.push([row, col]);
            }
        }
    }
    hot.batch(() => {
        const last = Math.max(...changes.map(([row]) => row), ...marked.map(([row]) => row));
        const short = last + 1 - hot.countRows();
        if (short > 0) hot.alter("insert_row_below", hot.countRows() - 1, short, "auto");
        for (const [row, col] of marked) {
            writeMarks(hot, row, onPane(col), readMarks(after, row, col));
        }
        hot.setDataAtCell(changes, PIECE_WRITE);
    });
    context.mutated?.();
}

/**
 * Gives what `back` says has landed on `to` the numbers of the arguments it is
 * beside. What that changes on the piece goes into `back`, so undoing the move
 * undoes it, and what it changes on any other cell is answered with.
 */
function match(to: SheetGrid, back: Carry, under: boolean, ops: CollabOp[]): MarkChange[] {
    const state = useFlowStore.getState();
    const sheet = state.round?.sheets.find((s) => s.id === back.from);
    if (!state.round || !sheet) return [];
    const landed = back.rows.flatMap(({ from: row, cells }) =>
        cells.map((cell) => ({ row, col: cell.from, cell })),
    );
    // A blank answer already said what it answers, so what filled it does too.
    const open = landed.filter(
        ({ row, col, cell: { leave } }) =>
            !leave.replyTo || readMarks(to, row, col).replyTo !== leave.replyTo,
    );
    const elsewhere: MarkChange[] = [];
    for (const change of matchDrop(state.round, sheet, to, open, under, state)) {
        const { row, col, before, after } = change;
        ops.push({ kind: "cellMeta", sheetId: sheet.id, col, row, meta: after });
        const part = landed.find((at) => at.row === row && at.col === col)?.cell;
        if (part) part.marks = [after, part.marks?.[1] ?? before];
        else elsewhere.push(change);
    }
    return elsewhere;
}

/**
 * Makes a move, and answers with the one that undoes it, or null when there was
 * nothing to do. `pane` is the grid whose history the step is on.
 */
function make(carry: Carry, pane: Handsontable, extra: Extra = {}): Named | null {
    for (const id of new Set([carry.from, carry.to])) settle(id);
    const held = sheetInMemory(carry.from);
    const met = sheetInMemory(carry.to);
    if (!held || !met) return null;
    const from = held.copy();
    const to = held === met ? from : met.copy();
    const nameAll = (sheetId: string, rows: readonly CarriedRow[]) =>
        rows.map((row) => nameRow(sheetId, row.from, fromMemoryCol(row.cells[0].from)));
    const left = nameAll(carry.from, carry.rows);
    const beside: Beside[] = [];
    const named: CollabOp[] = [];
    for (const cell of extra.beside ?? []) {
        const { sheetId, col, was, now } = cell;
        const at = findRow(sheetId, cell.row);
        if (!at || at.gone) continue;
        const grid = sheetId === carry.from ? from : to;
        const meta = changeMarks(readMarks(grid, at.row, col), was, now);
        writeMarks(grid, at.row, col, meta);
        named.push({ kind: "cellMeta", sheetId, col, row: at.row, meta });
        beside.push({ ...cell, was: now, now: was });
    }
    const editing = expire(getPresences(), Date.now()).filter(
        (peer) => peer.editing && peer.sheetId === carry.from,
    );
    const { ops, back } = carryRows(from, to, carry, (row) =>
        editing.some((peer) => peer.row === row),
    );
    ops.unshift(...named);
    const matched = extra.under === undefined ? [] : match(to, back, extra.under, ops);
    const same = (was: SheetGrid, now: SheetGrid) =>
        JSON.stringify(was.toSheet()) === JSON.stringify(now.toSheet());
    if (same(held, from) && same(met, to)) return null;

    write(carry.from, held, from);
    if (to !== from) write(carry.to, met, to);
    for (const op of ops) {
        recordOp(op);
        if (op.kind !== "insertRow" && op.kind !== "removeRow") continue;
        // The other pane of a split has a history of its own, and its rows moved.
        const shown = gridShowing(op.sheetId);
        if (!shown || shown.hot === pane) continue;
        rebaseUndoStacks(shown.hot.getPlugin("undoRedo") as unknown as UndoPluginLike, {
            kind: op.kind,
            at: op.row,
            amount: 1,
            scope: { kind: "row" },
        });
    }
    const landed = nameAll(back.from, back.rows);
    for (const { row, col: at, before, after } of matched) {
        const col = gridCol(at);
        const name = nameRow(carry.to, row, fromMemoryCol(col));
        beside.push({ sheetId: carry.to, row: name, col, was: after, now: before });
    }
    return { carry: back, rows: landed.map((from, i) => ({ from, to: left[i] })), beside };
}

/** The move as it stands now, wherever its rows have gone since it was named. */
function relocate({ carry, rows }: Named): Carry {
    return {
        ...carry,
        rows: carry.rows.flatMap((row, i) => {
            const from = findRow(carry.from, rows[i].from);
            // A partner deleted the row it was on, and what was on it.
            if (from?.gone) return [];
            const to = findRow(carry.to, rows[i].to);
            return [
                {
                    ...row,
                    from: from?.row ?? row.from,
                    to: to?.row ?? row.to,
                    opens: to?.gone ?? row.opens,
                },
            ];
        }),
    };
}

/** Puts the cursor on what a move left at `from`, turning to that sheet if no pane shows it. */
function show(pane: Handsontable, { from: sheetId, rows }: Carry): void {
    const cols = rows.flatMap((row) => row.cells.map((cell) => cell.from));
    const [top, bottom] = [rows[0].from, rows[rows.length - 1].from];
    const [first, last] = [Math.min(...cols), Math.max(...cols)];
    const shown = gridShowing(sheetId);
    if (!shown) useFlowStore.getState().revealCell(sheetId, top, first);
    else if (shown.hot === pane) {
        const { spacers } = shown.context;
        pane.selectCells([[top, first + spacers, bottom, last + spacers]], true);
    }
}

/** The step that takes a move back, and then makes it again, and so on. */
function stepFor(first: Named): object {
    let next = first;
    const run = (pane: Handsontable, done: () => void) => {
        const carry = relocate(next);
        const made = carry.rows.length > 0 ? make(carry, pane, { beside: next.beside }) : null;
        if (made) {
            next = made;
            show(pane, made.carry);
        } else toast.error("What was moved is no longer there");
        done();
    };
    return { actionType: PIECE_ACTION, undo: run, redo: run };
}

/**
 * Moves a piece as one undo step of `pane`'s. A move that changes nothing is
 * none. `under` says it lands right under the answer above it, which is what its
 * number goes by when a drop is to match its argument.
 */
export function dropPiece(pane: Handsontable, carry: Carry, under: boolean): void {
    const { matchDroppedAnswers } = useFlowStore.getState();
    const made = make(carry, pane, matchDroppedAnswers ? { under } : {});
    if (!made) return;
    pushOwnUndo(pane, stepFor(made));
    show(pane, made.carry);
}
