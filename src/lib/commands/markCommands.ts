/**
 * The commands that change what a cell is marked as and never what it says:
 * the format toggles, the labels, and the link from an answer to its argument.
 *
 * Each is one undo step, and each reports to the replica itself, because a
 * change of marks reaches no `afterChange` hook.
 */

import type Handsontable from "handsontable";
import { toast } from "sonner";

import { recordOp } from "@/lib/collab/replica";
import { formatOf, formatWhole, hasFormat, sameFormat, withFormat } from "@/lib/grid/cellFormat";
import { readMarks, writeMarks } from "@/lib/grid/cellMarks";
import { gridCol, modelCol, toGridCol, toModelCol, type GridCol } from "@/lib/grid/colSpace";
import { toggleInEdit } from "@/lib/grid/editFormat";
import { nextOtherSideColumn } from "@/lib/grid/extendCells";
import { columnsForFlowSheet } from "@/lib/grid/flowColumns";
import {
    getActiveHot,
    getActiveSheetId,
    getActiveSpacers,
    notifyGridMutated,
    textareaOf,
} from "@/lib/grid/hotInstance";
import { hasLabel, namedOnGrid, withLabel, withoutLabels, type LabelKey } from "@/lib/grid/labels";
import { pushMarksUndo, type MarkChange } from "@/lib/grid/metaUndo";
import type { RunMark } from "@/lib/grid/textRuns";
import type { CellMeta } from "@/lib/model/flow";
import { useFlowStore } from "@/lib/store/useFlowStore";

/**
 * Tells the replica the marks of these cells, by grid address. The ops report
 * what the store holds, so the grid's snapshot has to be in it first.
 */
export function recordMarks(
    sheetId: string | null,
    spacers: number,
    cells: readonly { row: number; col: number }[],
): void {
    const sheet = useFlowStore.getState().round?.sheets.find((s) => s.id === sheetId);
    if (!sheet) return;
    for (const { row, col } of cells) {
        // A stored meta key and an op both name a cell, so both are read at
        // the converted column. The pane's guards keep a range's edge as well
        // as the cursor out of the pad, so a null here marks nothing.
        const at = toModelCol(gridCol(col), spacers);
        if (at === null) continue;
        const meta = sheet.meta[`${row},${at}`] ?? {};
        recordOp({ kind: "cellMeta", sheetId: sheet.id, col: at, row, meta });
    }
}

/** A cell and the marks it is to hold. */
export type Marked = [row: number, col: GridCol, marks: CellMeta];

/** Puts marks on the active grid as one undo step, in the store and the replica. */
export function commitMarks(hot: Handsontable, cells: readonly Marked[]): void {
    if (cells.length === 0) return;
    const changes: MarkChange[] = cells.map(([row, col, after]) => ({
        row,
        col,
        before: readMarks(hot, row, col),
        after,
    }));
    for (const [row, col, marks] of cells) writeMarks(hot, row, col, marks);
    pushMarksUndo(hot, changes);
    hot.render();
    notifyGridMutated();
    recordMarks(getActiveSheetId(), getActiveSpacers(), changes);
}

/** Every selected cell once, however its ranges overlap. */
export function selectedCells(hot: Handsontable): [row: number, col: GridCol][] {
    const cells = new Map<string, [row: number, col: GridCol]>();
    for (const range of hot.getSelectedRange() ?? []) {
        const tl = range.getTopLeftCorner();
        const br = range.getBottomRightCorner();
        // A header selection starts at row -1, which names no cell.
        for (let r = Math.max(tl.row ?? 0, 0); r <= (br.row ?? -1); r++) {
            for (let c = Math.max(tl.col ?? 0, 0); c <= (br.col ?? -1); c++) {
                cells.set(`${r},${c}`, [r, gridCol(c)]);
            }
        }
    }
    return [...cells.values()];
}

/**
 * Toggles a mark over every cell of the current selection. The target state
 * comes from the active cell (missing the mark = add to all), so mixed ranges
 * converge instead of flip-flopping per cell.
 */
export function toggleLabel(label: LabelKey): void {
    const hot = getActiveHot();
    const first = hot?.getSelectedRange()?.[0]?.highlight;
    if (!hot || !first) return;
    const at = [Math.max(first.row ?? 0, 0), gridCol(Math.max(first.col ?? 0, 0))] as const;
    const adding = !hasLabel(readMarks(hot, ...at), label);

    const flipped: Marked[] = [];
    for (const [row, col] of selectedCells(hot)) {
        const marks = readMarks(hot, row, col);
        if (hasLabel(marks, label) !== adding) {
            flipped.push([row, col, withLabel(marks, label, adding)]);
        }
    }
    commitMarks(hot, flipped);
}

