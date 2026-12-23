/**
 * Dragging on a page with numbers, extension labels, links and formatted words
 * on it: each shows what it should where a piece lands, and one undo puts back
 * the page as it was, for a partner too.
 */

import { act, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hashText } from "@/lib/collab/hash";
import { driftedSheetIds } from "@/lib/collab/replica";
import { letGo } from "@/lib/grid/pieceInHand";
import type { CellMeta, FlowSheet } from "@/lib/model/flow";
import { parseFlowFile, serializeFlow } from "@/lib/persistence/flowFile";
import { useFlowStore } from "@/lib/store/useFlowStore";

import { handOn, LOWER } from "../../support/dragging";
import { AUTOMATIC, CASE, mountPage, OFF, unmountNumbers } from "../../support/numberedPage";

vi.setConfig({ testTimeout: 30_000 });

const { NC1, AC2, BLOCK, AR1 } = OFF;

beforeEach(() => {
    useFlowStore.setState({
        ...AUTOMATIC,
        label1arExtensions: true,
        matchDroppedAnswers: false,
    });
});

afterEach(() => {
    vi.restoreAllMocks();
    act(letGo);
    unmountNumbers();
});

const underlined = (text: string, word: string): CellMeta => {
    const from = text.indexOf(word);
    return { runs: { of: hashText(text), at: [[from, from + word.length, "u"]] } };
};

/** A sheet as it is now, however short its stored rows were when it was opened. */
const page = ({ data, meta }: FlowSheet) => {
    const rows = data.map((row) => Array.from({ length: 8 }, (_, c) => row[c] ?? null));
    while (rows.length > 0 && rows[rows.length - 1].every((text) => text === null)) rows.pop();
    return structuredClone({ data: rows, meta });
};

async function mount(...args: Parameters<typeof mountPage>) {
    const grid = await mountPage(...args);
    const hand = handOn(grid.hot);
    return {
        ...grid,
        ...hand,
        /** Drags what is held by the tag or grip of one cell onto another. */
        drag: (from: [row: number, col: number], to: [row: number, col: number], half?: number) =>
            hand.drop(hand.grab(...from), ...to, half),
        column: (col: number) => page(grid.saved()).data.map((row) => row[col]),
        /** The words of a cell that are drawn underlined. */
        lines: (row: number, col: number) =>
            [...hand.td(row, col).querySelectorAll(".flow-run-u")].map((el) => el.textContent),
        undoable: () =>
            (
                grid.hot.getPlugin("undoRedo") as unknown as { isUndoAvailable(): boolean }
            ).isUndoAvailable(),
        /** Everything the page shows and holds, for this debater and a partner. */
        whole: () => ({
            saved: page(grid.saved()),
            partner: page(grid.partner()),
            labels: [AC2, BLOCK, AR1].map((col) => grid.labels(col, 6)),
            drifted: driftedSheetIds(useFlowStore.getState().round!),
        }),
    };
}

/** A block of one card beside the first of four arguments, and an answer to the last. */
const NUMBERED = {
    [AC2]: ["No link", null, "Link turn", "No impact", "Perm"],
    [BLOCK]: ["Link---Signaling", "Smith", "Turns case", null, "Perm fails"],
};
const NAMED: Record<string, CellMeta> = {
    [`0,${BLOCK}`]: { kind: "block", bold: true, block: "b1" },
    [`1,${BLOCK}`]: { card: true, block: "b1" },
};

