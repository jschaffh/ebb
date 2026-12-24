/** Move cells, and what a partner is left holding once the move is put down. */

import { act, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import HotGrid from "@/components/flow/HotGrid";
import { projectDoc } from "@/lib/collab/doc";
import { merge } from "@/lib/collab/merge";
import { driftedSheetIds, getReplica } from "@/lib/collab/replica";
import type { CollabDoc } from "@/lib/collab/types";
import { executeCommand } from "@/lib/commands/commands";
import { getActiveHot } from "@/lib/grid/hotInstance";
import { resetMetaUndo } from "@/lib/grid/metaUndo";
import { makeFlowRound, makeFlowSheet, type CellMeta, type FlowSheet } from "@/lib/model/flow";
import { useFlowStore } from "@/lib/store/useFlowStore";

vi.setConfig({ testTimeout: 30_000 });

afterEach(() => {
    act(() => useFlowStore.setState({ round: null, activeSheetId: null, alignSpeeches: false }));
    resetMetaUndo();
});

const DATA = [["a0", "b0"], ["a1", "b1"], ["a2", "b2"], [null], ["a4", "b4"]];
const META: Record<string, CellMeta> = {
    "0,0": { highlight: true, starred: true, num: "7" },
    "2,0": { card: true, id: "arg" },
    "4,1": { bold: true, replyTo: "arg" },
};

/** What a sheet says, however wide or tall its stored rows are. */
function page({ data, meta }: FlowSheet) {
    const text = data.flatMap((row, r) =>
        row.flatMap((cell, c) => (cell ? [[`${r},${c}`, cell] as const] : [])),
    );
    return { text: Object.fromEntries(text), meta };
}

async function mount(group: "aff" | "neg" = "aff") {
    const round = makeFlowRound();
    const sheet = { ...makeFlowSheet({ title: "1.", group, order: 0 }), data: DATA, meta: META };
    round.sheets = [round.sheets[0], sheet];
    act(() => useFlowStore.getState().loadRound(round, { activeSheetId: sheet.id }));
    render(<HotGrid sheetId={sheet.id} pane={1} />);
    await waitFor(() => expect(getActiveHot()?.getData().flat()).toContain("a0"));
    const hot = getActiveHot()!;
    const before = getReplica()!;
    const press = (key: string) =>
        act(
            () =>
                void hot.rootElement.dispatchEvent(
                    new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
                ),
        );
    return {
        before,
        sheet,
        /** Moves the cells down a row, from the row and columns given. */
        down(row: number, from: number, to = from) {
            act(() => {
                hot.selectCell(row, from, row, to);
                executeCommand("cell.move");
            });
            press("ArrowDown");
            press("Enter");
        },
        undo: () => act(() => executeCommand("edit.undo")),
        mine: () => page(useFlowStore.getState().round!.sheets.find(({ id }) => id === sheet.id)!),
        /** The sheet of a partner who had this one's copy and has heard the rest. */
        theirs: () =>
            page(
                projectDoc(merge(before, getReplica()!).doc, round).sheets.find(
                    ({ id }) => id === sheet.id,
                )!,
            ),
    };
}

describe("moving a cell down a row", () => {
    it("costs nobody a mark, on the cells that moved or the ones that did not", async () => {
        const m = await mount();
        m.down(2, 0);
        const { "2,0": a2, ...text } = page(m.sheet).text;
        const { "2,0": marks, ...meta } = META;
        expect(m.mine()).toEqual({
            text: { ...text, "3,0": a2 },
            meta: { ...meta, "3,0": marks },
        });
        expect(m.theirs()).toEqual(m.mine());
        expect(driftedSheetIds(useFlowStore.getState().round!)).toEqual([]);
    });

    it("changes no cell but its own, and sends no rows nobody wrote on", async () => {
        const m = await mount();
        m.down(2, 0);
        const cells = (doc: CollabDoc) => Object.values(doc.sheets[m.sheet.id].cells);
        const was = new Set(cells(m.before));
        const changed = cells(getReplica()!).filter((cell) => !was.has(cell));
        expect(changed.map(({ text, deleted }) => [text, deleted !== null])).toEqual([
            [null, true],
            ["a2", false],
        ]);
    });

    it("moves a block of columns the same way, on a pane lined up with the round", async () => {
        act(() => useFlowStore.setState({ alignSpeeches: true }));
        const m = await mount("neg");
        const at = getActiveHot()!.getDataAtRow(0).indexOf("a0");
        m.down(1, at, at + 1);
        expect(m.mine().text).toMatchObject({ "1,0": "a2", "1,1": "b2", "2,0": "a1", "2,1": "b1" });
        expect(m.mine().meta).toEqual({
            "0,0": META["0,0"],
            "1,0": META["2,0"],
            "4,1": META["4,1"],
        });
        expect(m.theirs()).toEqual(m.mine());
    });

    it("takes back all of it on an undo", async () => {
        const m = await mount();
        const before = m.mine();
        m.down(2, 0);
        m.undo();
        expect(m.mine()).toEqual(before);
        expect(m.theirs()).toEqual(before);
        expect(driftedSheetIds(useFlowStore.getState().round!)).toEqual([]);
    });
});
