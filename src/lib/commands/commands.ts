/**
 * Command handlers for the Handsontable-based editor.
 *
 * `executeCommand` reads and writes `useFlowStore.getState()` and reaches the
 * live grid through the hotInstance registry. All handlers silently no-op
 * when the round, sheet, or grid is missing so the keyboard layer can fire
 * commands unconditionally.
 */

import type Handsontable from "handsontable";
import type { CellRange } from "handsontable";
import { toast } from "sonner";

import { runJumpToSource, runSendToDoc } from "@/lib/bridge/commands";
import { cardmirrorLive } from "@/lib/bridge/enabled";
import { recordOp } from "@/lib/collab/replica";
import { getEvent } from "@/lib/format/events";
import {
    argMarkerLength,
    formatArgMarker,
    nextArgNumber,
    withoutArgMarker,
} from "@/lib/grid/argNumber";
import { readMarks, writeMarks } from "@/lib/grid/cellMarks";
import { insertCell as insertCellChanges } from "@/lib/grid/cellShift";
import { gridCol, modelCol, toGridCol, toModelCol, type GridCol } from "@/lib/grid/colSpace";
import { followEdit } from "@/lib/grid/editFormat";
import { extendRun, extensionRequiredRows, nextSameSideColumn } from "@/lib/grid/extendCells";
import { columnsForFlowSheet } from "@/lib/grid/flowColumns";
import {
    commitOpenEdit,
    getActiveHot,
    getActiveSheetId,
    getActiveSpacers,
    getHotContext,
    notifyGridMutated,
    textareaOf,
} from "@/lib/grid/hotInstance";
import { attachMetaUndo, snapshotClasses, type MarkEntry } from "@/lib/grid/metaUndo";
import { beginMove } from "@/lib/grid/moveSession";
import { numberRule } from "@/lib/grid/numberRules";
import { pickUp } from "@/lib/grid/pieceInHand";
import { STRUCTURED_WRITE } from "@/lib/grid/staleSource";
import { isPlain, joinWhenTyped, noteOpened, waitingMarks } from "@/lib/grid/typedUnder";
import { moveSheetRange, sheetRangeIds, sortedSheets, type CellMeta } from "@/lib/model/flow";
import { runSpeechSync } from "@/lib/speech/speechSession";
import { askToShare } from "@/lib/store/useCollabConsent";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { chooseContact } from "@/lib/store/useContactPicker";
import { useFilesPanel } from "@/lib/store/useFilesPanel";
import {
    focusedSheetId,
    useFlowStore,
    ZOOM_STEP,
    type WorkspaceView,
} from "@/lib/store/useFlowStore";
import { askForCode } from "@/lib/store/useJoinDialog";
import { openShareSheet, showShareCode, showShareFailure } from "@/lib/store/useShareSheet";

import { runEnd, runInvite, runJoin, runShare, type CollabCommandDeps } from "./collabCommands";
import {
    closeOpenFlow,
    exportOpenFlow,
    openFlowFromPicker,
    revealOpenFlow,
    saveOpenFlow,
    saveOpenFlowAs,
} from "./fileCommands";
import { navigateToFlow } from "./flowNav";
import { clearLabels, runAnswer, toggleFormat, toggleLabel } from "./markCommands";
import {
    runNoNumber,
    runSameAnswer,
    runSetNumber,
    runShiftNumbers,
    runStretchNumber,
    runToggleHeader,
    sameAnswerMarks,
} from "./numberCommands";
import { EDITS_ROUND, type CommandId } from "./registry";
import { runNumberMark, runToggleSpeechPage } from "./speechCommands";
import { refusedToViewer } from "./viewer";
import { closeCurrentWindow, openNewWindow } from "./windowCommands";

/**
 * Switches the workspace between the flow grid and the decision view. The
 * grid unmounts on the way out, so a cell still being typed is committed
 * first rather than going down with its editor.
 */
export function showWorkspaceView(view: WorkspaceView): void {
    const state = useFlowStore.getState();
    if (!state.round || state.workspaceView === view) return;
    commitOpenEdit();
    state.setWorkspaceView(view);
}