/**
 * Toggles bold, italic or underline. With an editor open it is the words
 * selected in it, and they are drawn once the cell is left. Otherwise it is all
 * of every selected cell, toward whatever the active one is not.
 *
 * Italic and underline are on letters, so a blank cell has nothing to take
 * them, and the first cell with text speaks for a selection that starts on
 * one. Bold is on the cell, and waits there for the text.
 */
export function toggleFormat(mark: RunMark): void {
    const hot = getActiveHot();
    if (!hot) return;
    const editor = hot.getActiveEditor?.();
    const box = editor?.isOpened() ? textareaOf(editor) : null;
    if (box) {
        toggleInEdit(hot, box.value, box.selectionStart, box.selectionEnd, mark);
        return;
    }
    const active = hot.getSelectedRange()?.[0]?.highlight;
    if (!active) return;

    const cells = selectedCells(hot)
        .map(([row, col]) => {
            const marks = readMarks(hot, row, col);
            // Bold on a cell with no ranges is answered without its text.
            const text =
                mark !== "b" || marks.runs ? String(hot.getDataAtCell(row, col) ?? "") : "";
            return { row, col, marks, text, format: formatOf(marks, text) };
        })
        .filter(({ text }) => mark === "b" || text !== "");
    const first = cells.find(({ row, col }) => row === active.row && col === active.col);
    const lead = first ?? cells[0];
    if (!lead) return;
    const on = !hasFormat(lead.format, lead.text.length, mark);

    const changed: Marked[] = [];
    for (const { row, col, marks, text, format } of cells) {
        const next = withFormat(marks, text, formatWhole(format, text.length, mark, on));
        if (!sameFormat(marks, next)) changed.push([row, col, next]);
    }
    commitMarks(hot, changed);
}

/** Takes every label off the selection. A cell that wears none is not a change. */
export function clearLabels(): void {
    const hot = getActiveHot();
    if (!hot) return;
    const cleared: Marked[] = [];
    for (const [row, col] of selectedCells(hot)) {
        const marks = readMarks(hot, row, col);
        const kept = withoutLabels(marks);
        if (Object.keys(kept).length < Object.keys(marks).length) cleared.push([row, col, kept]);
    }
    commitMarks(hot, cleared);
}

/**
 * Links an answer to the argument under the cursor: the same row of the other
 * side's next speech takes the argument's name, and the cursor goes there to
 * type it. An answer already written on that row is linked where it stands.
 *
 * On an answer still empty the same key takes the link off and goes back, so
 * a press on the wrong argument costs one more press.
 */
export function runAnswer(): void {
    const hot = getActiveHot();
    const cell = hot?.getSelectedRangeLast()?.highlight;
    if (!hot || cell?.row == null || cell.col == null || cell.row < 0 || cell.col < 0) return;
    const editor = hot.getActiveEditor?.();
    if (editor?.isOpened()) editor.finishEditing();

    const row = cell.row;
    const col = gridCol(cell.col);
    const spacers = getActiveSpacers();
    const marks = readMarks(hot, row, col);
    const text = hot.getDataAtCell(row, col);
    if (text === null || text === undefined || text === "") {
        const { replyTo, ...kept } = marks;
        if (!replyTo) {
            toast.error("Select an argument to answer");
            return;
        }
        commitMarks(hot, [[row, col, kept]]);
        const argument = namedOnGrid(hot, getActiveSheetId() ?? "", spacers).get(replyTo);
        if (argument) hot.selectCell(argument.row, toGridCol(modelCol(argument.col), spacers));
        return;
    }

    const { round } = useFlowStore.getState();
    const sheet = round?.sheets.find((s) => s.id === getActiveSheetId());
    const at = toModelCol(col, spacers);
    if (!round || !sheet || at === null) return;
    const columns = columnsForFlowSheet(round, sheet);
    if (sheet.kind === "cx" || at >= columns.length) {
        toast.error("This column is not a speech");
        return;
    }
    const next = nextOtherSideColumn(columns, at);
    if (next === null) {
        toast.error("No later speech to answer in");
        return;
    }

    const answerCol = toGridCol(modelCol(next), spacers);
    const answer = readMarks(hot, row, answerCol);
    const id = marks.id ?? crypto.randomUUID();
    const linked: Marked[] = [];
    if (!marks.id) linked.push([row, col, { ...marks, id }]);
    if (answer.replyTo !== id) {
        // The link decides the number, so one set by hand before it is let go.
        const { num: _num, ...kept } = answer;
        linked.push([row, answerCol, { ...kept, replyTo: id }]);
    }
    commitMarks(hot, linked);
    hot.selectCell(row, answerCol);
}
