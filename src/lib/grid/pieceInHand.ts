/**
 * The piece being moved right now, by the pointer or by the keyboard: a
 * module-level singleton, following the `moveSession.ts` pattern.
 *
 * It belongs to no pane, because it can be picked up in one and put down in
 * another, or on a sheet that replaces the one it came from. The flow itself is
 * untouched until it lands, so letting go of it is all that cancelling takes.
 *
 * Lines out of a file are a piece like any other, held on a sheet of their own
 * that is not in the round until they are put down on one that is.
 */

import type Handsontable from "handsontable";

import type { PlannedCell } from "@/lib/bridge/flowPlan";
import { findRow, nameRow, type RowRef } from "@/lib/collab/rowRef";
import { focusedSheetId, useFlowStore } from "@/lib/store/useFlowStore";

import { hasAnswersBelow } from "./answerEdits";
import {
    answerColumn,
    argumentColumn,
    storedCells,
    type AnswerColumn,
    type SheetCells,
} from "./answerNumbers";
import type { Carry } from "./carry";
import { readMarks, writeMarks } from "./cellMarks";
import {
    fromMemoryCol,
    gridCol,
    toGridCol,
    toMemoryCol,
    type GridCol,
    type ModelCol,
} from "./colSpace";
import { dropPiece, OFF_FLOW, settle, sheetInMemory, type Shelf } from "./dropPiece";
import { answeredColumn } from "./extendCells";
import { columnsForFlowSheet } from "./flowColumns";
import { gridShowing } from "./hotInstance";
import type { MoveRange } from "./moveSession";
import {
    inPiece,
    pieceAt,
    planDrop,
    spotAt,
    startsArgument,
    stopsIn,
    type Held,
    type Piece,
    type Spot,
} from "./pieces";
import { sheetGrid, type SheetGrid } from "./sheetGrid";
import { inPlace, isPlain, waitingMarks } from "./typedUnder";

/** A sheet's columns are what is asked about, and not what is in them. */
const NO_CELLS: SheetCells = { rows: 0, text: () => "", marks: () => ({}) };

interface InHand {
    /** The sheet it came from, or `OFF_FLOW` with the lines themselves in `shelf`. */
    sheetId: string;
    shelf?: Shelf;
    /** The sheet to be back on if it lands nowhere. */
    home: string | null;
    piece: Piece;
    /** Each of its rows by name, so a partner's change cannot swap what is held. */
    rows: (RowRef | null)[];
    /** Which of its columns the pointer has hold of. */
    grabbed: number;
    by: "pointer" | "keys";
    /** Where it would land, or null where it cannot, or where it already is. */
    aim: { sheetId: string; spot: Spot } | null;
    /** Where the arrow keys last were, by the first of the piece's columns. */
    at: { sheetId: string; row: number; col: GridCol };
}

let hand: InHand | null = null;

/**
 * Takes hold of the piece at a cell. `selected` is in the sheet's own columns.
 * Answers whether there was one.
 */
export function pickUp(
    sheetId: string,
    row: number,
    col: ModelCol,
    selected: readonly MoveRange[],
    by: InHand["by"],
): boolean {
    settle(sheetId);
    const grid = sheetInMemory(sheetId);
    const piece = grid && pieceAt(grid, row, toMemoryCol(col), selected);
    if (!piece) return false;
    const first = (r: number) => piece.cols.find((c) => inPiece(piece, r, c))!;
    hand = {
        sheetId,
        home: sheetId,
        piece,
        rows: piece.rows.map((r) => nameRow(sheetId, r, fromMemoryCol(first(r)))),
        grabbed: piece.cols.indexOf(toMemoryCol(col)),
        by,
        aim: null,
        at: { sheetId, row: piece.rows[0], col: piece.cols[0] },
    };
    return true;
}

/**
 * Takes hold of lines that are not on the flow yet, one to a row. Answers
 * whether there were any.
 */
export function pickUpLines(lines: readonly PlannedCell[]): boolean {
    if (lines.length === 0) return false;
    const col = gridCol(0);
    const data = lines.map(({ text }) => [text]);
    const meta = Object.fromEntries(lines.map((line, row) => [`${row},${col}`, line.meta]));
    const rows = lines.map((_, row) => row);
    hand = {
        sheetId: OFF_FLOW,
        shelf: { grid: sheetGrid({ data, meta }, 1) },
        home: focusedSheetId(useFlowStore.getState()),
        piece: { rows, cols: [col], cells: new Set(rows.map((row) => `${row},${col}`)) },
        rows: rows.map(() => null),
        grabbed: 0,
        by: "pointer",
        aim: null,
        at: { sheetId: OFF_FLOW, row: 0, col },
    };
    return true;
}

/** Puts nothing anywhere. The flow is as it was. */
export function letGo(): void {
    hand = null;
}