/** Jumps to the Nth (1-indexed, order-sorted) flow sheet, no-op if out of range. */
function jumpToSheet(n: number): void {
    const { round, setActiveSheet } = useFlowStore.getState();
    if (!round) return;
    const sheets = sortedSheets(round).filter((s) => s.kind !== "cx");
    const target = sheets[n - 1];
    if (target) setActiveSheet(target.id);
}

/** Insert or remove a row at the current selection. */
function alterRow(action: "insert_row_above" | "insert_row_below" | "remove_row"): void {
    const hot = getActiveHot();
    const sel = hot?.getSelectedLast();
    if (!hot || !sel) return;
    hot.alter(action, sel[0]);
    notifyGridMutated();
}

/**
 * Insert a blank cell at or just below the selection, shifting that column's
 * cells (text and decoration meta) below it down by one. Unlike a row insert,
 * adjacent speech columns keep their rows; the last row's value falls off the
 * bottom. The new cell wears `marks`, or none.
 */
function runInsertCell(where: "at" | "below", marks: CellMeta = {}): void {
    const hot = getActiveHot();
    const sel = hot?.getSelectedLast();
    if (!hot || !sel) return;
    const editor = hot.getActiveEditor?.();
    if (editor?.isOpened()) editor.finishEditing();
    const col = gridCol(sel[1]);
    const row = where === "below" ? sel[0] + 1 : sel[0];
    if (row >= hot.countRows()) {
        hot.alter("insert_row_below", hot.countRows() - 1, 1, "auto");
    }

    const before = snapshotClasses(hot, [col]);
    if (where === "at") {
        const over = hot.getDataAtCell(row, col);
        noteOpened(hot, { sheetId: getActiveSheetId(), row, col, over });
    }
    const changes = insertCellChanges(hot, row, col);
    writeMarks(hot, row, col, marks);
    hot.setDataAtCell(changes, STRUCTURED_WRITE);
    attachMetaUndo({ cols: [col], before, after: snapshotClasses(hot, [col]) });
    hot.render();
    if (where === "below") hot.selectCell(row, col);
    notifyGridMutated();

    // A structured write is refused by the afterChange seam precisely so this
    // op can describe the shift, rather than the whole column arriving as a
    // few hundred unrelated text writes.
    const sheetId = getActiveSheetId();
    // The op names a cell, so the grid column converts; a spacer takes no
    // cursor, so a null here opens nothing.
    const at = toModelCol(col, getActiveSpacers());
    if (!sheetId || at === null) return;
    recordOp({ kind: "insertCell", sheetId, col: at, row });
    if (Object.keys(marks).length > 0) {
        recordOp({ kind: "cellMeta", sheetId, col: at, row, meta: marks });
    }
}

/**
 * Goes down to a cell that belongs to the same answer, whatever it is beside. This is
 * what the argument number key does while numbers are drawn, when there is no number to
 * type. A blank cell there is used as it is, so that every answer further down stays
 * beside its argument, and one is added where the next has words.
 */
function runAddToAnswer(): void {
    const hot = getActiveHot();
    const sel = hot?.getSelectedLast();
    if (!hot || !sel || sel[0] < 0 || sel[1] < 0) return;
    const editor = hot.getActiveEditor?.();
    if (editor?.isOpened()) editor.finishEditing();
    const row = sel[0];
    const col = gridCol(sel[1]);
    const marks = waitingMarks(hot, row, col) ?? sameAnswerMarks(hot, row, col);
    const below = row + 1;
    const isFree =
        below < hot.countRows() &&
        !hot.getDataAtCell(below, col) &&
        isPlain(readMarks(hot, below, col));
    if (!isFree) {
        runInsertCell("below", marks);
        return;
    }
    hot.selectCell(below, col);
    joinWhenTyped(hot, { row: below, col, marks });
}

