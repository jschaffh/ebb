import { describe, expect, it } from "vitest";

import {
    cellLabels,
    hasLabel,
    kindTag,
    namedCells,
    namedOnGrid,
    withLabel,
    withoutLabels,
    type NamedCell,
} from "@/lib/grid/labels";
import { makeFlowSheet, type CellMeta } from "@/lib/model/flow";

import { metaStore } from "../../support/fakeHot";

const HERE = { sheetId: "s1", row: 4 };

/** Answers every lookup with the one argument named "a1". */
const only =
    (cell: NamedCell) =>
    (id: string): NamedCell | undefined =>
        id === "a1" ? cell : undefined;

const nowhere = () => undefined;

const texts = (marks: CellMeta, find: (id: string) => NamedCell | undefined = nowhere) =>
    cellLabels(marks, HERE, find).map((label) => label.text);

describe("cellLabels", () => {
    it("draws nothing for a bare cell, or for marks that have their own drawing", () => {
        expect(texts({})).toEqual([]);
        expect(
            texts({ bold: true, highlight: true, card: true, group: true, kicked: true }),
        ).toEqual([]);
    });

    it("keeps one order however the marks were set", () => {
        const find = only({ sheetId: "s1", row: 1, col: 2, text: "No impact" });

        expect(texts({ replyTo: "a1", dropped: true, impact: true, starred: true }, find)).toEqual([
            "*",
            "!",
            "dropped",
            "re: No impact",
        ]);
    });

    it("leaves the reply text off an argument on the same row", () => {
        const find = only({ sheetId: "s1", row: 4, col: 2, text: "No impact" });

        expect(texts({ replyTo: "a1" }, find)).toEqual([]);
    });

    it("names an argument on another sheet even when the rows agree", () => {
        const find = only({ sheetId: "s2", row: 4, col: 2, text: "No impact" });

        expect(texts({ replyTo: "a1" }, find)).toEqual(["re: No impact"]);
    });

    it("draws no reply text when the argument is gone or blank", () => {
        expect(texts({ replyTo: "gone" })).toEqual([]);
        expect(
            texts({ replyTo: "a1" }, only({ sheetId: "s1", row: 1, col: 2, text: "  " })),
        ).toEqual([]);
    });

    it("names an argument by its first line, cut short at a word", () => {
        const find = only({
            sheetId: "s1",
            row: 1,
            col: 2,
            text: "Arms sales signal resolve to every ally in the region\nSmith 24",
        });

        expect(texts({ replyTo: "a1" }, find)).toEqual(["re: Arms sales signal resolve to..."]);
    });

    it("cuts an argument that is one long word", () => {
        const find = only({ sheetId: "s1", row: 1, col: 2, text: "x".repeat(60) });

        const [label] = texts({ replyTo: "a1" }, find);

        expect(label).toMatch(/^re: x+\.\.\.$/);
        expect(label.length).toBeLessThan(40);
    });
});

describe("kindTag", () => {
    it.each<[CellMeta, string | null]>([
        [{}, null],
        [{ card: true }, "CARD"],
        [{ kind: "analytic" }, "ANL"],
        [{ kind: "block" }, "BLK"],
        [{ kind: "hat" }, "HAT"],
        [{ kind: "pocket" }, "POC"],
        // Neither app writes both; a merge or a hand edit can.
        [{ card: true, kind: "analytic" }, "CARD"],
    ])("tags %o as %s", (marks, text) => {
        expect(kindTag(marks)?.text ?? null).toBe(text);
    });
});

describe("withLabel", () => {
    it("sets and clears a mark, leaving the marks it was given alone", () => {
        const marks: CellMeta = { bold: true };

        const starred = withLabel(marks, "starred", true);

        expect(starred).toEqual({ bold: true, starred: true });
        expect(hasLabel(starred, "starred")).toBe(true);
        expect(withLabel(starred, "starred", false)).toEqual({ bold: true });
        expect(marks).toEqual({ bold: true });
    });

    it("makes a cell a card or an analytic, never both", () => {
        const card = withLabel({ starred: true, kind: "analytic" }, "card", true);
        expect(card).toEqual({ starred: true, card: true });

        const analytic = withLabel(card, "analytic", true);
        expect(analytic).toEqual({ starred: true, kind: "analytic" });
        expect(hasLabel(analytic, "analytic")).toBe(true);
        expect(withLabel(analytic, "analytic", false)).toEqual({ starred: true });
    });

    it("does not read a block as an analytic", () => {
        expect(hasLabel({ kind: "block" }, "analytic")).toBe(false);
    });
});

describe("withoutLabels", () => {
    it("removes every label, extend, card and kicked, and leaves the rest", () => {
        const source = { app: "cardmirror", token: "t" };

        expect(
            withoutLabels({
                bold: true,
                highlight: true,
                group: true,
                source,
                id: "a1",
                starred: true,
                impact: true,
                dropped: true,
                kind: "analytic",
                replyTo: "a0",
                extended: true,
                card: true,
                kicked: true,
            }),
        ).toEqual({ bold: true, highlight: true, group: true, source, id: "a1" });
    });

    it("leaves what a file says a cell is, which is not a label", () => {
        expect(withoutLabels({ kind: "block", starred: true })).toEqual({ kind: "block" });
    });
});

describe("namedOnGrid", () => {
    it("reads the grid as it stands, counting columns past the inert ones", () => {
        const meta = metaStore([["1,2", { flowId: "a1" }]]);
        const data = [
            [null, "perm", "link"],
            [null, null, "turn"],
        ];
        const grid = {
            countRows: () => 2,
            countCols: () => 3,
            getDataAtCell: (r: number, c: number) => data[r][c],
            getCellMeta: meta.getCellMeta,
            setCellMeta: meta.setCellMeta,
        };

        expect([...namedOnGrid(grid, "s1", 1)]).toEqual([
            ["a1", { sheetId: "s1", row: 1, col: 1, text: "turn" }],
        ]);
    });
});

describe("namedCells", () => {
    it("finds every cell with an id, with where it is and what it says", () => {
        const sheet = makeFlowSheet({ title: "1.", group: "aff", order: 0 });
        sheet.data = [["perm", "link"], [null]];
        sheet.meta = { "0,1": { id: "a1" }, "1,0": { id: "a2" }, "0,0": { bold: true } };

        const found = namedCells([sheet]);

        expect(found.get("a1")).toEqual({ sheetId: sheet.id, row: 0, col: 1, text: "link" });
        expect(found.get("a2")).toEqual({ sheetId: sheet.id, row: 1, col: 0, text: "" });
        expect(found.size).toBe(2);
    });
});
