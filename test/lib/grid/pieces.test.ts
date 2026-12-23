import { describe, expect, it } from "vitest";

import { gridCol } from "@/lib/grid/colSpace";
import { inPiece, pieceAt, planDrop, rekeyBlocks, spotAt, stopsIn } from "@/lib/grid/pieces";
import { sheetGrid, type SheetGrid } from "@/lib/grid/sheetGrid";
import type { CellMeta } from "@/lib/model/flow";

const ARG = gridCol(0);
const ANS = gridCol(1);

const page = (data: (string | null)[][], meta: Record<string, CellMeta> = {}) =>
    sheetGrid({ data, meta }, data[0].length);

/** Their arguments in the first column, and a three-card block of mine beside the second. */
const flow = () =>
    page(
        [
            ["1. No link", "typed"],
            ["2. Turn", "Link---Signaling"],
            [null, "Smith"],
            [null, "Jones"],
            ["3. No impact", null],
            ["4. Perm", "perm fails"],
        ],
        {
            "1,1": { kind: "block", block: "b1", bold: true },
            "2,1": { card: true, block: "b1" },
            "3,1": { card: true, block: "b1" },
        },
    );

const held = (from: SheetGrid, row: number, col = ANS) => ({
    from,
    piece: pieceAt(from, row, col)!,
});

describe("what a piece is", () => {
    it("is the whole block from its heading", () => {
        const piece = pieceAt(flow(), 1, ANS)!;
        expect(piece.rows).toEqual([1, 2, 3]);
        expect(piece.cols).toEqual([ANS]);
    });

    it("is one card from inside the block", () => {
        expect(pieceAt(flow(), 2, ANS)!.rows).toEqual([2]);
    });

    it("takes what sits between a block's cards along with it", () => {
        const grid = page([["Link"], ["Smith"], [null], ["typed inside"], ["Jones"], ["after"]], {
            "0,0": { kind: "block", block: "b1" },
            "1,0": { card: true, block: "b1" },
            "4,0": { card: true, block: "b1" },
        });
        expect(pieceAt(grid, 0, ARG)!.rows).toEqual([0, 1, 2, 3, 4]);
    });

    it("brings the blank rows named as part of the block, at its end too", () => {
        const grid = page([["Link"], ["Smith"], [null], [null], ["after"]], {
            "0,0": { kind: "block", block: "b1" },
            "1,0": { card: true, block: "b1" },
            "2,0": { block: "b1", num: "=" },
        });
        expect(pieceAt(grid, 0, ARG)!.rows).toEqual([0, 1, 2]);
        // On its own a card is still only itself.
        expect(pieceAt(grid, 1, ARG)!.rows).toEqual([1]);
    });

    it("stops a block where another one starts", () => {
        const grid = page([["Link"], ["Smith"], ["Impact"], ["Jones"], ["loose"]], {
            "0,0": { kind: "block", block: "b1" },
            "1,0": { card: true, block: "b1" },
            "2,0": { kind: "block", block: "b2" },
            "3,0": { card: true, block: "b2" },
        });
        expect(pieceAt(grid, 0, ARG)!.rows).toEqual([0, 1]);
        expect(pieceAt(grid, 2, ARG)!.rows).toEqual([2, 3]);
    });

    it("is one cell for anything typed, and nothing for a blank cell", () => {
        expect(pieceAt(flow(), 0, ANS)!.rows).toEqual([0]);
        expect(pieceAt(flow(), 4, ANS)).toBeNull();
    });

    it("is every selected cell, in order, when the grabbed one is among them", () => {
        const picked = [
            { startRow: 5, endRow: 5, startCol: 1, endCol: 1 },
            { startRow: 0, endRow: 0, startCol: 1, endCol: 1 },
        ];
        expect(pieceAt(flow(), 5, ANS, picked)!.rows).toEqual([0, 5]);
        // A cell outside the selection is grabbed on its own.
        expect(pieceAt(flow(), 2, ANS, picked)!.rows).toEqual([2]);
    });

    it("keeps the shape of a selection that spans speeches", () => {
        const piece = pieceAt(flow(), 0, ARG, [
            { startRow: 0, endRow: 1, startCol: 0, endCol: 1 },
        ])!;
        // The block's heading is in it, so its cards come too.
        expect(piece.rows).toEqual([0, 1, 2, 3]);
        expect(piece.cols).toEqual([ARG, ANS]);
        expect(inPiece(piece, 2, ANS)).toBe(true);
        expect(inPiece(piece, 2, ARG)).toBe(false);
    });

    it("leaves the blank ends of a selection behind", () => {
        const piece = pieceAt(flow(), 5, ANS, [
            { startRow: 4, endRow: 9, startCol: 1, endCol: 1 },
        ])!;
        expect(piece.rows).toEqual([5]);
    });
});