export function heldBy(): InHand["by"] | null {
    return hand?.by ?? null;
}

/** The sheet to go back to if the piece in hand lands nowhere. */
export function heldFrom(): string | null {
    return hand?.home ?? null;
}

const heldGrid = () => hand && (hand.shelf?.grid ?? sheetInMemory(hand.sheetId));

/** The cells of the piece, the one it was picked up by first. */
export function heldCells(): { row: number; col: ModelCol }[] {
    return [...(hand?.piece.cells ?? [])].map((cell) => {
        const [row, col] = cell.split(",").map(Number);
        return { row, col: fromMemoryCol(gridCol(col)) };
    });
}

/** The text of the piece's first line, and how many more filled cells it has. */
export function heldText(): { text: string; more: number } | null {
    const grid = heldGrid();
    if (!grid) return null;
    const lines = heldCells()
        .map(({ row, col }) => (grid.getDataAtCell(row, toMemoryCol(col)) as string | null) ?? "")
        .filter((text) => text !== "");
    return { text: lines[0]?.split("\n")[0] ?? "", more: lines.length - 1 };
}

/** The piece and the sheet it is on, as both are now. */
function current(): Held | null {
    if (!hand) return null;
    const from = heldGrid();
    if (!from) return null;
    const { piece, rows, sheetId } = hand;
    const now = piece.rows.map((row, i) => findRow(sheetId, rows[i]) ?? { row, gone: false });
    // A partner deleted part of it. What is left is not what was picked up.
    if (now.some(({ gone }) => gone)) {
        hand = null;
        return null;
    }
    if (now.some(({ row }, i) => row !== piece.rows[i])) {
        const moved = new Map(piece.rows.map((row, i) => [row, now[i].row]));
        const cells = [...piece.cells].map((cell) => {
            const [row, col] = cell.split(",").map(Number);
            return `${moved.get(row)},${col}`;
        });
        hand.piece = { ...piece, rows: now.map(({ row }) => row), cells: new Set(cells) };
    }
    return { from, piece: hand.piece };
}

const speechesOn = (sheetId: string) => {
    const { round } = useFlowStore.getState();
    const sheet = round?.sheets.find((s) => s.id === sheetId);
    return round && sheet ? columnsForFlowSheet(round, sheet) : [];
};

/** The column the arguments answered in `col` are in, on this sheet. */
export function asksOf(sheetId: string, col: GridCol): GridCol | null {
    const columns = speechesOn(sheetId);
    // Question and response are a pair of their own on a cross-ex sheet.
    if (columns[col]?.group !== undefined) return null;
    const asks = answeredColumn(columns, col);
    return asks === null ? null : gridCol(asks);
}

/** Whether a column on this sheet is what the answers beside it are numbered by. */
function isAnswered(sheetId: string, col: GridCol): boolean {
    const state = useFlowStore.getState();
    const sheet = state.round?.sheets.find((s) => s.id === sheetId);
    const found = state.round && sheet && argumentColumn(state.round, sheet, NO_CELLS, state);
    return found?.col === col;
}

/** The numbered answers of a column on this sheet, or null where it has none. */
function answersIn(sheetId: string, col: GridCol): AnswerColumn | null {
    const state = useFlowStore.getState();
    const sheet = state.round?.sheets.find((s) => s.id === sheetId);
    if (!state.round || !sheet) return null;
    const found = answerColumn(state.round, sheet, storedCells(sheet), state);
    return found?.col === col ? found : null;
}

/**
 * The sheet a piece lands on, with what the blank cell the cursor was sent down to is to
 * be part of on it. That is only remembered until the cell says something.
 */
function withWaiting(pane: Handsontable, onto: string, to: SheetGrid, spot: Spot): SheetGrid {
    const shown = gridShowing(onto);
    if (shown?.hot !== pane) return to;
    const col = toGridCol(fromMemoryCol(spot.col), shown.context.spacers);
    const marks = waitingMarks(pane, spot.row, col);
    if (!marks || !isPlain(readMarks(to, spot.row, spot.col))) return to;
    const own = to.copy();
    const joined = inPlace(answersIn(onto, spot.col), spot.row, marks);
    writeMarks(own, spot.row, spot.col, { ...readMarks(own, spot.row, spot.col), ...joined });
    return own;
}

/** The same speech on another sheet, which can start later in the round. */
function sameSpeech(from: string, col: GridCol, to: string): GridCol {
    const id = speechesOn(from)[col]?.id;
    const at = from === to ? -1 : speechesOn(to).findIndex((speech) => speech.id === id);
    return at === -1 ? col : gridCol(at);
}

// --- Aiming --------------------------------------------------------------------

