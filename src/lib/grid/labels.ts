/**
 * The labels a cell can wear: which ones it holds, how setting one changes the
 * others, and what each draws in front of the text or in the corner.
 *
 * A label is drawn, never typed, so it reaches neither the cell's text nor
 * its editor. The grid draws these with DOM nodes and the static tables draw
 * them with React, both from the answers given here.
 */

import type { CellMeta, FlowSheet } from "@/lib/model/flow";

import { readMarks } from "./cellMarks";
import type { CellGrid } from "./cellShift";
import type { FlagKey } from "./codec";
import { gridCol } from "./colSpace";

/** A mark a command turns on and off: a flag, or the one kind set by hand. */
export type LabelKey = FlagKey | "analytic";

export function hasLabel(marks: CellMeta, label: LabelKey): boolean {
    return label === "analytic" ? marks.kind === "analytic" : marks[label] === true;
}

/**
 * The marks with one label set or cleared. A cell is one thing, so making it a
 * card or an analytic takes off whatever else it was.
 */
export function withLabel(marks: CellMeta, label: LabelKey, on: boolean): CellMeta {
    const next = { ...marks };
    if (label === "analytic") {
        delete next.kind;
        if (!on) return next;
        delete next.card;
        next.kind = "analytic";
        return next;
    }
    delete next[label];
    if (!on) return next;
    if (label === "card") delete next.kind;
    next[label] = true;
    return next;
}

/**
 * The marks with every label off. What the cell looks like stays, and so does
 * what came with it: its link to CardMirror, its name, its number, and the
 * kind of heading a file says it is.
 */
export function withoutLabels(marks: CellMeta): CellMeta {
    const {
        starred: _starred,
        impact: _impact,
        dropped: _dropped,
        replyTo: _replyTo,
        extended: _extended,
        extendOf: _extendOf,
        card: _card,
        kicked: _kicked,
        ...kept
    } = marks;
    if (kept.kind === "analytic") delete kept.kind;
    return kept;
}

// --- Drawing -------------------------------------------------------------------

/** A cell another can point at: where it is, and what it says. */
export interface NamedCell {
    sheetId: string;
    row: number;
    /** The model column, as a stored meta key names it. */
    col: number;
    text: string;
}

/** Looks an argument up by its name. */
export type FindCell = (id: string) => NamedCell | undefined;

/** Every named cell in these sheets, by name. */
export function namedCells(sheets: readonly FlowSheet[]): Map<string, NamedCell> {
    const found = new Map<string, NamedCell>();
    for (const sheet of sheets) {
        for (const [key, { id }] of Object.entries(sheet.meta)) {
            if (!id) continue;
            const [row, col] = key.split(",").map(Number);
            found.set(id, { sheetId: sheet.id, row, col, text: sheet.data[row]?.[col] ?? "" });
        }
    }
    return found;
}

/**
 * Every named cell on a live grid, by name. A render reads this and not the
 * store, which hears of a change only once the grid has drawn it.
 */
export function namedOnGrid(
    grid: CellGrid,
    sheetId: string,
    spacers: number,
): Map<string, NamedCell> {
    const found = new Map<string, NamedCell>();
    for (let row = 0; row < grid.countRows(); row++) {
        for (let c = spacers; c < grid.countCols(); c++) {
            const { id } = readMarks(grid, row, gridCol(c));
            if (!id) continue;
            const text = (grid.getDataAtCell(row, c) as string | null) ?? "";
            found.set(id, { sheetId, row, col: c - spacers, text });
        }
    }
    return found;
}

/** One piece of text drawn in front of the cell's own. */
export interface CellLabel {
    mark: "extension" | "number" | "joined" | "starred" | "impact" | "dropped" | "reply";
    text: string;
}

/** What argument numbers draw: an answer's, an extension's, or that a cell is a subpoint. */
export type NumberLabel = CellLabel & { mark: "extension" | "number" | "joined" };

/** The most of an argument its answer repeats. Past this it crowds the answer. */
const REPLY_CHARS = 28;

/** An argument's first line, cut at a word where it is too long to repeat. */
function shortText(text: string): string {
    const line = text
        .trim()
        .split(/\r\n|\r|\n/)[0]
        .trim();
    if (line.length <= REPLY_CHARS) return line;
    const cut = line.slice(0, REPLY_CHARS + 1);
    const space = cut.lastIndexOf(" ");
    return `${(space > 0 ? cut.slice(0, space) : cut.slice(0, REPLY_CHARS)).trim()}...`;
}

/**
 * What to draw in front of the text of the cell at `at`, in the order it is
 * always drawn in. The arrow of an extended argument goes before all of it,
 * unless an extension label is there to take its place.
 *
 * An answer names its argument only from a different row: beside it, the link
 * is already plain to see. An argument that is gone or blank names nothing.
 */
export function cellLabels(
    marks: CellMeta,
    at: { sheetId: string; row: number },
    find: FindCell,
    number: NumberLabel | null = null,
): CellLabel[] {
    const labels: CellLabel[] = number ? [number] : [];
    if (marks.starred) labels.push({ mark: "starred", text: "*" });
    if (marks.impact) labels.push({ mark: "impact", text: "!" });
    if (marks.dropped) labels.push({ mark: "dropped", text: "dropped" });
    const argument = marks.replyTo ? find(marks.replyTo) : undefined;
    if (argument && (argument.sheetId !== at.sheetId || argument.row !== at.row)) {
        const text = shortText(argument.text);
        if (text) labels.push({ mark: "reply", text: `re: ${text}` });
    }
    return labels;
}

/** The tag in a cell's top right corner. */
export interface KindTag {
    kind: NonNullable<CellMeta["kind"]> | "card";
    text: string;
}

const KIND_TEXT: Record<KindTag["kind"], string> = {
    pocket: "POC",
    hat: "HAT",
    block: "BLK",
    card: "CARD",
    analytic: "ANL",
};

/** What the cell is, or null for one that is only text. */
export function kindTag(marks: CellMeta): KindTag | null {
    const kind = marks.card ? "card" : marks.kind;
    return kind ? { kind, text: KIND_TEXT[kind] } : null;
}
