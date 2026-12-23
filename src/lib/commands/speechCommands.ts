/** The commands about the speech doc: syncing it, what is in it, and how it reads. */

import { toast } from "sonner";

import { cardmirrorLive } from "@/lib/bridge/enabled";
import { gridCells } from "@/lib/grid/answerNumbers";
import { readMarks } from "@/lib/grid/cellMarks";
import { gridCol, toModelCol, type GridCol } from "@/lib/grid/colSpace";
import { columnsForFlowSheet } from "@/lib/grid/flowColumns";
import { getActiveHot, getActiveSheetId, getActiveSpacers } from "@/lib/grid/hotInstance";
import { numbersIn } from "@/lib/speech/speechNumbers";
import { toggleSpeechPage } from "@/lib/speech/speechSession";
import { focusedSheetId, useFlowStore } from "@/lib/store/useFlowStore";
import { askForMark } from "@/lib/store/useNumberMark";

import { commitMarks, type Marked } from "./markCommands";

/** The answer the cursor is in: its number, and its rows from the top down. */
function answerHere(): { number: string; col: GridCol; rows: number[] } | null {
    const hot = getActiveHot();
    const state = useFlowStore.getState();
    const sheet = state.round?.sheets.find(({ id }) => id === getActiveSheetId());
    const [row, gridAt] = hot?.getSelectedLast() ?? [];
    if (!hot || !state.round || !sheet || row === undefined || gridAt === undefined) return null;
    const col = toModelCol(gridCol(gridAt), getActiveSpacers());
    const speech = col === null ? undefined : columnsForFlowSheet(state.round, sheet)[col];
    if (col === null || !speech) return null;
    const cells = gridCells(hot, getActiveSpacers());
    const numbers = numbersIn(state.round, sheet, speech.id, state, cells);
    const num = numbers?.of[Math.max(row, 0)];
    if (!numbers || !num) return null;
    const rows = numbers.of.flatMap((of, r) => (of === num && cells.text(r, col) ? [r] : []));
    return { number: `${numbers.speech} ${num}`, col: gridCol(gridAt), rows };
}

/** Whether the cursor is in an answer with a number. */
export const hasNumber = (): boolean => answerHere() !== null;

/**
 * Asks what goes after the number of the answer the cursor is in. It is kept on
 * the answer's first cell, and what the setting already says is not kept at all,
 * so that answer goes on following the setting.
 */
export async function runNumberMark(): Promise<void> {
    const hot = getActiveHot();
    if (!hot || !cardmirrorLive()) return;
    const answer = answerHere();
    if (!answer) {
        toast("This cell has no argument number.");
        return;
    }
    const markOf = (rows: readonly number[], col: GridCol) =>
        rows.map((row) => readMarks(hot, row, col).mark).find((mark) => mark !== undefined);
    const { speechAfterNumber } = useFlowStore.getState();
    const text = await askForMark({
        number: answer.number,
        text: markOf(answer.rows, answer.col) ?? speechAfterNumber,
    });
    // A partner can have moved the rows while it was being asked, so the answer
    // is found again. The cursor went with it.
    const now = text === null || getActiveHot() !== hot ? null : answerHere();
    if (text === null || now?.number !== answer.number) return;
    const mark = text === useFlowStore.getState().speechAfterNumber ? undefined : text;
    const changed = now.rows.flatMap((row, i): Marked[] => {
        const { mark: was, ...marks } = readMarks(hot, row, now.col);
        const own = i === 0 ? mark : undefined;
        if (was === own) return [];
        return [[row, now.col, own === undefined ? marks : { ...marks, mark: own }]];
    });
    commitMarks(hot, changed);
}

/** Puts the sheet the debater is on in the speech, or takes it out. */
export function runToggleSpeechPage(): void {
    const sheetId = focusedSheetId(useFlowStore.getState());
    if (sheetId) toggleSpeechPage(sheetId);
}
