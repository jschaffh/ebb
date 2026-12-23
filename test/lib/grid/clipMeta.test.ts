import Handsontable from "handsontable/base";
import { registerAllModules } from "handsontable/registry";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readMarks, writeMarks } from "@/lib/grid/cellMarks";
import { applyClip, clipMatches, holdClip, resetClip } from "@/lib/grid/clipMeta";
import { CARD_CLASS } from "@/lib/grid/codec";
import { gridCol } from "@/lib/grid/colSpace";
import type { CellSource } from "@/lib/model/flow";

registerAllModules();

const SRC: CellSource = { app: "cardmirror", token: "t", key: "k" };

describe("clipMeta", () => {
    let hot: Handsontable;

    beforeEach(() => {
        resetClip();
        const el = document.createElement("div");
        document.body.appendChild(el);
        hot = new Handsontable(el, {
            data: [
                ["Card", "plain", ""],
                ["", "", ""],
                ["", "", ""],
                ["", "", ""],
            ],
            licenseKey: "non-commercial-and-evaluation",
        });
        hot.setCellMeta(0, 0, "className", CARD_CLASS);
        hot.setCellMeta(0, 0, "source", SRC);
    });

    afterEach(() => hot.destroy());

    const cls = (r: number, c: number) => hot.getCellMeta(r, c).className;
    const at = (row: number, col: number, width: number, height: number) => ({
        row,
        col: gridCol(col),
        width,
        height,
    });
    const range = { startRow: 0, startCol: 0, endRow: 0, endCol: 1 };

    it("lays a copied card back down where its text is pasted", () => {
        holdClip(hot, [range], [["Card", "plain"]]);
        hot.setCellMeta(2, 1, "className", CARD_CLASS);
        expect(clipMatches([["Card", "plain"]])).toBe(true);

        expect(applyClip(hot, at(2, 0, 2, 1))).toEqual([
            [2, 0],
            [2, 1],
        ]);
        expect(cls(2, 0)).toBe(CARD_CLASS);
        expect(hot.getCellMeta(2, 0).source).toEqual(SRC);
        expect(cls(2, 1)).toBe("");
    });

    it("survives a cut clearing the source cells", () => {
        holdClip(hot, [range], [["Card", "plain"]]);
        hot.setCellMeta(0, 0, "className", "");
        applyClip(hot, at(3, 0, 2, 1));
        expect(cls(3, 0)).toBe(CARD_CLASS);
    });

    it("does not match text that came from elsewhere", () => {
        holdClip(hot, [range], [["Card", "plain"]]);
        expect(clipMatches([["Card", "other"]])).toBe(false);
        expect(clipMatches([["Card"]])).toBe(false);
    });

    it("treats null and empty cells as the same text", () => {
        holdClip(hot, [{ ...range, endCol: 2 }], [["Card", "plain", null]]);
        expect(clipMatches([["Card", "plain", ""]])).toBe(true);
    });

    it("repeats across a larger selection and skips read-only cells", () => {
        holdClip(hot, [{ ...range, endCol: 0 }], [["Card"]]);
        hot.setCellMeta(2, 0, "readOnly", true);
        applyClip(hot, at(1, 0, 1, 3));
        expect(cls(1, 0)).toBe(CARD_CLASS);
        expect(cls(2, 0)).toBeFalsy();
        expect(cls(3, 0)).toBe(CARD_CLASS);
    });

    it("holds nothing for a multi-range copy", () => {
        holdClip(hot, [range, range], [["Card", "plain"]]);
        expect(clipMatches([["Card", "plain"]])).toBe(false);
    });

    describe("a cell another one points at", () => {
        const named = { startRow: 0, startCol: 0, endRow: 0, endCol: 0 };
        const marks = (r: number, c: number) => readMarks(hot, r, gridCol(c));

        beforeEach(() => {
            writeMarks(hot, 0, gridCol(0), { starred: true, id: "a1" });
            holdClip(hot, [named], [["Card"]]);
        });

        it("keeps its name through a cut, so its answers follow it", () => {
            writeMarks(hot, 0, gridCol(0), {});

            applyClip(hot, at(2, 0, 1, 1));

            expect(marks(2, 0)).toEqual({ starred: true, id: "a1" });
        });

        it("gives a copy no name, because no two cells may share one", () => {
            applyClip(hot, at(2, 0, 1, 1));

            expect(marks(0, 0)).toEqual({ starred: true, id: "a1" });
            expect(marks(2, 0)).toEqual({ starred: true });
        });

        it("names only the first cell of a cut pasted over several", () => {
            writeMarks(hot, 0, gridCol(0), {});

            applyClip(hot, at(1, 0, 1, 2));

            expect(marks(1, 0)).toEqual({ starred: true, id: "a1" });
            expect(marks(2, 0)).toEqual({ starred: true });
        });

        it("keeps its name when it is pasted over itself", () => {
            applyClip(hot, at(0, 0, 1, 1));

            expect(marks(0, 0)).toEqual({ starred: true, id: "a1" });
        });

        it("gives up its name when another sheet holds it", () => {
            writeMarks(hot, 0, gridCol(0), {});

            applyClip(hot, at(2, 0, 1, 1), (id) => id === "a1");

            expect(marks(2, 0)).toEqual({ starred: true });
        });
    });

    describe("a block", () => {
        const both = { startRow: 0, startCol: 0, endRow: 1, endCol: 0 };
        const block = (r: number, c: number) => readMarks(hot, r, gridCol(c)).block;

        beforeEach(() => {
            hot.setDataAtCell(1, 0, "Smith");
            writeMarks(hot, 0, gridCol(0), { kind: "block", block: "b1" });
            writeMarks(hot, 1, gridCol(0), { card: true, block: "b1" });
        });

        it("stays the same block through a cut", () => {
            holdClip(hot, [both], [["Card"], ["Smith"]]);
            for (const row of [0, 1]) writeMarks(hot, row, gridCol(0), {});

            applyClip(hot, at(2, 1, 1, 2));

            expect([block(2, 1), block(3, 1)]).toEqual(["b1", "b1"]);
        });

        it("is a block of its own when it is copied, and each time it is repeated", () => {
            holdClip(hot, [both], [["Card"], ["Smith"]]);

            applyClip(hot, at(0, 1, 2, 2));

            const names = [block(0, 1), block(0, 2)];
            expect([block(1, 1), block(1, 2)]).toEqual(names);
            expect(new Set([...names, "b1", undefined]).size).toBe(4);
        });

        it("does not keep hold of a card that was cut out of it", () => {
            const card = { startRow: 1, startCol: 0, endRow: 1, endCol: 0 };
            holdClip(hot, [card], [["Smith"]]);
            writeMarks(hot, 1, gridCol(0), {});

            applyClip(hot, at(3, 0, 1, 1));

            expect(readMarks(hot, 3, gridCol(0))).toEqual({ card: true });
        });
    });
});
