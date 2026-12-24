import { beforeEach, describe, expect, it } from "vitest";

import { liveCells, seedDoc } from "@/lib/collab/doc";
import { hashText } from "@/lib/collab/hash";
import { merge } from "@/lib/collab/merge";
import { applyOp, type CollabOp, type OpContext } from "@/lib/collab/ops";
import { createClock, ORIGIN_STAMP } from "@/lib/collab/stamp";
import type { CollabCell, CollabDoc } from "@/lib/collab/types";
import { formatOf } from "@/lib/grid/cellFormat";
import { makeFlowRound, type CellMeta } from "@/lib/model/flow";
import { PLUS_MARKS } from "@/lib/plus/ebbCompat";
import {
    bothMarks,
    CAPABILITIES,
    forEbb,
    fromEbb,
    saysEbb,
    withoutStrays,
    type Emptied,
} from "@/lib/plus/ebbPeer";

const TEXT = "cap bad, no link";
const OURS: CellMeta = {
    starred: true,
    dropped: true,
    impact: true,
    kind: "analytic",
    id: "arg-1",
    replyTo: "arg-0",
    extendOf: "arg-9",
    num: "2-3",
    // Nothing after the number, which is not the same as no mark at all.
    mark: "",
    block: "block-1",
    // "bad"
    runs: { of: hashText(TEXT), at: [[4, 7, "b"]] },
};
const SOURCE = { app: "cardmirror", token: "t1", key: "k1", ref: "r1" };

let sheetId: string;
let seeded: CollabDoc;
let me: OpContext;
let sam: OpContext;

const at = () => ({ sheetId, col: 0, row: 0 });
const marks = (meta: CellMeta): CollabOp => ({ kind: "cellMeta", ...at(), meta });
const text = (value: string | null): CollabOp => ({ kind: "cellText", ...at(), text: value });
const cell = (doc: CollabDoc): CollabCell => liveCells(doc.sheets[sheetId], 0)[0];
const write = (doc: CollabDoc, by: OpContext, ...ops: CollabOp[]) =>
    ops.reduce((held, op) => applyOp(held, op, by), doc);

/** This side with `meta` on the cell, and the copy of it ebb is given. */
function shared(meta: CellMeta): { mine: CollabDoc; theirs: CollabDoc } {
    const mine = write(seeded, me, marks(meta));
    return { mine, theirs: merge(seeded, forEbb(mine)).doc };
}

/** What this side holds once ebb's edits have arrived over the link. */
const after = (mine: CollabDoc, theirs: CollabDoc) => merge(mine, fromEbb(theirs, mine)).doc;

beforeEach(() => {
    const round = makeFlowRound({});
    const sheet = round.sheets.find(({ kind }) => kind !== "cx")!;
    sheet.data = [[TEXT], ["second"]];
    sheetId = sheet.id;
    seeded = seedDoc(round);
    me = { actor: "me", clock: createClock("me", () => 1_000) };
    sam = { actor: "sam", clock: createClock("sam", () => 2_000) };
});

it("covers every mark that is ebb+'s alone", () => {
    expect(Object.keys(OURS).sort()).toEqual([...PLUS_MARKS].sort());
});

describe("saying which app this is", () => {
    it("takes a greeting that does not say ebb+ for ebb", () => {
        expect(saysEbb({ capabilities: CAPABILITIES })).toBe(false);
        expect(saysEbb({ capabilities: ["later", ...CAPABILITIES] })).toBe(false);
        for (const capabilities of [undefined, [], ["later"], "ebb-plus", null, 7]) {
            expect(saysEbb({ capabilities })).toBe(true);
        }
    });
});

