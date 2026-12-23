/**
 * The keys that change a drawn argument number, on a mounted grid: what each
 * writes and shows, and that one press is one undo step on both screens.
 */

import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({
    toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), info: vi.fn() }),
}));

import { NUMBER_COMMANDS, type CommandId } from "@/lib/commands/registry";
import { parseFlowFile, serializeFlow } from "@/lib/persistence/flowFile";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { useFlowStore } from "@/lib/store/useFlowStore";

import { AUTOMATIC, mountPage, OFF, unmountNumbers } from "../../support/numberedPage";

vi.setConfig({ testTimeout: 30_000 });

beforeEach(() => useFlowStore.setState({ ...AUTOMATIC, argMarker: "%Number%" }));
afterEach(unmountNumbers);

const { AC2, BLOCK } = OFF;

/** Four of their arguments, each with an answer beside it. */
const page = (meta = {}) =>
    mountPage("offcase", { [AC2]: ["w", "x", "y", "z"], [BLOCK]: ["a", "b", "c", "d"] }, { meta });

describe("the number keys", () => {
    it.each<[CommandId, [from: number, to: number], (string | null)[]]>([
        ["number.set7", [2, 2], ["1", "2", "7", "8"]],
        ["number.set2", [0, 1], ["2", null, "3", "4"]],
        ["number.raise", [1, 1], ["1", "3", "4", "5"]],
        ["number.lower", [1, 1], ["1", "1", "2", "3"]],
        ["number.widen", [1, 1], ["1", "2-3", "2-3", "4"]],
        ["number.same", [1, 1], ["1", null, "2", "3"]],
        ["number.none", [0, 0], [null, "2", "3", "4"]],
    ])("%s is one undo step, on both screens", async (command, [from, to], shown) => {
        const grid = await page();
        grid.hot.selectCell(from, BLOCK, to, BLOCK);

        grid.run(command);
        expect(grid.labels(BLOCK, 4)).toEqual(shown);
        expect(grid.partner().meta).toEqual(grid.saved().meta);
        const saved = grid.saved().meta;

        grid.run("edit.undo");
        expect(grid.labels(BLOCK, 4)).toEqual(["1", "2", "3", "4"]);
        expect(grid.saved().meta).toEqual({});
        expect(grid.partner().meta).toEqual({});

        grid.run("edit.redo");
        expect(grid.labels(BLOCK, 4)).toEqual(shown);
        expect(grid.partner().meta).toEqual(saved);
    });

    it("adds no undo step where a key changes nothing", async () => {
        const grid = await page({ [`0,${BLOCK}`]: { num: "1" } });
        act(() => grid.hot.setDataAtCell(3, BLOCK, "typed"));
        grid.hot.selectCell(0, BLOCK);

        grid.run("number.set1");
        grid.run("number.lower");
        grid.run("number.narrow");
        grid.run("number.same");
        grid.run("edit.undo");

        expect(grid.hot.getDataAtCell(3, BLOCK)).toBe("d");
    });

    it("does nothing in a column with no numbers", async () => {
        const grid = await page();
        for (const col of [OFF.NC1, AC2, OFF.AR1]) {
            grid.hot.selectCell(0, col);
            for (const id of NUMBER_COMMANDS) grid.run(id);
        }

        expect(grid.saved().meta).toEqual({});
        expect(grid.labels(BLOCK, 4)).toEqual(["1", "2", "3", "4"]);
    });

    it("sets the number of an answer still being typed, and keeps the editor open", async () => {
        const grid = await mountPage("offcase", { [AC2]: ["w", "x", "y"], [BLOCK]: ["a"] });
        grid.hot.selectCell(1, BLOCK);
        act(() => grid.hot.getActiveEditor()!.beginEditing());
        act(() => grid.hot.getActiveEditor()!.setValue("half an ans"));

        grid.run("number.raise");

        expect(grid.hot.getActiveEditor()!.isOpened()).toBe(true);
        act(() => grid.hot.getActiveEditor()!.finishEditing());
        expect(grid.hot.getDataAtCell(1, BLOCK)).toBe("half an ans");
        expect(grid.label(1, BLOCK)).toBe("3");
    });

    it("is refused for a partner who is only viewing", async () => {
        const grid = await page();
        grid.hot.selectCell(0, BLOCK);
        act(() => useCollabStore.setState({ selfRole: "viewer" }));

        for (const id of NUMBER_COMMANDS) grid.run(id);

        expect(grid.saved().meta).toEqual({});
    });

    it("comes back from a save as it was", async () => {
        const grid = await page();
        grid.hot.selectCell(1, BLOCK);
        grid.run("number.widen");

        const reopened = parseFlowFile(serializeFlow(useFlowStore.getState().round!));

        expect(reopened.sheets.find((s) => s.id === grid.sheetId)!.meta).toEqual({
            [`1,${BLOCK}`]: { num: "2-3" },
        });
    });

    it("lets go of a number set by hand when its cell is emptied", async () => {
        const grid = await page({ [`1,${BLOCK}`]: { num: "7" } });

        act(() => grid.hot.setDataAtCell(1, BLOCK, ""));
        expect(grid.saved().meta).toEqual({});

        act(() => grid.hot.setDataAtCell(1, BLOCK, "another answer"));
        expect(grid.labels(BLOCK, 4)).toEqual(["1", "2", "3", "4"]);
    });
});

