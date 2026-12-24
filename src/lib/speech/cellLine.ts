/**
 * A cell as one line of a speech doc, and a line of the doc put back in a cell.
 *
 * The two do not hold quite the same text. A line has no breaks in it, and a
 * cell can. A card's cite is under its tag in the cell and in the card in the
 * doc. A number typed at the head of an answer is no part of its words there. So
 * a cell is cut into what the doc has of it and what is the flow's alone, and a
 * change to the first leaves the second as it was.
 */

import { formatOf } from "@/lib/grid/cellFormat";
import { cleanRuns, type TextRun } from "@/lib/grid/textRuns";
import type { CellMeta } from "@/lib/model/flow";

/** The most characters CardMirror takes in one line. */
export const MOST_CHARS = 8_192;

/** Text on one line, with a single space wherever it had any. */
export const oneLine = (text: string): string => text.trim().replace(/\s+/g, " ");

export type LineKind = "hat" | "block" | "tag" | "analytic";

/** What a cell is in the doc. An extended argument is only talked about there, never read. */
export function kindOf({ card, kind, extended }: CellMeta): LineKind {
    if (extended) return "analytic";
    if (card) return "tag";
    return kind === "pocket" || kind === "hat" || kind === "block" ? "block" : "analytic";
}

/** Where in a cell's text the part the doc has starts and ends. */
interface Body {
    from: number;
    to: number;
}

/**
 * `head` is how much of the text is a number typed at the start of it. Under a
 * tag or a heading is its cite, or notes; an analytic is the whole cell.
 */
function bodyOf(text: string, marks: CellMeta, head: number): Body {
    const titled = marks.card === true || kindOf(marks) === "block";
    const end = titled ? text.indexOf("\n", head) : -1;
    return { from: head, to: end === -1 ? text.length : end };
}

/** Cut at a word where it is longer than CardMirror takes. */
function clipped(line: string): string {
    if (line.length <= MOST_CHARS) return line;
    const space = line.lastIndexOf(" ", MOST_CHARS);
    return line.slice(0, space > 0 ? space : MOST_CHARS);
}

/** The text of a cell as the doc has it. */
export function textInDoc(text: string, marks: CellMeta, head = 0): string {
    const { from, to } = bodyOf(text, marks, head);
    return clipped(oneLine(text.slice(from, to)));
}

/**
 * The bold, italic and underline of the text the doc has, or undefined for
 * none. A heading from a file is bold on the flow to stand out there, which is
 * nothing the doc has to be told.
 */
export function runsInDoc(text: string, marks: CellMeta, head = 0): TextRun[] | undefined {
    if (!marks.bold && !marks.runs) return undefined;
    const { from, to } = bodyOf(text, marks, head);
    const format = formatOf(marks, text);
    const runs = format.runs.slice();
    if (format.bold && kindOf(marks) !== "block") runs.push([0, text.length, "b"]);
    // Where each character of the cell went on the line. Only the first of
    // several spaces has a place, and none at either end does.
    const at: number[] = [];
    let length = 0;
    for (let i = from; i <= to; i++) {
        at[i] = length;
        if (i === to) break;
        const space = /\s/.test(text[i]);
        if (!space) length++;
        else if (length > 0 && i > from && !/\s/.test(text[i - 1])) length++;
    }
    const place = (i: number) => at[Math.min(Math.max(i, from), to)];
    const line = textInDoc(text, marks, head).length;
    const moved = cleanRuns(
        line,
        runs.map(([a, b, mark]): TextRun => [place(a), place(b), mark]),
    );
    return moved.length > 0 ? moved : undefined;
}

const words = (text: string) => text.split(/(\s+)/);

/** The stretch of words two lines differ in, counted in the pieces `words` cuts. */
export function wordChange(was: string, now: string): { from: number; to: number; put: string[] } {
    const [a, b] = [words(was), words(now)];
    const most = Math.min(a.length, b.length);
    let from = 0;
    while (from < most && a[from] === b[from]) from++;
    let end = 0;
    while (end < most - from && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
    return { from, to: a.length - end, put: b.slice(from, b.length - end) };
}

/**
 * The cell's text once the line it is in the doc says `line`. Only the words
 * that changed are touched, so a break between two others stays a break.
 */
export function withTextFromDoc(text: string, marks: CellMeta, line: string, head = 0): string {
    const was = textInDoc(text, marks, head);
    if (was === line) return text;
    const { from, to } = bodyOf(text, marks, head);
    const body = text.slice(from, to);
    const lead = body.length - body.trimStart().length;
    const tail = body.trimEnd().length;
    const pieces = words(body.slice(lead, Math.max(tail, lead)));
    const change = wordChange(was, line);
    pieces.splice(change.from, change.to - change.from, ...change.put);
    return (
        text.slice(0, from + lead) +
        pieces.join("") +
        text.slice(from + Math.max(tail, lead), to) +
        text.slice(to)
    );
}

/** The cite under a tag, which is the cell's second line. */
export function citeIn(text: string): string {
    return text.split("\n")[1]?.trim() ?? "";
}

/** The cell with this cite under its tag, or with none for "". */
export function withCite(text: string, cite: string): string {
    const [tag, , ...rest] = text.split("\n");
    return [tag, ...(cite || rest.length > 0 ? [cite] : []), ...rest].join("\n");
}

/** What a line says that is not in the cell, in front of what is. */
export const labelled = (label: string | undefined, text: string): string =>
    label ? `${label} ${text}` : text;

/**
 * A labelled line cut back into its label and the cell's text, once somebody
 * has reworded it. A change to words on both sides of the cut gives the new
 * ones to the cell, which is where a debater can see them.
 */
export function unlabelled(
    label: string | undefined,
    text: string,
    line: string,
): { label: string | undefined; text: string } {
    if (!label) return { label, text: line };
    const was = labelled(label, text);
    // The label's own pieces, and the space after it.
    const cut = words(label).length + 1;
    const { from, to, put } = wordChange(was, line);
    const [a, b] = [words(was), words(line)];
    if (from >= cut) return { label, text: b.slice(cut).join("") };
    if (to < cut) {
        const kept = [...a.slice(0, from), ...put, ...a.slice(to, cut)].join("").trim();
        return { label: kept || undefined, text };
    }
    return {
        label: a.slice(0, from).join("").trim() || undefined,
        text: b.slice(from).join("").trim(),
    };
}
