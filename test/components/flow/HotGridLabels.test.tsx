/**
 * The labels on a mounted grid: what each command writes, what the cell draws,
 * and what undo, a save, and a partner see of it.
 */

import { act, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({
    toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), info: vi.fn() }),
}));

import { toast } from "sonner";

import HotGrid from "@/components/flow/HotGrid";
import { projectDoc } from "@/lib/collab/doc";
import { getReplica } from "@/lib/collab/replica";
import { executeCommand } from "@/lib/commands/commands";
import type { CommandId } from "@/lib/commands/registry";
import { readMarks } from "@/lib/grid/cellMarks";
import { resetClip } from "@/lib/grid/clipMeta";
import { gridCol } from "@/lib/grid/colSpace";
import { getActiveHot } from "@/lib/grid/hotInstance";
import { resetMetaUndo } from "@/lib/grid/metaUndo";
import { makeFlowRound, makeFlowSheet, type CellMeta } from "@/lib/model/flow";
import { parseFlowFile, serializeFlow } from "@/lib/persistence/flowFile";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { useFlowStore } from "@/lib/store/useFlowStore";

vi.setConfig({ testTimeout: 30_000 });

// The columns of a policy sheet that starts with the 1AC.
const NC1 = 1;
const AC2 = 2;
const BLOCK = 3;
const AR2 = 6;

beforeEach(() => vi.clearAllMocks());

afterEach(() => {
    act(() => {
        useFlowStore.setState({
            round: null,
            activeSheetId: null,
            splitSheetId: null,
            alignSpeeches: false,
            showTypeTags: true,
            appendEdit: true,
        });
        useCollabStore.getState().reset();
    });
    resetClip();
    resetMetaUndo();
});

async function mount(
    data: (string | null)[][],
    meta: Record<string, CellMeta> = {},
    group: "aff" | "neg" = "aff",
) {
    const round = makeFlowRound();
    const sheet = { ...makeFlowSheet({ title: "1.", group, order: 0 }), data, meta };
    round.sheets = [round.sheets[0], sheet];
    useFlowStore.getState().loadRound(round, { activeSheetId: sheet.id });
    useFlowStore.setState({ splitSheetId: null });
    render(<HotGrid sheetId={sheet.id} pane={1} />);
    await waitFor(() => expect(getActiveHot()).not.toBeNull());
    const hot = getActiveHot()!;
    /** The cell on screen. The grid draws only what is near the cursor. */
    const drawn = (row: number, col: number) => {
        const cell = hot.getCell(row, col);
        expect(cell, `row ${row}, col ${col} is on screen`).not.toBeNull();
        return cell!;
    };
    return {
        hot,
        sheetId: sheet.id,
        run: (id: CommandId) => act(() => executeCommand(id)),
        marks: (row: number, col: number) => readMarks(hot, row, gridCol(col)),
        labels: (row: number, col: number) =>
            drawn(row, col).querySelector(".flow-labels")?.textContent?.trim() ?? null,
        tag: (row: number, col: number) =>
            drawn(row, col).querySelector(".flow-kind")?.textContent ?? null,
        saved: () => useFlowStore.getState().round!.sheets.find((s) => s.id === sheet.id)!,
        /** What a partner holding this replica would see of the sheet. */
        partner: () =>
            projectDoc(getReplica()!, useFlowStore.getState().round!).sheets.find(
                (s) => s.id === sheet.id,
            )!,
    };
}

