/**
 * Working out which answer each line of a speech doc is in.
 *
 * The doc is one list, and where an answer starts in it is said by lines ebb put
 * there: a page's hat, and an answer's heading and number line, or the block
 * that opens it. Between two of those, a line belongs to the first. Lines the
 * debater puts in have no other way to say where they go, and one that has moved
 * says so by being under another answer's.
 */

import { oneLine, type LineKind } from "./cellLine";
import type { SpeechLine } from "./speechLines";

/** One line of the speech doc as CardMirror lists it. */
export interface DocLine {
    id: string;
    kind: "pocket" | "hat" | "block" | "tag" | "analytic";
    /** What it says, but for a label that was cut off it. */
    text: string;
    /** What ebb puts in front of a cell's words, where `cutLabels` found that. */
    label?: string;
    /** What ebb last wrote there itself, where that is known. */
    made?: string;
    /** What somebody else has written in it. */
    added?: string;
    /** All that the line says, where a label was cut off it. */
    raw?: string;
    cite?: string;
    /** Changes with anything in the line or the card under it. */
    stamp: string;
    /** What the older routes find the line by. */
    source: string;
}

export interface DocReading {
    /** Every line that is on the flow or goes on it, top to bottom, in its answer. */
    lines: SpeechLine[];
    /** The ones that are neither on the flow nor agreed on. */
    fresh: string[];
    /** Lines with no page over them or under them, so with nowhere to go on the flow. */
    stray: string[];
    /**
     * Lines with no words in them right now, which is a tag being retyped. Each
     * is read as it was, and is not to be written over.
     */
    blank: ReadonlySet<string>;
}

const kindIn: Record<DocLine["kind"], LineKind> = {
    pocket: "hat",
    hat: "hat",
    block: "block",
    tag: "tag",
    analytic: "analytic",
};

/** Each block that opens an answer and so stands in for its heading. */
function openers(lines: readonly SpeechLine[], into: Map<string, string>): void {
    const answers = new Map<string, SpeechLine[]>();
    for (const line of lines) {
        if (line.parent === line.page) continue;
        answers.set(line.parent, [...(answers.get(line.parent) ?? []), line]);
    }
    for (const [answer, own] of answers) {
        const cell = own.find(({ role }) => !role);
        if (cell?.kind !== "block" || own.some(({ role }) => role === "head")) continue;
        into.set(cell.id, answer);
    }
}

/** Where the lines being read belong. `soft` is somewhere no heading in the doc says. */
interface Place {
    parent: string;
    page: string;
    soft: boolean;
}

/**
 * `agreed` is what both apps had last and `flow` what the flow has now. A line
 * in either is known, and so is one in `retired`, which was in both at some time.
 * `left` names lines to pass over.
 */
