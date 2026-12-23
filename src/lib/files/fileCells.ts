/**
 * The cells a line of a file puts on the flow: its own, and one for each line
 * under it, looking the way they do when CardMirror sends them.
 *
 * Each keeps the ref of its heading. The flow holds the tag and the cite and
 * never the card, so the ref is what the card can be found by later.
 */

import { CARDMIRROR_APP, marksForKind, nameBlocks, type PlannedCell } from "@/lib/bridge/flowPlan";
import type { OutlineLine } from "@/lib/bridge/live";

/**
 * The most lines that go on the flow at once, which is what one send from
 * CardMirror may hold too. Past it is a whole file and not an answer.
 */
export const MOST_LINES = 512;

/** A heading can have a break in it, and a cell's first line is the whole tag. */
const oneLine = (text: string) => text.trim().replace(/\s+/g, " ");

/** The first line after everything under this one. */
function endOf(lines: readonly OutlineLine[], at: number): number {
    const next = lines.findIndex(({ level }, i) => i > at && level <= lines[at].level);
    return next === -1 ? lines.length : next;
}

/** `file` is the file's name, for saying where a cell came from. */
export function fileCells(lines: readonly OutlineLine[], at: number, file: string): PlannedCell[] {
    const cells = lines.slice(at, endOf(lines, at)).map(({ ref, kind, text, cite }) => ({
        text: cite ? `${oneLine(text)}\n${oneLine(cite)}` : oneLine(text),
        meta: {
            ...marksForKind(kind),
            // The key is there for ebb 1.9.2, which refuses a source without one.
            source: { app: CARDMIRROR_APP, token: "", key: "", ref, title: file },
        } as PlannedCell["meta"],
    }));
    nameBlocks(cells);
    // A block with no cards under it is one too, and can have some added.
    for (const { meta } of cells) if (meta.kind === "block") meta.block ??= crypto.randomUUID();
    // Left out only now, so a heading with no words still starts its own block.
    return cells.filter(({ text }) => text !== "");
}
