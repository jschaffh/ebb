/**
 * The argument numbers a sheet draws. Which columns have any is `numberRule`'s
 * to say and how a column counts is `autoNumbers`'s; this reads both columns
 * off a sheet, hands them over, and turns the answer into labels.
 *
 * A number is never stored. What a file keeps is only what was set by hand, so
 * a sheet looks the same in it whichever way arguments are numbered.
 */

import { getEvent } from "@/lib/format/events";
import type { CellMeta, FlowRound, FlowSheet } from "@/lib/model/flow";

import {
    DEFAULT_EXTENSION_MARKER,
    formatArgMarker,
    markerReader,
    type TypedMarker,
} from "./argNumber";
import { autoNumbers, isJoined, type AnswerNumber } from "./autoNumber";
import { readMarks } from "./cellMarks";
import type { CellGrid } from "./cellShift";
import { gridCol } from "./colSpace";
import { columnsForFlowSheet } from "./flowColumns";
import type { NumberLabel } from "./labels";
import { NUMBERED_BY, numberRule, type NumberRule, type NumberSettings } from "./numberRules";
import { isHeading, isOwnBlock } from "./pieces";

// --- Reading -------------------------------------------------------------------

/** A sheet's cells by model column, whether they are on a grid or in a file. */
export interface SheetCells {
    rows: number;
    text(row: number, col: number): string;
    marks(row: number, col: number): CellMeta;
}

export function storedCells(sheet: FlowSheet): SheetCells {
    return {
        rows: sheet.data.length,
        text: (row, col) => sheet.data[row]?.[col] ?? "",
        marks: (row, col) => sheet.meta[`${row},${col}`] ?? {},
    };
}

/** A render reads the grid and not the store, which hears of a change only after it is drawn. */
export function gridCells(grid: CellGrid, spacers: number): SheetCells {
    return {
        rows: grid.countRows(),
        text: (row, col) => (grid.getDataAtCell(row, col + spacers) as string | null) ?? "",
        marks: (row, col) => readMarks(grid, row, gridCol(col + spacers)),
    };
}

/**
 * The cells down to the last row that says anything in these columns, each
 * one's marks read once. This runs on every change, a grid is padded with
 * hundreds of blank rows that have no number to draw, and reading a cell's
 * marks off a grid runs its hooks.
 */
function writtenCells(cells: SheetCells, cols: readonly number[]): SheetCells {
    let { rows } = cells;
    while (rows > 0 && cols.every((col) => !cells.text(rows - 1, col))) rows--;
    const read = new Map(cols.map((col) => [col, [] as CellMeta[]]));
    return {
        ...cells,
        rows,
        marks: (row, col) => (read.get(col)![row] ??= cells.marks(row, col)),
    };
}

const rowsOf = <T>(cells: SheetCells, read: (row: number) => T): T[] =>
    Array.from({ length: cells.rows }, (_, row) => read(row));

// --- Their arguments -------------------------------------------------------------

/**
 * Per row, the number of the argument that starts there. Markers they typed
 * are their numbers. Without any, each filled cell is the next argument, but
 * for a subpoint and one that was given no number, and the cells under one bar
 * are one.
 */
export function argumentStarts(
    cells: SheetCells,
    col: number,
    marker: (text: string) => TypedMarker | null,
): (number | null)[] {
    const typed = rowsOf(cells, (row) => marker(cells.text(row, col))?.number ?? null);
    if (typed.some((n) => n !== null)) return typed;
    let count = 0;
    let barred = false; // the bar over this row already has its number
    return rowsOf(cells, (row) => {
        const { group, num } = cells.marks(row, col);
        if (!group) barred = false;
        if (barred || !cells.text(row, col).trim()) return null;
        barred = group === true;
        if (num === "-" || (isJoined(num) && count > 0)) return null;
        return ++count;
    });
}

