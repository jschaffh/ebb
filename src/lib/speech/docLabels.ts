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

/** The line with `front` taken for its label, or null where it does not open with that. */
function under(said: string, front: Label | undefined): Cut | null {
    const text = front && after(said, front.label);
    return front && text !== null && text !== undefined ? { ...front, text } : null;
}

/** The labels a line is known to have had, the one that opens it for longest first. */
const longest = (said: string, labels: readonly Label[]): Label[] =>
    labels
        .filter(({ label }) => after(said, label) !== null)
        .sort((a, b) => b.label.length - a.label.length);

/**
 * A line that is known in the doc. What is in front of it is looked for by what ebb has
 * written there, and is only taken for a label where that can not be the debater's own
 * words. `isTwice` says whether another line opens with the same.
 */
function cutKnown(
    said: string,
    last: SpeechLine,
    now: SpeechLine | undefined,
    wrote: readonly Label[],
    { reader, isOld, isShared }: KnownLabels,
    isTwice: (label: string) => boolean,
): Cut {
    const front: Label | undefined =
        last.label === undefined ? undefined : { label: last.label, made: last.made ?? last.label };
    const words = [last.text, ...(now ? [now.text] : [])];
    const isKnown = (one: Cut | null): one is Cut => one !== null && words.includes(one.text);
    /** Whether a label can be there again that was not when the line was last looked at. */
    const isBack = ({ label }: Label) =>
        front !== undefined || reader.isMarked(label) || !isTwice(label);

    if (words.includes(said)) return { text: said };
    const as = under(said, front);
    if (isKnown(as)) return as;
    const latest = wrote.at(-1);
    const sent = latest && isBack(latest) ? under(said, latest) : null;
    if (isKnown(sent)) return sent;
    const before = longest(said, wrote.filter(isBack))
        .map((label) => under(said, label))
        .find(isKnown);
    if (isOld && before) return before;
    if (as) return as;
    if (before) return before;
    if (front !== undefined && sent) return sent;

    if (front !== undefined) {
        // Reworded in front, or in the words, or both. What it was reworded from is the one
        // that is most like it, since CardMirror can have refused the last one ebb wrote.
        const [from] = [front, ...wrote.toReversed()].sort(
            (a, b) => alike(said, b.label) - alike(said, a.label),
        );
        // Only the space between the two went, or some of the label's end before that.
        const whole = words.find((one) => one !== "" && said.endsWith(one));
        const before = said.slice(0, said.length - (whole ?? said).length).trim();
        if (whole && [front, ...wrote].some((one) => one.label.startsWith(before))) {
            return { ...(before && { label: before, made: from.made }), text: whole };
        }
        const { label, text } = unlabelled(from.label, last.text, said);
        // The number was typed over with words, and those are the cell's.
        const isNumber = reader.opening(from.made) !== null;
        const isWords = label && !/\d/.test(label) && !from.label.includes(label);
        if (isNumber && isWords) return { text: said };
        const opening = reader.opening(said);
        // All of it was typed over, and the new line opens with a number as well.
        if (opening !== null && !label?.startsWith(opening)) {
            return { label: opening, made: from.made, text: said.slice(opening.length).trim() };
        }
        if (label === undefined) return { text };
        // It can be a number from before the doc was last saved, or one that a partner's ebb
        // has just put there.
        const isEbbs = (isOld || isShared) && reader.plain(label) === label;
        return { label, made: isEbbs ? label : from.made, text };
    }
    // Sent and reworded before ebb heard that it went in, or put there by a partner's ebb.
    const over = frontOf(said, words);
    if (over === null || reader.plain(over) === null) return { text: said };
    const isSent = latest && reader.opening(over) === reader.opening(latest.label);
    if (isSent) return { label: over, made: latest.made, text: said.slice(over.length + 1) };
    if (!(isShared && reader.isSure(over))) return { text: said };
    return { label: over, made: over, text: said.slice(over.length + 1) };
}

/** What is in front of any of these words at the end of a line, or null. */
function frontOf(said: string, words: readonly string[]): string | null {
    for (const text of words) {
        const front = before(said, text);
        if (front !== null) return front;
    }
    return null;
}

/** A line that is not known to have been in the doc. */
function cutUnknown(id: string, said: string, known: KnownLabels): Cut | null {
    const { written, flow, reader } = known;
    const now = flow.get(id);
    if (now && !now.role) {
        // Another computer put it in, and what the cell says is known.
        const front = said === now.text ? null : before(said, now.text);
        const made = front === null ? null : reader.plain(front);
        if (front !== null && made !== null) return { label: front, made, text: now.text };
        if (said === now.text) return null;
    }
    // Copied or pasted, a line has another id and says just what it did.
    for (const { id: of, role, label, text } of now ? [] : [...known.ever, ...flow.values()]) {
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
        const { label: _label, made: _made, raw: _raw, added: _added, ...rest } = line;
        const raw = rawText(line);
        const whole = { ...rest, text: raw };
        if (line.kind !== "analytic" && line.kind !== "tag") return whole;
        const last = known.was.get(line.id);
        if (last?.role || madeFor(line.id) === "heading") return whole;
        const said = oneLine(raw);
        const isTwice = (label: string) =>
            doc.some((other) => other !== line && after(oneLine(rawText(other)), label) !== null);
        const now = known.flow.get(line.id);
        const wrote = known.written[line.id] ?? [];
        const { label, made, text } = (last
            ? cutKnown(said, last, now?.role ? undefined : now, wrote, known, isTwice)
            : cutUnknown(line.id, said, known)) ?? { text: raw };
        if (label === undefined) return whole;
        const added = label === made ? "" : known.reader.added(label);
        const front = { label, ...(made !== undefined && { made }), ...(added && { added }) };
        return { ...rest, text, raw, ...front };
    });
}

/** A line as the doc is to say it. */
export const spelled = ({ label, text }: SpeechLine): string => labelled(label, text);
