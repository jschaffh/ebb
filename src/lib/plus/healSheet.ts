/**
 * Bringing a sheet's replica back to what the sheet holds, cell by cell.
 *
 * Seeding the sheet afresh does the same for one machine and not for two. It
 * names every cell from the row it is on, and a partner still has the names the
 * cells were made with, so the next time the round is shared both sets are
 * merged and every line is there twice. A cell that keeps its name merges with
 * itself.
 *
 * Which cell a line is on is read off the text and not off the row. A row
 * opened above it moves every line below down one, and going by the row would
 * put each of them on the cell of the line before: a partner who had changed
 * one of those cells would then have changed the wrong line.
 */

import { liveCells, sheetWidth } from "@/lib/collab/doc";
import { freshRank, type OpContext } from "@/lib/collab/ops";
import { ORIGIN_STAMP, type Stamp } from "@/lib/collab/stamp";
import {
    cellKey,
    compareCells,
    type CollabCell,
    type CollabDoc,
    type CollabSheet,
    type Json,
} from "@/lib/collab/types";
import { widestRow } from "@/lib/grid/codec";
import type { FlowSheet } from "@/lib/model/flow";

type Bag = Record<string, Json>;

export interface Healing extends OpContext {
    /**
     * Whether something in the replica was written after the sheet was. The
     * sheet is then the older of the two: it is still what is shown, but at a
     * stamp a partner's copy wins over, so nothing newer is undone for them.
     */
    later?(stamp: Stamp): boolean;
}

/** The marks two bags disagree on. */
function differing(a: Bag, b: Bag): string[] {
    const marks = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...marks].filter((mark) => JSON.stringify(a[mark]) !== JSON.stringify(b[mark]));
}

const textOf = (cell: CollabCell) => cell.text ?? "";

/** What matching two lines is worth. Any line outweighs a column of blanks. */
const worth = (text: string) => (text === "" ? 1 : 4096);

/**
 * The cells standing for the rows of `want`, with null for a row that needs one
 * made. It is the longest run of lines both have, in order, and what is left
 * between two of them is taken for the same lines rewritten.
 */
function pairUp(cells: readonly CollabCell[], want: readonly string[]): (CollabCell | null)[] {
    const [n, m] = [cells.length, want.length];
    const width = m + 1;
    const best = new Int32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i--) {
        const text = textOf(cells[i]);
        for (let j = m - 1; j >= 0; j--) {
            const skip = Math.max(best[(i + 1) * width + j], best[i * width + j + 1]);
            best[i * width + j] =
                text === want[j]
                    ? Math.max(skip, worth(text) + best[(i + 1) * width + j + 1])
                    : skip;
        }
    }
    const rows: (CollabCell | null)[] = [];
    let spare: CollabCell[] = [];
    let unmet = 0;
    const settle = () => {
        for (let k = 0; k < unmet; k++) rows.push(spare[k] ?? null);
        [spare, unmet] = [[], 0];
    };
    let [i, j] = [0, 0];
    while (i < n && j < m) {
        const here = best[i * width + j];
        if (
            textOf(cells[i]) === want[j] &&
            here === worth(want[j]) + best[(i + 1) * width + j + 1]
        ) {
            settle();
            rows.push(cells[i]);
            i += 1;
            j += 1;
        } else if (here === best[(i + 1) * width + j]) {
            spare.push(cells[i]);
            i += 1;
        } else {
            unmet += 1;
            j += 1;
        }
    }
    spare.push(...cells.slice(i));
    unmet += m - j;
    settle();
    return rows;
}

/**
 * As `pairUp` for a whole column, leaving the part that is already right alone.
 * What is under the last line both have stays where it is, below the rows asked
 * for if need be: there is nothing under it to line up, so it is emptied and
 * not deleted, and new lines go on it before any cell is made for them.
 */
function align(live: readonly CollabCell[], want: readonly string[]): (CollabCell | null)[] {
    const lastText = (texts: readonly string[]) => texts.findLastIndex((t) => t !== "") + 1;
    const [held, wanted] = [lastText(live.map(textOf)), lastText(want)];
    let top = 0;
    while (top < held && top < wanted && textOf(live[top]) === want[top]) top += 1;
    let below = 0;
    while (
        below < held - top &&
        below < wanted - top &&
        textOf(live[held - 1 - below]) === want[wanted - 1 - below]
    ) {
        below += 1;
    }
    const rows = [
        ...live.slice(0, top),
        ...pairUp(live.slice(top, held - below), want.slice(top, wanted - below)),
        ...live.slice(held - below, held),
    ];
    const end = rows.findLastIndex((cell) => cell !== null) + 1;
    const under = live.slice(end === 0 ? 0 : live.indexOf(rows[end - 1]!) + 1);
    const all = [...rows.slice(0, end), ...under];
    while (all.length < want.length) all.push(null);
    return all;
}