describe("setting a label", () => {
    it.each<[CommandId, CellMeta, string | null, string | null]>([
        ["format.toggleStarred", { starred: true }, "*", null],
        ["format.toggleImpact", { impact: true }, "!", null],
        ["format.toggleDropped", { dropped: true }, "dropped", null],
        ["format.toggleAnalytic", { kind: "analytic" }, null, "ANL"],
        ["format.toggleCard", { card: true }, null, "CARD"],
    ])("%s draws it, saves it, and takes it off again", async (command, marks, label, tag) => {
        const grid = await mount([["No impact"]]);
        grid.hot.selectCell(0, 0);

        grid.run(command);
        expect(grid.marks(0, 0)).toEqual(marks);
        expect(grid.labels(0, 0)).toBe(label);
        expect(grid.tag(0, 0)).toBe(tag);
        expect(grid.saved().meta["0,0"]).toEqual(marks);
        expect(grid.partner().meta["0,0"]).toEqual(marks);
        // Drawn in front of the text, never part of it.
        expect(grid.hot.getDataAtCell(0, 0)).toBe("No impact");

        grid.run(command);
        expect(grid.marks(0, 0)).toEqual({});
        expect(grid.labels(0, 0)).toBeNull();
        expect(grid.tag(0, 0)).toBeNull();
        expect(grid.partner().meta["0,0"]).toBeUndefined();
    });

    it("draws every label in one order, after the arrow and before the text", async () => {
        const grid = await mount([["No link"], ["It turns case"]], {
            "0,0": { id: "a1" },
            "1,0": {
                dropped: true,
                replyTo: "a1",
                impact: true,
                extended: true,
                starred: true,
            },
        });

        expect(grid.hot.getCell(1, 0)!.textContent).toMatch(
            /^->\s*\*\s*!\s*dropped\s*re: No link\s*It turns case$/,
        );
    });

    it("sets a mixed range to what its first cell was not", async () => {
        const grid = await mount([["a"], ["b"], ["c"]], { "1,0": { starred: true } });
        grid.hot.selectCell(0, 0, 2, 0);

        grid.run("format.toggleStarred");

        expect([0, 1, 2].map((r) => grid.marks(r, 0).starred)).toEqual([true, true, true]);
    });

    it("turns a card into an analytic and back", async () => {
        const grid = await mount([["No impact"]], { "0,0": { card: true } });
        grid.hot.selectCell(0, 0);

        grid.run("format.toggleAnalytic");
        expect(grid.marks(0, 0)).toEqual({ kind: "analytic" });
        expect(grid.tag(0, 0)).toBe("ANL");

        grid.run("format.toggleCard");
        expect(grid.marks(0, 0)).toEqual({ card: true });
        expect(grid.tag(0, 0)).toBe("CARD");
    });

    it("runs from its Alt key without typing into the cell", async () => {
        // With append mode off, an editor the key opened would open empty and
        // erase the cell when the cursor left it.
        useFlowStore.setState({ appendEdit: false });
        const grid = await mount([["No impact"]]);
        grid.hot.selectCell(0, 0);
        grid.hot.listen();

        act(() => {
            // A Mac reports the character Option composed, so the code decides.
            document.activeElement!.dispatchEvent(
                new KeyboardEvent("keydown", {
                    key: "\u00df",
                    code: "KeyS",
                    keyCode: 83,
                    altKey: true,
                    bubbles: true,
                    cancelable: true,
                }),
            );
        });

        expect(grid.marks(0, 0)).toEqual({ starred: true });
        expect(grid.hot.getActiveEditor()?.isOpened()).toBe(false);
        grid.hot.selectCell(1, 0);
        expect(grid.hot.getDataAtCell(0, 0)).toBe("No impact");
    });

    it("is refused for a partner who is only viewing", async () => {
        const grid = await mount([["No impact"]]);
        grid.hot.selectCell(0, 0);
        act(() => useCollabStore.setState({ selfRole: "viewer" }));

        for (const command of [
            "format.toggleStarred",
            "format.toggleImpact",
            "format.toggleDropped",
            "format.toggleAnalytic",
            "format.clearLabels",
            "cell.answer",
        ] as const)
            grid.run(command);

        expect(grid.saved().meta).toEqual({});
    });
});

describe("clearing labels", () => {
    it("takes off every label in one step, and leaves how the cell looks", async () => {
        const all: CellMeta = {
            bold: true,
            highlight: true,
            group: true,
            kicked: true,
            extended: true,
            starred: true,
            impact: true,
            dropped: true,
            kind: "analytic",
            replyTo: "gone",
        };
        const grid = await mount([["No impact"], ["b"]], { "0,0": all, "1,0": { card: true } });
        grid.hot.selectCell(0, 0, 1, 0);

        grid.run("format.clearLabels");
        expect(grid.marks(0, 0)).toEqual({ bold: true, highlight: true, group: true });
        expect(grid.marks(1, 0)).toEqual({});
        expect(grid.hot.getDataAtCell(0, 0)).toBe("No impact");

        grid.run("edit.undo");
        expect(grid.marks(0, 0)).toEqual(all);
        expect(grid.marks(1, 0)).toEqual({ card: true });
        expect(grid.partner().meta).toEqual(grid.saved().meta);
    });
});