/**
 * Writes the next argument number at the head of the cursor's cell, counting
 * on from the nearest marker above it in the same column. A cell that already
 * opens with a marker has it replaced, so a second press renumbers. The cell
 * is left open in its editor, so the debater types the argument straight
 * after it; an editor already open keeps what was typed and where the caret
 * was.
 *
 * `from` picks whose marker is written: the cursor's own speech, or the
 * speech in the column before it, which is the one being answered. Either way
 * the count runs down the cursor's column, where the markers are written.
 */
function runNumberArg(from: "own" | "previous" = "own"): void {
    const hot = getActiveHot();
    const sel = hot?.getSelectedLast();
    const editor = hot?.getActiveEditor();
    if (!hot || !sel || !editor) return;
    const [row, col] = sel;
    if (hot.getCellMeta(row, col).readOnly) return;
    const { round, argMarker } = useFlowStore.getState();
    const sheet = round?.sheets.find((s) => s.id === getActiveSheetId());
    const at = toModelCol(gridCol(col), getActiveSpacers());
    if (!round || !sheet || at === null) return;
    if (from === "previous" && at === 0) {
        toast.error("No earlier speech on this sheet");
        return;
    }
    const speech = columnsForFlowSheet(round, sheet)[from === "previous" ? at - 1 : at]?.short;
    if (!speech) return;

    const n = nextArgNumber(hot.getDataAtCol(col), row, argMarker, speech);
    const marker = formatArgMarker(argMarker, speech, n);
    const open = editor.isOpened();
    const current = String((open ? editor.getValue() : hot.getDataAtCell(row, col)) ?? "");
    const caret = open ? (textareaOf(editor)?.selectionStart ?? current.length) : current.length;
    const head = argMarkerLength(current, argMarker, speech);

    if (!open) editor.beginEditing();
    const numbered = marker + current.slice(head);
    editor.setValue(numbered);
    // Written into the box, which no keystroke announces.
    followEdit(hot, numbered);
    const pos = marker.length + Math.max(caret - head, 0);
    textareaOf(editor)?.setSelectionRange(pos, pos);
}

function restoreExtensionMeta(grid: Handsontable, targetCol: GridCol, entries: MarkEntry[]): void {
    for (let row = 0; row < grid.countRows(); row++) writeMarks(grid, row, targetCol, {});
    for (const [row, , marks] of entries) writeMarks(grid, row, targetCol, marks);
}