/** Whether these cells sort the way they are listed, with every row filled. */
function inOrder(rows: readonly CollabCell[]): boolean {
    return rows.every((cell, i) => i === 0 || compareCells(rows[i - 1], cell) < 0);
}

/** The column's changed cells by key, with undefined for one to forget. */
function healColumn(
    held: CollabSheet,
    sheet: FlowSheet,
    col: number,
    ctx: Healing,
): [string, CollabCell | undefined][] {
    const live = liveCells(held, col);
    const want = sheet.data.map((row) => row[col] ?? null);
    const marksAt = (row: number) => ({ ...sheet.meta[`${row},${col}`] }) as Bag;
    // Blanks are not made to reach the bottom of a sheet, only to reach a line.
    const isSaid = (text: string | null, row: number) =>
        (text ?? "") !== "" || Object.keys(marksAt(row)).length > 0;
    const depth = want.findLastIndex(isSaid) + 1;

    const column: CollabSheet = {
        ...held,
        cells: Object.fromEntries(Object.entries(held.cells).filter(([, c]) => c.col === col)),
    };
    const { actor, clock } = ctx;
    /** Makes a cell for each row that has none, between the ones around it. */
    const fill = (rows: readonly (CollabCell | null)[]) => {
        const made: Record<string, CollabCell> = {};
        const filled: CollabCell[] = [];
        for (const [row, cell] of rows.entries()) {
            if (cell) {
                filled.push(cell);
                continue;
            }
            if (row >= depth) break;
            const after = rows.slice(row).find((next) => next !== null)?.rank ?? null;
            const rank = freshRank(column, made, col, filled.at(-1)?.rank ?? null, after, actor);
            const fresh: CollabCell = {
                col,
                rank,
                actor,
                text: want[row],
                textStamp: clock.tick(),
                meta: marksAt(row),
                metaStamp: clock.tick(),
                deleted: null,
            };
            made[cellKey(col, rank, actor)] = fresh;
            filled.push(fresh);
        }
        return { made, filled };
    };
    const lines = want.map((text) => text ?? "");
    let { made, filled } = fill(align(live, lines));
    // Two people opening a row at one place can leave two cells no rank sorts
    // between, and a line that belongs there cannot be put there. The column is
    // then taken row by row, which always fits.
    if (!inOrder(filled)) {
        const rows = Math.max(live.length, want.length);
        ({ made, filled } = fill(Array.from({ length: rows }, (_, row) => live[row] ?? null)));
    }

    const changed: [string, CollabCell | undefined][] = Object.entries(made);
    const put = (cell: CollabCell) => changed.push([cellKey(col, cell.rank, cell.actor), cell]);
    const over = (was: Stamp) => {
        if (ctx.later?.(was)) return ORIGIN_STAMP;
        clock.observe(was);
        return clock.tick();
    };
    const kept = new Set(filled);
    for (const [row, cell] of filled.entries()) {
        if (made[cellKey(col, cell.rank, cell.actor)] === cell) continue;
        let next = cell;
        const rewritten = textOf(cell) !== (lines[row] ?? "");
        if (rewritten) {
            next = { ...next, text: want[row] ?? null, textStamp: over(cell.textStamp) };
        }
        // Marks below the last row are not part of what is compared.
        const meta = row < want.length || rewritten ? marksAt(row) : cell.meta;
        const wrong = differing(cell.meta, meta);
        if (wrong.length > 0) {
            // A link to a document is this machine's own, and is put on a cell
            // without telling anyone. Stamping it would tell them, and would
            // win over a restyle a partner made in the meantime.
            const quiet = wrong.every((mark) => mark === "source");
            next = { ...next, meta, metaStamp: quiet ? cell.metaStamp : over(cell.metaStamp) };
        }
        if (next !== cell) put(next);
    }
    for (const cell of live) {
        if (kept.has(cell)) continue;
        // One a partner wrote after the sheet was is forgotten and not deleted,
        // because a delete would reach them and nothing brings a cell back.
        if (!ctx.later?.(cell.textStamp)) put({ ...cell, deleted: clock.tick() });
        else changed.push([cellKey(col, cell.rank, cell.actor), undefined]);
    }
    return changed;
}

/** Null when the replica has no such sheet, which leaves seeding it. */
export function healSheet(doc: CollabDoc, sheet: FlowSheet, ctx: Healing): CollabDoc | null {
    const held = doc.sheets[sheet.id];
    if (!held || held.deleted !== null) return null;
    const width = Math.max(widestRow(sheet.data), sheetWidth(held));
    const changed = Array.from({ length: width }, (_, col) => healColumn(held, sheet, col, ctx));
    if (changed.every((column) => column.length === 0)) return doc;
    const cells = { ...held.cells };
    for (const [key, cell] of changed.flat()) {
        if (cell) cells[key] = cell;
        else delete cells[key];
    }
    return { ...doc, sheets: { ...doc.sheets, [sheet.id]: { ...held, cells } } };
}
