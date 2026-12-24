/**
 * Telling a partner's changes to the flow from this side's own, so that undo in
 * the doc never takes back what a partner did.
 *
 * CardMirror undoes a whole call at a time, so theirs go in one of their own that
 * undo passes over. What the doc is after that call is worked out here: only
 * their changes made, and everything of this side's as it was.
 */

import { spelled } from "./docLabels";
import { changesTo } from "./mergeLines";
import type { SpeechLine } from "./speechLines";

const flat = (lines: readonly SpeechLine[]) => lines.map((line) => ({ ...line, parent: "" }));

/** The ids of the lines that one list has other than the other does. */
export function changedBetween(
    before: readonly SpeechLine[],
    after: readonly SpeechLine[],
): string[] {
    const whole = (lines: readonly SpeechLine[]) =>
        lines.map((line) => ({ ...line, text: spelled(line) }));
    return changesTo(whole(before), whole(after)).map((change) =>
        "line" in change ? change.line.id : change.id,
    );
}

/**
 * The doc with only the changes made that are to these lines, and where `headed`,
 * to the headings that go over them alone.
 */
export function onlyThese(
    doc: readonly SpeechLine[],
    merged: readonly SpeechLine[],
    theirs: ReadonlySet<string>,
    headed = true,
): SpeechLine[] {
    const inDoc = new Set(doc.map(({ id }) => id));
    const fresh = merged.filter(({ id }) => !inDoc.has(id));
    /** A new heading is one when all under it are, and a new hat when all of its page is. */
    const isOne = (line: SpeechLine): boolean => {
        if (theirs.has(line.id)) return true;
        if (!headed || !line.role || inDoc.has(line.id)) return false;
        const under = fresh.filter(
            (other) =>
                !other.role &&
                (line.role === "hat" ? other.page === line.page : other.parent === line.parent),
        );
        return under.length > 0 && under.every(({ id }) => theirs.has(id));
    };
    const target = new Map(merged.map((line) => [line.id, line]));
    let out = doc
        .filter(({ id }) => target.has(id) || !theirs.has(id))
        .map((line) => {
            const now = target.get(line.id);
            return now && theirs.has(line.id) ? now : line;
        });
    for (const change of changesTo(flat(doc), flat(merged))) {
        if (!("line" in change)) continue;
        const line = target.get(change.line.id)!;
        if (!isOne(line)) continue;
        out = out.filter(({ id }) => id !== line.id);
        // Under the nearest line above it that is there yet.
        const above = merged
            .slice(0, merged.indexOf(line))
            .findLast(({ id }) => out.some((other) => other.id === id));
        out.splice(above ? out.findIndex(({ id }) => id === above.id) + 1 : 0, 0, line);
    }
    return out;
}
