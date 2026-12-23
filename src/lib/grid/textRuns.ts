/**
 * Formatting on part of a text, kept beside it as ranges so the text itself
 * stays a plain string. Pure: nothing here knows what a cell or a grid is.
 */

export type TextRun = [from: number, to: number, mark: "b" | "i" | "u"];
export type RunMark = TextRun[2];

/** Formatting as a cell saves it: the ranges, and a hash of the text they fit. */
export interface CellRuns {
    of: string;
    at: TextRun[];
}

const MARKS: readonly RunMark[] = ["b", "i", "u"];

/** Whether a value from a file or a partner is formatting a cell can hold. */
export function isCellRuns(value: unknown): value is CellRuns {
    if (typeof value !== "object" || value === null) return false;
    const { of, at } = value as Record<string, unknown>;
    return (
        typeof of === "string" &&
        Array.isArray(at) &&
        at.every(
            (run) =>
                Array.isArray(run) &&
                run.length === 3 &&
                Number.isInteger(run[0]) &&
                Number.isInteger(run[1]) &&
                MARKS.includes(run[2] as RunMark),
        )
    );
}

/** Sorted, merged, inside the text, none empty. */
export function cleanRuns(length: number, runs: readonly TextRun[]): TextRun[] {
    const clean: TextRun[] = [];
    for (const mark of MARKS) {
        let last: TextRun | null = null;
        const spans = runs
            .filter((run) => run[2] === mark)
            .map(([from, to]) => [Math.max(from, 0), Math.min(to, length)] as const)
            .filter(([from, to]) => from < to)
            .sort((a, b) => a[0] - b[0]);
        for (const [from, to] of spans) {
            if (last && from <= last[1]) last[1] = Math.max(last[1], to);
            else clean.push((last = [from, to, mark]));
        }
    }
    return clean.sort((a, b) => a[0] - b[0]);
}

/** Whether all of the range has the mark. The runs have to be clean. */
export function hasRun(runs: readonly TextRun[], from: number, to: number, mark: RunMark): boolean {
    return from < to && runs.some((run) => run[2] === mark && run[0] <= from && run[1] >= to);
}

/** Adds the mark to the range, or takes it off when all of it has it. */
export function toggleRun(
    runs: readonly TextRun[],
    from: number,
    to: number,
    mark: RunMark,
): TextRun[] {
    const clean = cleanRuns(Infinity, runs);
    if (from >= to) return clean;
    if (!hasRun(clean, from, to, mark)) return cleanRuns(Infinity, [...clean, [from, to, mark]]);
    return cleanRuns(
        Infinity,
        clean.flatMap((run): TextRun[] =>
            run[2] === mark
                ? [
                      [run[0], Math.min(run[1], from), mark],
                      [Math.max(run[0], to), run[1], mark],
                  ]
                : [run],
        ),
    );
}

/** The one stretch two texts differ in: `from` to `to` of the first became `put` characters. */
export interface TextChange {
    from: number;
    to: number;
    put: number;
}

// Half of a character that takes two code units, such as an emoji.
const opensPair = (code: number) => code >= 0xd800 && code < 0xdc00;
const closesPair = (code: number) => code >= 0xdc00 && code < 0xe000;

/** What changed, found from the text both share at the start and at the end. */
export function changeBetween(before: string, after: string): TextChange {
    const most = Math.min(before.length, after.length);
    let from = 0;
    while (from < most && before[from] === after[from]) from++;
    // Two emoji can share a half, and half of one is not text they share.
    if (from > 0 && opensPair(before.charCodeAt(from - 1))) from--;
    let end = 0;
    while (end < most - from && before.at(-1 - end) === after.at(-1 - end)) end++;
    if (end > 0 && closesPair(before.charCodeAt(before.length - end))) end--;
    return { from, to: before.length - end, put: after.length - end - from };
}

/**
 * Moves the ranges to fit an edit. A range before the change stays, one after
 * it shifts, and one around it stretches. What was typed against the edge of a
 * range is outside it, and a range typed over whole is around what replaced it.
 */
export function rebaseRuns(before: string, after: string, runs: readonly TextRun[]): TextRun[] {
    const { from, to, put } = changeBetween(before, after);
    const grown = after.length - before.length;
    const moved = runs.map(([start, stop, mark]): TextRun => {
        if (stop <= from) return [start, stop, mark];
        if (start >= to) return [start + grown, stop + grown, mark];
        if (start <= from && stop >= to) return [start, stop + grown, mark];
        // Partly replaced: what is left of it is on one side of the change.
        if (start < from) return [start, from, mark];
        return [from + put, stop + grown, mark];
    });
    return cleanRuns(after.length, moved);
}

/** The ranges that fit the text without the spaces around it. */
export function trimRuns(text: string, runs: readonly TextRun[]): TextRun[] {
    const lead = text.length - text.trimStart().length;
    return cleanRuns(
        text.trim().length,
        runs.map(([from, to, mark]) => [from - lead, to - lead, mark]),
    );
}

/** A stretch of text that is formatted alike from end to end. */
export interface TextPiece {
    text: string;
    marks: RunMark[];
}

/** The text cut wherever its formatting changes. The runs have to be clean. */
export function textPieces(text: string, runs: readonly TextRun[]): TextPiece[] {
    const pieces: TextPiece[] = [];
    const on = new Set<RunMark>();
    let at = 0;
    const cutAt = (next: number) => {
        if (next <= at) return;
        pieces.push({ text: text.slice(at, next), marks: MARKS.filter((mark) => on.has(mark)) });
        at = next;
    };
    // Each edge of a run turns its mark on or off for the text after it.
    const edges = runs
        .flatMap(([from, to, mark]) => [[from, mark] as const, [to, mark] as const])
        .sort((a, b) => a[0] - b[0]);
    for (const [edge, mark] of edges) {
        cutAt(edge);
        if (!on.delete(mark)) on.add(mark);
    }
    cutAt(text.length);
    return pieces;
}