describe("dragging a numbered block", () => {
    it("changes its number to the argument it lands beside, and no other answer's", async () => {
        const grid = await mount("offcase", NUMBERED, { meta: NAMED });
        expect(grid.labels(BLOCK, 5)).toEqual(["2AC #1.", null, "2AC #2.", null, "2AC #4."]);

        grid.drag([0, BLOCK], [3, BLOCK]);

        expect(grid.saved().data.map((row) => [row[AC2], row[BLOCK]])).toEqual([
            ["No link", null],
            ["Link turn", "Turns case"],
            ["No impact", "Link---Signaling"],
            [null, "Smith"],
            ["Perm", "Perm fails"],
        ]);
        expect(grid.labels(BLOCK, 5)).toEqual([null, "2AC #2.", "2AC #3.", null, "2AC #4."]);
        // The number is drawn, so nothing about it reaches the file or a partner.
        expect(grid.saved().meta).toEqual({
            [`2,${BLOCK}`]: NAMED[`0,${BLOCK}`],
            [`3,${BLOCK}`]: NAMED[`1,${BLOCK}`],
        });
        expect(page(grid.partner())).toEqual(page(grid.saved()));
    });

    it("does the same on case, where the 1NC is what is answered", async () => {
        const grid = await mount(
            "case",
            {
                [CASE.NC1]: ["No solvency", "Alt cause", "Circumvention"],
                [CASE.AC2]: ["Solvency---Ext", "Lee", null],
            },
            {
                meta: {
                    [`0,${CASE.AC2}`]: { kind: "block", block: "b1" },
                    [`1,${CASE.AC2}`]: { card: true, block: "b1" },
                },
            },
        );
        expect(grid.labels(CASE.AC2, 3)).toEqual(["1NC #1.", null, null]);

        grid.drag([0, CASE.AC2], [2, CASE.AC2]);

        expect(grid.labels(CASE.AC2, 4)).toEqual([null, null, "1NC #3.", null]);
    });

    it("numbers one card taken out of it by where the card lands", async () => {
        const grid = await mount("offcase", NUMBERED, { meta: NAMED });
        grid.drag([1, BLOCK], [3, BLOCK]);
        expect(grid.column(BLOCK)).toEqual([
            "Link---Signaling",
            "Turns case",
            "Smith",
            "Perm fails",
        ]);
        expect(grid.labels(BLOCK, 4)).toEqual(["2AC #1.", "2AC #2.", "2AC #3.", "2AC #4."]);
    });

    it("numbers a line added to an answer once it is dragged beside another argument", async () => {
        const grid = await mount("offcase", {
            [AC2]: ["No link", "Link turn", "No impact", "Perm"],
            [BLOCK]: ["Link is about signal", null, null, "Perm fails"],
        });
        act(() => grid.hot.selectCell(0, BLOCK));
        grid.run("cell.numberArg");
        act(() => grid.hot.setDataAtCell(1, BLOCK, "And empirics"));
        expect(grid.labels(BLOCK, 5)).toEqual(["2AC #1.", null, null, null, "2AC #4."]);

        grid.drag([1, BLOCK], [2, BLOCK]);
        expect(grid.labels(BLOCK, 5)).toEqual(["2AC #1.", null, "2AC #3.", null, "2AC #4."]);

        grid.run("edit.undo");
        expect(grid.labels(BLOCK, 5)).toEqual(["2AC #1.", null, null, null, "2AC #4."]);
        expect(grid.marks(1, BLOCK)).toEqual({ num: "=" });
    });

    it("takes a number set by hand along", async () => {
        const grid = await mount("offcase", NUMBERED, { meta: NAMED });
        act(() => grid.hot.selectCell(0, BLOCK));
        grid.run("number.set2");
        expect(grid.label(0, BLOCK)).toBe("2AC #2.");

        grid.drag([0, BLOCK], [3, BLOCK]);

        expect(grid.label(2, BLOCK)).toBe("2AC #2.");
        expect(grid.marks(2, BLOCK).num).toBe("2");
    });
});

