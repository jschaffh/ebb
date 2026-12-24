/**
 * Keeping a cell's marks true to its text. Formatting on part of a text moves
 * with the letters it is on, and a cell's source is a claim about where its
 * text came from, so a cell the user emptied has nothing left to claim.
 *
 * Without that the claim outlives the text. The blank cell keeps wearing the
 * linked rail, collectMeta writes the source back into the stored sheet so
 * CardMirror's "Reveal in Flow" selects a blank cell, and text typed into that
 * cell later inherits provenance it never had.
 *
 * Editing a sent cell is not emptying it. A debater shortens a tag constantly,
 * and the cell still came from that card, so only an empty cell breaks its
 * link. This matches CardMirror, where an edited linked copy stays linked.
 */

import type { CellMeta } from "@/lib/model/flow";

import { formatOf, sameFormat, withFormat, type Format } from "./cellFormat";
import { readMarks, writeMarks } from "./cellMarks";
import { gridCol, type GridCol } from "./colSpace";
import {
    attachMetaUndo,
    marksSnapshot,
    pushMarksUndo,
    sameMarks,
    type MarkChange,
    type UndoGrid,
} from "./metaUndo";
import { rebaseRuns } from "./textRuns";

/**
 * The `setDataAtCell` change source every structured write names itself with.
 *
 * A write that names nothing arrives as "edit", which is also what a typed cell
 * and the Delete key produce, so the two are indistinguishable without this.
 * The structured writes slide text between cells and then attach a meta undo
 * snapshot of their own. Breaking links under one of them would consume the
 * undo action it is about to claim and leave its decorations un-undoable, so
 * only a direct cell edit reaches this module.
 */
export const STRUCTURED_WRITE = "ebb.structured";

/**
 * The change source a partner's write carries onto the grid.
 *
 * It is already in the replica and already in the store, so every hook that
 * mirrors a local edit outward has to let it past: recording it as an op would
 * bounce a peer's own text back at them, and snapshotting it would push the
 * grid over the projection that just produced it.
 */
export const REMOTE_WRITE = "ebb.remote";

/**
 * The change source of a piece being moved, and of that move being undone.
 *
 * The move is one step that ebb pushes itself, whatever number of writes it
 * takes and on however many sheets, so the grid may record none of them.
 */
export const PIECE_WRITE = "ebb.piece";

/** One entry of Handsontable's `afterChange` payload. */
export type GridChange = [row: number, prop: string | number, oldValue: unknown, newValue: unknown];

function isEmpty(value: unknown): boolean {
    return value === null || value === undefined || value === "";
}

/** What is left once the marks that describe a cell's text leave with it. */
function withoutTextBound(marks: CellMeta): CellMeta {
    const {
        source: _source,
        extended: _extended,
        extendOf: _extendOf,
        card: _card,
        starred: _starred,
        impact: _impact,
        dropped: _dropped,
        kind: _kind,
        id: _id,
        replyTo: _replyTo,
        num: _num,
        mark: _mark,
        block: _block,
        runs: _runs,
        ...rest
    } = marks;
    return rest;
}

const asText = (value: unknown) => (typeof value === "string" ? value : "");

/** The marks with their formatting on the same letters of the text as it is now. */
function withFittedRuns(
    marks: CellMeta,
    before: string,
    after: string,
    edited: Format | null,
): CellMeta {
    if (!edited && !marks.runs) return marks;
    const was = formatOf(marks, before);
    // A header is bold for being one, which an editor that was open then has not heard of.
    const inEditor = edited && marks.kind === "block" ? { ...edited, bold: was.bold } : edited;
    const format = inEditor ?? { ...was, runs: rebaseRuns(before, after, was.runs) };
    const next = withFormat(marks, after, format);
    return sameFormat(marks, next) ? marks : next;
}

/**
 * Fits the marks of every cell in `changes` to what it says now, and pairs that
 * with the undo action the write just pushed. Returns the cells it changed.
 *
 * `edited` answers for the cell an editor is closing onto: the formatting made
 * in the editor, which the cell's own marks have not heard of. `joining` answers
 * for one that was blank, with the marks that say what it is part of now it is not.
 *
 * An emptied cell loses what described its text. A direct edit keeps the
 * decorations that style a cell; a cut moves only text, so its source
 * decorations must be removed explicitly.
 *
 * The extension arrow, the card marker and the labels go with the text on
 * either path. Like a source, each says what the text is rather than how the
 * cell looks: an emptied cell holds no extension and no evidence, and a card
 * rule left under a blank cell reads as a card that is not there. An extension
 * copies its argument's card marker, so deleting the copy is where the
 * leftover shows. The cell's name goes too, so an answer to the argument that
 * was here does not end up answering whatever is typed in its place, and so
 * does the number it was given and its place in a block, so the block ends at
 * its last card.
 *
 * Call it from `afterChange`: Handsontable records the undo action on
 * `beforeChange`, so the action this snapshot binds to is already on the stack.
 * It records none when no text changed, and clearing a label off a blank cell
 * or formatting a word in the editor is then a step of its own.
 */
export function fitMarks(
    grid: UndoGrid,
    changes: readonly GridChange[],
    {
        cut = false,
        edited = () => null,
        joining = () => null,
    }: {
        cut?: boolean;
        edited?: (cell: { row: number; col: number }, text: string) => Format | null;
        joining?: (cell: { row: number; col: number }) => CellMeta | null;
    } = {},
): [row: number, col: number][] {
    const hits: (MarkChange & { col: GridCol })[] = [];
    for (const [row, prop, oldValue, newValue] of changes) {
        // A flow sheet holds array rows, so Handsontable's prop is the column.
        const col = Number(prop);
        if (!Number.isInteger(col)) continue;
        const marks = readMarks(grid, row, gridCol(col));
        const text = asText(newValue);
        const left = !isEmpty(newValue) ? marks : cut ? {} : withoutTextBound(marks);
        const fitted = withFittedRuns(left, asText(oldValue), text, edited({ row, col }, text));
        if (sameMarks(marks, fitted)) continue;
        hits.push({ row, col: gridCol(col), before: marks, after: fitted });
    }
    for (const [row, prop, oldValue, newValue] of changes) {
        const col = Number(prop);
        if (!Number.isInteger(col) || !isEmpty(oldValue) || isEmpty(newValue)) continue;
        const marks = joining({ row, col });
        if (!marks) continue;
        const hit = hits.find((one) => one.row === row && one.col === col);
        const before = hit?.before ?? readMarks(grid, row, gridCol(col));
        const after = { ...(hit?.after ?? before), ...marks };
        if (hit) hit.after = after;
        else hits.push({ row, col: gridCol(col), before, after });
    }
    if (hits.length === 0) return [];

    for (const { row, col, after } of hits) writeMarks(grid, row, col, after);
    if (changes.every(([, , was, now]) => was === now)) pushMarksUndo(grid, hits);
    else attachMetaUndo(marksSnapshot(hits));
    return hits.map(({ row, col }) => [row, col]);
}