describe("where a drop is allowed", () => {
    it("is beside whatever is on the row, over a blank cell", () => {
        const grid = flow();
        expect(spotAt(held(grid, 0), grid, 4, ANS, true)).toEqual({
            row: 4,
            col: ANS,
            under: false,
        });
    });

    it("is above or below a cell with text, by the half pointed at", () => {
        const grid = flow();
        expect(spotAt(held(grid, 0), grid, 5, ANS, false)).toEqual({
            row: 5,
            col: ANS,
            under: false,
        });
        expect(spotAt(held(grid, 0), grid, 5, ANS, true)).toEqual({
            row: 6,
            col: ANS,
            under: true,
        });
    });

    it("is nowhere on the piece itself, or at either edge of it", () => {
        const grid = flow();
        const block = held(grid, 1);
        expect(spotAt(block, grid, 2, ANS, false)).toBeNull();
        expect(spotAt(block, grid, 0, ANS, true)).toBeNull();
        const typed = held(grid, 0);
        expect(spotAt(typed, grid, 1, ANS, false)).toBeNull();
    });

    it("is never inside another block for a block, and goes to its nearer end", () => {
        const grid = page([["Link"], ["Smith"], ["Jones"], ["Lee"], ["Impact"], ["Kim"]], {
            "0,0": { kind: "block", block: "b1" },
            "1,0": { card: true, block: "b1" },
            "2,0": { card: true, block: "b1" },
            "3,0": { card: true, block: "b1" },
            "4,0": { kind: "block", block: "b2" },
            "5,0": { card: true, block: "b2" },
        });
        const second = held(grid, 4, ARG);
        expect(spotAt(second, grid, 1, ARG, false)).toEqual({ row: 0, col: ARG, under: false });
        // The far end of the first block is where the second already is.
        expect(spotAt(second, grid, 2, ARG, true)).toBeNull();
        // One card may go in.
        const card = held(grid, 5, ARG);
        expect(spotAt(card, grid, 1, ARG, true)).toEqual({ row: 2, col: ARG, under: true });
    });

    it("is not off the side of the sheet", () => {
        const grid = flow();
        const both = {
            from: grid,
            piece: pieceAt(grid, 5, ARG, [{ startRow: 5, endRow: 5, startCol: 0, endCol: 1 }])!,
        };
        expect(spotAt(both, grid, 8, ANS, false)).toBeNull();
        // Grabbed by its second column, its first lands one to the left.
        expect(spotAt(both, grid, 8, ANS, false, 1)).toEqual({ row: 8, col: ARG, under: false });
        expect(spotAt(both, grid, 8, ARG, false, 1)).toBeNull();
    });
});

