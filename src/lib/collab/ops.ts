/**
 * Local edits, expressed at the coordinates the grid reports.
 *
 * A row index counts live cells in a column, so `afterChange`,
 * `afterCreateRow`, and `afterRemoveRow` payloads translate without a diff and
 * without a heuristic. Every op returns a new document; nothing here mutates.
 */

import type { CellMeta, FlowSheet } from "@/lib/model/flow";
import { nameBetween, ownRank } from "@/lib/plus/cellNames";
import { moveCells, type BlockMove } from "@/lib/plus/moveOps";

import { liveCells, seedSheet, sheetWidth } from "./doc";
import { isRank, rankBetween } from "./rank";
import type { Clock, Stamp } from "./stamp";
import { cellKey, type CollabCell, type CollabDoc, type CollabSheet, type Json } from "./types";

export interface OpContext {
    actor: string;
    clock: Clock;
}

export type CollabOp =
    | { kind: "cellText"; sheetId: string; col: number; row: number; text: string | null }
    | { kind: "cellMeta"; sheetId: string; col: number; row: number; meta: CellMeta }
    | { kind: "insertCell"; sheetId: string; col: number; row: number; exact?: boolean }
    | { kind: "removeCell"; sheetId: string; col: number; row: number }
    | ({ kind: "moveCells"; sheetId: string; col: number } & BlockMove)
    | { kind: "insertRow"; sheetId: string; row: number; exact?: boolean }
    | { kind: "removeRow"; sheetId: string; row: number }
    | { kind: "sheetField"; sheetId: string; path: string; value: Json }
    | { kind: "addSheet"; sheet: FlowSheet }
    | { kind: "removeSheet"; sheetId: string }
    | { kind: "roundField"; path: string; value: Json };

function withSheet(doc: CollabDoc, sheetId: string, sheet: CollabSheet): CollabDoc {
    return { ...doc, sheets: { ...doc.sheets, [sheetId]: sheet } };
}

function withCells(sheet: CollabSheet, cells: Record<string, CollabCell>): CollabSheet {
    return { ...sheet, cells: { ...sheet.cells, ...cells } };
}

function blankCell(col: number, rank: string, actor: string, stamp: Stamp): CollabCell {
    return {
        col,
        rank,
        actor,
        text: null,
        textStamp: stamp,
        meta: {},
        metaStamp: stamp,
        deleted: null,
    };
}

/**
 * A rank between two live neighbours that no cell of this actor already
 * holds.
 *
 * A tombstone keeps its key, and the rank a column derives is a pure function
 * of its live neighbours, so a delete followed by an insert at the same place
 * can compute a rank that is already spent. Writing that key would overwrite
 * the tombstone, and the deleted cell would come back on the next merge.
 *
 * The two neighbours can also hold the same rank: two peers inserting at one
 * position derive it identically, and the merge keeps both cells with their
 * authors breaking the tie. No rank sorts between those two, so an insert
 * aimed at the pair takes the room above them instead of asking for a gap
 * that cannot exist. One row lower than asked for, on a pair that is already
 * one row apart, and the alternative is throwing mid-keystroke.
 */
