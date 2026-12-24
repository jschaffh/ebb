/**
 * Where ebb+'s own marks are in a flow file.
 *
 * ebb opens a file with marks it does not know, keeps them in its replica, and
 * drops them from the sheet as soon as it draws one. It takes the two for having
 * drifted apart and names the sheet's cells afresh, so two people on ebb who
 * shared a flow that was once saved here had every line twice the next time.
 * The marks are therefore written beside the sheet's `meta` and not in it. ebb
 * carries a field it does not know along with the sheet and does nothing to it.
 *
 * Only the file is written that way. Reading it puts the marks back on their
 * cells, so nothing past the parser can tell. A file from before this has them
 * in `meta`, and is read as it always was.
 *
 * ebb does not know what the field is about either, so it edits the sheet out
 * from under it. Each mark says which text it was on, and goes to where that
 * text is now, or nowhere.
 */

import { hashText } from "@/lib/collab/hash";
import { widestRow } from "@/lib/grid/codec";
import type { CellMeta, FlowRound, FlowSheet } from "@/lib/model/flow";

import { isKnownMark, split } from "./ebbCompat";

/** The field of a sheet they are written in. */
export const MARKS_FIELD = "plusMarks";
type InFile = FlowSheet & { [MARKS_FIELD]?: unknown };

/** One cell's marks: where it was, what was on it, and the marks. */
type Entry = [row: number, col: number, of: string, marks: CellMeta];

/**
 * The most this may take in a round shared from ebb, where it travels as one
 * value. ebb refuses a message with a value of a megabyte in it, and would then
 * stop sharing without a word. Marks past it stay in `meta`.
 */
const MAX_FIELD = 256 * 1024;

function takesTooMuch(field: unknown): boolean {
    try {
        return JSON.stringify(field).length > MAX_FIELD;
    } catch {
        // Nested past what can be written out, which is not something this wrote.
        return true;
    }
}

/**
 * What a cell is known by once its row may have changed: its text, or for a
 * blank one the lines around it, since one blank is like another.
 */
function signature(sheet: FlowSheet, row: number, col: number): string {
    const at = (r: number) => sheet.data[r]?.[col] ?? "";
    return at(row) !== ""
        ? hashText(at(row))
        : `between ${hashText(JSON.stringify([at(row - 1), at(row + 1)]))}`;
}

function sheetApart(sheet: InFile): FlowSheet {
    const { [MARKS_FIELD]: stale, ...rest } = sheet;
    const entries: Entry[] = [];
    const meta: Record<string, CellMeta> = {};
    for (const [key, marks] of Object.entries(sheet.meta ?? {})) {
        const { shared, own } = split(marks as Record<string, unknown>);
        const kept = Object.keys(own).length > 0;
        if (kept) {
            const [row, col] = key.split(",").map(Number);
            entries.push([row, col, signature(sheet, row, col), own]);
        }
        if (!kept || Object.keys(shared).length > 0) meta[key] = shared;
    }
    // In the sheet's order and not in the order they were made, so that reading
    // a file and writing it again changes nothing.
    entries.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    if (entries.length === 0 || takesTooMuch(entries)) {
        return stale === undefined ? sheet : rest;
    }
    return { ...rest, meta, [MARKS_FIELD]: entries } as FlowSheet;
}

type HoldsMarks = (marks: unknown) => boolean;

/**
 * The marks of an entry that a cell can have. Which app knows a mark says who
 * writes it here and not who may read it: a file outlives the release of ebb
 * that takes a mark up. One no cell can have is left out by itself, or it would
 * take the rest of the cell's with it.
 */
function readable(value: unknown, holds: HoldsMarks): CellMeta | null {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    const marks = Object.entries(value).filter(
        ([mark, of]) => isKnownMark(mark) && holds({ [mark]: of }),
    );
    return marks.length > 0 ? Object.fromEntries(marks) : null;
}

/** The entries of a field, or none for one this never wrote. */
function entriesOf(field: unknown, holds: HoldsMarks): Entry[] {
    if (!Array.isArray(field) || takesTooMuch(field)) return [];
    return field.flatMap((entry: unknown): Entry[] => {
        if (!Array.isArray(entry) || entry.length !== 4) return [];
        const [row, col, of, written] = entry as unknown[];
        const isIndex = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0;
        if (!isIndex(row) || !isIndex(col) || typeof of !== "string") return [];
        const marks = readable(written, holds);
        return marks ? [[row, col, of, marks]] : [];
    });
}