/** The arguments a column of answers is numbered by. */
export interface ArgumentColumn {
    col: number;
    /** Whether the cell says anything. */
    filled: boolean[];
    /** The first cell of the bar this one is under, or the row itself. */
    heads: number[];
    /** Whether the cell opens with a number they typed, which is what it goes by. */
    typed: boolean[];
    /** Whether the cell is a subpoint, which is part of the argument above it. */
    joined: boolean[];
    /** Whether the cell is none of the arguments, such as an overview. */
    none: boolean[];
}

function readArguments(
    cells: SheetCells,
    col: number,
    marker: (text: string) => TypedMarker | null,
): ArgumentColumn {
    const starts = argumentStarts(cells, col, marker);
    const filled = rowsOf(cells, (row) => cells.text(row, col).trim() !== "");
    let head = -1;
    const heads = filled.map((full, row) => {
        if (cells.marks(row, col).group !== true) head = -1;
        else if (head === -1 && full) head = row;
        return head === -1 ? row : head;
    });
    const joined = filled.map((full, row) => {
        if (!full || heads[row] !== row || starts[row] !== null) return false;
        const { num } = cells.marks(row, col);
        return isJoined(num) && starts.slice(0, row).some((n) => n !== null);
    });
    const typed = rowsOf(cells, (row) => marker(cells.text(row, col)) !== null);
    const none = rowsOf(cells, (row) => cells.marks(row, col).num === "-" && !typed[row]);
    return { col, filled, heads, typed, joined, none };
}

/** Per row, the number of the argument it falls in, which began there or above. */
export function argumentsBeside(starts: readonly (number | null)[]): (number | null)[] {
    let current: number | null = null;
    return starts.map((n) => (current = n ?? current));
}

/** The number of each argument in a column that has a name, by its name. */
function numbersByName(
    cells: SheetCells,
    col: number,
    beside: readonly (number | null)[],
): Map<string, number> {
    const found = new Map<string, number>();
    beside.forEach((n, row) => {
        const { id } = cells.marks(row, col);
        if (id && n !== null) found.set(id, n);
    });
    return found;
}

// --- Answers --------------------------------------------------------------------

/** A number as it is set and as it is drawn: "3", or "2-3" for several. */
export const spanText = ({ from, to }: { from: number; to: number }): string =>
    from === to ? `${from}` : `${from}-${to}`;

/** A number that can be set by hand. Anything else in a file is ignored. */
const SET_BY_HAND = /^(\d{1,3}(-\d{1,3})?|=|-)$/;

/** A column of answers, by row. */
export interface AnswerColumn {
    col: number;
    /** The column of the arguments it answers. */
    from: number;
    /** Per row, the number of the argument that starts there. */
    theirs: (number | null)[];
    /** Whether the cell says anything, and so has a number to carry. */
    filled: boolean[];
    numbers: AnswerNumber[];
    /** Whether the cell is the first of its answer that says anything. */
    opens: boolean[];
    /**
     * The first cell of the block or bar this one is under, or the row itself.
     * A number set on any other cell of the run is not read.
     */
    heads: number[];
    /** What decides a head's own number: what is set, or the number it opens with. */
    set: (string | undefined)[];
    /** Whether the answer is out of the count, so nothing below follows from its number. */
    apart: boolean[];
}

/**
 * The block each row is in. What sits between two cells of one is in it too,
 * named or not, which is also what a drag of the block takes along.
 */
function blocksOf(cells: SheetCells, col: number): (string | undefined)[] {
    const blocks = rowsOf(cells, (row) => cells.marks(row, col).block);
    let last = -1; // the last row with a cell of the block that is still open
    blocks.forEach((block, row) => {
        const marks = cells.marks(row, col);
        if (isHeading(marks)) last = -1;
        if (!block) return;
        if (last >= 0 && blocks[last] === block) blocks.fill(block, last, row);
        last = row;
    });
    return blocks;
}

