import { changeBetween } from "@/lib/grid/textRuns";

/**
 * Where a place in one text is in the text that replaced it. A place before the
 * change stays, one after it moves along, and one inside what was replaced goes
 * to the end of what is there now.
 */
export function carriedOffset(before: string, after: string, offset: number): number {
    const { from, to, put } = changeBetween(before, after);
    if (offset <= from) return offset;
    if (offset >= to) return offset + after.length - before.length;
    return from + put;
}
