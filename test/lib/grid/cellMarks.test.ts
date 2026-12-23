import Handsontable from "handsontable/base";
import { registerAllModules } from "handsontable/registry";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { applyMeta, collectMeta } from "@/components/flow/HotGrid";
import { hashText } from "@/lib/collab/hash";
import { marksForCopy, readMarks, writeMarks } from "@/lib/grid/cellMarks";
import { insertCell, shiftMetaDown } from "@/lib/grid/cellShift";
import { applyClip, holdClip, resetClip } from "@/lib/grid/clipMeta";
import { gridCol } from "@/lib/grid/colSpace";
import { extendRun } from "@/lib/grid/extendCells";
import {
    attachMetaUndo,
    onRedoStackChange,
    onUndoStackChange,
    resetMetaUndo,
    restoreMetaRedo,
    restoreMetaUndo,
    snapshotClasses,
} from "@/lib/grid/metaUndo";
import { beginMove, commitMove, nudge, revertMove } from "@/lib/grid/moveSession";
import type { CellMeta, CellSource } from "@/lib/model/flow";

registerAllModules();

const SRC: CellSource = {
    app: "cardmirror",
    token: "cmsrc1abc",
    key: "doc1|perm solves",
    title: "AT - Cap K",
};

/**
 * Every mark a cell can carry. `Required` is the point: a mark added to the
 * model does not compile here until it is listed, and once listed it has to
 * survive every carrier below.
 */
const EVERY: Required<Omit<CellMeta, "answers">> = {
    bold: true,
    highlight: true,
    card: true,
    group: true,
    kicked: true,
    extended: true,
    starred: true,
    impact: true,
    dropped: true,
    kind: "analytic",
    id: "argument-1",
    replyTo: "argument-0",
    extendOf: "argument-2",
    num: "2-3",
    block: "block-1",
    runs: { of: hashText("b"), at: [[0, 1, "u"]] },
    source: SRC,
};

const COL = gridCol(0);

let hot: Handsontable;

beforeEach(() => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    hot = new Handsontable(el, {
        data: [
            ["a", "v"],
            ["b", "w"],
            ["c", "x"],
            ["d", "y"],
            ["e", "z"],
        ],
        undo: true,
        licenseKey: "non-commercial-and-evaluation",
        afterUndoStackChange: onUndoStackChange,
        afterRedoStackChange: onRedoStackChange,
        afterUndo: () => restoreMetaUndo(hot),
        afterRedo: () => restoreMetaRedo(hot),
    });
});

afterEach(() => {
    revertMove();
    resetClip();
    resetMetaUndo();
    hot.destroy();
});

describe("readMarks", () => {
    it("reads a bare cell as no marks", () => {
        expect(readMarks(hot, 0, COL)).toEqual({});
    });

    it("reads decorations and provenance as one value", () => {
        hot.setCellMeta(0, 0, "className", "flow-highlight flow-bold");
        hot.setCellMeta(0, 0, "source", SRC);

        expect(readMarks(hot, 0, COL)).toEqual({ bold: true, highlight: true, source: SRC });
    });

    it("takes no mark from a setting of the whole table", () => {
        // What the React wrapper passes down, and every cell's meta inherits.
        hot.updateSettings({ id: "table-1", kind: "block" } as Handsontable.GridSettings);

        expect(readMarks(hot, 0, COL)).toEqual({});
    });

    it("hands back a value of its own, so changing it leaves the cell alone", () => {
        writeMarks(hot, 0, COL, { bold: true });

        readMarks(hot, 0, COL).kicked = true;

        expect(readMarks(hot, 0, COL)).toEqual({ bold: true });
    });
});

describe("writeMarks", () => {
    it("round-trips every mark", () => {
        writeMarks(hot, 0, COL, EVERY);

        expect(readMarks(hot, 0, COL)).toEqual(EVERY);
    });

    it("replaces what the cell held, so a mark left out is cleared", () => {
        writeMarks(hot, 0, COL, EVERY);

        writeMarks(hot, 0, COL, { bold: true });
        expect(readMarks(hot, 0, COL)).toEqual({ bold: true });

        writeMarks(hot, 0, COL, {});
        expect(readMarks(hot, 0, COL)).toEqual({});
    });

    it("leaves the cell's other settings alone", () => {
        hot.setCellMeta(0, 0, "readOnly", true);

        writeMarks(hot, 0, COL, {});

        expect(hot.getCellMeta(0, 0).readOnly).toBe(true);
    });
});

