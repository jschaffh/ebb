/**
 * What can be picked up off a flow, and where it may be put down.
 *
 * A piece is a block, one cell of it, any typed cell, or whatever is selected.
 * Everything here reads sheets held in memory and writes to none: a plan is a
 * list of rows for `carryRows` to move, so the bar can ask what a drop would do
 * on every pointer move.
 */

import type { CellMeta } from "@/lib/model/flow";

import type { CarriedRow } from "./carry";
import { differingKeys, readMarks, writeMarks } from "./cellMarks";
import type { CellGrid } from "./cellShift";
import { gridCol, type GridCol } from "./colSpace";
import { isBlank } from "./makeRoom";
import type { MoveRange } from "./moveSession";
import type { SheetGrid } from "./sheetGrid";

/** Cells that move together. They keep their order and their columns. */
export interface Piece {
    /** The rows it takes, top to bottom. Rows between them that are not its own stay. */
    rows: number[];
    cols: GridCol[];
    /** `row,col` of each cell in it. A selection can take only some of its rows by columns. */
    cells: ReadonlySet<string>;
}

/** A piece in hand, with the sheet it was picked up from. */
export interface Held {
    from: SheetGrid;
    piece: Piece;
}

/** Where a piece would land. */
export interface Spot {
    row: number;
    /** The column its first one lands in. */
    col: GridCol;
    /** Right under the cell above, in that answer, rather than beside what is on this row. */
    under: boolean;
}

const cellAt = (row: number, col: number) => `${row},${col}`;

export function inPiece(piece: Piece, row: number, col: number): boolean {
    return piece.cells.has(cellAt(row, col));
}

// --- Blocks --------------------------------------------------------------------

const HEADINGS: readonly CellMeta["kind"][] = ["pocket", "hat", "block"];

/** Whether a cell is a heading, which is where any block above it ends. */
export function isHeading({ kind }: CellMeta): boolean {
    return HEADINGS.includes(kind);
}

/**
 * The next cell from `row` on, going by `step`, that names its block. A heading
 * with no block of its own is where any block has to end.
 */
function nextInBlock(
    grid: CellGrid,
    row: number,
    col: GridCol,
    step: 1 | -1,
): { row: number; block: string } | null {
    for (let r = row; r >= 0 && r < grid.countRows(); r += step) {
        const marks = readMarks(grid, r, col);
        if (marks.block) return { row: r, block: marks.block };
        if (isHeading(marks)) return null;
    }
    return null;
}

/** The block with cells both above the top edge of `row` and at or below it. */
export function blockAcross(grid: CellGrid, row: number, col: GridCol): string | null {
    const above = nextInBlock(grid, row - 1, col, -1);
    if (!above) return null;
    return nextInBlock(grid, row, col, 1)?.block === above.block ? above.block : null;
}

/** The first and last rows of the block that has a cell on `row`. */
export function blockSpan(
    grid: CellGrid,
    row: number,
    col: GridCol,
): [first: number, last: number] {
    const { block } = readMarks(grid, row, col);
    const reach = (step: 1 | -1) => {
        let end = row;
        for (;;) {
            const next = nextInBlock(grid, end + step, col, step);
            if (next?.block !== block) return end;
            end = next!.row;
        }
    };
    return block ? [reach(-1), reach(1)] : [row, row];
}

/**
 * Names the blocks among copied cells afresh, so a copy is a block of its own
 * and not more of the original. A cell copied out of its block alone is in none.
 */
export function rekeyBlocks(marks: readonly CellMeta[]): CellMeta[] {
    const names = new Map<string, string | undefined>();
    for (const { block } of marks) {
        if (block) names.set(block, names.has(block) ? crypto.randomUUID() : undefined);
    }
    return marks.map((cell) => {
        const { block, ...rest } = cell;
        const name = block && names.get(block);
        return name ? { ...rest, block: name } : rest;
    });
}

// --- Picking up ----------------------------------------------------------------

const within = ({ startRow, endRow, startCol, endCol }: MoveRange, row: number, col: number) =>
    row >= startRow && row <= endRow && col >= startCol && col <= endCol;

/**
 * The piece a cell belongs to, or null where there is nothing to pick up. A
 * cell among several selected ones brings them all, and the heading of a block
 * always brings the block.
 */
