import { marksForCopy, readMarks, writeMarks } from "@/lib/grid/cellMarks";
import type { CellChange, CellGrid } from "@/lib/grid/cellShift";
import { shiftSpan } from "@/lib/grid/cellShift";
import type { GridCol } from "@/lib/grid/colSpace";
import type { SpeechCol } from "@/lib/grid/flowColumns";

export interface ExtendRunInput {
    sourceCol: GridCol;
    targetCol: GridCol;
    startRow: number;
    height: number;
}

export function nextSameSideColumn(
    columns: readonly SpeechCol[],
    sourceCol: number,
): number | null {
    const source = columns[sourceCol];
    if (!source) return null;
    const offset = columns.slice(sourceCol + 1).findIndex((column) => column.side === source.side);
    return offset === -1 ? null : sourceCol + offset + 1;
}

/** The first later speech of the other side, which is where an argument is answered. */
export function nextOtherSideColumn(
    columns: readonly SpeechCol[],
    argumentCol: number,
): number | null {
    const argument = columns[argumentCol];
    if (!argument) return null;
    const offset = columns
        .slice(argumentCol + 1)
        .findIndex((column) => column.side !== argument.side);
    return offset === -1 ? null : argumentCol + offset + 1;
}

export function extensionRequiredRows(
    grid: CellGrid,
    targetCol: GridCol,
    startRow: number,
    height: number,
): number {
    let last = -1;
    for (let row = startRow; row < grid.countRows(); row++) {
        const text = grid.getDataAtCell(row, targetCol);
        const marked = Object.keys(readMarks(grid, row, targetCol)).length > 0;
        if ((text != null && text !== "") || marked) last = row;
    }

    return Math.max(grid.countRows(), last + 1 + height);
}

export function extendRun(grid: CellGrid, input: ExtendRunInput): CellChange[] {
    const { sourceCol, targetCol, startRow, height } = input;
    const copied = Array.from({ length: height }, (_, index) => {
        const row = startRow + index;
        return {
            text: grid.getDataAtCell(row, sourceCol) as string | null,
            marks: marksForCopy(readMarks(grid, row, sourceCol)),
        };
    });
    // The marker goes on the run's first argument, where a debater draws the
    // arrow on paper, so a multi-cell extension carries one marker, not one per line.
    const head = copied.find(({ text }) => text != null && text !== "");
    if (head) head.marks.extended = true;

    const shifted = shiftSpan(grid, targetCol, startRow, grid.countRows(), height);
    const copiedChanges = copied.map(({ text, marks }, index) => {
        const row = startRow + index;
        writeMarks(grid, row, targetCol, marks);
        return [row, targetCol, text] as CellChange;
    });

    return [...shifted, ...copiedChanges];
}
