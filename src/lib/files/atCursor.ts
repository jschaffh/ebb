/**
 * The flow as the file panel sees it: the page and the argument the cursor is
 * on, and putting lines of a file down there.
 *
 * What is put down goes the way a dragged piece does, so it makes room, keeps
 * its place in an undo and reaches a partner by the same code.
 */

import { toast } from "sonner";

import type { PlannedCell } from "@/lib/bridge/flowPlan";
import { contactName } from "@/lib/collab/contacts";
import { refusedToViewer } from "@/lib/commands/viewer";
import { markerReader, withoutArgMarker } from "@/lib/grid/argNumber";
import {
    gridCol,
    toGridCol,
    toMemoryCol,
    toModelCol,
    type GridCol,
    type ModelCol,
} from "@/lib/grid/colSpace";
import { sheetInMemory } from "@/lib/grid/dropPiece";
import { columnsForFlowSheet } from "@/lib/grid/flowColumns";
import {
    getActiveHot,
    getActiveSheetId,
    getActiveSpacers,
    keyboardIsElsewhere,
} from "@/lib/grid/hotInstance";
import { isBlank } from "@/lib/grid/makeRoom";
import { aimAt, asksOf, letGo, pickUpLines, putDown } from "@/lib/grid/pieceInHand";
import { blockSpan } from "@/lib/grid/pieces";
import { getPresences } from "@/lib/grid/presenceBridge";
import { lockLabel } from "@/lib/grid/presenceDecor";
import { focusedSheetId, useFlowStore } from "@/lib/store/useFlowStore";

import { argumentRowAt, argumentRows, nextUnanswered } from "./nextArgument";

/** The name of the page being flowed. */
export function pageTitle(): string {
    const state = useFlowStore.getState();
    return state.round?.sheets.find(({ id }) => id === focusedSheetId(state))?.title ?? "";
}

/** The cell the cursor is on, or null with no page open. */
function cursorCell(): { sheetId: string; row: number; col: ModelCol } | null {
    const at = getActiveHot()?.getSelectedRangeLast()?.highlight;
    const sheetId = getActiveSheetId();
    if (!at || !sheetId || at.row === null || at.row < 0 || at.col === null) return null;
    const col = toModelCol(gridCol(at.col), getActiveSpacers());
    return col === null ? null : { sheetId, row: at.row, col };
}

/** The arguments answered in a column: where they are, and the row each starts on. */
function argumentsFor(
    sheetId: string,
    mine: GridCol,
): { col: GridCol; speech: string; starts: number[] } | null {
    const { round, argMarker } = useFlowStore.getState();
    const sheet = round?.sheets.find(({ id }) => id === sheetId);
    const grid = sheetInMemory(sheetId);
    const col = asksOf(sheetId, mine);
    if (!round || !sheet || !grid || col === null) return null;
    const speech = columnsForFlowSheet(round, sheet)[col].short;
    return { col, speech, starts: argumentRows(grid, col, markerReader(argMarker, speech)) };
}

/** What the argument beside the cursor says, or nothing where there is none. */
export function argumentAtCursor(): string {
    const at = cursorCell();
    const asked = at && argumentsFor(at.sheetId, toMemoryCol(at.col));
    const row = asked ? argumentRowAt(asked.starts, at.row) : null;
    if (!asked || row === null) return "";
    const text = sheetInMemory(at.sheetId)?.getDataAtCell(row, asked.col) as string | null;
    return withoutArgMarker(text ?? "", useFlowStore.getState().argMarker, asked.speech);
}

/** Who has an editor open on the cell, or null. */
function heldByPartner({ sheetId, row, col }: NonNullable<ReturnType<typeof cursorCell>>) {
    const { contacts } = useFlowStore.getState();
    return lockLabel(getPresences(), sheetId, col, row, Date.now(), (id) =>
        contactName(contacts, id),
    );
}

/**
 * Puts lines on the flow at the cursor: in its cell when that is blank, and else
 * right under what is there. The cursor goes on to their next argument with no
 * answer, or stays on the last line when there is none. Answers whether anything
 * was put down.
 */
export function putAtCursor(lines: readonly PlannedCell[]): boolean {
    if (refusedToViewer()) return false;
    const hot = getActiveHot();
    const at = cursorCell();
    if (!hot || !at) {
        toast("Pick a cell on the flow first");
        return false;
    }
    if (lines.length === 0) {
        toast("There are no words on that line");
        return false;
    }
    const holder = heldByPartner(at);
    if (holder !== null) {
        toast(`${holder} is editing this cell`);
        return false;
    }
    hot.getActiveEditor()?.finishEditing();
    const grid = sheetInMemory(at.sheetId);
    const mine = toMemoryCol(at.col);
    // A block goes to the nearer end of one it is let go over, and from the
    // keyboard the way on is always down.
    const row =
        grid && !isBlank(grid, at.row, mine) && lines.some(({ meta }) => meta.kind === "block")
            ? blockSpan(grid, at.row, mine)[1]
            : at.row;
    pickUpLines(lines);
    aimAt(at.sheetId, row, at.col, true);
    // The cursor goes straight to where it belongs next, since showing it on the
    // lines first would draw the grid once more.
    const landed = putDown(hot, true);
    letGo();
    if (!landed) return false;

    const [first, last] = [landed.rows[0].from, landed.rows[landed.rows.length - 1].from];
    const asked = argumentsFor(at.sheetId, mine);
    const now = sheetInMemory(at.sheetId);
    const next = asked && now ? nextUnanswered(now, asked.starts, asked.col, mine, first) : null;
    const [to, col] = [next ?? last, toGridCol(at.col, getActiveSpacers())];
    hot.selectCell(to, col, to, col, true, !keyboardIsElsewhere());
    return true;
}