export function readDoc(
    doc: readonly DocLine[],
    agreed: readonly SpeechLine[],
    flow: readonly SpeechLine[],
    left: ReadonlySet<string> = new Set(),
    retired: readonly SpeechLine[] = [],
): DocReading {
    const known = new Map([...retired, ...flow, ...agreed].map((line) => [line.id, line]));
    const numbers = new Map(
        [...retired, ...agreed, ...flow].map(({ parent, num }) => [parent, num]),
    );
    const both = new Set([...agreed, ...flow].map(({ id }) => id));
    const opens = new Map<string, string>();
    // One that is back opens its answer again where nothing else is known to.
    const headed = new Set(
        [...known.values()].flatMap(({ role, parent }) => (role === "head" ? [parent] : [])),
    );
    for (const { id, role, kind, parent, page } of retired) {
        if (role || kind !== "block" || parent === page || headed.has(parent)) continue;
        opens.set(id, parent);
    }
    openers(flow, opens);
    openers(agreed, opens);
    /** The answers and pages the doc has a line of ebb's own for. */
    const marked = new Set<string>();
    for (const { id } of doc) {
        const line = known.get(id);
        if (line?.role && !left.has(id)) marked.add(line.parent);
    }
    /**
     * The lines that say where an answer starts that has no line of ebb's own: the header
     * it is under, or the one with its number in front. One of those can have been moved by
     * itself, and is no start of anything then. So it counts where most of what follows is
     * of its answer, up to where the next one starts, or where it is all there is of it, or
     * where nothing follows and it was not only put under the rest of its own.
     */
    const starts = new Set<string>();
    const answerOf = (line: DocLine): SpeechLine | undefined => {
        const was = known.get(line.id);
        return was && !left.has(line.id) && was.parent !== was.page ? was : undefined;
    };
    const canStart = (line: DocLine): boolean => {
        const was = answerOf(line);
        if (!was || was.role || marked.has(was.parent)) return false;
        if (opens.get(line.id) === was.parent) return true;
        // Its header says where it starts, for as long as that is there.
        const isHeaded = doc.some(({ id }) => opens.get(id) === was.parent && !left.has(id));
        return line.label !== undefined && !isHeaded;
    };
    const candidates = doc.map(canStart);
    doc.forEach((line, at) => {
        if (!candidates[at]) return;
        const { parent } = answerOf(line)!;
        let [own, others] = [0, 0];
        for (let i = at + 1; i < doc.length; i++) {
            const was = answerOf(doc[i]);
            if (was?.role || known.get(doc[i].id)?.role === "hat") break;
            if (candidates[i] && was!.parent !== parent) break;
            if (was) was.parent === parent ? own++ : others++;
        }
        const above = doc.slice(0, at).findLast((one) => known.has(one.id) && !left.has(one.id));
        const isUnder = above !== undefined && answerOf(above)?.parent === parent;
        const isAll = doc.every((one) => one === line || answerOf(one)?.parent !== parent);
        if (isAll || (own + others === 0 ? !isUnder : own >= others)) starts.add(line.id);
    });
    for (const line of doc) if (starts.has(line.id)) marked.add(answerOf(line)!.parent);
    const isOpener = (at: number, answer: string) => {
        if (!marked.has(answer)) return false;
        for (const { id } of doc.slice(at + 1)) {
            const line = known.get(id);
            if (line?.role && !left.has(id)) return line.parent === answer;
        }
        return false;
    };

    const placed = (
        { num: _num, ...line }: Omit<SpeechLine, "parent" | "page">,
        { parent, page }: Place,
    ): SpeechLine => {
        const num = numbers.get(parent);
        return { ...line, parent, page, ...(num && { num }) };
    };
    /** What is in front of a cell's words is as the doc has it, whatever was known of it. */
    const inFront = ({ label, made, added }: Pick<DocLine, "label" | "made" | "added">) => ({
        ...(label !== undefined && { label }),
        ...(made !== undefined && { made }),
        ...(added !== undefined && { added }),
    });
    const reading = {
        lines: [] as SpeechLine[],
        fresh: [] as string[],
        stray: [] as string[],
        blank: new Set<string>(),
    };
    // What is above everything goes with the page that starts under it.
    const next = doc.map(({ id }) => known.get(id)).find((line) => line !== undefined);
    let here: Place | null = next ? { parent: next.page, page: next.page, soft: true } : null;
    doc.forEach((line, at) => {
        const was = known.get(line.id);
        if (left.has(line.id)) {
            // It is passed over, but what is under a page's hat is still on that page.
            if (was?.role === "hat") here = { parent: was.page, page: was.page, soft: false };
            return;
        }
        const text = oneLine(line.text);
        if (!was) {
            if (line.kind === "pocket" || line.kind === "hat") {
                // A hat that is no page of the flow starts something else.
                here = null;
                return;
            }
            if (!text) return;
            if (!here) {
                reading.stray.push(line.id);
                return;
            }
            reading.fresh.push(line.id);
            const said = { id: line.id, kind: kindIn[line.kind], text, ...inFront(line) };
            reading.lines.push(placed(said, here));
            return;
        }
        const home = { parent: was.parent, page: was.page };
        if (!was.role && !both.has(line.id)) reading.fresh.push(line.id);
        const isStart =
            starts.has(line.id) || (opens.get(line.id) === was.parent && isOpener(at, was.parent));
        if (was.role || isStart) {
            here = { ...home, soft: false };
        } else if (candidates[at] && here && here.page !== was.page && marked.has(here.page)) {
            // One with a number starts nothing here, and is under the hat of another page.
        } else if (!marked.has(was.parent) || !here || here.soft) {
            // No heading says where this is, so it is where it was.
            here = { ...home, soft: true };
        }
        if (!text) reading.blank.add(line.id);
        const { label: _label, made: _made, added: _added, ...rest } = was;
        // One that is being typed afresh is read as it was, with what was in front of it.
        const isEmpty = !text && line.label === undefined;
        const front = was.role
            ? { ...(was.made && { made: was.made }) }
            : inFront(isEmpty ? was : line);
        const said = { ...rest, ...front, kind: kindIn[line.kind], text: text || was.text };
        reading.lines.push(placed(said, here));
    });
    return reading;
}
