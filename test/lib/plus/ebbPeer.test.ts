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
import { CAPABILITIES, forEbb, fromEbb, saysEbb, withoutStrays } from "@/lib/plus/ebbPeer";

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