export function freshRank(
    sheet: CollabSheet,
    pending: Record<string, CollabCell>,
    col: number,
    before: string | null,
    after: string | null,
    actor: string,
): string {
    // Only ranks this build can order: `nextAbove` hands one back as the
    // ceiling, and `rankBetween` asserts its invariants by throwing, which
    // would land mid-keystroke. A replica written before that check reached the
    // merge can still hold one.
    const taken: string[] = [];
    for (const cell of Object.values(sheet.cells)) {
        if (cell.col === col && isRank(cell.rank)) taken.push(cell.rank);
    }
    for (const cell of Object.values(pending)) {
        if (cell.col === col && isRank(cell.rank)) taken.push(cell.rank);
    }

    /** The lowest rank the column holds above `floor`, or null for open sky. */
    function nextAbove(floor: string): string | null {
        let best: string | null = null;
        for (const r of taken) if (r > floor && (best === null || r < best)) best = r;
        return best;
    }

    // A neighbour a replica written before that check still holds cannot be
    // subdivided either, so an insert aimed at it takes the open position
    // rather than throwing under the debater's keystroke.
    const floor = isRank(before) ? before : null;
    const roof = isRank(after) ? after : null;
    const ceiling = floor !== null && roof !== null && floor >= roof ? nextAbove(floor) : roof;
    let rank = ownRank(rankBetween(floor, ceiling), ceiling, actor);
    while (sheet.cells[cellKey(col, rank, actor)] || pending[cellKey(col, rank, actor)]) {
        // Step above the spent rank, staying below whatever occupies the next
        // position, so the new cell keeps the row the caller asked for.
        rank = rankBetween(rank, nextAbove(rank));
    }
    return rank;
}

/**
 * The cell a write lands on, plus the blanks a column needs to reach it. The
 * grid writes below the last stored row freely, so a column grows to meet it.
 */
function growTo(
    sheet: CollabSheet,
    col: number,
    row: number,
    ctx: OpContext,
): { cells: Record<string, CollabCell>; target: CollabCell } {
    const live = liveCells(sheet, col);
    const existing = live[row];
    if (existing) return { cells: {}, target: existing };
    const cells: Record<string, CollabCell> = {};
    let last = live[live.length - 1] ?? null;
    for (let i = live.length; i <= row; i++) {
        const rank = freshRank(sheet, cells, col, last?.rank ?? null, null, ctx.actor);
        last = blankCell(col, rank, ctx.actor, ctx.clock.tick());
        cells[cellKey(col, rank, ctx.actor)] = last;
    }
    return { cells, target: last as CollabCell };
}

/**
 * `exact` is for ops that were worked out by counting rows, all of them before the
 * first was made: landing one row lower would have the next write over a cell. Where
 * no name sorts between two neighbors with one rank, it makes the lower one anew, to
 * have a gap there. What a peer writes in the old one at that very moment is lost, so
 * nothing else asks for it.
 */
function insertInColumn(
    sheet: CollabSheet,
    col: number,
    row: number,
    ctx: OpContext,
    exact = false,
): Record<string, CollabCell> {
    const live = liveCells(sheet, col);
    // A column ends at its last cell however far down the sheet runs, and a row
    // opened below that end belongs after it. With no neighbor named, the rank
    // would come out of the middle of the column and push the rest of it down.
    const above = live[Math.min(row, live.length) - 1];
    const taken = (c: { rank: string; actor: string }) =>
        cellKey(col, c.rank, c.actor) in sheet.cells;
    const between = nameBetween(above, live[row], ctx.actor, taken);
    if (!between && exact && isRank(above?.rank) && live[row]?.rank === above.rank) {
        return insertInTie(sheet, live, row, ctx);
    }
    const { rank, actor } = between ?? {
        rank: freshRank(sheet, {}, col, above?.rank ?? null, live[row]?.rank ?? null, ctx.actor),
        actor: ctx.actor,
    };
    return { [cellKey(col, rank, actor)]: blankCell(col, rank, actor, ctx.clock.tick()) };
}

/** A cell between two that have the same rank, and the ones under it made anew. */
function insertInTie(
    sheet: CollabSheet,
    live: readonly CollabCell[],
    row: number,
    ctx: OpContext,
): Record<string, CollabCell> {
    const { col, rank: tied } = live[row - 1];
    const cells: Record<string, CollabCell> = {};
    const past = live.findIndex((cell, i) => i > row && cell.rank !== tied);
    const end = past === -1 ? live.length : past;
    let last = tied;
    const add = (cell: CollabCell) => {
        last = freshRank(sheet, cells, col, last, live[end]?.rank ?? null, ctx.actor);
        cells[cellKey(col, last, ctx.actor)] = { ...cell, rank: last, actor: ctx.actor };
    };
    add(blankCell(col, tied, ctx.actor, ctx.clock.tick()));
    for (const cell of live.slice(row, end)) {
        const stamp = ctx.clock.tick();
        cells[cellKey(col, cell.rank, cell.actor)] = { ...cell, deleted: stamp };
        add({ ...cell, textStamp: stamp, metaStamp: stamp });
    }
    return cells;
}

