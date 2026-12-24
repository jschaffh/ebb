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
import type { CellMeta, FlowRound, FlowSheet } from "@/lib/model/flow";

import { PLUS_MARKS, split } from "./ebbCompat";

const FIELD = "plusMarks";
type InFile = FlowSheet & { [FIELD]?: unknown };

/** One cell's marks: where it was, what was on it, and the marks. */
type Entry = [row: number, col: number, of: string, marks: CellMeta];

/**
 * The most this may take in a round shared from ebb, where it travels as one
 * value. ebb refuses a message with a value of a megabyte in it, and would then
 * stop sharing without a word. Marks past it stay in `meta`.
 */
const MAX_FIELD = 256 * 1024;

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
    const { [FIELD]: stale, ...rest } = sheet;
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
    if (entries.length === 0 || JSON.stringify(entries).length > MAX_FIELD) {
        return stale === undefined ? sheet : rest;
    }
    return { ...rest, meta, [FIELD]: entries } as FlowSheet;
}

function isEntry(value: unknown): value is Entry {
    if (!Array.isArray(value) || value.length !== 4) return false;
    const [row, col, of, marks] = value as unknown[];
    const isIndex = (n: unknown) => Number.isInteger(n) && (n as number) >= 0;
    return isIndex(row) && isIndex(col) && typeof of === "string" && isMarks(marks);
}

function isMarks(value: unknown): value is CellMeta {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    return Object.keys(value).every((mark) => PLUS_MARKS.includes(mark));
}

function sheetTogether(sheet: InFile): FlowSheet {
    const { [FIELD]: field, ...rest } = sheet;
    if (field === undefined) return sheet;
    const meta = { ...rest.meta };
    const columns = new Map<number, string[]>();
    const signatures = (col: number): string[] => {
        const known = columns.get(col) ?? rest.data.map((_, row) => signature(rest, row, col));
        columns.set(col, known);
        return known;
    };
    const taken = new Set<string>();
    const put = (row: number, col: number, marks: CellMeta) => {
        const key = `${row},${col}`;
        taken.add(key);
        meta[key] = { ...meta[key], ...marks };
    };
    // Those that are where they were go first, and keep their place from one
    // that is looking for a line like it.
    const moved = (Array.isArray(field) ? field : []).filter(isEntry).filter((entry) => {
        const [row, col, of, marks] = entry;
        if (signature(rest, row, col) !== of) return true;
        put(row, col, marks);
        return false;
    });
    for (const [was, col, of, marks] of moved) {
        let best = -1;
        for (const [row, one] of signatures(col).entries()) {
            if (one !== of || taken.has(`${row},${col}`)) continue;
            if (best < 0 || Math.abs(row - was) <= Math.abs(best - was)) best = row;
        }
        if (best >= 0) put(best, col, marks);
    }
    return { ...rest, meta };
}

function mapSheets(round: FlowRound, change: (sheet: FlowSheet) => FlowSheet): FlowRound {
    const sheets = round.sheets.map(change);
    return sheets.every((sheet, i) => sheet === round.sheets[i]) ? round : { ...round, sheets };
}

/** The round as the file has it, with ebb+'s marks beside the sheet's others. */
export const marksApart = (round: FlowRound): FlowRound => mapSheets(round, sheetApart);

/** The round as everything but the file has it, with every mark on its cell. */
export const marksTogether = (round: FlowRound): FlowRound => mapSheets(round, sheetTogether);
