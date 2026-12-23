/**
 * A sheet held in memory, read and written the way the live grid is.
 *
 * A drop is worked out here before any of it reaches a grid, because it can
 * touch a sheet no pane is showing, and because the bar has to know what a drop
 * would do while the piece is still in the air. There is no pad: a grid column
 * here is the sheet's own.
 */

import type { FlowSheet } from "@/lib/model/flow";

import { readMarks, writeMarks } from "./cellMarks";
import type { CellBag, CellChange, CellGrid } from "./cellShift";
import { trimGrid } from "./codec";
import { gridCol } from "./colSpace";

export interface SheetGrid extends CellGrid {
    apply(changes: readonly CellChange[]): void;
    /** Adds blank rows at the bottom until there are `rows` of them. */
    growTo(rows: number): void;
    copy(): SheetGrid;
    /** The sheet as it would be saved. */
    toSheet(): Pick<FlowSheet, "data" | "meta">;
}

interface Slot {
    text: string | null;
    bag: CellBag;
}

function over(slots: Slot[][], cols: number): SheetGrid {
    const blankRow = (): Slot[] => Array.from({ length: cols }, () => ({ text: null, bag: {} }));
    return {
        countRows: () => slots.length,
        countCols: () => cols,
        getDataAtCell: (row, col) => slots[row]?.[col]?.text ?? null,
        getCellMeta: (row, col) => slots[row]?.[col]?.bag ?? {},
        setCellMeta(row, col, key, value) {
            const slot = slots[row]?.[col];
            if (slot) slot.bag[key] = value;
        },
        apply(changes) {
            for (const [row, col, text] of changes) {
                const slot = slots[row]?.[col];
                if (slot) slot.text = text;
            }
        },
        growTo(rows) {
            while (slots.length < rows) slots.push(blankRow());
        },
        copy: () =>
            over(
                slots.map((line) => line.map(({ text, bag }) => ({ text, bag: { ...bag } }))),
                cols,
            ),
        toSheet() {
            const meta: FlowSheet["meta"] = {};
            slots.forEach((line, row) =>
                line.forEach((_, col) => {
                    const marks = readMarks(this, row, gridCol(col));
                    if (Object.keys(marks).length > 0) meta[`${row},${col}`] = marks;
                }),
            );
            return { data: trimGrid(slots.map((line) => line.map(({ text }) => text))), meta };
        },
    };
}

/**
 * The lowest row a mark may name. A file can claim any, and the sheet held here
 * has every row down to it, so the claim is what bounds the memory.
 */
const MAX_MARKED_ROW = 10_000;

/** `cols` is the sheet's width on screen, which a short stored row falls under. */
export function sheetGrid(sheet: Pick<FlowSheet, "data" | "meta">, cols: number): SheetGrid {
    const grid = over(
        sheet.data.map((line) =>
            Array.from({ length: cols }, (_, col) => ({ text: line[col] ?? null, bag: {} })),
        ),
        cols,
    );
    for (const [key, marks] of Object.entries(sheet.meta)) {
        // A key is `row,col` everywhere it is written, and a partner's document
        // is one of the places it is read from.
        const [row, col] = key.split(",").map(Number);
        if (!Number.isInteger(row) || row < 0 || row > MAX_MARKED_ROW) continue;
        if (!Number.isInteger(col) || col < 0 || col >= cols) continue;
        // A mark can sit on a blank row below the last line of text.
        if (row >= grid.countRows()) grid.growTo(row + 1);
        writeMarks(grid, row, gridCol(col), marks);
    }
    return grid;
}
