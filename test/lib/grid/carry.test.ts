/**
 * A drop from end to end on pages held in memory: what moves, what stays
 * beside what, what a partner is told, and what taking it back restores.
 */

import { describe, expect, it } from "vitest";

import { projectDoc, seedDoc } from "@/lib/collab/doc";
import { hashText, sheetDigest } from "@/lib/collab/hash";
import { merge } from "@/lib/collab/merge";
import { applyOp, type CollabOp, type OpContext } from "@/lib/collab/ops";
import { createClock } from "@/lib/collab/stamp";
import type { CollabDoc } from "@/lib/collab/types";
import { carryRows, type Carry } from "@/lib/grid/carry";
import { gridCol, type GridCol } from "@/lib/grid/colSpace";
import { pieceAt, planDrop, spotAt, type Held, type Spot } from "@/lib/grid/pieces";
import { sheetGrid, type SheetGrid } from "@/lib/grid/sheetGrid";
import { makeFlowRound, makeFlowSheet, type CellMeta, type FlowRound } from "@/lib/model/flow";

import { makePrng } from "../collab/random";

const COLS = 5;

type Page = { data: (string | null)[][]; meta: Record<string, CellMeta> };

const textAt = (page: Page, row: number, col: number) => page.data[row]?.[col] ?? null;

/** Every filled cell by its text, which these pages never repeat. */
function cellsOf(page: Page): Map<string, { row: number; col: number; meta: CellMeta }> {
    const cells = new Map<string, { row: number; col: number; meta: CellMeta }>();
    page.data.forEach((line, row) =>
        line.forEach((text, col) => {
            if (!text) return;
            expect(cells.has(text), `"${text}" is on the page once`).toBe(false);
            cells.set(text, { row, col, meta: page.meta[`${row},${col}`] ?? {} });
        }),
    );
    return cells;
}

/**
 * What each cell is beside: in every other column, the last cell at its row or
 * above. The cells in `moved` count on neither side, since moving them is what
 * was asked for.
 */
function besides(page: Page, moved: ReadonlySet<string>): Map<string, (string | null)[]> {
    const beside = new Map<string, (string | null)[]>();
    const above: (string | null)[] = Array.from({ length: COLS }, () => null);
    for (let row = 0; row < page.data.length; row++) {
        const line = Array.from({ length: COLS }, (_, col) => {
            const text = textAt(page, row, col);
            return text && !moved.has(text) ? text : null;
        });
        line.forEach((text, col) => (above[col] = text ?? above[col]));
        line.forEach((text, col) => {
            if (text) beside.set(text, above.toSpliced(col, 1));
        });
    }
    return beside;
}

/** A page of arguments and answers, with blocks, groups and gaps in it. */
function randomPage(rng: () => number, name: string): Page {
    const height = 4 + Math.floor(rng() * 18);
    // From a full page to one where most rows hold a single line.
    const blank = 0.3 + rng() * 0.6;
    const data: (string | null)[][] = Array.from({ length: height }, () =>
        Array.from({ length: COLS }, () => null),
    );
    const meta: Record<string, CellMeta> = {};
    let n = 0;
    for (let col = 0; col < COLS; col++) {
        let row = 0;
        while (row < height) {
            const roll = rng();
            const size = Math.min(2 + Math.floor(rng() * 4), height - row);
            const kind = rng();
            if (roll < blank) row += 1;
            else if (kind < 0.35 && size > 1) {
                const block = `${name}-b${n}`;
                for (let i = 0; i < size; i++) {
                    // The blank line a send can leave between two cards.
                    if (i > 0 && i < size - 1 && rng() < 0.2) continue;
                    data[row + i][col] = `${name}${n++}`;
                    meta[`${row + i},${col}`] =
                        i === 0 ? { kind: "block", bold: true, block } : { card: true, block };
                }
                row += size;
            } else if (kind < 0.5 && size > 1) {
                for (let i = 0; i < size; i++) {
                    data[row + i][col] = `${name}${n++}`;
                    meta[`${row + i},${col}`] = { group: true };
                }
                row += size;
            } else {
                data[row][col] = `${name}${n++}`;
                if (rng() < 0.2) meta[`${row},${col}`] = { starred: true };
                row += 1;
            }
        }
    }
    return { data, meta };
}