describe("undoing a label", () => {
    it("takes back one label at a time, on both screens", async () => {
        const grid = await mount([["No impact"]]);
        grid.hot.selectCell(0, 0);
        grid.run("format.toggleStarred");
        grid.run("format.toggleKicked");
        grid.run("format.toggleImpact");

        grid.run("edit.undo");
        expect(grid.marks(0, 0)).toEqual({ starred: true, kicked: true });
        expect(grid.labels(0, 0)).toBe("*");
        expect(grid.partner().meta["0,0"]).toEqual({ starred: true, kicked: true });

        grid.run("edit.undo");
        expect(grid.marks(0, 0)).toEqual({ starred: true });

        grid.run("edit.redo");
        grid.run("edit.redo");
        expect(grid.marks(0, 0)).toEqual({ starred: true, kicked: true, impact: true });
        expect(grid.partner().meta["0,0"]).toEqual({ starred: true, kicked: true, impact: true });
    });

    it("adds no step when a clear finds nothing to clear", async () => {
        const grid = await mount([[null]]);
        act(() => grid.hot.setDataAtCell(0, 0, "typed"));
        grid.hot.selectCell(0, 0);
        grid.run("format.clearLabels");

        grid.run("edit.undo");

        expect(grid.hot.getDataAtCell(0, 0)).toBeNull();
    });

    it("gives a deleted argument its labels back, on both screens", async () => {
        const grid = await mount([["No impact"]], { "0,0": { starred: true, id: "a1" } });
        grid.hot.selectCell(0, 0);
        act(() => grid.hot.emptySelectedCells());
        expect(grid.partner().meta["0,0"]).toBeUndefined();

        grid.run("edit.undo");

        expect(grid.marks(0, 0)).toEqual({ starred: true, id: "a1" });
        expect(grid.partner().meta["0,0"]).toEqual({ starred: true, id: "a1" });
    });
});

describe("extending a labelled argument", () => {
    it("copies star, impact and analytic, and not dropped, kicked or answer", async () => {
        const grid = await mount([["No impact"]], {
            "0,0": {
                starred: true,
                impact: true,
                kind: "analytic",
                dropped: true,
                kicked: true,
                id: "a1",
                replyTo: "a0",
            },
        });
        grid.hot.selectCell(0, 0);

        grid.run("cell.extend");

        expect(grid.marks(0, AC2)).toEqual({
            starred: true,
            impact: true,
            kind: "analytic",
            extended: true,
            extendOf: "a1",
        });
        expect(grid.partner().meta[`0,${AC2}`]).toEqual(grid.marks(0, AC2));
    });
});

