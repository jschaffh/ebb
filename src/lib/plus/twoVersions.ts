/**
 * Sharing a round with someone on ebb who has the same file in another version.
 *
 * Both copies name their cells from the rows of the file, and stamp everything in it
 * as read and not written. Where the file was changed on one side before anyone shared
 * it, one name is then on two texts and neither is the later: each side keeps its own,
 * nobody hears of it, and typing on one flow goes over a line on the other. Between two
 * copies of ebb+ the guest finds that out before it joins. ebb does not look, so this
 * side does, as soon as it has both.
 *
 * Most often one of them has only flowed on, and then each is told what it lacks. With
 * a line changed or moved nothing says which is which row, and the two do not share.
 */

import { liveCells, sheetWidth } from "@/lib/collab/doc";
import { compareStamps, ORIGIN_STAMP, type Stamp } from "@/lib/collab/stamp";
import type { CollabCell, CollabDoc, CollabSheet } from "@/lib/collab/types";

/** Later than what was read off a file, and earlier than anything a person did. */
const SETTLED: Stamp = { ...ORIGIN_STAMP, counter: ORIGIN_STAMP.counter + 1 };

const isRead = (cell: CollabCell) =>
    cell.deleted === null && compareStamps(cell.textStamp, ORIGIN_STAMP) === 0;
const textOf = (cell: CollabCell | null) => (cell?.text ?? "").trim();
const at = (sheet: CollabSheet, key: string) =>
    Object.hasOwn(sheet.cells, key) ? sheet.cells[key] : null;

/** The lines a sheet has, by column. */
function linesOf(sheet: CollabSheet): Set<string> {
    const lines = new Set<string>();
    for (let col = 0; col < sheetWidth(sheet); col++) {
        for (const cell of liveCells(sheet, col)) lines.add(`${col}|${textOf(cell)}`);
    }
    return lines;
}

/** What two copies of a file come to. */
export interface Compared {
    /** They have different lines in one place, or one line in two. */
    isApart: boolean;
    /** What one has and the other lacks, for both to take, or null for nothing. */
    fills: CollabDoc | null;
}

export function compareVersions(mine: CollabDoc, theirs: CollabDoc): Compared {
    const sheets: CollabDoc["sheets"] = {};
    for (const [id, ours] of Object.entries(mine.sheets)) {
        const other = Object.hasOwn(theirs.sheets, id) ? theirs.sheets[id] : null;
        if (!other || ours.deleted !== null || other.deleted !== null) continue;
        const lines = [linesOf(ours), linesOf(other)];
        const cells: Record<string, CollabCell> = {};
        for (const key of new Set([...Object.keys(ours.cells), ...Object.keys(other.cells)])) {
            const [our, their] = [at(ours, key), at(other, key)];
            if ((our && !isRead(our)) || (their && !isRead(their))) continue;
            const [a, b] = [textOf(our), textOf(their)];
            if (a === b && our && their) continue;
            if (a !== "" && b !== "") return { isApart: true, fills: null };
            const has = a === "" && their ? their : our!;
            const lacking = has === our ? lines[1] : lines[0];
            const line = textOf(has);
            // The same line is somewhere else in the other's column, so it was moved.
            if (line !== "" && lacking.has(`${has.col}|${line}`)) {
                return { isApart: true, fills: null };
            }
            cells[key] = { ...has, textStamp: SETTLED, metaStamp: SETTLED };
        }
        if (Object.keys(cells).length > 0) sheets[id] = { id, fields: {}, deleted: null, cells };
    }
    const fills =
        Object.keys(sheets).length > 0 ? { roundId: mine.roundId, round: {}, sheets } : null;
    return { isApart: false, fills };
}

/**
 * Whether a document is all somebody has. What a sheet is called and which round it is
 * were read off the file, and go to nobody who is only told what is new.
 */
export const isWhole = ({ round, sheets }: CollabDoc): boolean =>
    [round, ...Object.values(sheets).map(({ fields }) => fields)].some((registers) =>
        Object.values(registers).some(({ stamp }) => compareStamps(stamp, ORIGIN_STAMP) === 0),
    );