export function runExtend(grid = getActiveHot()): void {
    if (!grid) return;
    const context = getHotContext(grid);
    if (!context) return;
    const ranges = grid.getSelectedRange();
    if (!ranges || ranges.length === 0) return;
    if (ranges.length !== 1) {
        toast.error("Select cells in one speech to extend");
        return;
    }

    const top = ranges[0].getTopLeftCorner();
    const bottom = ranges[0].getBottomRightCorner();
    if (
        top.row == null ||
        top.row < 0 ||
        top.col == null ||
        bottom.row == null ||
        bottom.row < 0 ||
        bottom.col == null ||
        top.col !== bottom.col
    ) {
        toast.error("Select cells in one speech to extend");
        return;
    }

    const editor = grid.getActiveEditor?.();
    if (editor?.isOpened()) editor.finishEditing();

    let hasText = false;
    for (let row = top.row; row <= bottom.row; row++) {
        const text = grid.getDataAtCell(row, top.col);
        if (text !== null && text !== undefined && text !== "") {
            hasText = true;
            break;
        }
    }
    if (!hasText) {
        toast.error("Select an argument to extend");
        return;
    }

    const { round } = useFlowStore.getState();
    const { sheetId, spacers } = context;
    const sheet = round?.sheets.find((candidate) => candidate.id === sheetId);
    if (!round || !sheetId || !sheet) return;

    const sourceCol = toModelCol(gridCol(top.col), spacers);
    const columns = columnsForFlowSheet(round, sheet);
    if (sheet.kind === "cx" || sourceCol === null || sourceCol < 0 || sourceCol >= columns.length) {
        toast.error("This column is not a speech");
        return;
    }

    const target = nextSameSideColumn(columns, sourceCol);
    if (target === null) {
        toast.error("No later speech for this side");
        return;
    }

    const targetCol = toGridCol(modelCol(target), spacers);
    const height = bottom.row - top.row + 1;
    // An extension label says the argument's number, so the copy leaves out a
    // marker that says it too. The original keeps its own.
    const settings = useFlowStore.getState();
    const labelled =
        numberRule(getEvent(round.event).id, sheet, columns[target].id, settings) === "extensions";
    const speech = columns[sourceCol].short;
    const headText = labelled
        ? (text: string) => withoutArgMarker(text, settings.argMarker, speech)
        : undefined;
    const readSource = () =>
        Array.from({ length: height }, (_, i): MarkEntry => {
            const row = top.row! + i;
            return [row, top.col!, readMarks(grid, row, gridCol(top.col!))];
        });
    const argument = readSource();
    let named: MarkEntry[] = [];
    let redoMeta: { offset: number; meta: CellMeta }[] = [];
    let before: MarkEntry[] | null = null;
    try {
        const required = extensionRequiredRows(grid, targetCol, top.row, height);
        if (required > grid.countRows()) {
            grid.alter(
                "insert_row_below",
                grid.countRows() - 1,
                required - grid.countRows(),
                "auto",
            );
        }
        before = snapshotClasses(grid, [targetCol]);
        const changes = extendRun(grid, {
            sourceCol: gridCol(top.col),
            targetCol,
            startRow: top.row,
            height,
            headText,
        });
        const after = readSource();
        named = after.filter(([, , marks], i) => marks.id !== argument[i][2].id);
        grid.setDataAtCell(changes, STRUCTURED_WRITE);
        attachMetaUndo({
            cols: [targetCol],
            before,
            after: snapshotClasses(grid, [targetCol]),
            ...(named.length > 0 && {
                beside: {
                    before: argument.filter(([row]) => named.some(([at]) => at === row)),
                    after: named,
                },
            }),
            effects: {
                col: targetCol,
                requiresContiguousSuffix: true,
                row: top.row,
                beforeUndo: (row) => {
                    for (let index = 0; index < height; index++) {
                        recordOp({ kind: "removeCell", sheetId, col: target, row });
                    }
                },
                beforeRedo: (row) => {
                    for (let index = 0; index < height; index++) {
                        recordOp({ kind: "insertCell", sheetId, col: target, row });
                    }
                },
                afterRedo: (row) => {
                    for (const copied of redoMeta) {
                        recordOp({
                            kind: "cellMeta",
                            sheetId,
                            col: target,
                            row: row + copied.offset,
                            meta: copied.meta,
                        });
                    }
                },
            },
        });
    } catch {
        if (before) {
            try {
                restoreExtensionMeta(grid, targetCol, before);
                for (const [row, col, marks] of argument)
                    writeMarks(grid, row, gridCol(col), marks);
            } catch {
                // A grid refusing metadata writes cannot be repaired through the same API.
            }
        }
        toast.error("Could not extend this argument");
        return;
    }

    grid.render();
    context.mutated?.();

    for (let index = 0; index < height; index++) {
        recordOp({ kind: "insertCell", sheetId, col: target, row: top.row });
    }
    const updated = useFlowStore
        .getState()
        .round?.sheets.find((candidate) => candidate.id === sheetId);
    if (updated) {
        // The name the argument was given, so a partner's copy can find it too.
        for (const [row, , meta] of named) {
            recordOp({ kind: "cellMeta", sheetId, col: sourceCol, row, meta });
        }
        for (let index = 0; index < height; index++) {
            const row = top.row + index;
            recordOp({
                kind: "cellText",
                sheetId,
                col: target,
                row,
                text: updated.data[row]?.[target] ?? null,
            });
        }
        redoMeta = [];
        for (let index = 0; index < height; index++) {
            const row = top.row + index;
            const meta = updated.meta[`${row},${target}`];
            if (meta && Object.keys(meta).length > 0) {
                redoMeta.push({ offset: index, meta });
                recordOp({ kind: "cellMeta", sheetId, col: target, row, meta });
            }
        }
    }

    grid.selectCells([[top.row, targetCol, bottom.row, targetCol]]);
}