describe("answering an argument", () => {
    /** The 2AC says two things and the block has answered neither. */
    const flow = () =>
        mount([
            ["case", "link", "No link", null],
            [null, null, "No impact", null],
        ]);

    it("moves to the same row of the other side's next speech and links the two", async () => {
        const grid = await flow();
        grid.hot.selectCell(1, AC2);

        grid.run("cell.answer");

        expect(grid.hot.getSelectedLast()).toEqual([1, BLOCK, 1, BLOCK]);
        const { id } = grid.marks(1, AC2);
        expect(id).toBeTruthy();
        expect(grid.marks(1, BLOCK)).toEqual({ replyTo: id });
        // The same row says it already.
        expect(grid.labels(1, BLOCK)).toBeNull();
        expect(grid.partner().meta).toEqual(grid.saved().meta);
    });

    it("skips a speech of the argument's own side only when there is one between", async () => {
        const grid = await flow();
        grid.hot.selectCell(0, NC1);

        grid.run("cell.answer");

        expect(grid.hot.getSelectedLast()).toEqual([0, AC2, 0, AC2]);
        expect(grid.marks(0, AC2).replyTo).toBe(grid.marks(0, NC1).id);
        // An answer already written there is linked, not written over.
        expect(grid.hot.getDataAtCell(0, AC2)).toBe("No link");
    });

    it("takes the link off and goes back on a second press, while the answer is empty", async () => {
        const grid = await flow();
        grid.hot.selectCell(1, AC2);
        grid.run("cell.answer");

        grid.run("cell.answer");

        expect(grid.marks(1, BLOCK)).toEqual({});
        expect(grid.hot.getSelectedLast()).toEqual([1, AC2, 1, AC2]);
    });

    it("answers the answer once it has text", async () => {
        const grid = await flow();
        grid.hot.selectCell(1, AC2);
        grid.run("cell.answer");
        act(() => grid.hot.setDataAtCell(1, BLOCK, "Extinction first"));

        grid.run("cell.answer");

        expect(grid.hot.getSelectedLast()).toEqual([1, BLOCK + 1, 1, BLOCK + 1]);
        expect(grid.marks(1, BLOCK).replyTo).toBe(grid.marks(1, AC2).id);
        expect(grid.marks(1, BLOCK + 1).replyTo).toBe(grid.marks(1, BLOCK).id);
    });

    it("keeps one name for an argument answered twice", async () => {
        const grid = await flow();
        grid.hot.selectCell(1, AC2);
        grid.run("cell.answer");
        const { id } = grid.marks(1, AC2);
        grid.hot.selectCell(1, AC2);

        grid.run("cell.answer");

        expect(grid.marks(1, AC2).id).toBe(id);
        expect(grid.hot.getSelectedLast()).toEqual([1, BLOCK, 1, BLOCK]);
        // The second press only moved, so one undo is still the whole link.
        grid.run("edit.undo");
        expect(grid.saved().meta).toEqual({});
        expect(grid.partner().meta).toEqual({});
    });

    it("commits what is being typed before it moves", async () => {
        const grid = await flow();
        grid.hot.selectCell(1, AC2);
        const editor = grid.hot.getActiveEditor()!;
        editor.beginEditing();
        editor.setValue("No impact at all");

        grid.run("cell.answer");

        expect(grid.hot.getDataAtCell(1, AC2)).toBe("No impact at all");
        expect(grid.marks(1, BLOCK).replyTo).toBe(grid.marks(1, AC2).id);
    });

    it("lands on the right column of a pane that leads with inert ones", async () => {
        useFlowStore.setState({ alignSpeeches: true });
        // A neg sheet starts at the 1NC, so it leads with one column.
        const grid = await mount([["link", "No link", null]], {}, "neg");
        await waitFor(() => expect(grid.hot.getDataAtCell(0, 2)).toBe("No link"));
        grid.hot.selectCell(0, 2);

        grid.run("cell.answer");

        expect(grid.hot.getSelectedLast()).toEqual([0, 3, 0, 3]);
        expect(grid.saved().meta["0,2"].replyTo).toBe(grid.saved().meta["0,1"].id);
        expect(grid.partner().meta).toEqual(grid.saved().meta);
    });

    it("says why it did nothing", async () => {
        const grid = await flow();

        grid.hot.selectCell(1, BLOCK);
        grid.run("cell.answer");
        expect(toast.error).toHaveBeenLastCalledWith("Select an argument to answer");

        act(() => grid.hot.setDataAtCell(0, AR2, "extend"));
        grid.hot.selectCell(0, AR2);
        grid.run("cell.answer");
        expect(toast.error).toHaveBeenLastCalledWith("No later speech to answer in");
        expect(grid.saved().meta).toEqual({});
    });
});

