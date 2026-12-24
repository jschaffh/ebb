/**
 * Telling what ebb puts in front of a cell's words in the doc from the words themselves.
 *
 * An answer's number and "Extend 1NC 1:" are on the same line as the cell's words there,
 * and change without anybody touching those. So the two are taken apart once, where a
 * line of the doc is read, and are merged each by itself: a number that moves is never a
 * change of words, and never ends up in the cell.
 *
 * A label is only taken for one where ebb knows it for its own. What somebody typed that
 * happens to look like a number is their words, and cutting that off would lose them.
 */

import { labelled, oneLine, unlabelled } from "./cellLine";
import { madeFor } from "./lineIds";
import type { NumberWords } from "./numberWords";
import type { DocLine } from "./readDoc";
import type { SpeechLine } from "./speechLines";

/** What is in front of a cell's words in the doc, and what ebb wrote there itself. */
export interface Label {
    label: string;
    made: string;
}

export interface KnownLabels {
    /** What has been in front of each line lately, by ebb's own hand or reworded from it. */
    written: Readonly<Record<string, readonly Label[]>>;
    /** What the lines were last known to be in the doc, by id. */
    was: ReadonlyMap<string, SpeechLine>;
    /** Everything they are known to have been, as before one was cut. */
    ever: readonly SpeechLine[];
    /** What the flow has for them now. */
    flow: ReadonlyMap<string, SpeechLine>;
    reader: NumberWords;
    /** Whether the doc can be from before what is known, as after a crash. */
    isOld: boolean;
    /** Whether another computer writes in the doc as well. */
    isShared: boolean;
}

/** What a line of the doc says, as it is there. */
export const rawText = ({ raw, text }: DocLine): string => raw ?? text;

interface Cut extends Partial<Label> {
    text: string;
}

/** The line cut after `label`, or null where it does not open with that. */
function after(said: string, label: string): string | null {
    if (said === label) return "";
    return said.startsWith(`${label} `) ? said.slice(label.length + 1) : null;
}

/** What is in front of `words` at the end of a line, or null where it ends otherwise. */
function before(said: string, words: string): string | null {
    if (words === "" || !said.endsWith(` ${words}`)) return null;
    return said.slice(0, said.length - words.length - 1);
}

/** How many words a line opens with are where they are in a label. */
function alike(said: string, label: string): number {
    const words = said.split(" ");
    return label.split(" ").filter((word, i) => word === words[i]).length;
}

/** Everything ebb knows to have been in front of a line, or would put there. */
function labelsOf(id: string, { written, was, flow }: KnownLabels): Label[] {
    const lines = [was.get(id), flow.get(id)].flatMap((l) => (l && !l.role ? [l] : []));
    return [
        ...(written[id] ?? []),
        ...lines.flatMap(({ label, made }): Label[] => {
            if (made === undefined) return [];
            return [...(label === undefined ? [] : [{ label, made }]), { label: made, made }];
        }),
    ];
}

function cut(line: DocLine, said: string, known: KnownLabels): Cut | null {
    const { id } = line;
    const { written, was, flow, reader, isOld, isShared } = known;
    // The longest, since one with nothing after the number starts the ones that have.
    const [exact] = labelsOf(id, known)
        .filter(({ label }) => after(said, label) !== null)
        .sort((a, b) => b.label.length - a.label.length);
    if (exact) return { ...exact, text: after(said, exact.label)! };

    const last = was.get(id);
    const mine = [last, flow.get(id)].flatMap((l) => (l && !l.role ? [l] : []));
    // Reworded in front, or in the words, or both. What it was reworded from is the one that
    // is most like it, since CardMirror can have refused the last one ebb wrote.
    const fronts = [last, ...(written[id] ?? []).toReversed()].flatMap((one) =>
        one?.label === undefined ? [] : [{ label: one.label, made: one.made }],
    );
    const [front] = fronts.sort((a, b) => alike(said, b.label) - alike(said, a.label));
    if (last && !last.role && front) {
        const { label, text } = unlabelled(front.label, last.text, said);
        if (label === undefined) return { text };
        // It can be a number from before the doc was last saved.
        const made = isOld && reader.plain(label) === label ? label : front.made;
        return { label, text, ...(made !== undefined && { made }) };
    }

    // Another computer put it in front of a cell that is known here. Where the line was
    // known to have nothing there, that can as well be somebody's own number.
    for (const { text } of mine) {
        const front = said === text ? null : before(said, text);
        if (front === null || (last && !(isShared && reader.isSure(front)))) continue;
        const plain = reader.plain(front);
        if (plain !== null) return { label: front, made: plain, text };
    }
    if (mine.length > 0) return null;

    // Copied or pasted, a line has another id and says just what it did.
    for (const { id: of, role, label, text } of [...known.ever, ...flow.values()]) {
        const here = role ? null : before(said, text);
        if (here === null) continue;
        const labels = [label, ...(written[of] ?? []).map((one) => one.label)];
        const isIt = (one = "") => one && reader.unnumbered(here) === reader.unnumbered(one);
        if (labels.some(isIt)) return { label: here, made: reader.plain(here) ?? here, text };
    }
    // It can have been reworded on the way. And where the id says that it is a cell's, that
    // is one only a partner's computer has yet.
    const isOurs = madeFor(id) === "cell";
    const words = said.split(" ");
    for (let count = words.length - 1; count > 0; count--) {
        const front = words.slice(0, count).join(" ");
        if (isOurs ? !reader.isSure(front) : !reader.isMarked(front)) continue;
        return { label: front, made: front, text: words.slice(count).join(" ") };
    }
    return null;
}

/** The doc with what ebb put in front of each line's words apart from them. */
export function cutLabels(doc: readonly DocLine[], known: KnownLabels): DocLine[] {
    return doc.map((line) => {
        const { label: _label, made: _made, raw: _raw, ...rest } = line;
        const raw = rawText(line);
        const whole = { ...rest, text: raw };
        if (line.kind !== "analytic" && line.kind !== "tag") return whole;
        if (known.was.get(line.id)?.role || madeFor(line.id) === "heading") return whole;
        const { label, made, text } = cut(line, oneLine(raw), known) ?? { text: raw };
        return label === undefined
            ? whole
            : { ...rest, text, raw, label, ...(made !== undefined && { made }) };
    });
}

/** A line as the doc is to say it. */
export const spelled = ({ label, text }: SpeechLine): string => labelled(label, text);
