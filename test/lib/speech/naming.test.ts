import { describe, expect, it } from "vitest";

import { cellId } from "@/lib/speech/lineIds";
import { nameCells, type Naming } from "@/lib/speech/naming";
import { NumberWords } from "@/lib/speech/numberWords";
import type { DocLine } from "@/lib/speech/readDoc";

import { DRAWN, roundOf } from "../../support/speechRound";

const PAGE = {
    title: "DA",
    group: "neg" as const,
    rows: `| No link | Conceded
           | Turn    | Severance is illegitimate`,
};
let made = 0;
const doc = (text: string, rest: Partial<DocLine> = {}): DocLine => ({
    id: `00000000-0000-4000-8000-${String(++made).padStart(12, "0")}`,
    kind: "analytic",
    text,
    stamp: text,
    source: "",
    ...rest,
});

/** What the cells are named, by row, with the ids of the doc's lines they were given. */
function names(lines: DocLine[], rest: Partial<Naming> = {}) {
    const round = roundOf(PAGE);
    const ops = nameCells({
        reader: new NumberWords({ format: "", speech: "2AC", after: "[xxx]", heading: null }),
        round,
        speechId: "block",
        settings: {
            numbers: DRAWN,
            headings: "number",
            numberLine: "argument",
            afterNumber: "",
            speechName: "2NC",
            pages: new Set(["DA"]),
        },
        agreed: [],
        doc: lines,
        first: true,
        met: false,
        derive: ({ row }, again) => cellId(`${row}|${again}`),
        past: new Set(),
        ...rest,
    });
    const inDoc = new Set(lines.map(({ id }) => id));
    return ops.map((op) => {
        const id = op.kind === "cellMeta" ? op.meta.id : undefined;
        return id && inDoc.has(id) ? lines.find((line) => line.id === id)!.text : null;
    });
}

const LONG = "Severance is illegitimate";

describe("a cell and a line of the doc that say the same", () => {
    it("are one when the two apps first meet", () => {
        expect(names([doc("Conceded"), doc(LONG)])).toEqual(["Conceded", LONG]);
    });

    it("are two later on where it is only a word or two", () => {
        expect(names([doc("Conceded"), doc(LONG)], { met: true })).toEqual([null, LONG]);
    });

    it("are two under different arguments, unless they are long and have never met", () => {
        const under = () => [doc("2AC #7 Condo"), doc("Conceded"), doc(LONG)];
        expect(names(under())).toEqual([null, LONG]);
        expect(names(under(), { met: true })).toEqual([null, null]);
    });

    it("are two when it is short and under a hat that is no page of the flow", () => {
        const lines = [doc("Case", { kind: "hat" }), doc("Conceded"), doc(LONG)];
        expect(names(lines)).toEqual([null, LONG]);
    });

    it("are one, however short, for a line ebb made for a cell", () => {
        const own = doc("Conceded", { id: cellId("some cell") });
        expect(names([own], { met: true })).toEqual(["Conceded", null]);
    });
});