/**
 * The page with what numbers, links, extensions and formatted words leave on
 * its cells, a blank one waiting for its text among them.
 */
function dressed(rng: () => number, page: Page): Page {
    const meta = structuredClone(page.meta);
    const often = (odds: number) => rng() < odds;
    page.data.forEach((line, row) =>
        line.forEach((text, col) => {
            const marks: CellMeta = { ...meta[`${row},${col}`] };
            if (!text) {
                if (!marks.block && often(0.05)) marks.num = "=";
            } else {
                if (often(0.3)) marks.id = `id-${text}`;
                if (often(0.2)) marks.replyTo = "id-a0";
                if (often(0.2)) Object.assign(marks, { extended: true, extendOf: "id-a1" });
                if (often(0.3)) marks.num = ["3", "2-3", "=", "-"][Math.floor(rng() * 4)];
                if (often(0.5)) marks.runs = { of: hashText(text), at: [[0, 1, "u"]] };
            }
            if (Object.keys(marks).length > 0) meta[`${row},${col}`] = marks;
        }),
    );
    return { data: page.data, meta };
}

interface Bench {
    round: FlowRound;
    ids: string[];
    doc: CollabDoc;
    ctx: OpContext;
}

function bench(...pages: Page[]): Bench {
    const round = makeFlowRound();
    const sheets = pages.map((page, order) => ({
        ...makeFlowSheet({ title: `${order}`, group: "aff" as const, order }),
        ...page,
    }));
    round.sheets = sheets;
    let t = 1_000;
    return {
        round,
        ids: sheets.map((s) => s.id),
        doc: seedDoc(round),
        ctx: { actor: "me", clock: createClock("me", () => t++) },
    };
}

const tell = (b: Bench, ops: readonly CollabOp[]) => {
    b.doc = ops.reduce((doc, op) => applyOp(doc, op, b.ctx), b.doc);
};

const digest = (page: Page) => sheetDigest(page.data, page.meta);

/** What a partner's replica says this page is. */
const seen = (b: Bench, doc: CollabDoc, id: string) =>
    projectDoc(doc, b.round).sheets.find((s) => s.id === id)!;

const allCols = (held: Held, spot: Spot): GridCol[] =>
    held.piece.cols.map((col) => gridCol(spot.col + col - held.piece.cols[0]));