describe("dragging an argument that was extended", () => {
    it("shows its new number on the extension, and its old one after an undo", async () => {
        const grid = await mount("offcase", {
            [AC2]: ["No link", "Link turn", "No impact"],
            [BLOCK]: ["Signal", "Turns case", "Extinction"],
        });
        act(() => grid.hot.selectCell(0, AC2));
        grid.run("cell.extend");
        const { id } = grid.marks(0, AC2);
        expect(id).toBeTruthy();
        expect(grid.labels(AR1, 3)).toEqual(["Extend 2AC #1:", null, null]);
        const before = grid.whole();

        grid.drag([0, AC2], [2, AC2], LOWER);

        expect(grid.column(AC2)).toEqual([null, "Link turn", "No impact", "No link"]);
        // The extension is where it was. Only its argument moved.
        expect(grid.labels(AR1, 4)).toEqual(["Extend 2AC #3:", null, null, null]);
        expect(grid.arrow(0, AR1)).toBeNull();
        expect(grid.marks(0, AR1).extendOf).toBe(id);
        expect(grid.marks(3, AC2).id).toBe(id);
        // The block's answers go by the same count.
        expect(grid.labels(BLOCK, 3)).toEqual([null, "2AC #1.", "2AC #2."]);
        expect(page(grid.partner())).toEqual(page(grid.saved()));

        grid.run("edit.undo");
        expect(grid.whole()).toEqual(before);
        // The extension itself is the step before.
        grid.run("edit.undo");
        expect(grid.column(AR1)).toEqual([null, null, null]);
    });

    it("keeps the label on the extension when that is what is dragged", async () => {
        const grid = await mount("offcase", { [AC2]: ["No link", "Link turn"], [BLOCK]: ["a"] });
        act(() => grid.hot.selectCell(1, AC2));
        grid.run("cell.extend");
        grid.drag([1, AR1], [4, AR1]);
        expect(grid.labels(AR1, 5)).toEqual([null, null, null, null, "Extend 2AC #2:"]);
    });
});

describe("dragging a cell with underlined words", () => {
    const TEXT = "The link is Smith 24";

    it("keeps the same words underlined, behind its new number", async () => {
        const grid = await mount(
            "offcase",
            { [AC2]: ["No link", "Link turn", "No impact"], [BLOCK]: [TEXT, null, null] },
            { meta: { [`0,${BLOCK}`]: underlined(TEXT, "link") } },
        );
        expect(grid.lines(0, BLOCK)).toEqual(["link"]);

        grid.drag([0, BLOCK], [2, BLOCK]);

        // The row it left still holds its argument, so it stays open.
        expect(grid.hot.getDataAtCell(2, BLOCK)).toBe(TEXT);
        expect(grid.lines(2, BLOCK)).toEqual(["link"]);
        expect(grid.lines(0, BLOCK)).toEqual([]);
        expect(grid.label(2, BLOCK)).toBe("2AC #3.");
        expect(grid.saved().meta).toEqual({ [`2,${BLOCK}`]: underlined(TEXT, "link") });
        expect(grid.partner().meta).toEqual(grid.saved().meta);

        const reopened = parseFlowFile(serializeFlow(useFlowStore.getState().round!));
        const { meta } = reopened.sheets.find((s) => s.id === grid.sheetId)!;
        expect(meta).toEqual(grid.saved().meta);
    });

    it("takes along what was typed and underlined in an editor still open on it", async () => {
        const grid = await mount("offcase", {
            [AC2]: ["No link", "Link turn"],
            [BLOCK]: ["The link", null],
        });
        act(() => {
            grid.hot.selectCell(0, BLOCK);
            const editor = grid.hot.getActiveEditor()!;
            editor.enableFullEditMode();
            editor.beginEditing();
        });
        const box = grid.hot.rootElement.querySelector<HTMLTextAreaElement>(
            "textarea.handsontableInput",
        )!;
        fireEvent.input(box, { target: { value: TEXT } });
        box.setSelectionRange(TEXT.indexOf("Smith"), TEXT.indexOf("Smith") + 5);
        grid.run("format.toggleUnderline");

        grid.drag([0, BLOCK], [1, BLOCK]);
        expect(grid.column(BLOCK)).toEqual([null, TEXT]);
        expect(grid.lines(1, BLOCK)).toEqual(["Smith"]);

        // The drag is one step and the typing is the one before it.
        grid.run("edit.undo");
        expect(grid.column(BLOCK)).toEqual([TEXT, null]);
        expect(grid.lines(0, BLOCK)).toEqual(["Smith"]);
        grid.run("edit.undo");
        expect(grid.column(BLOCK)).toEqual(["The link", null]);
        expect(grid.lines(0, BLOCK)).toEqual([]);
    });
});