/**
 * The first row of the run each row is in. A bar is unbroken rows. A block can
 * have blank rows inside it, and a block heading always starts one, so a copy
 * pasted under its original is an answer of its own.
 */
function runHeads(cells: SheetCells, col: number, filled: readonly boolean[]): number[] {
    const blocks = blocksOf(cells, col);
    let head = 0;
    return filled.map((full, row) => {
        const { group, kind } = cells.marks(row, col);
        const block = blocks[row];
        if (!full && !group && !block) return row;
        const barred = group === true && row > 0 && cells.marks(row - 1, col).group === true;
        const blocked = block !== undefined && block === blocks[row - 1] && kind !== "block";
        // A bar or a block that opens on a blank row starts at its text.
        if ((!barred && !blocked) || !filled[head]) head = row;
        return head;
    });
}

/**
 * Their arguments as the answers under a header made on the flow are to be counted. One
 * that was put on a row of its own, over the first line that is beside an argument, is
 * the header of the answer to that.
 */
function besideHeaders(
    cells: SheetCells,
    col: number,
    theirs: readonly (number | null)[],
    heads: readonly number[],
): (number | null)[] {
    const beside = [...theirs];
    heads.forEach((head, row) => {
        const isOwn = isOwnBlock(cells.marks(head, col).block);
        if (head === row || !isOwn || beside[row] === null || beside[head] !== null) return;
        beside[head] = beside[row];
        beside[row] = null;
    });
    return beside;
}

/** What each answer in a column is numbered, and what decided it. */
function readAnswers(
    cells: SheetCells,
    col: number,
    from: number,
    marker: (text: string) => TypedMarker | null,
): AnswerColumn {
    const theirs = argumentStarts(cells, from, marker);
    const named = numbersByName(cells, from, argumentsBeside(theirs));
    const filled = rowsOf(cells, (row) => cells.text(row, col).trim() !== "");
    const heads = runHeads(cells, col, filled);
    const set = rowsOf(cells, (row) => {
        const { num } = cells.marks(row, col);
        if (heads[row] !== row || num === "~") return "=";
        if (num && SET_BY_HAND.test(num)) return num;
        return marker(cells.text(row, col))?.number.toString();
    });

    // A cell added to an answer counts before anything is typed in it, so the
    // answers it pushed down keep their numbers.
    const mine = filled.map((full, row) => full || isJoined(cells.marks(row, col).num));
    const still = rowsOf(cells, (row) => cells.marks(row, col).num === "~");
    const beside = besideHeaders(cells, col, theirs, heads);
    // An answer with no number, or one linked to an argument it does not sit
    // beside, is out of the count: it carries what it carries, the cells that
    // belong to it carry the same, and nothing below it moves.
    const carried: AnswerNumber[] = filled.map(() => null);
    const opens = filled.map(() => false);
    let answer: AnswerNumber = null;
    let started = false;
    let opened = false;
    filled.forEach((full, row) => {
        if (!mine[row]) return;
        const how = set[row];
        if (how !== "=" || !started) {
            opened = false;
            answer = how === "-" ? "none" : null;
            const { replyTo } = cells.marks(row, col);
            const linked = how === undefined && replyTo ? named.get(replyTo) : undefined;
            if (linked !== undefined) {
                const upTo = mine.slice(0, row + 1);
                const inLine = autoNumbers({ theirs: beside, mine: upTo, set, still })[row];
                const isBeside = inLine && inLine !== "none" && spanText(inLine) === `${linked}`;
                if (!isBeside) answer = { from: linked, to: linked };
            }
        }
        started = true;
        opens[row] = full && !opened;
        opened ||= full;
        if (answer) {
            carried[row] = answer;
            mine[row] = false;
        }
    });
    const counted = autoNumbers({ theirs: beside, mine, set, still });
    const numbers = filled.map((full, row) => (full ? (carried[row] ?? counted[row]) : null));
    const apart = carried.map((n) => n !== null);
    return { col, from, theirs, filled, numbers, opens, heads, set, apart };
}

