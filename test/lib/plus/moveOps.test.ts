/** A block moved within a column, in the replica and in the partner's. */

import { describe, expect, it } from "vitest";

import { liveCells, projectDoc, seedDoc } from "@/lib/collab/doc";
import { merge } from "@/lib/collab/merge";
import { applyOp, type CollabOp, type OpContext } from "@/lib/collab/ops";
import { createClock } from "@/lib/collab/stamp";
import type { CollabDoc } from "@/lib/collab/types";
import { makeFlowRound, type CellMeta, type FlowRound, type FlowSheet } from "@/lib/model/flow";
import { moveOps, type BlockMove } from "@/lib/plus/moveOps";

import { makePrng } from "../collab/random";

let now = 1_000;
const as = (actor: string): OpContext => ({ actor, clock: createClock(actor, () => now++) });
const run = (doc: CollabDoc, ops: CollabOp[], by: OpContext) =>
    ops.reduce((held, op) => applyOp(held, op, by), doc);

/** A sheet of one column, with a mark on every line that says which it is. */
function flow(texts: (string | null)[]): { round: FlowRound; sheet: FlowSheet } {
    const round = makeFlowRound({});
    const sheet = round.sheets[1];
    sheet.data = texts.map((text) => [text]);
    sheet.meta = Object.fromEntries(
        texts.flatMap((text, row) => (text ? [[`${row},0`, { num: text } as CellMeta]] : [])),
    );
    return { round, sheet };
}

/** The same sheet once the block has moved, as the grid shows it. */
function shifted(sheet: FlowSheet, { from, to, height }: BlockMove): FlowSheet {
    const rows = Array.from({ length: Math.max(sheet.data.length, from + height, to + height) });
    const all = rows.map((_, row) => ({
        text: sheet.data[row]?.[0] ?? null,
        marks: sheet.meta[`${row},0`],
    }));
    all.splice(to, 0, ...all.splice(from, height));
    return {
        ...sheet,
        data: all.map(({ text }) => [text]),
        meta: Object.fromEntries(
            all.flatMap(({ marks }, row) => (marks ? [[`${row},0`, marks]] : [])),
        ),
    };
}

const lines = (sheet: FlowSheet) => {
    const col = sheet.data.map(([text]) => text || null);
    return col.slice(0, col.findLastIndex((text) => text !== null) + 1);
};

const LINES = ["one", "two", "three", "four"];