/** Picks up the block or the card under the cursor. Answers whether it is in one. */
function pickUpBlock(hot: Handsontable, sheetId: string, range: CellRange): boolean {
    const { row, col } = range.highlight;
    if (row === null || col === null || row < 0 || col < 0) return false;
    const spacers = getActiveSpacers();
    const at = toModelCol(gridCol(col), spacers);
    if (at === null || !readMarks(hot, row, gridCol(col)).block) return false;
    const { row: startRow, col: startCol } = range.getTopLeftCorner();
    const { row: endRow, col: endCol } = range.getBottomRightCorner();
    const selected = {
        startRow: startRow!,
        endRow: endRow!,
        startCol: startCol! - spacers,
        endCol: endCol! - spacers,
    };
    if (pickUp(sheetId, row, at, [selected], "keys")) hot.render();
    return true;
}

/**
 * Opens the modal move session over the selection's bounding rectangle. From
 * here `HotGrid`'s beforeKeyDown owns Up, Down, Enter, and Esc until the
 * session closes.
 *
 * A cell in a block is picked up instead, as a drag would pick it up, so the
 * block lands as a block and the rest of the flow makes room for it.
 */
function startMove(): void {
    const hot = getActiveHot();
    const sel = hot?.getSelectedRangeLast();
    if (!hot || !sel) return;
    const tl = sel.getTopLeftCorner();
    const br = sel.getBottomRightCorner();
    if (tl.row == null || tl.col == null || br.row == null || br.col == null) return;
    const sheetId = getActiveSheetId();
    if (sheetId && pickUpBlock(hot, sheetId, sel)) return;
    beginMove(hot, { startRow: tl.row, endRow: br.row, startCol: tl.col, endCol: br.col });
    hot.render();
}

/**
 * How the collaboration commands reach the user: corner messages, and three
 * dialogs. The share sheet is one, because a code has to be on screen while a
 * partner types it; the code field is the second, because a paste is not a
 * notice; the consent question is the third, asked once at the moment a
 * debater says what they want. The contact picker is the fourth, because
 * choosing who to dial is a decision.
 */
function collabDeps(): CollabCommandDeps {
    return {
        chooseContact,
        notify: (message) => toast.success(message),
        fail: (message) => toast.error(message),
        consent: askToShare,
        openShare: openShareSheet,
        showCode: showShareCode,
        failShare: showShareFailure,
        askForCode,
        openFlow: (path) => navigateToFlow(path),
    };
}