describe("one undo", () => {
    const [TURN, SIGNAL] = ["Turn is backwards", "Link is about signal"];

    /** Something of everything: a block, links both ways, labels, a set number, formatted words. */
    const full = () =>
        mount(
            "offcase",
            {
                [NC1]: ["Uniqueness", "Link", "Impact", null],
                [AC2]: ["No link", "Link turn", "No impact", "Perm"],
                [BLOCK]: ["Link---Signaling", SIGNAL, null, TURN],
                [AR1]: ["No link", null, "No impact", null],
            },
            {
                meta: {
                    [`0,${AC2}`]: { id: "no-link", starred: true, ...underlined("No link", "No") },
                    [`1,${AC2}`]: { id: "turn", impact: true },
                    [`2,${AC2}`]: { id: "no-impact" },
                    [`0,${BLOCK}`]: { kind: "block", bold: true, block: "b1", num: "1-2" },
                    [`1,${BLOCK}`]: { card: true, block: "b1", ...underlined(SIGNAL, "signal") },
                    [`3,${BLOCK}`]: { replyTo: "turn", dropped: true, ...underlined(TURN, "Turn") },
                    [`0,${AR1}`]: { extended: true, extendOf: "no-link" },
                    [`2,${AR1}`]: { extended: true, extendOf: "no-impact", group: true },
                },
            },
        );

    it.each<[string, [number, number], [number, number], number?]>([
        ["a block", [0, BLOCK], [3, BLOCK], LOWER],
        ["a card out of a block", [1, BLOCK], [2, BLOCK]],
        ["an answer linked to its argument", [3, BLOCK], [2, BLOCK]],
        ["an argument that was extended and answered", [0, AC2], [3, AC2], LOWER],
        ["an argument an answer is linked to", [1, AC2], [3, AC2], LOWER],
        ["an extension", [2, AR1], [5, AR1]],
        ["an answer to another speech", [3, BLOCK], [1, AR1]],
    ])("puts back %s, with its marks, links and underlining", async (_, from, to, half) => {
        const grid = await full();
        const before = grid.whole();
        const lines = grid.lines(...from);

        grid.drag(from, to, half);
        const after = grid.whole();
        expect(after.saved).not.toEqual(before.saved);
        expect(after.partner).toEqual(after.saved);

        grid.run("edit.undo");
        expect(grid.whole()).toEqual(before);
        expect(grid.lines(...from)).toEqual(lines);
        expect(grid.undoable()).toBe(false);

        grid.run("edit.redo");
        expect(grid.whole()).toEqual(after);
    });

    it("leaves a link pointing at the argument wherever either end is dragged", async () => {
        const grid = await full();
        expect(grid.label(3, BLOCK)).toBe("2AC #2. dropped re: Link turn");
        grid.drag([1, AC2], [3, AC2], LOWER);
        const row = grid.column(BLOCK).indexOf(TURN);
        expect(grid.label(row, BLOCK)).toBe("2AC #4. dropped re: Link turn");
    });
});