describe("dropping a block beside another argument", () => {
    const start = (): Page => ({
        data: [
            ["1.", "Link---Signaling", null, null, null],
            [null, "Smith", "to Smith", null, null],
            [null, "Jones", null, null, null],
            ["2.", "two", "to two", null, null],
            ["3.", null, null, null, null],
            ["4.", "four", "to four", null, null],
        ],
        meta: {
            "0,1": { kind: "block", block: "b1" },
            "1,1": { card: true, block: "b1" },
            "2,1": { card: true, block: "b1" },
        },
    });

    function drop() {
        const page = start();
        const b = bench(page);
        const grid = sheetGrid(page, COLS);
        const held = { from: grid, piece: pieceAt(grid, 0, gridCol(1))! };
        const spot = spotAt(held, grid, 4, gridCol(1), false)!;
        const rows = planDrop(held, grid, spot, gridCol(0));
        const { ops, back } = carryRows(grid, grid, { from: b.ids[0], to: b.ids[0], rows });
        return { b, grid, ops, back, page };
    }

    it("leaves every other answer beside the argument it was beside", () => {
        const { grid, page } = drop();

        expect(grid.toSheet().data).toEqual([
            ["1.", null, null, null, null],
            [null, null, "to Smith", null, null],
            ["2.", "two", "to two", null, null],
            ["3.", "Link---Signaling", null, null, null],
            [null, "Smith", null, null, null],
            [null, "Jones", null, null, null],
            ["4.", "four", "to four", null, null],
        ]);
        const moved = new Set(["Link---Signaling", "Smith", "Jones"]);
        expect(besides(grid.toSheet(), moved)).toEqual(besides(page, moved));
    });

    it("tells a partner about the rows and the piece, and rewrites nothing else", () => {
        const { b, grid, ops } = drop();
        tell(b, ops);

        expect(digest(seen(b, b.doc, b.ids[0]))).toBe(digest(grid.toSheet()));
        const written = ops.filter((op) => op.kind === "cellText").map((op) => op.text);
        expect(written.filter((text) => text !== null)).toEqual([
            "Link---Signaling",
            "Smith",
            "Jones",
        ]);
    });

    it("keeps what a partner typed below it in the meantime", () => {
        const { b, ops } = drop();
        let t = 1_000;
        const theirs = applyOp(
            b.doc,
            { kind: "cellText", sheetId: b.ids[0], col: 1, row: 5, text: "four, reworded" },
            { actor: "sam", clock: createClock("sam", () => t++) },
        );
        tell(b, ops);

        const mine = seen(b, merge(b.doc, theirs).doc, b.ids[0]);
        const sams = seen(b, merge(theirs, b.doc).doc, b.ids[0]);
        expect(digest(mine)).toBe(digest(sams));
        expect(mine.data[6]).toEqual(["4.", "four, reworded", "to four", null, null]);
    });

    it("goes back as it was, and forward again", () => {
        const { b, grid, ops, back, page } = drop();
        const dropped = grid.toSheet();
        tell(b, ops);

        const undone = carryRows(grid, grid, back);
        tell(b, undone.ops);
        expect(grid.toSheet()).toEqual(page);
        expect(digest(seen(b, b.doc, b.ids[0]))).toBe(digest(page));

        const redone = carryRows(grid, grid, undone.back);
        tell(b, redone.ops);
        expect(grid.toSheet()).toEqual(dropped);
        expect(digest(seen(b, b.doc, b.ids[0]))).toBe(digest(dropped));
    });

    it("goes back beside what a partner has written there since, not over it", () => {
        const { grid, back } = drop();
        grid.apply([[0, gridCol(1), "new here"]]);

        carryRows(grid, grid, back);

        const cells = cellsOf(grid.toSheet());
        for (const text of ["new here", "Link---Signaling", "Smith", "Jones", "two", "four"]) {
            expect(cells.has(text), text).toBe(true);
        }
    });

    it("keeps a row it opened once something else is on it", () => {
        const { grid, back } = drop();
        grid.apply([[4, gridCol(3), "added"]]);

        carryRows(grid, grid, back);

        expect(cellsOf(grid.toSheet()).has("added")).toBe(true);
    });

    it("keeps a row a partner is typing on", () => {
        const page = start();
        const grid = sheetGrid(page, COLS);
        const held = { from: grid, piece: pieceAt(grid, 0, gridCol(1))! };
        const rows = planDrop(held, grid, { row: 8, col: gridCol(1), under: false }, gridCol(0));

        carryRows(grid, grid, { from: "a", to: "a", rows }, (row) => row === 2);

        expect(grid.toSheet().data.slice(1, 4)).toEqual([
            [null, null, "to Smith", null, null],
            [null, null, null, null, null],
            ["2.", "two", "to two", null, null],
        ]);
    });
});

describe("moving a selection onto part of where it was", () => {
    it("tells a partner about a cell its blank end empties", () => {
        const page: Page = { data: [["1.", null, "mine", null, null]], meta: {} };
        const b = bench(page);
        const grid = sheetGrid(page, COLS);
        const picked = [{ startRow: 0, endRow: 0, startCol: 2, endCol: 3 }];
        const held = { from: grid, piece: pieceAt(grid, 0, gridCol(2), picked)! };
        const rows = planDrop(held, grid, { row: 0, col: gridCol(1), under: false }, gridCol(0));

        const { ops } = carryRows(grid, grid, { from: b.ids[0], to: b.ids[0], rows });
        tell(b, ops);

        expect(grid.toSheet().data).toEqual([["1.", "mine", null, null, null]]);
        expect(digest(seen(b, b.doc, b.ids[0]))).toBe(digest(grid.toSheet()));
    });
});