export function executeCommand(id: CommandId): void {
    // Every command that only navigates, looks, or configures is free to run.
    if (EDITS_ROUND[id] && refusedToViewer()) return;
    const state = useFlowStore.getState();
    const { round } = state;

    switch (id) {
        // --- Grid ------------------------------------------------------------
        case "edit.undo":
            getActiveHot()?.getPlugin("undoRedo")?.undo();
            notifyGridMutated();
            return;
        case "edit.redo":
            getActiveHot()?.getPlugin("undoRedo")?.redo();
            notifyGridMutated();
            return;
        case "format.toggleBold":
            toggleFormat("b");
            return;
        case "format.toggleItalic":
            toggleFormat("i");
            return;
        case "format.toggleUnderline":
            toggleFormat("u");
            return;
        case "format.toggleHighlight":
            toggleLabel("highlight");
            return;
        case "format.toggleCard":
            toggleLabel("card");
            return;
        case "format.toggleGroup":
            toggleLabel("group");
            return;
        case "format.toggleKicked":
            toggleLabel("kicked");
            return;
        case "format.toggleStarred":
            toggleLabel("starred");
            return;
        case "format.toggleImpact":
            toggleLabel("impact");
            return;
        case "format.toggleDropped":
            toggleLabel("dropped");
            return;
        case "format.toggleAnalytic":
            toggleLabel("analytic");
            return;
        case "format.toggleHeader":
            runToggleHeader();
            return;
        case "format.clearLabels":
            clearLabels();
            return;
        case "row.insertAbove":
            alterRow("insert_row_above");
            return;
        case "row.insertBelow":
            alterRow("insert_row_below");
            return;
        case "row.delete":
            alterRow("remove_row");
            return;
        case "cell.insert":
            runInsertCell("at");
            return;
        case "cell.insertBelow":
            runInsertCell("below");
            return;
        case "cell.move":
            startMove();
            return;
        case "cell.extend":
            runExtend();
            return;
        case "cell.answer":
            runAnswer();
            return;
        case "cell.numberArg":
            if (state.argNumbering === "automatic") runAddToAnswer();
            else runNumberArg();
            return;
        case "cell.numberPrevArg":
            runNumberArg("previous");
            return;
        case "number.set1":
        case "number.set2":
        case "number.set3":
        case "number.set4":
        case "number.set5":
        case "number.set6":
        case "number.set7":
        case "number.set8":
        case "number.set9":
            runSetNumber(Number(id.slice("number.set".length)));
            return;
        case "number.raise":
            runShiftNumbers(1);
            return;
        case "number.lower":
            runShiftNumbers(-1);
            return;
        case "number.widen":
            runStretchNumber(1);
            return;
        case "number.narrow":
            runStretchNumber(-1);
            return;
        case "number.same":
            runSameAnswer();
            return;
        case "number.none":
            runNoNumber();
            return;

        // --- CardMirror -------------------------------------------------------
        case "panel.files":
            if (!round || !cardmirrorLive()) return;
            // The panel is beside the grid, and the decision view has none.
            showWorkspaceView("flow");
            useFilesPanel.getState().show();
            return;
        case "cell.jumpToSource":
            void runJumpToSource();
            return;
        case "cell.sendToDoc":
            void runSendToDoc();
            return;
        case "number.mark":
            void runNumberMark();
            return;
        case "speech.sync":
            runSpeechSync();
            return;
        case "speech.page":
            runToggleSpeechPage();
            return;

        // --- Sheets ----------------------------------------------------------
        case "sheet.next":
        case "sheet.prev": {
            if (!round) return;
            const sheets = sortedSheets(round).filter((s) => s.kind !== "cx");
            if (sheets.length === 0) return;
            const idx = sheets.findIndex((s) => s.id === focusedSheetId(state));
            const base = idx === -1 ? 0 : idx;
            const next =
                id === "sheet.next" ? Math.min(base + 1, sheets.length - 1) : Math.max(base - 1, 0);
            state.setActiveSheet(sheets[next].id);
            return;
        }
        case "sheet.moveUp":
        case "sheet.moveDown": {
            if (!round) return;
            const sheets = sortedSheets(round).filter((s) => s.kind !== "cx");
            const focused = focusedSheetId(state);
            const range = state.sheetRange;
            const selected = range ? sheetRangeIds(sheets, range.anchor, range.head) : [];
            // With no range the chord acts on the focused sheet alone, so a
            // single-sheet move needs no selection gesture first. A focused CX
            // sheet is not in this list, so it moves nothing.
            const block = selected.length > 0 ? selected : focused ? [focused] : [];
            const ordered = sheets.map((s) => s.id);
            const moved = moveSheetRange(ordered, block, id === "sheet.moveUp" ? -1 : 1);
            if (moved === ordered) return;
            // The range keeps its two edges: they are still the block's, so the
            // selection follows the block without being rewritten.
            state.reorderSheets([...moved]);
            return;
        }
        case "sheet.extendUp":
        case "sheet.extendDown": {
            if (!round) return;
            const sheets = sortedSheets(round).filter((s) => s.kind !== "cx");
            const range = state.sheetRange;
            // No range yet: both edges start at the sheet on screen.
            const anchor = range?.anchor ?? focusedSheetId(state);
            const anchorIdx = sheets.findIndex((s) => s.id === anchor);
            if (anchor == null || anchorIdx === -1) return;
            const headIdx = range ? sheets.findIndex((s) => s.id === range.head) : anchorIdx;
            if (headIdx === -1) return;
            // Stepping the head toward the anchor shrinks the range; away from
            // it grows the range; past either end does nothing.
            const next = headIdx + (id === "sheet.extendUp" ? -1 : 1);
            if (next < 0 || next >= sheets.length) return;
            // A collapsed sidebar draws no rows, so the range being built would
            // be invisible; open it, the courtesy sheet.rename already pays.
            if (state.sidebarCollapsed) state.setSidebarCollapsed(false);
            state.setSheetRange({ anchor, head: sheets[next].id });
            return;
        }
        case "sheet.newAff": {
            if (!round) return;
            state.addSheet({ group: "aff" });
            return;
        }
        case "sheet.newNeg": {
            if (!round) return;
            state.addSheet({ group: "neg" });
            return;
        }
        case "sheet.rename": {
            const target = focusedSheetId(state);
            if (!target) return;
            // Rename edits the sheet's sidebar row; a collapsed sidebar renders no
            // row to focus, so open it first (else the command silently no-ops).
            if (state.sidebarCollapsed) state.setSidebarCollapsed(false);
            state.setRenamingSheet(target);
            return;
        }
        case "sheet.quickSwitch":
            state.setQuickSwitcherOpen(true);
            return;
        case "round.swapOrder":
            useFlowStore.getState().swapSpeakingOrder();
            return;
        case "palette.open":
            // Same palette, seeded with ">" so it opens in command mode.
            state.setQuickSwitcherOpen(true, ">");
            return;
        case "sheet.jump1":
        case "sheet.jump2":
        case "sheet.jump3":
        case "sheet.jump4":
        case "sheet.jump5":
        case "sheet.jump6":
        case "sheet.jump7":
        case "sheet.jump8":
        case "sheet.jump9": {
            jumpToSheet(Number(id.slice("sheet.jump".length)));
            return;
        }

        // --- Window -------------------------------------------------------------
        case "window.new":
            void openNewWindow();
            return;
        case "window.close":
            void closeCurrentWindow();
            return;

        // --- Flow files ---------------------------------------------------------
        // These are the only asynchronous commands. Each reports its own
        // failures with a toast, so nothing here needs to await them.
        case "flow.new":
            state.setNewFlowOpen(true);
            return;
        case "flow.open":
            void openFlowFromPicker();
            return;
        case "flow.save":
            void saveOpenFlow();
            return;
        case "flow.saveAs":
            void saveOpenFlowAs();
            return;
        case "flow.reveal":
            void revealOpenFlow();
            return;
        case "flow.export":
            void exportOpenFlow();
            return;
        case "flow.close":
            void closeOpenFlow();
            return;

        // --- UI ---------------------------------------------------------------
        case "settings.open":
            state.setSettingsOpen(true);
            return;
        case "info.open":
            state.setInfoOpen(true);
            return;
        case "rfd.toggle":
            state.setRfdOpen(!state.rfdOpen);
            return;
        case "view.decision":
            showWorkspaceView(state.workspaceView === "decision" ? "flow" : "decision");
            return;
        case "help.open":
            state.setCheatsheetOpen(!state.cheatsheetOpen);
            return;
        case "sidebar.toggle":
            state.setSidebarCollapsed(!state.sidebarCollapsed);
            return;
        case "view.zoomIn":
            state.zoomGrid(ZOOM_STEP);
            return;
        case "view.zoomOut":
            state.zoomGrid(-ZOOM_STEP);
            return;
        case "split.toggle":
            state.toggleSplit();
            return;
        case "split.focusLeft":
            state.focusPane(1);
            return;
        case "split.focusRight":
            state.focusPane(2);
            return;
        case "theme.light":
            state.setTheme("light");
            return;
        case "theme.dark":
            state.setTheme("dark");
            return;
        case "theme.system":
            state.setTheme("system");
            return;
        case "collab.share":
            void runShare(collabDeps());
            return;
        case "collab.shareView":
            void runShare(collabDeps(), "viewer");
            return;
        case "collab.join":
            void runJoin(collabDeps());
            return;
        case "collab.invite":
            void runInvite(collabDeps());
            return;
        case "collab.inviteView":
            void runInvite(collabDeps(), "viewer");
            return;
        case "collab.end":
            void runEnd(collabDeps());
            return;
    }
}