// --- Sheets ---------------------------------------------------------------------

/** A column that has a rule, and the column whose arguments it is numbered by. */
interface NumberedColumn {
    rule: NumberRule;
    col: number;
    from: number;
    /** What the speech in `from` is called, for `%Speech%`. */
    speech: string;
}

function numberedColumns(
    round: FlowRound,
    sheet: FlowSheet,
    settings: NumberSettings,
): NumberedColumn[] {
    if (settings.argNumbering !== "automatic") return [];
    const event = getEvent(round.event).id;
    const columns = columnsForFlowSheet(round, sheet);
    return columns.flatMap(({ id }, col) => {
        const rule = numberRule(event, sheet, id, settings);
        const from = rule ? columns.findIndex((c) => c.id === NUMBERED_BY[rule][id]) : -1;
        return rule && from >= 0 ? [{ rule, col, from, speech: columns[from].short }] : [];
    });
}

/** The sheet's column of numbered answers, or null where it has none. */
export function answerColumn(
    round: FlowRound,
    sheet: FlowSheet,
    cells: SheetCells,
    settings: NumberSettings,
): AnswerColumn | null {
    const found = numberedColumns(round, sheet, settings).find(({ rule }) => rule === "answers");
    if (!found) return null;
    return readAnswers(
        cells,
        found.col,
        found.from,
        markerReader(settings.argMarker, found.speech),
    );
}

/** The column of the arguments the sheet's answers are to, or null where none are numbered. */
export function argumentColumn(
    round: FlowRound,
    sheet: FlowSheet,
    cells: SheetCells,
    settings: NumberSettings,
): ArgumentColumn | null {
    const found = numberedColumns(round, sheet, settings).find(({ rule }) => rule === "answers");
    if (!found) return null;
    return readArguments(cells, found.from, markerReader(settings.argMarker, found.speech));
}

/** What each numbered cell draws: the model column, then the row. */
export type SheetNumbers = ReadonlyMap<number, readonly (NumberLabel | null)[]>;

export function sheetNumbers(
    round: FlowRound,
    sheet: FlowSheet,
    allCells: SheetCells,
    settings: NumberSettings,
): SheetNumbers {
    const drawn = new Map<number, (NumberLabel | null)[]>();
    for (const { rule, col, from, speech } of numberedColumns(round, sheet, settings)) {
        const cells = writtenCells(allCells, [col, from]);
        const marker = markerReader(settings.argMarker, speech);
        const { joined } = readArguments(cells, from, marker);
        if (joined.includes(true)) {
            drawn.set(
                from,
                joined.map((is) => (is ? { mark: "joined", text: "-" } : null)),
            );
        }
        if (rule === "answers") {
            const { numbers, opens } = readAnswers(cells, col, from, marker);
            drawn.set(
                col,
                numbers.map((n, row) => {
                    // One answer says its number once, however many cells it is.
                    if (!n || n === "none" || !opens[row]) return null;
                    const span = spanText(n);
                    // A cell that opens with its number already says it.
                    if (span === `${marker(cells.text(row, col))?.number}`) return null;
                    const text = formatArgMarker(settings.argMarker, speech, span).trim();
                    return { mark: "number", text };
                }),
            );
            continue;
        }
        const starts = argumentStarts(cells, from, marker);
        const named = numbersByName(cells, from, argumentsBeside(starts));
        drawn.set(
            col,
            rowsOf(cells, (row) => {
                const { extended, extendOf } = cells.marks(row, col);
                const n = extended && extendOf ? named.get(extendOf) : undefined;
                if (n === undefined || !cells.text(row, col).trim()) return null;
                const text = formatArgMarker(
                    settings.extensionMarker,
                    speech,
                    n,
                    DEFAULT_EXTENSION_MARKER,
                ).trim();
                return { mark: "extension", text };
            }),
        );
    }
    return drawn;
}