describe("moving a block in a column", () => {
    it("leaves the replica as the grid is, whatever moved and however far", () => {
        for (let seed = 1; seed <= 400; seed++) {
            const rng = makePrng(seed);
            const int = (n: number) => Math.floor(rng() * n);
            const texts = Array.from({ length: 1 + int(7) }, (_, i) =>
                rng() < 0.3 ? null : `line ${i}`,
            );
            const { round, sheet } = flow(texts);
            const move = { from: int(9), to: int(9), height: 1 + int(3) };
            const after = shifted(sheet, move);
            const doc = seedDoc(round);
            const ops = moveOps(doc.sheets[sheet.id], after, [0], move);
            expect(ops.every(({ kind }) => kind === "moveCells")).toBe(true);
            const moved = projectDoc(run(doc, ops, as("alex")), round).sheets.find(
                ({ id }) => id === sheet.id,
            )!;
            expect(lines(moved), `seed ${seed}`).toEqual(lines(after));
            expect(moved.meta, `seed ${seed}`).toEqual(after.meta);
        }
    });

    it("changes nothing about the lines it passed", () => {
        const { round, sheet } = flow(LINES);
        const move = { from: 0, to: 2, height: 1 };
        const doc = seedDoc(round);
        const cells = (of: CollabDoc) => liveCells(of.sheets[sheet.id], 0);
        const after = run(
            doc,
            moveOps(doc.sheets[sheet.id], shifted(sheet, move), [0], move),
            as("alex"),
        );
        const [, two, three, four] = cells(doc);
        expect(cells(after)).toEqual([two, three, expect.objectContaining({ text: "one" }), four]);
    });

    it("keeps a link's stamp, which says whose document it is good in", () => {
        const { round, sheet } = flow(LINES);
        const by = as("sam");
        const meta: CellMeta = { source: { app: "cardmirror", token: "t", key: "k" } };
        const doc = applyOp(
            seedDoc(round),
            { kind: "cellMeta", sheetId: sheet.id, col: 0, row: 0, meta },
            by,
        );
        const move = { from: 0, to: 1, height: 1 };
        const ops = moveOps(doc.sheets[sheet.id], shifted(sheet, move), [0], move);
        const moved = liveCells(run(doc, ops, as("alex")).sheets[sheet.id], 0)[1];
        expect(moved).toMatchObject({ text: "one", meta, metaStamp: { actor: "sam" } });
    });

    // With nobody in the round, a save taken while the block is in the air has
    // told the replica where it was by then.
    it("ends where the grid does when the replica was told part of it already", () => {
        const { round, sheet } = flow(LINES);
        const part = shifted(sheet, { from: 0, to: 1, height: 1 });
        const doc = seedDoc({ ...round, sheets: [part] });
        const move = { from: 0, to: 3, height: 1 };
        for (const after of [shifted(sheet, move), part]) {
            const ops = moveOps(doc.sheets[sheet.id], after, [0], move);
            const moved = projectDoc(run(doc, ops, as("alex")), round).sheets[0];
            expect(moved.data).toEqual(after.data);
            expect(moved.meta).toEqual(after.meta);
        }
        expect(moveOps(doc.sheets[sheet.id], part, [0], move)).toEqual([]);
    });
});

describe("a partner who was in the column while it moved", () => {
    /** Alex moves "one" under "three" and Sam does something, neither having heard. */
    function crossed(theirs: (sheetId: string) => CollabOp) {
        const { round, sheet } = flow(LINES);
        const doc = seedDoc(round);
        const move = { from: 0, to: 2, height: 1 };
        const ops = moveOps(doc.sheets[sheet.id], shifted(sheet, move), [0], move);
        const alex = run(doc, ops, as("alex"));
        const sam = applyOp(doc, theirs(sheet.id), as("sam"));
        const heard = merge(sam, alex);
        const page = (of: CollabDoc) =>
            lines(projectDoc(of, round).sheets.find(({ id }) => id === sheet.id)!);
        expect(page(merge(alex, sam).doc)).toEqual(page(heard.doc));
        return { lines: page(heard.doc), dropped: heard.dropped.map(({ text }) => text) };
    }
    const type = (row: number, text: string) => (sheetId: string) =>
        ({ kind: "cellText", sheetId, col: 0, row, text }) as const;

    it("has their edit on the line they made it to", () => {
        expect(crossed(type(1, "two, by Sam"))).toEqual({
            lines: ["two, by Sam", "three", "one", "four"],
            dropped: [],
        });
    });

    it("has the line they added", () => {
        expect(crossed(type(4, "five"))).toEqual({
            lines: ["two", "three", "one", "four", "five"],
            dropped: [],
        });
    });

    it("is told of the one thing that is lost, an edit to what moved", () => {
        expect(crossed(type(0, "one, by Sam"))).toEqual({
            lines: ["two", "three", "one", "four"],
            dropped: ["one, by Sam"],
        });
    });

    it("loses none of the lines when both of them move one", () => {
        const { round, sheet } = flow(LINES);
        const doc = seedDoc(round);
        const [down, up] = [
            { from: 0, to: 2, height: 1 },
            { from: 3, to: 1, height: 1 },
        ].map((move, i) =>
            run(
                doc,
                moveOps(doc.sheets[sheet.id], shifted(sheet, move), [0], move),
                as(["alex", "sam"][i]),
            ),
        );
        const { doc: both } = merge(down, up);
        const all = liveCells(both.sheets[sheet.id], 0).map(({ text }) => text);
        expect(all.toSorted()).toEqual(LINES.toSorted());
    });
});
