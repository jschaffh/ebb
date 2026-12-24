/**
 * Bringing a sheet's replica back to what the sheet holds, cell by cell.
 *
 * Seeding the sheet afresh does the same for one machine and not for two. It
 * names every cell from the row it is on, and a partner still has the names the
 * cells were made with, so the next time the round is shared both sets are
 * merged and every line is there twice. A cell that keeps its name merges with
 * itself.
 */

import { liveCells, sheetWidth } from "@/lib/collab/doc";
import { applyOp, type OpContext } from "@/lib/collab/ops";
import { cellKey, type CollabCell, type CollabDoc, type Json } from "@/lib/collab/types";
import { widestRow } from "@/lib/grid/codec";
import type { FlowSheet } from "@/lib/model/flow";

type Bag = Record<string, Json>;

/** The marks two bags disagree on. */
function differing(a: Bag, b: Bag): string[] {
    const marks = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...marks].filter((mark) => JSON.stringify(a[mark]) !== JSON.stringify(b[mark]));
}

/** Null when the replica has no such sheet, which leaves seeding it. */
export function healSheet(doc: CollabDoc, sheet: FlowSheet, ctx: OpContext): CollabDoc | null {
    const held = doc.sheets[sheet.id];
    if (!held || held.deleted !== null) return null;
    let healed = doc;
    const at = { sheetId: sheet.id };
    const put = (cell: CollabCell) => {
        const now = healed.sheets[sheet.id];
        const cells = { ...now.cells, [cellKey(cell.col, cell.rank, cell.actor)]: cell };
        healed = { ...healed, sheets: { ...healed.sheets, [sheet.id]: { ...now, cells } } };
    };

    const width = Math.max(widestRow(sheet.data), sheetWidth(held));
    for (let col = 0; col < width; col++) {
        const live = liveCells(held, col);
        for (let row = 0; row < Math.max(live.length, sheet.data.length); row++) {
            const text = sheet.data[row]?.[col] ?? null;
            if ((live[row]?.text ?? "") !== (text ?? "")) {
                healed = applyOp(healed, { kind: "cellText", ...at, col, row, text }, ctx);
            }
            // Marks below the last line are not part of what is compared.
            if (row >= sheet.data.length) continue;
            const meta = sheet.meta[`${row},${col}`] ?? {};
            const wrong = differing(live[row]?.meta ?? {}, meta as Bag);
            if (wrong.length === 0) continue;
            // A link to a document is this machine's own, and is put on a cell
            // without telling anyone. Stamping it would tell them, and would
            // win over a restyle a partner made in the meantime.
            if (live[row] && wrong.every((mark) => mark === "source")) {
                put({ ...liveCells(healed.sheets[sheet.id], col)[row], meta: meta as Bag });
            } else {
                healed = applyOp(healed, { kind: "cellMeta", ...at, col, row, meta }, ctx);
            }
        }
    }
    return healed;
}