export function pieceAt(
    grid: CellGrid,
    row: number,
    col: GridCol,
    selected: readonly MoveRange[] = [],
): Piece | null {
    if (isBlank(grid, row, col)) return null;
    const cells = new Set<string>();
    /** The last row of each block in it, which can be a blank one that is still in the block. */
    const ends: number[] = [];
    const take = (r: number, c: GridCol) => {
        cells.add(cellAt(r, c));
        if (readMarks(grid, r, c).kind !== "block") return;
        const [first, last] = blockSpan(grid, r, c);
        for (let at = first; at <= last; at++) cells.add(cellAt(at, c));
        ends.push(last);
    };
    take(row, col);
    if (selected.some((range) => within(range, row, col))) {
        for (const { startRow, endRow, startCol, endCol } of selected) {
            for (let r = Math.max(startRow, 0); r <= endRow && r < grid.countRows(); r++) {
                for (let c = Math.max(startCol, 0); c <= endCol; c++) take(r, gridCol(c));
            }
        }
    }

    const at = [...cells].map((cell) => cell.split(",").map(Number));
    const filled = at.filter(([r, c]) => !isBlank(grid, r, gridCol(c))).map(([r]) => r);
    const top = Math.min(...filled);
    const bottom = Math.max(...filled, ...ends);
    // Blank cells between two lines are the spacing of the piece, and blank
    // ones past its ends are only where the selection ran to.
    const kept = at.filter(([r]) => r >= top && r <= bottom);
    const sorted = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);
    return {
        rows: sorted(kept.map(([r]) => r)),
        cols: sorted(kept.map(([, c]) => c)).map(gridCol),
        cells: new Set(kept.map(([r, c]) => cellAt(r, c))),
    };
}

/** The sheet as it is with the piece in the air: its cells are blank. */
function lifted({ from, piece }: Held, to: SheetGrid): SheetGrid {
    if (from !== to) return to;
    const grid = to.copy();
    for (const row of piece.rows) {
        for (const col of piece.cols) {
            if (!inPiece(piece, row, col)) continue;
            grid.apply([[row, col, null]]);
            writeMarks(grid, row, col, {});
        }
    }
    return grid;
}

// --- Putting down --------------------------------------------------------------

/** The column each of the piece's lands in, when its first lands in `first`. */
const landing = (piece: Piece, first: GridCol): GridCol[] =>
    piece.cols.map((col) => gridCol(first + (col - piece.cols[0])));

const bringsBlock = ({ from, piece }: Held) =>
    piece.rows.some((row) =>
        piece.cols.some(
            (col) => inPiece(piece, row, col) && readMarks(from, row, col).kind === "block",
        ),
    );

/**
 * Where the piece lands when it is let go over a cell, or null where it cannot,
 * which includes where it already is.
 *
 * Over a blank cell it takes that cell. Over text it goes above or below, by
 * `lower`, the half pointed at. A block never goes inside another one, so over
 * the middle of one it goes to the nearer end. `grabbed` is which of its
 * columns the pointer has hold of.
 */
export function spotAt(
    held: Held,
    to: SheetGrid,
    row: number,
    col: GridCol,
    lower: boolean,
    grabbed = 0,
): Spot | null {
    return spotOn(held, to, lifted(held, to), row, col, lower, grabbed);
}

/** `spotAt`, with `grid` the sheet as it is with the piece in the air. */
function spotOn(
    held: Held,
    to: SheetGrid,
    grid: SheetGrid,
    row: number,
    col: GridCol,
    lower: boolean,
    grabbed = 0,
): Spot | null {
    const { from, piece } = held;
    const first = gridCol(col - (piece.cols[grabbed] - piece.cols[0]));
    const cols = landing(piece, first);
    if (first < 0 || cols[cols.length - 1] >= to.countCols()) return null;
    if (from === to && inPiece(piece, row, col)) return null;

    const blank = isBlank(grid, row, col);
    let spot: Spot = { row: row + (!blank && lower ? 1 : 0), col: first, under: !blank && lower };
    let beside = blank;
    if (bringsBlock(held)) {
        const host = cols.find((c) => blockAcross(grid, spot.row, c) !== null);
        if (host !== undefined) {
            const inside = nextInBlock(grid, spot.row, host, 1)!.row;
            const [top, bottom] = blockSpan(grid, inside, host);
            const above = spot.row - top <= bottom + 1 - spot.row;
            spot = { row: above ? top : bottom + 1, col: first, under: !above };
            beside = false;
        }
    }

    const rows = piece.rows;
    const whole = rows[rows.length - 1] - rows[0] === rows.length - 1;
    const home = from === to && whole && first === piece.cols[0];
    if (home && spot.row === rows[0]) return null;
    // The blank cell below is a place to go. The edge of the text below is not.
    if (home && !beside && spot.row === rows[rows.length - 1] + 1) return null;
    return spot;
}

/**
 * Whether a new argument starts on this row. The rest of a block does not start
 * one, and neither does the rest of a group, or a cell that is part of the one above.
 */