function removeInColumn(
    sheet: CollabSheet,
    col: number,
    row: number,
    stamp: Stamp,
): Record<string, CollabCell> {
    const cell = liveCells(sheet, col)[row];
    if (!cell) return {};
    return { [cellKey(col, cell.rank, cell.actor)]: { ...cell, deleted: stamp } };
}

export function applyOp(doc: CollabDoc, op: CollabOp, ctx: OpContext): CollabDoc {
    if (op.kind === "roundField") {
        return {
            ...doc,
            round: { ...doc.round, [op.path]: { value: op.value, stamp: ctx.clock.tick() } },
        };
    }
    if (op.kind === "addSheet") {
        return withSheet(doc, op.sheet.id, seedSheet(op.sheet, ctx.clock.tick()));
    }

    const sheet = doc.sheets[op.sheetId];
    if (!sheet) return doc;

    switch (op.kind) {
        case "removeSheet":
            return withSheet(doc, op.sheetId, { ...sheet, deleted: ctx.clock.tick() });

        case "sheetField":
            return withSheet(doc, op.sheetId, {
                ...sheet,
                fields: {
                    ...sheet.fields,
                    [op.path]: { value: op.value, stamp: ctx.clock.tick() },
                },
            });

        case "cellText": {
            const { cells, target } = growTo(sheet, op.col, op.row, ctx);
            const key = cellKey(op.col, target.rank, target.actor);
            return withSheet(
                doc,
                op.sheetId,
                withCells(sheet, {
                    ...cells,
                    [key]: { ...target, text: op.text, textStamp: ctx.clock.tick() },
                }),
            );
        }

        case "cellMeta": {
            const { cells, target } = growTo(sheet, op.col, op.row, ctx);
            const key = cellKey(op.col, target.rank, target.actor);
            return withSheet(
                doc,
                op.sheetId,
                withCells(sheet, {
                    ...cells,
                    [key]: {
                        ...target,
                        meta: { ...(op.meta as Record<string, Json>) },
                        metaStamp: ctx.clock.tick(),
                    },
                }),
            );
        }

        case "insertCell":
            return withSheet(
                doc,
                op.sheetId,
                withCells(sheet, insertInColumn(sheet, op.col, op.row, ctx, op.exact)),
            );

        case "removeCell":
            return withSheet(
                doc,
                op.sheetId,
                withCells(sheet, removeInColumn(sheet, op.col, op.row, ctx.clock.tick())),
            );

        case "moveCells": {
            const open = (now: CollabSheet, row: number) => insertInColumn(now, op.col, row, ctx);
            return withSheet(doc, op.sheetId, moveCells(sheet, op, ctx.clock, open));
        }

        case "insertRow": {
            const cells: Record<string, CollabCell> = {};
            const width = sheetWidth(sheet);
            for (let col = 0; col < width; col++) {
                Object.assign(cells, insertInColumn(sheet, col, op.row, ctx, op.exact));
            }
            return withSheet(doc, op.sheetId, withCells(sheet, cells));
        }

        case "removeRow": {
            const cells: Record<string, CollabCell> = {};
            const stamp = ctx.clock.tick();
            const width = sheetWidth(sheet);
            for (let col = 0; col < width; col++) {
                Object.assign(cells, removeInColumn(sheet, col, op.row, stamp));
            }
            return withSheet(doc, op.sheetId, withCells(sheet, cells));
        }
    }
}
