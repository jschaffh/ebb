/**
 * What one copy of a round holds that another does not, cell by cell.
 *
 * `deltaSince` answers from the highest stamp each person has been seen to
 * write. That is enough while two apps are talking, and not once both have
 * worked alone: everything typed with no session up is written as the same
 * nobody, so the later of two people's stamps speaks for both, and the earlier
 * one's lines are taken for ones the far side has. With the whole of the other
 * copy in hand there is no need to guess.
 */

import { isEmptyDelta } from "@/lib/collab/delta";
import { compareStamps, ORIGIN_STAMP, type Stamp } from "@/lib/collab/stamp";
import type { CollabCell, CollabDoc, CollabSheet, Register } from "@/lib/collab/types";

const isAfter = (a: Stamp, b: Stamp) => compareStamps(a, b) > 0;
const at = <T>(from: Record<string, T>, key: string): T | undefined =>
    Object.hasOwn(from, key) ? from[key] : undefined;

/** Whether nobody has touched the cell since it was read out of a file. */
const isSeeded = (cell: CollabCell) =>
    cell.deleted === null &&
    !isAfter(cell.textStamp, ORIGIN_STAMP) &&
    !isAfter(cell.metaStamp, ORIGIN_STAMP);

function isNews(mine: CollabCell, theirs: CollabCell | undefined): boolean {
    if (!theirs) return true;
    return (
        isAfter(mine.textStamp, theirs.textStamp) ||
        isAfter(mine.metaStamp, theirs.metaStamp) ||
        (mine.deleted !== null && theirs.deleted === null)
    );
}

function registersBeyond(
    mine: Record<string, Register>,
    theirs: Record<string, Register>,
): Record<string, Register> {
    const news = Object.entries(mine).filter(([path, { stamp }]) =>
        isAfter(stamp, at(theirs, path)?.stamp ?? ORIGIN_STAMP),
    );
    return Object.fromEntries(news);
}

/**
 * What `mine` has to tell whoever holds `theirs`. A cell neither has touched
 * since the file is left out, as it is from every delta: two people who opened
 * one file have it already.
 */
export function beyond(theirs: CollabDoc, mine: CollabDoc): CollabDoc {
    const sheets: Record<string, CollabSheet> = {};
    for (const [id, sheet] of Object.entries(mine.sheets)) {
        const known = at(theirs.sheets, id);
        if (!known) {
            sheets[id] = sheet;
            continue;
        }
        const cells = Object.entries(sheet.cells).filter(([key, cell]) => {
            const held = at(known.cells, key);
            return isNews(cell, held) && (held !== undefined || !isSeeded(cell));
        });
        const fields = registersBeyond(sheet.fields, known.fields);
        const deleted = known.deleted === null ? sheet.deleted : null;
        if (cells.length === 0 && Object.keys(fields).length === 0 && !deleted) continue;
        sheets[id] = { id, fields, deleted, cells: Object.fromEntries(cells) };
    }
    return { roundId: mine.roundId, round: registersBeyond(mine.round, theirs.round), sheets };
}

/**
 * Whether `whole` has every cell `part` has, by the same names and no older. A
 * copy that was seeded afresh from the file fails this however new it is.
 */
export function holdsAllOf(whole: CollabDoc, part: CollabDoc): boolean {
    if (!isEmptyDelta(beyond(whole, part))) return false;
    return Object.entries(part.sheets).every(([id, sheet]) =>
        Object.keys(sheet.cells).every((key) => at(whole.sheets[id].cells, key) !== undefined),
    );
}