describe("marksForCopy", () => {
    it("keeps what the text is and drops what happened to the original", () => {
        expect(marksForCopy(EVERY)).toEqual({
            bold: true,
            highlight: true,
            card: true,
            group: true,
            starred: true,
            impact: true,
            kind: "analytic",
            block: "block-1",
            runs: EVERY.runs,
            source: SRC,
        });
    });

    it("leaves the marks it was given alone", () => {
        const marks: CellMeta = { bold: true, kicked: true };

        marksForCopy(marks);

        expect(marks).toEqual({ bold: true, kicked: true });
    });
});

/** Each takes the marks on row 1 of column 0 somewhere, and says where. */
const CARRIERS: [string, () => [row: number, col: number]][] = [
    [
        "a cell inserted above it",
        () => {
            hot.setDataAtCell(insertCell(hot, 0, COL));
            return [2, 0];
        },
    ],
    [
        "a paste that pushes it down",
        () => {
            shiftMetaDown(hot, { row: 0, col: COL, width: 1, height: 2 });
            return [3, 0];
        },
    ],
    [
        "a move",
        () => {
            beginMove(hot, { startRow: 1, endRow: 1, startCol: 0, endCol: 0 });
            nudge(2);
            commitMove();
            return [3, 0];
        },
    ],
    [
        "a cancelled move",
        () => {
            beginMove(hot, { startRow: 1, endRow: 1, startCol: 0, endCol: 0 });
            nudge(2);
            revertMove();
            return [1, 0];
        },
    ],
    [
        "a copy and paste",
        () => {
            holdClip(hot, [{ startRow: 1, startCol: 0, endRow: 1, endCol: 0 }], [["b"]]);
            writeMarks(hot, 1, COL, {});
            applyClip(hot, { row: 3, col: gridCol(1), width: 1, height: 1 });
            return [3, 1];
        },
    ],
    [
        "an undo",
        () => {
            const before = snapshotClasses(hot, [0]);
            hot.setDataAtCell(insertCell(hot, 0, COL));
            attachMetaUndo({ cols: [0], before, after: snapshotClasses(hot, [0]) });
            hot.getPlugin("undoRedo").undo();
            return [1, 0];
        },
    ],
    [
        "a redo",
        () => {
            const before = snapshotClasses(hot, [0]);
            hot.setDataAtCell(insertCell(hot, 0, COL));
            attachMetaUndo({ cols: [0], before, after: snapshotClasses(hot, [0]) });
            hot.getPlugin("undoRedo").undo();
            hot.getPlugin("undoRedo").redo();
            return [2, 0];
        },
    ],
    [
        "a row added above it",
        () => {
            hot.alter("insert_row_above", 0);
            return [2, 0];
        },
    ],
    [
        "a deleted row and its undo",
        () => {
            hot.alter("remove_row", 1);
            hot.getPlugin("undoRedo").undo();
            return [1, 0];
        },
    ],
    [
        "a save and a reopen",
        () => {
            const saved = collectMeta(hot);
            applyMeta(hot, {}, null);
            applyMeta(hot, saved, {});
            return [1, 0];
        },
    ],
];

describe("everything that carries a cell", () => {
    it.each(CARRIERS)("takes every mark along through %s", (_name, carry) => {
        writeMarks(hot, 1, COL, EVERY);

        const [row, col] = carry();

        for (let r = 0; r < hot.countRows(); r++) {
            for (let c = 0; c < hot.countCols(); c++) {
                const here = r === row && c === col;
                expect(readMarks(hot, r, gridCol(c)), `row ${r}, col ${c}`).toEqual(
                    here ? EVERY : {},
                );
            }
        }
    });

    it("takes only what a copy keeps through an extension", () => {
        writeMarks(hot, 1, COL, EVERY);

        hot.setDataAtCell(
            extendRun(hot, { sourceCol: COL, targetCol: gridCol(1), startRow: 1, height: 1 }),
        );

        expect(readMarks(hot, 1, COL)).toEqual(EVERY);
        // The arrow is the extension's own, not the original's.
        expect(readMarks(hot, 1, gridCol(1))).toEqual({
            ...marksForCopy(EVERY),
            extended: true,
            extendOf: EVERY.id,
        });
    });
});
