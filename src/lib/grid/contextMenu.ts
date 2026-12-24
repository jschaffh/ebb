/**
 * The flow grid's right-click menu.
 *
 * Row insert and remove are Handsontable's own items. "Jump to source" is
 * ebb's, and it exists only on a cell a document sent in: a cell typed here
 * has nowhere to jump, so the item stays out of the menu rather than sitting
 * in it inert. Right-click moves the selection to the cell under the cursor
 * before the menu opens, so both the visibility test and the jump read that
 * cell off the grid the menu belongs to - not the focused pane, which in
 * split view can be the other one.
 */

import type Handsontable from "handsontable";

import { jumpToSource, jumpToSynced } from "@/lib/bridge/commands";
import { cardmirrorLive } from "@/lib/bridge/enabled";
import { executeCommand, runExtend } from "@/lib/commands/commands";
import { isOnHeader, joinable } from "@/lib/commands/numberCommands";
import { hasNumber } from "@/lib/commands/speechCommands";
import { isInDocument, type CellSource } from "@/lib/model/flow";
import { syncedSource } from "@/lib/speech/speechSession";

/** The slice of Handsontable a menu item reads. Bound as `this` on both hooks. */
export interface MenuGrid {
    getSelectedLast(): [number, number, number, number] | undefined;
    getCellMeta(row: number, col: number): { source?: unknown; id?: unknown };
}

/** The saved id of the cell the menu was opened over, which its line in a synced doc has too. */
function menuId(grid: MenuGrid): string | undefined {
    const selection = grid.getSelectedLast();
    if (!selection) return undefined;
    return grid.getCellMeta(selection[0], selection[1]).id as string | undefined;
}

/** The provenance on the cell the menu was opened over, or null when typed here. */
function menuSource(grid: MenuGrid): CellSource | null {
    const selection = grid.getSelectedLast();
    if (!selection) return null;
    // Handsontable types cell meta as an open bag, so the read is asserted the
    // same way the rest of the grid layer asserts className.
    return (grid.getCellMeta(selection[0], selection[1]).source as CellSource | undefined) ?? null;
}

/**
 * A boolean `hidden` is ignored by Handsontable's item filter; only a function
 * is consulted, and a hidden item's separator is swept up with it.
 */
export const JUMP_TO_SOURCE_ITEM = {
    key: "jump_to_source",
    name: "Jump to source",
    hidden(this: MenuGrid): boolean {
        if (!cardmirrorLive()) return true;
        return !isInDocument(menuSource(this)) && !syncedSource(menuId(this));
    },
    callback(this: MenuGrid): void {
        const source = menuSource(this);
        void jumpToSynced(menuId(this)).then((found) => (found ? null : jumpToSource(source)));
    },
};

/** Offered on a cell of a numbered answer, which has a number line in the speech doc. */
export const NUMBER_MARK_ITEM = {
    key: "number_mark",
    name: "Change the text after this number",
    hidden: (): boolean => !cardmirrorLive() || !hasNumber(),
    callback: (): void => executeCommand("number.mark"),
};

/** Offered where a cell can share the number above it: on an answer, and on what it answers. */
export const SAME_NUMBER_ITEM = {
    key: "same_number",
    name(): string {
        const cell = joinable();
        if (cell?.is === "argument") {
            return cell.joined ? "Count as its own argument" : "Part of the argument above";
        }
        return cell?.joined ? "Give it a number of its own" : "Same number as above";
    },
    hidden: (): boolean => joinable() === null,
    callback: (): void => executeCommand("number.same"),
};

export const HEADER_ITEM = {
    key: "block_header",
    name: (): string => (isOnHeader() ? "Not a block header" : "Make this a block header"),
    callback: (): void => executeCommand("format.toggleHeader"),
};

export const EXTEND_ITEM = {
    key: "extend_to_next_speech",
    name: "Extend to next speech",
    callback(this: Handsontable): void {
        runExtend(this);
    },
};

export const FLOW_CONTEXT_MENU = [
    "row_above",
    "row_below",
    "remove_row",
    EXTEND_ITEM,
    HEADER_ITEM,
    "---------",
    SAME_NUMBER_ITEM,
    NUMBER_MARK_ITEM,
    JUMP_TO_SOURCE_ITEM,
];