/** Aims at the cell under the pointer. Answers whether the piece can land there. */
export function aimAt(sheetId: string, row: number, col: ModelCol, lower: boolean): boolean {
    const held = current();
    const to = sheetInMemory(sheetId);
    if (!hand || !held || !to) return false;
    const spot = spotAt(held, to, row, toMemoryCol(col), lower, hand.grabbed);
    hand.aim = spot && { sheetId, spot };
    return spot !== null;
}

/** Aims nowhere, for a pointer that has left the flow. */
export function aimAway(): void {
    if (hand) hand.aim = null;
}

const rowOf = (spot: Spot) => (spot.under ? spot.row - 1 : spot.row);

/**
 * Steps the aim with an arrow key. Up and Down go to the next place the piece
 * can land, or with `far` to the next one beside an argument. Left and Right
 * keep the row.
 */
export function stepAim(
    sheetId: string,
    { rows = 0, cols = 0, far = false }: { rows?: number; cols?: number; far?: boolean },
): void {
    const held = current();
    const to = sheetInMemory(sheetId);
    if (!hand || !held || !to) return;
    const { piece } = held;
    const width = piece.cols[piece.cols.length - 1] - piece.cols[0];
    const from = sameSpeech(hand.at.sheetId, hand.at.col, sheetId);
    const col = gridCol(Math.min(Math.max(from + cols, 0), to.countCols() - 1 - width));
    const stops = stopsIn(held, to, col);
    const rowAt = (stop: Spot | null) => (stop ? rowOf(stop) : piece.rows[0]);
    const { aim, at } = hand;
    let index = stops.findIndex(
        (stop) => stop?.row === aim?.spot.row && stop?.under === aim?.spot.under,
    );
    if (rows === 0 || index === -1) {
        // Another speech or another sheet: the nearest place to the same row.
        const away = (stop: Spot | null) => Math.abs(rowAt(stop) - at.row);
        index = stops.reduce((best, stop, i) => (away(stop) < away(stops[best]) ? i : best), 0);
    } else if (far) {
        const asks = asksOf(sheetId, col);
        const beside = (stop: Spot | null) =>
            asks !== null && stop !== null && startsArgument(to, rowAt(stop), asks);
        do index += rows;
        while (index > 0 && index < stops.length - 1 && !beside(stops[index]));
    } else index += rows;
    const spot = stops[Math.min(Math.max(index, 0), stops.length - 1)] ?? null;
    hand.aim = spot && { sheetId, spot };
    hand.at = { sheetId, row: rowAt(spot), col };
}

/** The row the arrow keys are on, for the pane to keep in view. */
export function aimedRow(): number | null {
    return hand?.at.row ?? null;
}

// --- Drawing -------------------------------------------------------------------

/** Whether a cell is part of the piece in hand. Called once per rendered cell. */
export function isInHand(sheetId: string, row: number, col: ModelCol): boolean {
    return hand !== null && hand.sheetId === sheetId && inPiece(hand.piece, row, col);
}

/** The cells that wear the bar, and which edge of them it is on. */
export function aimedCells(
    sheetId: string,
): { row: number; cols: ModelCol[]; edge: "top" | "bottom" } | null {
    if (!hand?.aim || hand.aim.sheetId !== sheetId) return null;
    const { spot } = hand.aim;
    const { cols } = hand.piece;
    return {
        row: rowOf(spot),
        cols: cols.map((col) => fromMemoryCol(gridCol(spot.col + (col - cols[0])))),
        edge: spot.under ? "bottom" : "top",
    };
}

// --- Landing -------------------------------------------------------------------

/**
 * Puts the piece down where it is aimed, as one undo step of `pane`'s. Answers
 * with what `dropPiece` does, or null when nothing landed. `stay` leaves the
 * cursor alone.
 */
export function putDown(pane: Handsontable, stay = false): Carry | null {
    const aim = hand?.aim;
    // A partner's line can be waiting on an open editor to close.
    for (const id of new Set([hand?.sheetId, aim?.sheetId])) if (id) settle(id);
    const held = current();
    const to = aim ? sheetInMemory(aim.sheetId) : null;
    if (!hand || !held || !aim || !to) {
        hand = null;
        return null;
    }
    const { sheetId: from, shelf } = hand;
    const { sheetId: onto } = aim;
    const { spot } = aim;
    const answers = answersIn(onto, spot.col);
    const rows = planDrop(
        held,
        held.from === to ? to : withWaiting(pane, onto, to, spot),
        spot,
        asksOf(onto, spot.col),
        {
            isAnswered: (col) => isAnswered(onto, col),
            still: answers !== null && hasAnswersBelow(answers, spot.row),
        },
    );
    hand = null;
    const { under } = aim.spot;
    return dropPiece(pane, { from, to: aim.sheetId, rows }, { under, shelf, stay });
}