describe("where an answer points", () => {
    const linked = async () => {
        const grid = await mount(
            [
                [null, null, "No link", null],
                [null, null, "No impact", null],
                [null, null, null, "It turns case"],
            ],
            { [`1,${AC2}`]: { id: "a1" }, [`2,${BLOCK}`]: { replyTo: "a1" } },
        );
        grid.hot.selectCell(0, AC2);
        return grid;
    };

    it("names an argument on a different row", async () => {
        const grid = await linked();

        expect(grid.labels(2, BLOCK)).toBe("re: No impact");
    });

    it("keeps pointing at it when rows are added above", async () => {
        const grid = await linked();

        grid.run("row.insertAbove");
        grid.run("row.insertAbove");

        expect(grid.labels(4, BLOCK)).toBe("re: No impact");
        expect(grid.saved().meta[`4,${BLOCK}`]).toEqual({ replyTo: "a1" });
        expect(grid.partner().meta).toEqual(grid.saved().meta);
    });

    it("follows the argument's text as it is reworded", async () => {
        const grid = await linked();

        act(() => grid.hot.setDataAtCell(1, AC2, "No impact, defense"));

        expect(grid.labels(2, BLOCK)).toBe("re: No impact, defense");
    });

    it("drops the text when the argument moves onto the answer's row", async () => {
        const grid = await linked();
        grid.hot.selectCell(1, AC2);

        grid.run("cell.insert");

        expect(grid.hot.getDataAtCell(2, AC2)).toBe("No impact");
        expect(grid.labels(2, BLOCK)).toBeNull();
    });

    it("shows nothing once the argument is deleted, and undo brings it back", async () => {
        const grid = await linked();
        grid.hot.selectCell(1, AC2);

        act(() => grid.hot.emptySelectedCells());
        expect(grid.labels(2, BLOCK)).toBeNull();
        expect(grid.hot.getDataAtCell(2, BLOCK)).toBe("It turns case");

        grid.run("edit.undo");
        expect(grid.labels(2, BLOCK)).toBe("re: No impact");

        grid.run("row.delete");
        expect(grid.labels(1, BLOCK)).toBeNull();
        expect(() => serializeFlow(useFlowStore.getState().round!)).not.toThrow();
    });

    it("follows an argument that is cut and pasted, and a copy leaves it be", async () => {
        const grid = await linked();
        const clip = new Map<string, string>();
        const event = {
            target: document.body,
            composedPath: () => [document.body],
            preventDefault: () => {},
            clipboardData: {
                setData: (type: string, value: string) => clip.set(type, value),
                getData: (type: string) => clip.get(type) ?? "",
            },
        };
        const plugin = grid.hot.getPlugin("copyPaste") as unknown as Record<
            "onCut" | "onCopy" | "onPaste",
            (e: unknown) => void
        >;
        const press = (key: keyof typeof plugin, row: number) =>
            act(() => {
                grid.hot.selectCell(row, AC2);
                grid.hot.listen();
                plugin[key](event);
            });

        press("onCopy", 1);
        press("onPaste", 5);
        expect(grid.marks(5, AC2).id).toBeUndefined();
        expect(grid.marks(1, AC2).id).toBe("a1");

        press("onCut", 1);
        expect(grid.labels(2, BLOCK)).toBeNull();
        press("onPaste", 4);
        expect(grid.marks(4, AC2)).toEqual({ id: "a1" });
        expect(grid.labels(2, BLOCK)).toBe("re: No impact");
        expect(grid.partner().meta).toEqual(grid.saved().meta);

        grid.run("edit.undo");
        grid.run("edit.undo");
        expect(grid.marks(1, AC2)).toEqual({ id: "a1" });
        expect(grid.partner().meta).toEqual(grid.saved().meta);
    });

    it("survives a save and a reopen", async () => {
        const grid = await linked();
        const reopened = parseFlowFile(serializeFlow(useFlowStore.getState().round!));

        expect(reopened.sheets.find((s) => s.id === grid.sheetId)!.meta).toEqual(grid.saved().meta);
    });
});

describe("the type tags", () => {
    it("come off with the setting, and the marks stay", async () => {
        const grid = await mount([["Perm solves"]], { "0,0": { card: true, starred: true } });
        expect(grid.tag(0, 0)).toBe("CARD");

        act(() => useFlowStore.setState({ showTypeTags: false }));
        expect(grid.tag(0, 0)).toBeNull();
        expect(grid.labels(0, 0)).toBe("*");
        expect(grid.marks(0, 0)).toEqual({ card: true, starred: true });

        act(() => useFlowStore.setState({ showTypeTags: true }));
        expect(grid.tag(0, 0)).toBe("CARD");
    });
});