export function startsArgument(grid: CellGrid, row: number, col: GridCol): boolean {
    if (isBlank(grid, row, col)) return false;
    if (blockAcross(grid, row, col) !== null) return false;
    if (readMarks(grid, row, col).num === "=") {
        for (let above = row - 1; above >= 0; above--) if (!isBlank(grid, above, col)) return false;
    }
    return !(row > 0 && readMarks(grid, row, col).group && readMarks(grid, row - 1, col).group);
}

/**
 * How many of the piece's rows fit on the rows already there. A row holds one
 * when the cells it needs are blank and it is still part of the same argument
 * in `asks`, the speech being answered: a block that ran on past the next
 * argument would leave nowhere to answer it.
 */
function roomAt(
    grid: CellGrid,
    piece: Piece,
    spot: Spot,
    cols: readonly GridCol[],
    asks: GridCol | null,
): number {
    for (let i = 0; i < piece.rows.length; i++) {
        const row = spot.row + i;
        const taken = cols.some(
            (col, j) => inPiece(piece, piece.rows[i], piece.cols[j]) && !isBlank(grid, row, col),
        );
        if (taken) return i;
        if (asks !== null && (i > 0 || spot.under) && startsArgument(grid, row, asks)) return i;
    }
    return piece.rows.length;
}

/**
 * The rows to move to put the piece down at `spot`. `asks` is the column of the
 * speech that `spot.col` answers, or null where it answers none. `isAnswered` says
 * whether the answers beside a column are numbered by it.
 */
export function planDrop(
    held: Held,
    to: SheetGrid,
    spot: Spot,
    asks: GridCol | null,
    isAnswered: (col: GridCol) => boolean = () => false,
): CarriedRow[] {
    const { from, piece } = held;
    const grid = lifted(held, to);
    const cols = landing(piece, spot.col);
    const room = roomAt(grid, piece, spot, cols, asks);

    /** The names of blocks that move whole, and what each is called where it lands. */
    const blocks = new Map<string, string>();
    const left = lifted(held, from);
    const nameOf = (block: string, col: GridCol, landsIn: GridCol): string | undefined => {
        const known = blocks.get(block);
        if (known) return known;
        const holds = (g: CellGrid, c: GridCol) =>
            Array.from({ length: g.countRows() }, (_, row) => row).some(
                (row) => readMarks(g, row, c).block === block,
            );
        // Only part of it is moving.
        if (holds(left, col)) return undefined;
        const name = holds(grid, landsIn) ? crypto.randomUUID() : block;
        blocks.set(block, name);
        return name;
    };

    return piece.rows.map((fromRow, i) => ({
        from: fromRow,
        closes: true,
        to: spot.row + Math.min(i, room),
        opens: i >= room,
        cells: piece.cols.flatMap((col, j) => {
            if (!inPiece(piece, fromRow, col)) return [];
            const was = readMarks(from, fromRow, col);
            const { block, ...rest } = was;
            const now: CellMeta = rest;
            const name =
                (block && nameOf(block, col, cols[j])) || blockAcross(grid, spot.row, cols[j]);
            if (name) now.block = name;
            if (i === 0) {
                // Beside an argument it answers that one, and is no longer more
                // of the answer that was above it. A subpoint is one wherever it is.
                if (!spot.under && now.num === "=" && !isAnswered(cols[j])) delete now.num;
                // A blank answer already says what it answers. What fills it
                // does too, and a link decides the number.
                const waiting = room > 0 ? readMarks(grid, spot.row, cols[j]) : {};
                if (waiting.replyTo && !now.replyTo) {
                    now.replyTo = waiting.replyTo;
                    delete now.num;
                } else if (waiting.num && !now.num && !now.replyTo) now.num = waiting.num;
            }
            const changed = differingKeys(was, now).length > 0;
            return [{ from: col, to: cols[j], leave: {}, ...(changed && { marks: [was, now] }) }];
        }),
    }));
}

/**
 * Every place in a column the piece can go, top to bottom, with null for where
 * it is now. This is what the arrow keys step through.
 */
export function stopsIn(held: Held, to: SheetGrid, col: GridCol): (Spot | null)[] {
    const { from, piece } = held;
    const stops: (Spot | null)[] = [];
    const add = (spot: Spot | null) => {
        const last = stops[stops.length - 1];
        if (spot && last && spot.row === last.row && spot.under === last.under) return;
        stops.push(spot);
    };
    const home = from === to && col === piece.cols[0];
    const grid = lifted(held, to);
    for (let row = 0; row <= to.countRows(); row++) {
        if (home && row === piece.rows[0]) add(null);
        // The top edge of any other row is the bottom edge of the one above it.
        if (row === 0 && !isBlank(to, row, col)) {
            const top = spotOn(held, to, grid, row, col, false);
            if (top) add(top);
        }
        const spot = spotOn(held, to, grid, row, col, true);
        if (spot) add(spot);
    }
    return stops;
}
