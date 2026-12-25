/**
 * Two people who wrote in one blank cell while they were not connected.
 *
 * A cell holds one text and the later of two is kept, which is right for a line that
 * one of them reworded after the other. These two never saw each other's, and the
 * earlier line would go from both flows with nothing said. So it goes under the later
 * one, in a cell of its own.
 *
 * Whoever is sent the other's whole copy sees both and does this. Two can, on a round
 * with several people in it, so the cell is called the same whoever makes it.
 */

import { vectorOf, type Vector } from "@/lib/collab/delta";
import { isRank } from "@/lib/collab/rank";
import { compareStamps, ORIGIN_STAMP, type Stamp } from "@/lib/collab/stamp";
import { cellKey, type CollabCell, type CollabDoc } from "@/lib/collab/types";

const words = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean);

/** Whether one text is the other with something changed or added. */
export function isOneLine(a: string, b: string): boolean {
    const [ours, theirs] = [words(a), words(b)];
    if (ours.join(" ").includes(theirs.join(" ")) || theirs.join(" ").includes(ours.join(" "))) {
        return true;
    }
    const common = ours.filter((word) => theirs.includes(word)).length;
    return common * 2 > Math.max(ours.length, theirs.length);
}

/** Whether whoever holds the copy with this vector has seen what was stamped so. */
const hasSeen = (seen: Vector, stamp: Stamp) =>
    Object.hasOwn(seen, stamp.actor) && compareStamps(seen[stamp.actor], stamp) >= 0;

/** Where a line goes that lost its cell to another: right under it. */
function rankUnder(rank: string, author: string): string {
    const own = /^[0-9A-Za-z]+/.exec(author.slice(0, 4))?.[0] ?? "";
    return `${rank}1${own}`.replace(/0$/, "01");
}

/**
 * The lines that merging the two copies would drop from both, each in a cell of its
 * own, or null where there are none. `stamp` is when this side says so.
 */
export function keptApart(theirs: CollabDoc, mine: CollabDoc, stamp: Stamp): CollabDoc | null {
    const seen = { mine: vectorOf(mine), theirs: vectorOf(theirs) };
    const sheets: CollabDoc["sheets"] = {};
    for (const [id, sheet] of Object.entries(theirs.sheets)) {
        const held = Object.hasOwn(mine.sheets, id) ? mine.sheets[id].cells : {};
        const cells: Record<string, CollabCell> = {};
        for (const [key, their] of Object.entries(sheet.cells)) {
            const our = Object.hasOwn(held, key) ? held[key] : null;
            if (!our || our.deleted !== null || their.deleted !== null) continue;
            const order = compareStamps(our.textStamp, their.textStamp);
            const [earlier, reader] = order < 0 ? [our, seen.theirs] : [their, seen.mine];
            const { text, textStamp, col, rank, meta } = earlier;
            const other = (order < 0 ? their : our).text ?? "";
            // Everybody who has the file has seen what was read off it.
            const isRead = compareStamps(textStamp, ORIGIN_STAMP) === 0;
            if (order === 0 || isRead || hasSeen(reader, textStamp)) continue;
            if (!text?.trim() || !other.trim() || isOneLine(text, other)) continue;
            const { id: _id, ...marks } = meta;
            const name = { col, rank: rankUnder(rank, textStamp.actor), actor: textStamp.actor };
            if (!isRank(name.rank)) continue;
            cells[cellKey(col, name.rank, name.actor)] = {
                ...name,
                text,
                textStamp: stamp,
                meta: marks,
                metaStamp: stamp,
                deleted: null,
            };
        }
        if (Object.keys(cells).length > 0) sheets[id] = { id, fields: {}, deleted: null, cells };
    }
    return Object.keys(sheets).length > 0 ? { roundId: theirs.roundId, round: {}, sheets } : null;
}