/**
 * Rows of a column that read alike, handed out nearest first and each of them
 * once. A flow is full of blanks, so a scan for each mark would be a scan of the
 * whole column for each.
 */
class FreeRows {
    /**
     * By place among `rows`, where to look next for one that is free. `up` is one
     * place ahead of the row it stands for, so that nothing is left at 0.
     */
    private readonly up: number[];
    private readonly down: number[];

    constructor(private readonly rows: readonly number[]) {
        this.up = Array.from({ length: rows.length + 1 }, (_, i) => i);
        this.down = [...this.up];
    }

    /** The first place whose row is not above this one. */
    private placeOf(row: number): number {
        let [low, high] = [0, this.rows.length];
        while (low < high) {
            const mid = (low + high) >> 1;
            if (this.rows[mid] < row) low = mid + 1;
            else high = mid;
        }
        return low;
    }

    drop(row: number): void {
        const at = this.placeOf(row);
        this.up[at + 1] = at;
        this.down[at] = at + 1;
    }

    take(near: number): number | null {
        const at = this.placeOf(near);
        const above = this.rows[follow(this.up, at) - 1] ?? -Infinity;
        const below = this.rows[follow(this.down, at)] ?? Infinity;
        const row = below - near <= near - above ? below : above;
        if (!Number.isFinite(row)) return null;
        this.drop(row);
        return row;
    }
}

/** Where a trail of places ends, made shorter for whoever follows it next. */
function follow(next: number[], from: number): number {
    let at = from;
    while (next[at] !== at) at = next[at] = next[next[at]];
    return at;
}

function sheetTogether(sheet: InFile, holds: HoldsMarks): FlowSheet {
    const { [MARKS_FIELD]: field, ...rest } = sheet;
    if (field === undefined) return sheet;
    const meta = { ...rest.meta };
    const put = (row: number, col: number, marks: CellMeta) => {
        const key = `${row},${col}`;
        // What is on the cell was put there since, by an ebb that has the mark.
        meta[key] = { ...marks, ...meta[key] };
    };
    // Those that are where they were go first, and keep their place from one
    // that is looking for a line like it.
    const kept = new Map<number, number[]>();
    const moved = entriesOf(field, holds).filter(([row, col, of, marks]) => {
        if (signature(rest, row, col) !== of) return true;
        put(row, col, marks);
        kept.set(col, [...(kept.get(col) ?? []), row]);
        return false;
    });
    const width = widestRow(rest.data);
    const columns = new Map<number, Map<string, FreeRows>>();
    const column = (col: number): Map<string, FreeRows> => {
        const known = columns.get(col);
        if (known) return known;
        const alike = new Map<string, number[]>();
        rest.data.forEach((_, row) => {
            const of = signature(rest, row, col);
            const rows = alike.get(of);
            if (rows) rows.push(row);
            else alike.set(of, [row]);
        });
        const free = new Map([...alike].map(([of, rows]) => [of, new FreeRows(rows)]));
        for (const row of kept.get(col) ?? []) free.get(signature(rest, row, col))?.drop(row);
        columns.set(col, free);
        return free;
    };
    for (const [was, col, of, marks] of moved) {
        // Past the last column nothing is written, and so nothing can move.
        const row = col < width ? column(col).get(of)?.take(was) : undefined;
        if (row !== undefined && row !== null) put(row, col, marks);
    }
    return { ...rest, meta };
}

function mapSheets(round: FlowRound, change: (sheet: FlowSheet) => FlowSheet): FlowRound {
    const sheets = round.sheets.map(change);
    return sheets.every((sheet, i) => sheet === round.sheets[i]) ? round : { ...round, sheets };
}

/** The round as the file has it, with ebb+'s marks beside the sheet's others. */
export const marksApart = (round: FlowRound): FlowRound => mapSheets(round, sheetApart);

/**
 * The round as everything but the file has it, with every mark on its cell.
 * `holds` says whether a file can have those marks on one.
 */
export const marksTogether = (round: FlowRound, holds: HoldsMarks): FlowRound =>
    mapSheets(round, (sheet) => sheetTogether(sheet, holds));
