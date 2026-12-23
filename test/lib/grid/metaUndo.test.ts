import Handsontable from "handsontable/base";
import { registerAllModules } from "handsontable/registry";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readMarks, writeMarks } from "@/lib/grid/cellMarks";
import { insertCell } from "@/lib/grid/cellShift";
import { gridCol } from "@/lib/grid/colSpace";
import {
    attachMetaUndo,
    onRedoStackChange,
    onUndoStackChange,
    pushMarksUndo,
    rebaseUndoStacks,
    resetMetaUndo,
    restoreMetaRedo,
    restoreMetaUndo,
    snapshotClasses,
    type UndoPluginLike,
} from "@/lib/grid/metaUndo";
import type { CellMeta, CellSource } from "@/lib/model/flow";

import { fakeGrid } from "../../support/fakeHot";

const SRC: CellSource = { app: "cardmirror", token: "cmsrc1abc", key: "doc1|perm solves" };

registerAllModules();

/**
 * Handsontable's undo stack records setDataAtCell and ignores setCellMeta, so
 * the module rides the documented undo hooks on a real grid rather than a stub.
 */
describe("metaUndo on a live grid", () => {
    let hot: Handsontable | null = null;

    beforeEach(() => {
        resetMetaUndo();
    });
    afterEach(() => {
        hot?.destroy();
        hot = null;
        resetMetaUndo();
    });

    function makeHot() {
        const el = document.createElement("div");
        document.body.appendChild(el);
        hot = new Handsontable(el, {
            data: [["a"], ["b"], ["c"]],
            undo: true,
            licenseKey: "non-commercial-and-evaluation",
            afterUndoStackChange: onUndoStackChange,
            afterRedoStackChange: onRedoStackChange,
            afterUndo: () => restoreMetaUndo(hot!),
            afterRedo: () => restoreMetaRedo(hot!),
        });
        return hot;
    }

    /** What commands.runInsertCell does, minus the store plumbing. */
    function doInsert(h: Handsontable, row: number, col: number) {
        const before = snapshotClasses(h, [col]);
        h.setDataAtCell(insertCell(h, row, gridCol(col)));
        attachMetaUndo({ cols: [col], before, after: snapshotClasses(h, [col]) });
    }

    it("returns a decoration to its cell when the insert that moved it is undone", () => {
        const h = makeHot();
        h.setCellMeta(1, 0, "className", "flow-bold");

        doInsert(h, 1, 0);
        expect(h.getDataAtCell(2, 0)).toBe("b");
        expect(h.getCellMeta(2, 0).className).toBe("flow-bold");

        h.getPlugin("undoRedo").undo();

        expect(h.getDataAtCell(1, 0)).toBe("b");
        expect(h.getCellMeta(1, 0).className).toBe("flow-bold");
        expect(h.getCellMeta(2, 0).className).toBe("");
    });

    it("re-applies the decoration on redo", () => {
        const h = makeHot();
        h.setCellMeta(1, 0, "className", "flow-bold");

        doInsert(h, 1, 0);
        h.getPlugin("undoRedo").undo();
        h.getPlugin("undoRedo").redo();

        expect(h.getDataAtCell(2, 0)).toBe("b");
        expect(h.getCellMeta(2, 0).className).toBe("flow-bold");
        expect(h.getCellMeta(1, 0).className).toBe("");
    });

    it("leaves an unattached action alone", () => {
        const h = makeHot();
        h.setCellMeta(0, 0, "className", "flow-bold");

        h.setDataAtCell(0, 0, "z");
        h.getPlugin("undoRedo").undo();

        expect(h.getDataAtCell(0, 0)).toBe("a");
        expect(h.getCellMeta(0, 0).className).toBe("flow-bold");
    });

    it("returns provenance to its cell when the insert that moved it is undone", () => {
        const h = makeHot();
        h.setCellMeta(1, 0, "source", SRC);

        doInsert(h, 1, 0);
        expect(h.getCellMeta(2, 0).source).toEqual(SRC);
        expect(h.getCellMeta(1, 0).source).toBeUndefined();

        h.getPlugin("undoRedo").undo();

        expect(h.getDataAtCell(1, 0)).toBe("b");
        expect(h.getCellMeta(1, 0).source).toEqual(SRC);
        expect(h.getCellMeta(2, 0).source).toBeUndefined();
    });

    it("re-applies provenance on redo", () => {
        const h = makeHot();
        h.setCellMeta(1, 0, "className", "flow-card");
        h.setCellMeta(1, 0, "source", SRC);

        doInsert(h, 1, 0);
        h.getPlugin("undoRedo").undo();
        h.getPlugin("undoRedo").redo();

        expect(h.getDataAtCell(2, 0)).toBe("b");
        expect(h.getCellMeta(2, 0).className).toBe("flow-card");
        expect(h.getCellMeta(2, 0).source).toEqual(SRC);
        expect(h.getCellMeta(1, 0).className).toBe("");
        expect(h.getCellMeta(1, 0).source).toBeUndefined();
    });

    describe("a step that changes marks and no text", () => {
        const COL = gridCol(0);

        /** What the label commands do, minus the store plumbing. */
        function mark(h: Handsontable, row: number, after: CellMeta) {
            const before = readMarks(h, row, COL);
            writeMarks(h, row, COL, after);
            pushMarksUndo(h, [{ row, col: COL, before, after }]);
        }

        it("is one undo step of its own", () => {
            const h = makeHot();
            h.setDataAtCell(0, 0, "typed");
            mark(h, 0, { starred: true });
            const undo = h.getPlugin("undoRedo");

            undo.undo();
            expect(readMarks(h, 0, COL)).toEqual({});
            expect(h.getDataAtCell(0, 0)).toBe("typed");

            undo.redo();
            expect(readMarks(h, 0, COL)).toEqual({ starred: true });

            undo.undo();
            undo.undo();
            expect(h.getDataAtCell(0, 0)).toBe("a");
        });

        it("puts the cursor back on the cell it changed", () => {
            const h = makeHot();
            mark(h, 1, { starred: true });
            h.selectCell(0, 0);

            h.getPlugin("undoRedo").undo();

            expect(h.getSelectedLast()).toEqual([1, 0, 1, 0]);
        });

        it("leaves alone a mark something else has set on the cell since", () => {
            const h = makeHot();
            mark(h, 0, { starred: true });
            // A send links the cell without a step of its own.
            writeMarks(h, 0, COL, { starred: true, source: SRC });

            h.getPlugin("undoRedo").undo();

            expect(readMarks(h, 0, COL)).toEqual({ source: SRC });
        });

        it("follows its cell when a partner opens a row above it", () => {
            const h = makeHot();
            mark(h, 1, { starred: true });
            // What a partner's insert does to the grid, which pushes no action.
            writeMarks(h, 1, COL, {});
            writeMarks(h, 2, COL, { starred: true });
            rebaseUndoStacks(h.getPlugin("undoRedo") as unknown as UndoPluginLike, {
                kind: "insertRow",
                at: 0,
                amount: 1,
                scope: { kind: "row" },
            });

            h.getPlugin("undoRedo").undo();

            expect(readMarks(h, 2, COL)).toEqual({});
        });

        it("does nothing on a grid that keeps no history", () => {
            const change = { row: 0, col: 0, before: {}, after: { starred: true } };

            expect(() => pushMarksUndo(fakeGrid([["a"]]), [change])).not.toThrow();
        });
    });

    it("names each cell whose marks an undo or a redo changed", () => {
        const h = makeHot();
        const named: [number, number][] = [];
        h.updateSettings({
            afterUndo: () => restoreMetaUndo(h, (row, col) => named.push([row, col])),
            afterRedo: () => restoreMetaRedo(h, (row, col) => named.push([row, col])),
        });
        h.setCellMeta(1, 0, "className", "flow-bold");
        doInsert(h, 1, 0);

        h.getPlugin("undoRedo").undo();
        expect(named).toEqual([
            [1, 0],
            [2, 0],
        ]);

        named.length = 0;
        h.getPlugin("undoRedo").redo();
        expect(named).toEqual([
            [1, 0],
            [2, 0],
        ]);
    });
});

describe("snapshotClasses", () => {
    it("records only the decorated cells of the named columns", () => {
        const grid = {
            countRows: () => 3,
            countCols: () => 2,
            getDataAtCell: () => null,
            getCellMeta: (r: number, c: number) =>
                r === 1 && c === 0 ? { className: "flow-bold" } : { className: "" },
            setCellMeta: () => {},
        };

        expect(snapshotClasses(grid, [0, 1])).toEqual([[1, 0, { bold: true }]]);
    });

    it("records a sourced cell even when it carries no decoration", () => {
        const grid = {
            countRows: () => 2,
            countCols: () => 1,
            getDataAtCell: () => null,
            getCellMeta: (r: number) => (r === 1 ? { source: SRC } : {}),
            setCellMeta: () => {},
        };

        expect(snapshotClasses(grid, [0])).toEqual([[1, 0, { source: SRC }]]);
    });
});