describe("what goes out to ebb", () => {
    it("is what ebb knows, under the stamp it was made with", () => {
        const { mine } = shared({ ...OURS, bold: true, card: true, source: SOURCE });
        const out = cell(forEbb(mine));
        expect(out.meta).toEqual({ bold: true, card: true, source: SOURCE });
        expect(out.metaStamp).toEqual(cell(mine).metaStamp);
        expect(cell(mine).meta).toMatchObject(OURS);
    });

    it("is the same document when there is nothing to leave out", () => {
        const { mine } = shared({ bold: true });
        expect(forEbb(mine)).toBe(mine);
    });

    it("always has a key on a source, which ebb insists on", () => {
        const { mine } = shared({ source: { app: "cardmirror", token: "t1" } });
        expect(cell(forEbb(mine)).meta.source).toEqual({ app: "cardmirror", token: "t1", key: "" });
    });

    // ebb may have opened the same file, and then holds the marks under the very
    // stamp this side does.
    it("clears marks ebb read off the same file, and beats nothing else", () => {
        const round = makeFlowRound({});
        round.sheets[1].data = [[TEXT]];
        round.sheets[1].meta = { "0,0": OURS };
        const both = seedDoc(round);
        sheetId = round.sheets[1].id;
        expect(cell(both).metaStamp).toEqual(ORIGIN_STAMP);
        expect(cell(merge(both, forEbb(both)).doc).meta).toEqual({});
        const restyled = write(both, sam, marks({ bold: true }));
        expect(cell(merge(restyled, forEbb(both)).doc).meta).toEqual({ bold: true });
    });
});

describe("what comes back from ebb", () => {
    it("keeps this side's marks through a restyle", () => {
        const { mine, theirs } = shared({ ...OURS, bold: true });
        const now = after(mine, write(theirs, sam, marks({ highlight: true })));
        expect(cell(now).meta).toEqual({ ...OURS, highlight: true });
        // ebb's own stamp, so the restyle is one piece of news and not two.
        expect(cell(now).metaStamp.actor).toBe("sam");
    });

    it("keeps them through an edit, on the words they were on", () => {
        const { mine, theirs } = shared(OURS);
        const now = after(mine, write(theirs, sam, text(`the ${TEXT}`)));
        expect(cell(now).text).toBe(`the ${TEXT}`);
        expect(cell(now).meta).toMatchObject({ starred: true, id: "arg-1" });
        expect(formatOf(cell(now).meta, `the ${TEXT}`).runs).toEqual([[8, 11, "b"]]);
    });

    it("lets go of formatting whose words are gone", () => {
        const { mine, theirs } = shared(OURS);
        const now = after(mine, write(theirs, sam, text("cap, no link")));
        expect(cell(now).meta).toMatchObject({ starred: true });
        expect(cell(now).meta).not.toHaveProperty("runs");
    });

    it("keeps them through an edit and a restyle that arrive together", () => {
        const { mine, theirs } = shared(OURS);
        const now = after(
            mine,
            write(theirs, sam, text(`the ${TEXT}`), marks({ highlight: true })),
        );
        expect(cell(now).meta).toMatchObject({ starred: true, highlight: true });
        expect(formatOf(cell(now).meta, `the ${TEXT}`).runs).toEqual([[8, 11, "b"]]);
    });

    // The stamp on a cell's marks is also what says whose machine a link is for.
    it("leaves a linked cell stamped by whoever linked it", () => {
        const { mine, theirs } = shared({ ...OURS, source: SOURCE });
        const now = after(mine, write(theirs, sam, text(`the ${TEXT}`)));
        expect(cell(now).metaStamp).toEqual(cell(mine).metaStamp);
        expect(cell(now).meta).toEqual(cell(mine).meta);
    });

    it("takes them off a cell ebb emptied", () => {
        const { mine, theirs } = shared({ ...OURS, bold: true });
        for (const empty of ["", null]) {
            const now = after(mine, write(theirs, sam, text(empty)));
            expect(cell(now).meta).toEqual({ bold: true });
        }
        const cleared = write(theirs, sam, text(""), marks({ bold: true }));
        expect(cell(after(mine, cleared)).meta).toEqual({ bold: true });
    });

    it("keeps a mark on a cell that was blank all along", () => {
        const { mine } = shared(OURS);
        const blank = write(mine, me, text(null), marks({ starred: true }));
        const theirs = merge(seeded, forEbb(blank)).doc;
        const now = after(blank, write(theirs, sam, marks({ bold: true })));
        expect(cell(now).meta).toEqual({ starred: true, bold: true });
    });

    // The restyle was made first and only heard second, so it is still the later
    // word on the cell's marks.
    it("does not outrank a restyle made before the edit and heard after it", () => {
        const { mine, theirs } = shared(OURS);
        const early: OpContext = { actor: "kim", clock: createClock("kim", () => 1_500) };
        const restyle = write(mine, early, marks({ highlight: true }));
        for (const edit of [text(`the ${TEXT}`), text("")]) {
            const now = after(mine, write(theirs, sam, edit));
            expect(cell(merge(now, restyle).doc).meta).toEqual({ highlight: true });
        }
    });

    it("changes nothing where this side wrote last", () => {
        const { mine, theirs } = shared(OURS);
        const restyled = write(theirs, sam, marks({ highlight: true }), text("older"));
        const later: OpContext = { actor: "me", clock: createClock("me", () => 9_000) };
        const now = write(mine, later, text("newer"), marks({ num: "4" }));
        expect(after(now, restyled)).toEqual(now);
    });

    it("passes on a mark neither list knows, from an ebb newer than this", () => {
        const { mine, theirs } = shared(OURS);
        const now = after(mine, write(theirs, sam, marks({ wavy: true } as CellMeta)));
        expect(cell(now).meta).toEqual({ ...OURS, wavy: true });
    });

    it("is repaired where ebb left the key off a source", () => {
        const { mine, theirs } = shared({});
        const sent = marks({ source: { app: "cardmirror", token: "t2" } });
        expect(cell(after(mine, write(theirs, sam, sent))).meta.source).toMatchObject({ key: "" });
    });

    it("is untouched where this side has no marks of its own", () => {
        const { mine, theirs } = shared({ bold: true });
        const incoming = write(theirs, sam, marks({ highlight: true }));
        expect(fromEbb(incoming, mine)).toBe(incoming);
    });
});

