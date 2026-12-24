/**
 * The changes that make the speech doc what a sync settled on, as CardMirror
 * takes them.
 */

import type { DocChange, NewLine } from "@/lib/bridge/liveDoc";
import type { TextRun } from "@/lib/grid/textRuns";

import { MOST_CHARS, oneLine } from "./cellLine";
import { rawText, spelled } from "./docLabels";
import { changesTo } from "./mergeLines";
import type { DocLine } from "./readDoc";
import type { SpeechLine } from "./speechLines";

export interface DocEdit {
    /** The whole doc, as it was last listed. */
    doc: readonly DocLine[];
    /** The lines of it that are the flow's too, in the order they are in. */
    from: readonly SpeechLine[];
    to: readonly SpeechLine[];
    /** Lines being retyped in the doc, whose words are left alone. */
    blank: ReadonlySet<string>;
    /** The formatting each line had when it was last agreed on. */
    runs: ReadonlyMap<string, TextRun[] | undefined>;
    /** Whether a line's card can be got from its file, on this computer. */
    canFetch(line: SpeechLine): boolean;
    /** Lines that are to be put in again as another kind, with nothing under them. */
    remade: ReadonlyMap<string, SpeechLine["kind"]>;
}

const sameRuns = (a: readonly TextRun[] = [], b: readonly TextRun[] = []) =>
    JSON.stringify(a) === JSON.stringify(b);

/**
 * Where the first line goes when nothing of the flow's is to be above it: under
 * whatever the doc has over the flow's lines, or at the end of a doc with none.
 */
function aboveAll({ doc, from }: DocEdit): string | null {
    const known = new Set(from.map(({ id }) => id));
    const at = doc.findIndex(({ id }) => known.has(id));
    return (at === -1 ? doc.at(-1) : doc[at - 1])?.id ?? null;
}

/**
 * Whether a line is put in by its place in a file, which brings its card. A block's
 * name is not: its place stands for everything under it there, and which of that is
 * wanted is what the cells under it on the flow say.
 */
export const bringsCard = (line: SpeechLine): line is SpeechLine & { ref: string } =>
    Boolean(line.ref) && (line.kind === "tag" || line.kind === "analytic");

/** Where a line's formatting is in the doc, past what is in front of the cell's words. */
const runsThere = ({ label, runs }: SpeechLine): TextRun[] | undefined => {
    const by = label ? label.length + 1 : 0;
    return runs?.map(([from, to, mark]): TextRun => [from + by, to + by, mark]);
};

/** All that a line is to say, which CardMirror takes only so much of. */
const says = (line: SpeechLine): string => spelled(line).slice(0, MOST_CHARS).trimEnd();

const newLine = (line: SpeechLine): NewLine => {
    const runs = runsThere(line);
    return { id: line.id, kind: line.kind, text: says(line), ...(runs && { runs }) };
};

export function docChanges(edit: DocEdit): DocChange[] {
    const { doc, from, to, blank, runs, canFetch, remade } = edit;
    const raw = new Map(doc.map((line) => [line.id, line]));
    // The doc is one list, so what counts is a line's place in all of it.
    const flat = (lines: readonly SpeechLine[]) => lines.map((line) => ({ ...line, parent: "" }));
    const top = aboveAll(edit);
    const changes: DocChange[] = [];
    const put = (line: SpeechLine, after: string | null) => {
        const last = changes.at(-1);
        if (bringsCard(line) && canFetch(line)) {
            changes.push({ do: "insert", after, ref: line.ref, ids: [line.id] });
        } else if (last?.do === "insert" && "lines" in last && last.lines.at(-1)?.id === after) {
            last.lines.push(newLine(line));
        } else changes.push({ do: "insert", after, lines: [newLine(line)] });
    };

    for (const change of changesTo(flat(from), flat(to))) {
        if (change.do === "remove") {
            const stamp = raw.get(change.id)?.stamp;
            changes.push({ do: "remove", id: change.id, ...(stamp && { stamp }) });
        } else if (change.do === "insert") put(change.line, change.after ?? top);
        else if (change.do === "move") {
            const { id } = change.line;
            const after = change.after ?? top;
            const last = changes.at(-1);
            if (last?.do === "move" && last.ids.at(-1) === after) last.ids.push(id);
            else changes.push({ do: "move", ids: [id], after });
        }
    }

    to.forEach((line, i) => {
        const was = raw.get(line.id);
        if (!was) return;
        const kind = remade.get(line.id);
        if (kind) {
            changes.push({ do: "remove", id: line.id, stamp: was.stamp });
            put({ ...line, kind }, to[i - 1]?.id ?? top);
            return;
        }
        if (blank.has(line.id)) return;
        const reworded = oneLine(rawText(was)) !== says(line);
        const formatted = !line.role && !sameRuns(line.runs, runs.get(line.id));
        if (!reworded && !formatted) return;
        changes.push({
            do: "text",
            id: line.id,
            was: rawText(was),
            // Only the spacing differs, and that is the doc's own.
            text: reworded ? says(line) : rawText(was),
            ...(formatted && { runs: runsThere(line) ?? [] }),
        });
    });
    return changes;
}

/** The lines a change puts in, moves, rewords or takes out. */
export function idsIn(change: DocChange): string[] {
    if (change.do === "insert") {
        return "lines" in change ? change.lines.map(({ id }) => id) : change.ids;
    }
    return change.do === "move" ? change.ids : [change.id];
}

/**
 * The doc as it is once the changes are made, going by the list from before and
 * what CardMirror says it put in. A line whose words were changed has a stamp
 * only CardMirror can work out, so it has none here.
 */
export function docAfter(
    doc: readonly DocLine[],
    changes: readonly DocChange[],
    made: readonly (readonly DocLine[])[],
): DocLine[] {
    const now = [...doc];
    const at = (id: string) => now.findIndex((line) => line.id === id);
    const below = (after: string | null) => (after === null ? 0 : at(after) + 1);
    changes.forEach((change, i) => {
        if (change.do === "remove") now.splice(at(change.id), 1);
        else if (change.do === "text") {
            const { raw: _raw, label: _label, made: _made, ...line } = now[at(change.id)];
            now[at(change.id)] = { ...line, text: change.text, stamp: "" };
        } else if (change.do === "insert") now.splice(below(change.after), 0, ...(made[i] ?? []));
        else {
            const moving = change.ids.map((id) => now[at(id)]);
            for (const id of change.ids) now.splice(at(id), 1);
            now.splice(below(change.after), 0, ...moving);
        }
    });
    return now;
}