describe("the number of a block dropped below a longer one", () => {
    const [LINK, TURN, LEE] = ["Link---Signaling", "Turn---Case", "Lee"];

    /**
     * A block beside the first argument that runs past it to the third, and
     * another at the bottom to put beside the fourth.
     */
    const long = () =>
        mount(
            "offcase",
            {
                [AC2]: ["No link", "Link turn", "No impact", "Perm", null, null, null],
                [BLOCK]: [LINK, "Smith", "Jones", null, null, TURN, LEE],
            },
            {
                meta: {
                    [`0,${BLOCK}`]: { kind: "block", block: "b1" },
                    [`1,${BLOCK}`]: { card: true, block: "b1" },
                    [`2,${BLOCK}`]: { card: true, block: "b1" },
                    [`5,${BLOCK}`]: { kind: "block", block: "b2" },
                    [`6,${BLOCK}`]: { card: true, block: "b2", ...underlined(LEE, "Lee") },
                },
            },
        );
    const match = () => act(() => useFlowStore.getState().setMatchDroppedAnswers(true));

    it("keeps the count, and writes nothing, until the setting is on", async () => {
        const grid = await long();
        grid.drag([5, BLOCK], [3, BLOCK]);
        expect(grid.column(BLOCK).slice(0, 5)).toEqual([LINK, "Smith", "Jones", TURN, LEE]);
        expect(grid.labels(BLOCK, 5)).toEqual(["2AC #1.", null, null, "2AC #2.", null]);
        expect(Object.values(grid.saved().meta).some((m) => m.replyTo || m.id)).toBe(false);
    });

    it("is the argument's with the setting on, for one undo, and for a partner", async () => {
        const grid = await long();
        match();
        const before = grid.whole();

        grid.drag([5, BLOCK], [3, BLOCK]);
        expect(grid.labels(BLOCK, 5)).toEqual(["2AC #1.", null, null, "2AC #4.", null]);
        expect(grid.marks(3, BLOCK).replyTo).toBe(grid.marks(3, AC2).id);
        expect(grid.lines(4, BLOCK)).toEqual(["Lee"]);
        const after = grid.whole();
        expect(after.partner).toEqual(after.saved);
        expect(after.drifted).toEqual([]);

        grid.run("edit.undo");
        expect(grid.whole()).toEqual(before);
        expect(grid.undoable()).toBe(false);
        grid.run("edit.redo");
        expect(grid.whole()).toEqual(after);
        grid.run("edit.undo");
        expect(grid.whole()).toEqual(before);
    });

    it("follows the argument, and changes again with the next drop", async () => {
        const grid = await long();
        match();
        grid.drag([5, BLOCK], [3, BLOCK]);

        // Their first argument goes to the end, so the fourth is the third.
        grid.drag([0, AC2], [3, AC2], LOWER);
        const row = () => grid.column(BLOCK).indexOf(TURN);
        expect(grid.label(row(), BLOCK)).toBe("2AC #3.");

        grid.drag([row(), BLOCK], [7, BLOCK]);
        // The count says so here, so nothing has to be written for it.
        expect(grid.label(row(), BLOCK)).toBe("2AC #4.");
        expect(grid.marks(row(), BLOCK)).toEqual({ kind: "block", block: "b2" });
    });

    it("stays the one set by hand", async () => {
        const grid = await long();
        match();
        act(() => grid.hot.selectCell(5, BLOCK));
        grid.run("number.set2");
        grid.drag([5, BLOCK], [3, BLOCK]);
        expect(grid.label(3, BLOCK)).toBe("2AC #2.");
        expect(grid.marks(3, BLOCK)).toEqual({ kind: "block", block: "b2", num: "2" });
    });

    it("is the argument's for an answer whose added line stayed behind", async () => {
        const grid = await mount("offcase", {
            [AC2]: ["No link", "Link turn", "No impact", "Perm"],
            [BLOCK]: ["a", "b", null, null],
        });
        match();
        act(() => grid.hot.selectCell(1, BLOCK));
        grid.run("cell.numberArg");
        act(() => grid.hot.setDataAtCell(2, BLOCK, "more of b"));

        grid.drag([1, BLOCK], [3, BLOCK]);
        expect(grid.column(BLOCK)).toEqual(["a", null, "more of b", "b"]);
        expect(grid.label(3, BLOCK)).toBe("2AC #4.");
    });

    it("is what a blank answer was linked to when that is what is filled", async () => {
        const grid = await mount(
            "offcase",
            {
                [AC2]: ["No link", "Link turn", "No impact"],
                [BLOCK]: ["a", null, null, null, "dropped"],
            },
            {
                meta: {
                    [`0,${AC2}`]: { id: "no-link" },
                    [`2,${BLOCK}`]: { replyTo: "no-link" },
                },
            },
        );
        match();
        grid.drag([4, BLOCK], [2, BLOCK]);
        expect(grid.marks(2, BLOCK)).toEqual({ replyTo: "no-link" });
        expect(grid.label(2, BLOCK)).toBe("2AC #1. re: No link");
    });
});