describe("a thousand random drags", () => {
    /** One drag of a random piece to a random place, or null where none is allowed. */
    function randomDrag(rng: () => number, from: SheetGrid, to: SheetGrid) {
        const pick = (n: number) => Math.floor(rng() * n);
        const row = pick(from.countRows());
        const col = gridCol(pick(COLS));
        const endRow = Math.min(row + pick(4), from.countRows() - 1);
        const endCol = Math.min(col + pick(2), COLS - 1);
        const selected = rng() < 0.4 ? [{ startRow: row, endRow, startCol: col, endCol }] : [];
        const piece = pieceAt(from, row, col, selected);
        if (!piece) return null;
        const held = { from, piece };
        const spot = spotAt(held, to, pick(to.countRows() + 3), gridCol(pick(COLS)), rng() < 0.5);
        return spot && { held, spot };
    }

    it("lose nothing, double nothing, and leave every other answer beside its argument", () => {
        const rng = makePrng(20261223);
        let drags = 0;
        let opened = 0;
        let closed = 0;
        for (let seed = 0; drags < 1000; seed++) {
            expect(seed, "most tries find somewhere to drop").toBeLessThan(5000);
            const across = rng() < 0.3;
            const pages = [randomPage(rng, "a"), randomPage(rng, "b")];
            const from = sheetGrid(pages[0], COLS);
            const to = across ? sheetGrid(pages[1], COLS) : from;
            const drag = randomDrag(rng, from, to);
            if (!drag) continue;
            drags += 1;
            const b = bench(...pages);
            const { held, spot } = drag;
            const moved = new Set<string>();
            for (const row of held.piece.rows) {
                for (const col of held.piece.cols) {
                    const text = textAt(pages[0], row, col);
                    if (text && held.piece.cells.has(`${row},${col}`)) moved.add(text);
                }
            }
            const target = across ? 1 : 0;
            const asks = spot.col > 0 ? gridCol(spot.col - 1) : null;
            const carry: Carry = {
                from: b.ids[0],
                to: b.ids[target],
                rows: planDrop(held, to, spot, asks),
            };

            const { ops, back } = carryRows(from, to, carry);
            tell(b, ops);
            opened += ops.filter((op) => op.kind === "insertRow").length;
            closed += ops.filter((op) => op.kind === "removeRow").length;

            const after = across ? [from.toSheet(), to.toSheet()] : [from.toSheet(), pages[1]];
            const was = pages.map(cellsOf);
            const now = after.map(cellsOf);
            // Nothing lost, nothing doubled: cellsOf refuses a repeat.
            expect([...now[0].keys(), ...now[1].keys()].sort()).toEqual(
                [...was[0].keys(), ...was[1].keys()].sort(),
            );
            after.forEach((page, i) => {
                expect(besides(page, moved), `drag ${drags}, page ${i}`).toEqual(
                    besides(pages[i], moved),
                );
            });
            // It landed in one run, in order, where the bar was, marks and all.
            const landed = [...moved].map((text) => ({ text, ...now[target].get(text)! }));
            for (const { text, meta } of landed) {
                const { block: _was, ...before } = was[0].get(text)!.meta;
                const { block: _now, ...kept } = meta;
                expect(kept).toEqual(before);
            }
            const order = [...landed].sort((x, y) => x.row - y.row || x.col - y.col);
            expect(order.map((c) => c.text)).toEqual([...moved]);
            const span = Math.max(...landed.map((c) => c.row)) - landed[0].row;
            expect(span).toBeLessThan(held.piece.rows.length);
            expect(new Set(landed.map((c) => c.col)).size).toBeLessThanOrEqual(
                allCols(held, spot).length,
            );
            // A piece in one speech answers one argument, however tall it is.
            if (asks !== null && held.piece.cols.length === 1) {
                const starts = landed.slice(1).filter(({ row }) => {
                    const text = textAt(after[target], row, asks);
                    const { group, block } = after[target].meta[`${row},${asks}`] ?? {};
                    return text !== null && !group && !block;
                });
                expect(starts).toEqual([]);
            }
            // A partner sees the same pages.
            after.forEach((page, i) =>
                expect(digest(seen(b, b.doc, b.ids[i])), `drag ${drags}`).toBe(digest(page)),
            );

            // One undo puts everything back, for both of them.
            const undone = carryRows(to, from, back);
            tell(b, undone.ops);
            expect(from.toSheet()).toEqual(sheetGrid(pages[0], COLS).toSheet());
            expect(to.toSheet()).toEqual(sheetGrid(pages[target], COLS).toSheet());
            pages.forEach((page, i) => {
                expect(digest(seen(b, b.doc, b.ids[i])), `undo ${drags}`).toBe(digest(page));
            });
        }
        // The runs reached both halves of making room.
        expect(opened).toBeGreaterThan(200);
        expect(closed).toBeGreaterThan(100);
    }, 30_000);

    it("carry every mark a cell can have, and undo gives each one back", () => {
        const rng = makePrng(345);
        const met = { left: 0, took: 0, words: 0 };
        for (let seed = 0, drags = 0; drags < 500; seed++) {
            expect(seed, "most tries find somewhere to drop").toBeLessThan(2500);
            const across = rng() < 0.3;
            const pages = [dressed(rng, randomPage(rng, "a")), dressed(rng, randomPage(rng, "b"))];
            const from = sheetGrid(pages[0], COLS);
            const to = across ? sheetGrid(pages[1], COLS) : from;
            const drag = randomDrag(rng, from, to);
            if (!drag) continue;
            drags += 1;
            const b = bench(...pages);
            const { held, spot } = drag;
            const target = across ? 1 : 0;
            const asks = spot.col > 0 ? gridCol(spot.col - 1) : null;
            const rows = planDrop(held, to, spot, asks);
            const { ops, back } = carryRows(from, to, {
                from: b.ids[0],
                to: b.ids[target],
                rows,
            });
            tell(b, ops);

            const after = across ? [from.toSheet(), to.toSheet()] : [from.toSheet(), pages[1]];
            const was = new Map(pages.flatMap((page) => [...cellsOf(page)]));
            const now = new Map(after.flatMap((page) => [...cellsOf(page)]));
            const first = held.piece.rows[0];
            for (const [text, { row, col, meta }] of was) {
                const moved = text.startsWith("a") && held.piece.cells.has(`${row},${col}`);
                const { block, num, replyTo, ...rest } = now.get(text)!.meta;
                const { block: wasIn, num: hadNum, replyTo: answered, ...kept } = meta;
                expect(rest, `drag ${drags}, ${text}`).toEqual(kept);
                expect(replyTo).toBe(answered);
                if (rest.runs) expect(rest.runs.of).toBe(hashText(text));
                if (!moved) expect(block).toBe(wasIn);
                // Only what lands beside an argument can leave the answer it
                // was more of, or join the one a blank cell was waiting in.
                if (!moved || row !== first || num === hadNum) {
                    expect(num, `drag ${drags}, ${text}`).toBe(hadNum);
                } else if (hadNum === undefined) {
                    expect(num).toBe("=");
                    met.took += 1;
                } else {
                    expect(hadNum).toBe("=");
                    expect(spot.under).toBe(false);
                    met.left += 1;
                }
                if (moved && rest.runs) met.words += 1;
            }
            after.forEach((page, i) =>
                expect(digest(seen(b, b.doc, b.ids[i])), `drag ${drags}`).toBe(digest(page)),
            );

            const undone = carryRows(to, from, back);
            tell(b, undone.ops);
            expect(from.toSheet()).toEqual(sheetGrid(pages[0], COLS).toSheet());
            expect(to.toSheet()).toEqual(sheetGrid(pages[target], COLS).toSheet());
            pages.forEach((page, i) => {
                expect(digest(seen(b, b.doc, b.ids[i])), `undo ${drags}`).toBe(digest(page));
            });
        }
        expect(met.words).toBeGreaterThan(200);
        expect(met.left).toBeGreaterThan(5);
        expect(met.took).toBeGreaterThan(5);
    }, 30_000);
});
