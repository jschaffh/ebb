/**
 * Moving rows of cells from one place on the flow to another, as one step that
 * can be taken back.
 *
 * What comes out is the move that undoes it, in the same shape as what went in,
 * so undo and redo are this same function again. Neither replays saved text:
 * each carries whatever the cells say by then, so a partner's edit made in the
 * meantime goes along with the cell it was made in.
 */

import type { CollabOp } from "@/lib/collab/ops";
import type { CellMeta } from "@/lib/model/flow";

import { changeMarks, readMarks, writeMarks } from "./cellMarks";
import type { GridCol } from "./colSpace";
import { closeEmptyRows, isBlank, openRows } from "./makeRoom";
import type { SheetGrid } from "./sheetGrid";

export interface CarriedCell {
    from: GridCol;
    to: GridCol;
    /** The marks the move changes: what they were, and what they become. */
    marks?: readonly [was: CellMeta, now: CellMeta];
    /** What stays behind on the blank cell. */
    leave: CellMeta;
}

/** One row of a piece. The rows of a move run top to bottom at both ends. */
export interface CarriedRow {
    from: number;
    /** The row it leaves closes up, if nothing is left on it. */
    closes: boolean;
    to: number;
    /** A row opens at the top edge of `to` to hold it. */
    opens: boolean;
    cells: CarriedCell[];
}

/** A move between two sheets, or within one. */
export interface Carry {
    from: string;
    to: string;
    rows: CarriedRow[];
}

/**
 * Carries the rows across, and answers with the ops that tell a partner and the
 * move that puts everything back.
 *
 * The two grids are the same object for a move within one sheet. Rows open
 * first and close last, so in between every row involved is on the sheet at
 * once, and one set of numbers names them all.
 *
 * `busy` names a row of `from` a partner has an editor open on. It stays even
 * when it is blank, or what they are typing would land somewhere else.
 */
export function carryRows(
    from: SheetGrid,
    to: SheetGrid,
    carry: Carry,
    busy: (row: number) => boolean = () => false,
): { ops: CollabOp[]; back: Carry } {
    const same = from === to;
    const ops: CollabOp[] = [];
    const moving = new Set(
        same ? carry.rows.flatMap((r) => r.cells.map((c) => `${r.from},${c.from}`)) : [],
    );
    // A cell can have been written in since the move was planned, which is what
    // an undo finds when a partner has used the space. It gets a row of its own.
    const rows = carry.rows.map((row) => ({
        ...row,
        opens:
            row.opens ||
            row.cells.some(
                (cell) => !isBlank(to, row.to, cell.to) && !moving.has(`${row.to},${cell.to}`),
            ),
    }));

    // --- Open --------------------------------------------------------------------
    const edges = rows.filter((row) => row.opens).map((row) => row.to);
    const pushed = (row: number) => row + edges.filter((edge) => edge <= row).length;
    let opened = 0;
    const lanes = rows.map((row) => ({
        row,
        from: same ? pushed(row.from) : row.from,
        to: row.opens ? row.to + opened++ : pushed(row.to),
    }));
    to.growTo(Math.max(to.countRows() + edges.length, ...lanes.map((lane) => lane.to + 1)));
    for (const { row, to: at } of lanes) {
        if (!row.opens) continue;
        to.apply(openRows(to, at, 1));
        ops.push({ kind: "insertRow", sheetId: carry.to, row: at });
    }

    // --- Move --------------------------------------------------------------------
    const hands = lanes.flatMap((lane) =>
        lane.row.cells.map((cell) => ({
            cell,
            fromRow: lane.from,
            toRow: lane.to,
            text: isBlank(from, lane.from, cell.from)
                ? null
                : (from.getDataAtCell(lane.from, cell.from) as string),
            marks: readMarks(from, lane.from, cell.from),
        })),
    );
    for (const { cell, fromRow } of hands) {
        from.apply([[fromRow, cell.from, null]]);
        writeMarks(from, fromRow, cell.from, cell.leave);
    }
    const under = new Map<CarriedCell, CellMeta>();
    const written = new Set<string>();
    for (const { cell, toRow: row, text, marks } of hands) {
        const covered = readMarks(to, row, cell.to);
        under.set(cell, covered);
        const now = cell.marks ? changeMarks(marks, ...cell.marks) : marks;
        to.apply([[row, cell.to, text]]);
        writeMarks(to, row, cell.to, now);
        if (same) written.add(`${row},${cell.to}`);
        if (text === null && Object.keys({ ...now, ...covered }).length === 0) continue;
        const at = { sheetId: carry.to, col: cell.to, row };
        ops.push({ kind: "cellText", ...at, text }, { kind: "cellMeta", ...at, meta: now });
    }
    // Said after the cells they went to, so a link that drops halfway leaves a
    // partner with the piece twice and never without it.
    for (const { cell, fromRow: row, text, marks } of hands) {
        if (written.has(`${row},${cell.from}`)) continue;
        if (text === null && Object.keys({ ...marks, ...cell.leave }).length === 0) continue;
        const at = { sheetId: carry.from, col: cell.from, row };
        ops.push(
            { kind: "cellText", ...at, text: null },
            { kind: "cellMeta", ...at, meta: cell.leave },
        );
    }

    // --- Close -------------------------------------------------------------------
    const done = lanes.filter(({ row }) => row.closes && !busy(row.from)).map((lane) => lane.from);
    const { changes, closed } = closeEmptyRows(from, done);
    from.apply(changes);
    for (const row of closed.toReversed()) {
        ops.push({ kind: "removeRow", sheetId: carry.from, row });
    }

    const pulled = (row: number) => row - closed.filter((gone) => gone < row).length;
    const back = lanes.map((lane) => ({
        from: same ? pulled(lane.to) : lane.to,
        closes: lane.row.opens,
        to: pulled(lane.from),
        opens: closed.includes(lane.from),
        cells: lane.row.cells.map((cell) => ({
            from: cell.to,
            to: cell.from,
            leave: under.get(cell)!,
            ...(cell.marks && { marks: [cell.marks[1], cell.marks[0]] as const }),
        })),
    }));
    return { ops, back: { from: carry.to, to: carry.from, rows: back } };
}