describe("a cell ebb empties and fills again", () => {
    let emptied: Emptied;
    const hear = (mine: CollabDoc, theirs: CollabDoc) =>
        merge(mine, fromEbb(theirs, mine, emptied)).doc;
    beforeEach(() => (emptied = new Map()));

    it("has this side's marks back when the text is what it was", () => {
        const { mine, theirs } = shared({ ...OURS, highlight: true });
        const gone = write(theirs, sam, text(""), marks({}));
        const without = hear(mine, gone);
        expect(cell(without).meta).toEqual({});
        // An undo on ebb: the text, and what ebb had on it.
        const back = write(gone, sam, text(TEXT), marks({ highlight: true }));
        const now = hear(without, back);
        expect(cell(now).meta).toEqual({ ...OURS, highlight: true });
        // Above what ebb wrote, so another ebb+ in the round hears of it too.
        expect(cell(merge(back, now).doc).meta).toEqual(cell(now).meta);
    });

    it("has them back when ebb only typed the text in again", () => {
        const { mine, theirs } = shared({ ...OURS, bold: true });
        const gone = write(theirs, sam, text(null));
        const now = hear(hear(mine, gone), write(gone, sam, text(TEXT)));
        expect(cell(now).meta).toEqual({ ...OURS, bold: true });
    });

    it("has none of them on any other text, then or later", () => {
        const { mine, theirs } = shared(OURS);
        const gone = write(theirs, sam, text(""));
        const other = write(gone, sam, text("something else"));
        const cleared = write(other, sam, text(""));
        let now = mine;
        for (const said of [gone, other, cleared, write(cleared, sam, text(TEXT))]) {
            now = hear(now, said);
        }
        expect(cell(now)).toMatchObject({ text: TEXT, meta: {} });
    });
});

