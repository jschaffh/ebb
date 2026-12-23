/** Which speech a doc is for, and what to call each, going by the doc's name. */

import { getEvent } from "@/lib/format/events";
import { orderOf } from "@/lib/grid/flowColumns";
import type { FlowRound } from "@/lib/model/flow";

/** What a heading calls the negative block, which is two speeches in one column. */
export type BlockName = "doc" | "2nc" | "1nr" | "none";

/** What CardMirror puts after the name of a speech it starts a doc for: the day and the time. */
const WHEN = /\s+\d{1,2}-\d{1,2}(-\d{2,4})?\s+\d{1,2}-\d{2}\s*[ap]m$/i;

/** A doc's name as it is said, "Speech 2NC" of "Speech 2NC 12-23 1-05PM.cmir". */
export function docName(title: string): string {
    const bare = title.replace(/\.(cmir|docx?)$/i, "").trim();
    return bare.replace(WHEN, "").trim() || bare || "Untitled";
}

const wordIn = (name: string, word: string) =>
    new RegExp(
        `(^|[^\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`,
        "iu",
    ).test(name);

/** The speeches a round has, in order, by the id of their column. */
export const speechesOf = (round: FlowRound) => orderOf(round);

/**
 * The column a doc's name says it goes with, or null where it says none, or more
 * than one.
 */
export function speechFrom(title: string, round: FlowRound): string | null {
    const name = docName(title);
    const found = speechesOf(round).filter(({ name: full, short, aliases }) =>
        [full, short, ...(aliases ?? [])].some((word) => wordIn(name, word)),
    );
    return found.length === 1 ? found[0].id : null;
}

/** What headings call a speech, or "" for nothing. */
export function headingName(
    round: FlowRound,
    speechId: string,
    title: string,
    block: BlockName,
): string {
    const speech = speechesOf(round).find(({ id }) => id === speechId);
    if (!speech) return "";
    // Only policy gives its headings a name, and only the block can go by two.
    if (speechId !== "block" || getEvent(round.event).id !== "policy") return speech.short;
    if (block === "none") return "";
    if (block !== "doc") return block.toUpperCase();
    return ["2NC", "1NR"].find((name) => wordIn(docName(title), name)) ?? speech.short;
}
