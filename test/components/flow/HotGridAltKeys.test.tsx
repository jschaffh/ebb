import { act, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import HotGrid from "@/components/flow/HotGrid";
import { getActiveHot } from "@/lib/grid/hotInstance";
import { makeFlowRound, makeFlowSheet } from "@/lib/model/flow";
import { useFlowStore } from "@/lib/store/useFlowStore";

vi.setConfig({ testTimeout: 30_000 });

afterEach(() => {
    act(() => {
        useFlowStore.setState({
            round: null,
            activeSheetId: null,
            splitSheetId: null,
            appendEdit: true,
        });
    });
});

it("runs an Alt chord without opening the cell under it", async () => {
    const round = makeFlowRound();
    const sheet = round.sheets.find((s) => s.kind !== "cx")!;
    sheet.data = [["No impact"]];
    const next = makeFlowSheet({ title: "2.", group: "neg", order: 1 });
    round.sheets.push(next);
    // With append mode off, an editor the chord opened would be empty and
    // erase the cell when the cursor left it.
    useFlowStore.setState({ appendEdit: false });
    useFlowStore.getState().loadRound(round, { activeSheetId: sheet.id });
    render(<HotGrid sheetId={sheet.id} pane={1} />);
    await waitFor(() => expect(getActiveHot()).not.toBeNull());
    const hot = getActiveHot()!;
    hot.selectCell(0, 0);
    hot.listen();

    act(() => {
        const init = { key: "]", code: "BracketRight", keyCode: 221, altKey: true };
        document.activeElement!.dispatchEvent(
            new KeyboardEvent("keydown", { ...init, bubbles: true, cancelable: true }),
        );
    });

    expect(useFlowStore.getState().sheetRange).toEqual({ anchor: sheet.id, head: next.id });
    expect(hot.getActiveEditor()?.isOpened()).toBe(false);
    act(() => void hot.selectCell(1, 0));
    expect(hot.getDataAtCell(0, 0)).toBe("No impact");
});
