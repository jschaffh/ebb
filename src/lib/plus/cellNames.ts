/**
 * What a new cell is called where someone else has made one too.
 *
 * A cell is known by its rank and by who made it. The rank comes from the cells
 * around it, so two people who open a cell at one place get the same rank, and
 * the two sort by who made them with no rank left between. A cell asked for
 * between them went under both, on every copy but the one that asked: what was
 * typed next named the row, and so was typed over the lower of the two.
 *
 * Two people come to have such a pair whenever they work apart, and one of them
 * may be on ebb, which still puts the cell under. So this app's ranks end in
 * whose they are, and a pair that is there anyway takes a cell in between.
 */

import { isEndpointId } from "@/lib/collab/contacts";
import { isRank } from "@/lib/collab/rank";
import type { CollabCell } from "@/lib/collab/types";

/**
 * The rank with something of this install's own on the end, still below
 * `ceiling`. A round nobody has been in has no name to add: two people who open
 * one file and do the same to it are in step because their ranks are the same.
 */
export function ownRank(rank: string, ceiling: string | null, actor: string): string {
    if (!isEndpointId(actor)) return rank;
    const own = rank + actor.slice(0, 4).replace(/0$/, "01");
    return ceiling === null || own < ceiling ? own : rank;
}

type Name = Pick<CollabCell, "rank" | "actor">;

/**
 * The name of a cell between two of one rank, or null when they are not. It has
 * their rank, and says it was made by whoever made the upper one and then by
 * `actor`, which is read as nothing but a name and sorts between the two.
 */
export function nameBetween(
    above: Name | undefined,
    below: Name | undefined,
    actor: string,
    isTaken: (name: Name) => boolean,
): Name | null {
    if (!above || !below || above.rank !== below.rank || !isRank(above.rank)) return null;
    const [upper, lower] = [String(above.actor), String(below.actor)];
    // A second one under the same cell of one's own needs no more than a mark.
    const own = upper.replace(/[-.]+$/, "").endsWith(`.${actor}`) ? "" : actor;
    // A dash sorts before the dot, so one more of them than the lower name has
    // is a name before it.
    const inside = lower.startsWith(upper) ? lower.slice(upper.length) : null;
    let dashes = inside === null ? 0 : inside.search(/[^-]|$/) + 1;
    let name: Name;
    do {
        name = { rank: above.rank, actor: `${upper}${"-".repeat(dashes)}.${own}` };
        dashes += 1;
    } while (isTaken(name));
    return upper < name.actor && name.actor < lower ? name : null;
}
