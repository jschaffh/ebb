/**
 * What each number key writes. A key acts on an answer, which can be several
 * cells, so every one of these finds the cell the answer's number is kept on
 * and says what goes there. None of them touches the grid.
 */

import { argumentsBeside, spanText, type AnswerColumn, type ArgumentColumn } from "./answerNumbers";

/** What is set by hand on a row. Undefined leaves the number to the count. */
export type NumberEdit = [row: number, num: string | undefined];

/** The most digits a number set by hand can have is three. */
const HIGHEST = 999;

/** The nearest row above that says anything, or -1. */
function filledAbove({ filled }: AnswerColumn, row: number): number {
    let above = row - 1;
    while (above >= 0 && !filled[above]) above--;
    return above;
}

/**
 * The cells that keep the numbers of the selected rows, top to bottom. A row
 * under a bar or in a block counts as the whole of it. Blank rows are passed
 * over, unless nothing else is selected: a number can be set before typing.
 */
function selectedHeads({ filled, heads }: AnswerColumn, rows: readonly number[]): number[] {
    const typed = rows.filter((row) => filled[row]);
    const picked = typed.length > 0 ? typed : rows.slice(0, 1);
    return [...new Set(picked.map((row) => heads[row]))].sort((a, b) => a - b);
}

/** The first cell of the answer `row` is part of. */
function leadOf(column: AnswerColumn, row: number): number {
    let lead = column.heads[row];
    while (column.set[lead] === "=") {
        const above = filledAbove(column, lead);
        if (above < 0) break;
        lead = column.heads[above];
    }
    return lead;
}

/** Makes the selected rows one answer to argument `n`. */
export function setNumber(column: AnswerColumn, rows: readonly number[], n: number): NumberEdit[] {
    const picked = selectedHeads(column, rows);
    return picked.map((row, i) => {
        const above = filledAbove(column, row);
        // A cell left out of the selection between two of them keeps its own
        // number, so the one after it has to say the number again.
        const follows = i > 0 && above >= 0 && column.heads[above] === picked[i - 1];
        return [row, follows ? "=" : `${n}`];
    });
}

/** Takes the number off the selected rows, or gives it back. */
export function clearNumber(column: AnswerColumn, rows: readonly number[]): NumberEdit[] {
    const picked = selectedHeads(column, rows);
    const off = column.set[picked[0]] === "-";
    return picked.map((row) => [row, off ? undefined : "-"]);
}

/** Joins the selected rows to the answer above them, or takes them back out of it. */
export function joinAbove(column: AnswerColumn, rows: readonly number[]): NumberEdit[] {
    const picked = selectedHeads(column, rows).filter((row) => filledAbove(column, row) >= 0);
    const joined = picked.length > 0 && column.set[picked[0]] === "=";
    return picked.map((row) => [row, joined ? undefined : "="]);
}

/** The first cells of the selected arguments that a key can say something about. */
const selectedArguments = ({ filled, heads, typed }: ArgumentColumn, rows: readonly number[]) =>
    [...new Set(rows.filter((row) => filled[row]).map((row) => heads[row]))].filter(
        (row) => !typed[row],
    );

/** Makes the selected arguments part of the one above them, or arguments of their own again. */
export function joinArguments(column: ArgumentColumn, rows: readonly number[]): NumberEdit[] {
    const first = column.filled.indexOf(true);
    const picked = selectedArguments(column, rows).filter((row) => row !== first);
    const apart = picked.length > 0 && column.joined[picked[0]];
    return picked.map((row) => [row, apart ? undefined : "="]);
}

/** Leaves the selected arguments out of the count, or counts them again. */
export function clearArguments(column: ArgumentColumn, rows: readonly number[]): NumberEdit[] {
    const picked = selectedArguments(column, rows);
    const off = column.none[picked[0]];
    return picked.map((row) => [row, off ? undefined : "-"]);
}

/**
 * The numbers set by hand on the answers, once the arguments they name are counted
 * another way. Each goes on naming the argument it did.
 */
export function followArguments(
    { filled, heads, set }: AnswerColumn,
    was: readonly (number | null)[],
    now: readonly (number | null)[],
): NumberEdit[] {
    // An argument that is a subpoint now goes by the number of the one it is part of.
    const beside = argumentsBeside(now);
    const next = (n: number): number => {
        const row = was.indexOf(n);
        return row === -1 ? n : (beside[row] ?? n);
    };
    return filled.flatMap((full, row): NumberEdit[] => {
        const [from, to = from] = (set[row] ?? "").split("-").map(Number);
        if (!full || heads[row] !== row || !from || !to) return [];
        const num = spanText({ from: next(from), to: Math.max(next(from), next(to)) });
        return num === set[row] ? [] : [[row, num]];
    });
}

/**
 * What keeps the answers under `row` at the numbers they have in `before`, now that
 * `after` counts the cell there as more of the answer above it.
 */
export function holdBelow(before: AnswerColumn, after: AnswerColumn, row: number): NumberEdit[] {
    for (let below = row + 1; below < after.filled.length; below++) {
        if (!after.filled[below] || after.apart[below] || after.set[below] === "=") continue;
        const [was, now] = [before.numbers[below], after.numbers[below]];
        const isSame = JSON.stringify(was) === JSON.stringify(now);
        // What is set by hand stays, and what is counted follows the first one put right.
        return !isSame && was && was !== "none" ? [[below, spanText(was)]] : [];
    }
    return [];
}

/**
 * Where an answer out of the count is given a number by hand, that number
 * enters the count, and everything below would follow from it. This keeps the
 * next answer `by` from where it stands.
 */
function holdNext(column: AnswerColumn, lead: number, by: number): NumberEdit[] {
    if (!column.apart[lead]) return [];
    for (let row = lead + 1; row < column.filled.length; row++) {
        if (!column.filled[row] || column.apart[row] || column.set[row] === "=") continue;
        const n = column.numbers[row];
        if (column.set[row] !== undefined || !n || n === "none") return [];
        return [[row, spanText({ from: n.from + by, to: n.to + by })]];
    }
    return [];
}

/** Moves the answer at `row`, and every one after it, up or down by one. */
export function shiftNumbers(column: AnswerColumn, row: number, by: 1 | -1): NumberEdit[] {
    const lead = leadOf(column, row);
    const n = column.numbers[lead];
    if (!n || n === "none" || n.from + by < 1 || n.to + by > HIGHEST) return [];
    const edits: NumberEdit[] = [[lead, spanText({ from: n.from + by, to: n.to + by })]];
    edits.push(...holdNext(column, lead, by));
    // What the count gives follows by itself. What is set by hand does not.
    for (let r = lead + 1; r < column.filled.length; r++) {
        const [from, to = from] = (column.set[r] ?? "").split("-").map(Number);
        if (!column.filled[r] || !from || !to) continue;
        if (from + by >= 1 && to + by <= HIGHEST) {
            edits.push([r, spanText({ from: from + by, to: to + by })]);
        }
    }
    return edits;
}

/** Makes the answer at `row` cover one more argument, or one fewer. */
export function stretchNumber(column: AnswerColumn, row: number, by: 1 | -1): NumberEdit[] {
    const lead = leadOf(column, row);
    const n = column.numbers[lead];
    if (!n || n === "none" || n.to + by < n.from || n.to + by > HIGHEST) return [];
    return [[lead, spanText({ from: n.from, to: n.to + by })], ...holdNext(column, lead, 0)];
}