describe("pressing a number key", () => {
    /** A Mac reports the character Option composed, so the code decides. */
    const OPTION_3 = { key: "\u00a3", code: "Digit3", keyCode: 51, altKey: true };

    it("runs it without typing into the cell", async () => {
        const grid = await page();
        grid.hot.selectCell(0, BLOCK);
        grid.hot.listen();

        const event = grid.press(OPTION_3);

        expect(event.defaultPrevented).toBe(true);
        expect(grid.label(0, BLOCK)).toBe("3");
        expect(grid.hot.getActiveEditor()?.isOpened()).toBe(false);
        expect(grid.hot.getDataAtCell(0, BLOCK)).toBe("a");
    });

    it("types the character it always has while numbers are typed", async () => {
        const grid = await page();
        act(() => useFlowStore.getState().setArgNumbering("typed"));
        grid.hot.selectCell(0, BLOCK);
        grid.hot.listen();

        grid.press(OPTION_3);

        // Handsontable opened its editor for the character the browser is about to put in it.
        expect(grid.hot.getActiveEditor()?.isOpened()).toBe(true);
        expect(grid.marks(0, BLOCK)).toEqual({});
    });
});

describe("the argument number key with numbers drawn", () => {
    it("adds a cell below that belongs to the same answer", async () => {
        const grid = await page();
        grid.hot.selectCell(1, BLOCK);

        grid.run("cell.numberArg");

        expect(grid.hot.getSelectedLast()).toEqual([2, BLOCK, 2, BLOCK]);
        expect(grid.hot.getDataAtCell(2, BLOCK)).toBeFalsy();
        // Nothing is typed for it, and no other answer is renumbered by it.
        expect(grid.labels(BLOCK, 5)).toEqual(["1", "2", null, "3", "4"]);
        act(() => grid.hot.setDataAtCell(2, BLOCK, "more"));
        expect(grid.labels(BLOCK, 5)).toEqual(["1", "2", null, "3", "4"]);
        expect(grid.partner().meta).toEqual(grid.saved().meta);
        expect(grid.partner().data.map((row) => row[BLOCK])).toEqual(["a", "b", "more", "c", "d"]);
    });

    it("is one undo step", async () => {
        const grid = await page();
        grid.hot.selectCell(1, BLOCK);
        grid.run("cell.numberArg");

        grid.run("edit.undo");

        expect(grid.labels(BLOCK, 4)).toEqual(["1", "2", "3", "4"]);
        expect(grid.saved().meta).toEqual({});
        expect(grid.partner().meta).toEqual({});
    });

    it("keeps the bar whole when the cell is added inside it", async () => {
        const bar = { group: true };
        const grid = await page({ [`1,${BLOCK}`]: bar, [`2,${BLOCK}`]: bar });
        grid.hot.selectCell(1, BLOCK);

        grid.run("cell.numberArg");

        expect([1, 2, 3].map((row) => grid.marks(row, BLOCK).group)).toEqual([true, true, true]);
        expect(grid.labels(BLOCK, 5)).toEqual(["1", "2", null, null, "3"]);
    });

    it("still adds a cell in a column with no numbers, and marks nothing", async () => {
        const grid = await page();
        grid.hot.selectCell(0, AC2);

        grid.run("cell.numberArg");

        expect(grid.hot.getDataAtCol(AC2).slice(0, 5)).toEqual(["w", "", "x", "y", "z"]);
        expect(grid.saved().meta).toEqual({});
    });
});

describe("an answer linked to an argument", () => {
    it("takes its number, and lets go of one set by hand before the link", async () => {
        const grid = await page({ [`2,${BLOCK}`]: { num: "9" } });
        grid.hot.selectCell(2, AC2);

        grid.run("cell.answer");

        expect(grid.marks(2, BLOCK)).toEqual({ replyTo: grid.marks(2, AC2).id });
        expect(grid.labels(BLOCK, 4)).toEqual(["1", "2", "3", "4"]);

        // A row of its own pushes it past its argument, and the number stays.
        grid.hot.selectCell(0, BLOCK);
        grid.run("cell.insert");
        act(() => grid.hot.setDataAtCell(0, BLOCK, "new"));
        expect(grid.label(3, BLOCK)).toMatch(/^3\s/);
    });
});
