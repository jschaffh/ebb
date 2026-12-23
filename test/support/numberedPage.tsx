/**
 * A mounted flow page with argument numbers drawn on it, for the suites that
 * ask what each cell shows. The grid is the real one.
 */

import { act, render, waitFor } from "@testing-library/react";
import { expect } from "vitest";

import HotGrid from "@/components/flow/HotGrid";
import { projectDoc } from "@/lib/collab/doc";
import { getReplica } from "@/lib/collab/replica";
import { executeCommand } from "@/lib/commands/commands";
import type { CommandId } from "@/lib/commands/registry";
import type { EventId } from "@/lib/format/events";
import { readMarks } from "@/lib/grid/cellMarks";
import { resetClip } from "@/lib/grid/clipMeta";
import { gridCol } from "@/lib/grid/colSpace";
import { getActiveHot } from "@/lib/grid/hotInstance";
import { resetMetaUndo } from "@/lib/grid/metaUndo";
import type { NumberSettings } from "@/lib/grid/numberRules";
import { makeFlowRound, makeFlowSheet, type CellMeta } from "@/lib/model/flow";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { useFlowStore } from "@/lib/store/useFlowStore";

// The grid columns of each kind of policy page.
export const CASE = { AC1: 0, NC1: 1, AC2: 2, BLOCK: 3, AR1: 4 };
export const OFF = { NC1: 0, AC2: 1, BLOCK: 2, AR1: 3, NR2: 4 };

/** Numbers drawn, on the switches a new install has. */
export const AUTOMATIC: NumberSettings = {
    argNumbering: "automatic",
    argMarker: "%Speech% #%Number%.",
    number2acAnswers: true,
    numberBlockAnswers: true,
    label1arExtensions: false,
    labelBlockExtensions: false,
    extensionMarker: "",
};

/** Puts the store and the undo history back as a test found them. */
export function unmountNumbers(): void {
    act(() => {
        useFlowStore.setState({
            round: null,
            activeSheetId: null,
            splitSheetId: null,
            alignSpeeches: false,
            appendEdit: true,
            ...AUTOMATIC,
            argNumbering: "typed",
            argMarker: "",
        });
        useCollabStore.getState().reset();
    });
    resetClip();
    resetMetaUndo();
}

/** One column of text per entry, laid side by side as the rows a sheet stores. */
function rowsOf(columns: Record<number, (string | null)[]>): (string | null)[][] {
    const width = Math.max(...Object.keys(columns).map(Number)) + 1;
    const height = Math.max(...Object.values(columns).map((c) => c.length));
    return Array.from({ length: height }, (_, r) =>
        Array.from({ length: width }, (_, c) => columns[c]?.[r] ?? null),
    );
}

export async function mountPage(
    page: "case" | "offcase",
    columns: Record<number, (string | null)[]>,
    { meta = {}, event }: { meta?: Record<string, CellMeta>; event?: EventId } = {},
) {
    const round = makeFlowRound({ event });
    const group = page === "case" ? "aff" : "neg";
    const sheet = {
        ...makeFlowSheet({ title: "1.", group, order: 0 }),
        data: rowsOf(columns),
        meta,
    };
    round.sheets = [...round.sheets.filter((s) => s.kind === "cx"), sheet];
    useFlowStore.getState().loadRound(round, { activeSheetId: sheet.id });
    useFlowStore.setState({ splitSheetId: null });
    render(<HotGrid sheetId={sheet.id} pane={1} />);
    await waitFor(() => expect(getActiveHot()).not.toBeNull());
    const hot = getActiveHot()!;
    /** The cell on screen. The grid draws only what is in view, so it is brought there. */
    const drawn = (row: number, col: number) => {
        if (!hot.getCell(row, col)) {
            act(() => {
                hot.scrollViewportTo({ row, col });
                hot.render();
            });
        }
        const cell = hot.getCell(row, col);
        expect(cell, `row ${row}, col ${col} is on screen`).not.toBeNull();
        return cell!;
    };
    const label = (row: number, col: number) =>
        drawn(row, col).querySelector(".flow-labels")?.textContent?.trim() ?? null;
    return {
        hot,
        sheetId: sheet.id,
        run: (id: CommandId) => act(() => executeCommand(id)),
        press: (init: KeyboardEventInit & { keyCode?: number }) => {
            const event = new KeyboardEvent("keydown", {
                bubbles: true,
                cancelable: true,
                ...init,
            });
            act(() => void document.activeElement!.dispatchEvent(event));
            return event;
        },
        marks: (row: number, col: number) => readMarks(hot, row, gridCol(col)),
        label,
        /** The first `rows` labels of a column, top to bottom. */
        labels: (col: number, rows: number) =>
            Array.from({ length: rows }, (_, row) => label(row, col)),
        arrow: (row: number, col: number) =>
            drawn(row, col).querySelector(".flow-extended-mark")?.textContent ?? null,
        saved: () => useFlowStore.getState().round!.sheets.find((s) => s.id === sheet.id)!,
        partner: () =>
            projectDoc(getReplica()!, useFlowStore.getState().round!).sheets.find(
                (s) => s.id === sheet.id,
            )!,
    };
}
