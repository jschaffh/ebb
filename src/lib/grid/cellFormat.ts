/**
 * Bold, italic and underline on a cell: where each is kept, and what
 * formatting some or all of its text does to them.
 *
 * Bold on the whole cell is the `bold` mark, which every ebb reads and which
 * text typed later joins. Everything else is a range beside the text.
 */

import { hashText } from "@/lib/collab/hash";
import type { CellMeta } from "@/lib/model/flow";

import { cleanRuns, hasRun, isCellRuns, toggleRun, type RunMark, type TextRun } from "./textRuns";

/** The formatting of one text. The runs are clean, and hold no bold while `bold` is on. */
export interface Format {
    bold: boolean;
    runs: TextRun[];
}

const without = (runs: readonly TextRun[], mark: RunMark) => runs.filter((run) => run[2] !== mark);

/** The classes a piece of text wears for its marks, wherever it is drawn. */
export function runClassName(marks: readonly RunMark[]): string {
    return marks.map((mark) => `flow-run-${mark}`).join(" ");
}

/** Bold on every letter is bold on the cell. */
function folded({ bold, runs }: Format, length: number): Format {
    const all = bold || hasRun(runs, 0, length, "b");
    return { bold: all, runs: all ? without(runs, "b") : runs };
}

/**
 * The formatting a cell's marks give the text it holds. Ranges made for some
 * other text are ignored: a partner on an older ebb changes the text and hands
 * them back as they were, and a paste over the cell leaves them behind.
 */
export function formatOf(marks: CellMeta, text: string): Format {
    const { runs } = marks;
    const fits = isCellRuns(runs) && runs.of === hashText(text);
    return folded(
        { bold: marks.bold === true, runs: fits ? cleanRuns(text.length, runs.at) : [] },
        text.length,
    );
}

/** The marks with this formatting in place of what they had. */
export function withFormat(marks: CellMeta, text: string, format: Format): CellMeta {
    const { bold: _bold, runs: _runs, ...rest } = marks;
    const { bold, runs } = folded(
        { bold: format.bold, runs: cleanRuns(text.length, format.runs) },
        text.length,
    );
    return {
        ...rest,
        ...(bold && { bold }),
        ...(runs.length > 0 && { runs: { of: hashText(text), at: runs } }),
    };
}

/** The marks for `rest`, which is `text` with its first characters cut off. */
export function withHeadCut(marks: CellMeta, text: string, rest: string): CellMeta {
    if (!marks.runs) return marks;
    const cut = text.length - rest.length;
    const { bold, runs } = formatOf(marks, text);
    const moved = runs.map(([from, to, mark]): TextRun => [from - cut, to - cut, mark]);
    return withFormat(marks, rest, { bold, runs: moved });
}

/** Whether two sets of marks format a cell alike. */
export function sameFormat(a: CellMeta, b: CellMeta): boolean {
    return a.bold === b.bold && JSON.stringify(a.runs) === JSON.stringify(b.runs);
}

/** Whether all of a text has the mark. */
export function hasFormat(format: Format, length: number, mark: RunMark): boolean {
    return (mark === "b" && format.bold) || hasRun(format.runs, 0, length, mark);
}

/** Puts the mark on all of a text, or takes it off wherever it is. */
export function formatWhole(format: Format, length: number, mark: RunMark, on: boolean): Format {
    const runs = without(format.runs, mark);
    if (mark === "b") return { bold: on, runs };
    return { ...format, runs: on ? cleanRuns(length, [...runs, [0, length, mark]]) : runs };
}

/**
 * Toggles the mark on the selected part of a text, or on all of it when the
 * selection is only a caret.
 */
export function toggleInText(
    format: Format,
    length: number,
    from: number,
    to: number,
    mark: RunMark,
): Format {
    if (from >= to) return formatWhole(format, length, mark, !hasFormat(format, length, mark));
    if (mark !== "b" || !format.bold) {
        return folded({ ...format, runs: toggleRun(format.runs, from, to, mark) }, length);
    }
    // Words of a bold cell: the rest of it stays bold, as a range.
    return { bold: false, runs: toggleRun([...format.runs, [0, length, "b"]], from, to, "b") };
}