describe("a block ebb moved", () => {
    /** Every cell of the column taken out and put in again, as ebb says a move. */
    function move(doc: CollabDoc, to: string[]): CollabDoc {
        const held = liveCells(doc.sheets[sheetId], 0).length;
        return write(
            doc,
            sam,
            ...Array.from({ length: held }, () => ({ kind: "removeCell", ...at() }) as const),
            ...to.map(() => ({ kind: "insertCell", ...at() }) as const),
            ...to.map((line, row) => ({ kind: "cellText", ...at(), row, text: line }) as const),
        );
    }
    const column = (doc: CollabDoc) =>
        liveCells(doc.sheets[sheetId], 0).map(({ text: line, meta }) => [line, meta]);

    it("keeps the marks of every cell in the column", () => {
        const { mine, theirs } = shared({ ...OURS, highlight: true });
        const now = after(mine, move(theirs, ["second", TEXT]));
        expect(column(now)).toEqual([
            ["second", {}],
            [TEXT, { ...OURS, highlight: true }],
        ]);
    });

    it("gives each of two lines alike its own marks, in order", () => {
        const twice = write(seeded, me, { kind: "cellText", ...at(), row: 1, text: TEXT });
        const mine = write(twice, me, marks({ num: "1" }), {
            kind: "cellMeta",
            ...at(),
            row: 1,
            meta: { num: "2" },
        });
        const now = after(mine, move(merge(seeded, forEbb(mine)).doc, [TEXT, "between", TEXT]));
        expect(column(now)).toEqual([
            [TEXT, { num: "1" }],
            ["between", {}],
            [TEXT, { num: "2" }],
        ]);
    });

    it("leaves a link good on the machine it was made on", () => {
        const { mine, theirs } = shared({ source: SOURCE });
        const moved = liveCells(after(mine, move(theirs, [TEXT])).sheets[sheetId], 0)[0];
        expect(moved).toMatchObject({ meta: { source: SOURCE }, metaStamp: { actor: "me" } });
    });

    it("lets a line that was deleted go", () => {
        const { mine, theirs } = shared(OURS);
        expect(column(after(mine, move(theirs, ["second"])))).toEqual([["second", {}]]);
    });
});

describe("two copies of ebb+ that met through ebb", () => {
    it("put both their marks on a cell, and settle on the same ones", () => {
        const restyled = write(seeded, sam, marks({ highlight: true }));
        const one = fromEbb(restyled, write(seeded, me, marks({ starred: true, num: "3" })));
        const two = fromEbb(restyled, write(seeded, me, marks({ impact: true, num: "4" })));
        expect(cell(one).metaStamp).toEqual(cell(two).metaStamp);
        const both = { highlight: true, starred: true, impact: true, num: "4" };
        const [here, there] = [bothMarks(one, two)!, bothMarks(two, one)!];
        expect(cell(merge(two, here).doc).meta).toEqual(both);
        expect(cell(merge(one, there).doc).meta).toEqual(both);
        // Once, and then there is nothing left to say.
        expect(bothMarks(merge(one, here).doc, merge(two, here).doc)).toBeNull();
    });

    it("leave a mark off that one of them took off", () => {
        const starred = write(seeded, me, marks({ starred: true }));
        const off = write(starred, sam, marks({}));
        expect(bothMarks(off, starred)).toBeNull();
    });

    it("say nothing about cells neither has touched since the file", () => {
        const round = makeFlowRound({});
        round.sheets[1].data = [[TEXT]];
        const plain = seedDoc(round);
        round.sheets[1].meta = { "0,0": { starred: true } };
        expect(bothMarks(plain, seedDoc(round))).toBeNull();
    });
});

describe("marks of ebb+'s that ebb still holds", () => {
    it("are answered once, with the cell as ebb should have it", () => {
        const held = write(seeded, me, marks({ ...OURS, bold: true }));
        const clean = withoutStrays(held)!;
        const now = merge(held, clean).doc;
        expect(cell(now).meta).toEqual({ bold: true });
        expect(cell(now).text).toBe(TEXT);
        expect(withoutStrays(now)).toBeNull();
    });

    it("are not looked for in a document that has none", () => {
        expect(withoutStrays(seeded)).toBeNull();
    });
});