describe("planning a drop", () => {
    const rows = (from: SheetGrid, row: number, spot: [number, boolean], to = from) =>
        planDrop(held(from, row), to, { row: spot[0], col: ANS, under: spot[1] }, ARG).map(
            ({ to: at, opens }) => (opens ? `open ${at}` : at),
        );

    it("uses the blank cells that are there", () => {
        expect(rows(flow(), 1, [8, false])).toEqual([8, 9, 10]);
    });

    it("opens rows rather than run a block past their next argument", () => {
        // Row 4 is their third argument and row 5 is their fourth.
        expect(rows(flow(), 1, [4, false])).toEqual([4, "open 5", "open 5"]);
    });

    it("opens a row for a card put under an answer, so it stays in that answer", () => {
        const to = page([
            ["1.", "mine"],
            ["2.", null],
        ]);
        expect(rows(flow(), 2, [1, true], to)).toEqual(["open 1"]);
        // Pointed at the blank cell itself, it answers what is beside it.
        expect(rows(flow(), 2, [1, false], to)).toEqual([1]);
    });

    it("counts the cells the piece leaves as room", () => {
        const grid = page([
            ["1.", null],
            [null, "a"],
            [null, "b"],
        ]);
        const both = {
            from: grid,
            piece: pieceAt(grid, 1, ANS, [{ startRow: 1, endRow: 2, startCol: 1, endCol: 1 }])!,
        };
        expect(
            planDrop(both, grid, { row: 0, col: ANS, under: false }, ARG).map((r) => r.opens),
        ).toEqual([false, false]);
    });

    it("does not split their block or their group to make room", () => {
        const to = page(
            [
                ["Their block", null],
                ["Their card", null],
                ["g1", null],
                ["g2", null],
            ],
            {
                "0,0": { kind: "block", block: "t1" },
                "1,0": { card: true, block: "t1" },
                "2,0": { group: true },
                "3,0": { group: true },
            },
        );
        expect(rows(flow(), 1, [0, false], to)).toEqual([0, 1, "open 2"]);
        expect(rows(flow(), 1, [2, false], to)).toEqual([2, 3, 4]);
    });

    it("takes a card out of its block unless it is dropped inside it", () => {
        const grid = flow();
        const marksAt = (row: number, under: boolean) =>
            planDrop(held(grid, 2), grid, { row, col: ANS, under }, ARG)[0].cells[0].marks;
        expect(marksAt(8, false)).toEqual([{ card: true, block: "b1" }, { card: true }]);
        // Right under the last card is outside it, right under the heading is in it.
        expect(marksAt(4, true)?.[1]).toEqual({ card: true });
        expect(marksAt(2, true)).toBeUndefined();
    });

    it("puts what is dropped inside a block in the block", () => {
        const grid = flow();
        const [row] = planDrop(held(grid, 0), grid, { row: 2, col: ANS, under: true }, ARG);
        expect(row.cells[0].marks).toEqual([{}, { block: "b1" }]);
    });

    it("keeps a moved block's own name, and gives it a new one beside its twin", () => {
        const grid = flow();
        const plan = (to: SheetGrid) =>
            planDrop(held(grid, 1), to, { row: 8, col: ANS, under: false }, ARG);
        expect(plan(grid).every((row) => row.cells[0].marks === undefined)).toBe(true);

        const names = plan(flow()).map((row) => row.cells[0].marks?.[1].block);
        expect(new Set(names).size).toBe(1);
        expect(names[0]).toBeTruthy();
        expect(names[0]).not.toBe("b1");
    });

    it("hands the link on a blank answer to what is dropped on it", () => {
        const grid = page(
            [
                ["1.", null],
                [null, null],
                [null, "mine"],
            ],
            {
                "0,1": { replyTo: "arg" },
            },
        );
        const [row] = planDrop(held(grid, 2), grid, { row: 0, col: ANS, under: false }, ARG);
        expect(row.cells[0].marks).toEqual([{}, { replyTo: "arg" }]);
    });

    it("hands the number of a blank answer to what is dropped on it, unless it has its own", () => {
        const drop = (blank: CellMeta, mine: CellMeta) => {
            const grid = page(
                [
                    ["1.", "above"],
                    ["2.", null],
                    [null, null],
                    [null, "mine"],
                ],
                {
                    "1,1": blank,
                    "3,1": mine,
                },
            );
            const [row] = planDrop(held(grid, 3), grid, { row: 1, col: ANS, under: false }, ARG);
            return row.cells[0].marks?.[1] ?? mine;
        };
        expect(drop({ num: "=" }, {})).toEqual({ num: "=" });
        expect(drop({ num: "=" }, { num: "7" })).toEqual({ num: "7" });
        expect(drop({ num: "=" }, { replyTo: "arg" })).toEqual({ replyTo: "arg" });
        // A link decides the number, as it does when one is made with a key.
        expect(drop({ replyTo: "arg" }, { num: "7" })).toEqual({ replyTo: "arg" });
    });

    it("takes a cell out of the answer above it once it is beside an argument", () => {
        const marks = { num: "=", starred: true };
        const grid = page(
            [
                ["1.", "a"],
                [null, "same answer"],
                ["2.", null],
            ],
            { "1,1": marks },
        );
        const at = (row: number, under: boolean) =>
            planDrop(held(grid, 1), grid, { row, col: ANS, under }, ARG)[0].cells[0].marks;
        expect(at(2, false)).toEqual([marks, { starred: true }]);
        // Right under another answer it is part of that one.
        expect(at(1, true)).toBeUndefined();
    });

    it("keeps the cells of an answer together when they move together", () => {
        const grid = page(
            [
                ["1.", "a"],
                [null, "b"],
                ["2.", null],
                [null, null],
            ],
            {
                "1,1": { num: "=" },
            },
        );
        const both = {
            from: grid,
            piece: pieceAt(grid, 0, ANS, [{ startRow: 0, endRow: 1, startCol: 1, endCol: 1 }])!,
        };
        const rows = planDrop(both, grid, { row: 2, col: ANS, under: false }, ARG);
        expect(rows.map((row) => row.cells[0].marks)).toEqual([undefined, undefined]);
    });

    it("carries a number set by hand, wherever it goes", () => {
        const grid = page(
            [
                ["1.", "a"],
                ["2.", null],
            ],
            { "0,1": { num: "2-3" } },
        );
        const [row] = planDrop(held(grid, 0), grid, { row: 1, col: ANS, under: false }, ARG);
        expect(row.cells[0].marks).toBeUndefined();
    });
});

describe("the places a piece can go from the keyboard", () => {
    it("runs down the column, one stop for each place it can land", () => {
        const grid = flow();
        expect(stopsIn(held(grid, 1), grid, ANS)).toEqual([
            { row: 0, col: ANS, under: false },
            null,
            { row: 4, col: ANS, under: false },
            { row: 6, col: ANS, under: true },
            { row: 6, col: ANS, under: false },
        ]);
    });
});

describe("rekeyBlocks", () => {
    it("gives a copied block a name of its own, and drops one a single cell would hold", () => {
        const [heading, card, lone] = rekeyBlocks([
            { kind: "block", block: "b1" },
            { card: true, block: "b1" },
            { card: true, block: "b2" },
        ]);
        expect(heading.block).toBeTruthy();
        expect(heading.block).not.toBe("b1");
        expect(card).toEqual({ card: true, block: heading.block });
        expect(lone).toEqual({ card: true });
    });
});
