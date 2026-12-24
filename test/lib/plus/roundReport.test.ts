import { describe, expect, it } from "vitest";

import type { EventId } from "@/lib/format/events";
import { columnsForFlowSheet } from "@/lib/grid/flowColumns";
import { makeFlowRound, makeFlowSheet, type FlowRound } from "@/lib/model/flow";
import type { Side } from "@/lib/model/types";
import { parseFlowFile, serializeFlow } from "@/lib/persistence/flowFile";
import {
    draftReport,
    reportPlaceholder,
    reportSpeeches,
    reportTitle,
} from "@/lib/plus/roundReport";

interface SheetInput {
    title: string;
    group: Side;
    /** The speeches with text on the sheet, by id. */
    spoken: string[];
}

/** A round whose flow sheets carry one line under each named speech. */
function roundOf(input: { event?: EventId; firstSide?: Side }, sheets: SheetInput[]): FlowRound {
    const round = makeFlowRound(input);
    const flows = sheets.map(({ title, group, spoken }, order) => {
        const sheet = makeFlowSheet({ title, group, order });
        const cols = columnsForFlowSheet(round, sheet);
        for (const id of spoken) expect(cols.map((c) => c.id)).toContain(id);
        sheet.data = [cols.map((c) => (spoken.includes(c.id) ? `${c.short} text` : null))];
        return sheet;
    });
    return { ...round, sheets: [...round.sheets.filter((s) => s.kind === "cx"), ...flows] };
}

function textOf(round: FlowRound): string {
    const draft = draftReport(round);
    if (!draft.ok) throw new Error(`no draft: ${draft.reason}`);
    return draft.text;
}

describe("reportSpeeches", () => {
    const shorts = (event: EventId, firstSide?: Side) =>
        reportSpeeches(makeFlowRound({ event, firstSide })).map((s) => s.short);

    it("takes each side's first and last speech, in speaking order", () => {
        expect(shorts("policy")).toEqual(["1AC", "1NC", "2NR", "2AR"]);
        expect(shorts("ld")).toEqual(["1AC", "1NC", "2NR", "2AR"]);
        expect(shorts("parli")).toEqual(["PM", "LOC", "Block", "PMR"]);
    });

    it("follows the flip in Public Forum", () => {
        expect(shorts("pf", "aff")).toEqual(["AC", "NC", "AF", "NF"]);
        expect(shorts("pf", "neg")).toEqual(["NC", "AC", "NF", "AF"]);
    });
});

describe("reportPlaceholder", () => {
    it("is the report a policy debater writes", () => {
        expect(reportPlaceholder(makeFlowRound())).toBe(
            [
                "1AC - Taiwan",
                "1NC - Conditions CP, Deterrence DA, T Small Arms",
                "2NR - Deterrence DA",
                "2AR - Condo",
            ].join("\n"),
        );
    });

    it("wears the event's own speech names, in the round's order", () => {
        expect(reportPlaceholder(makeFlowRound({ event: "parli" })).split("\n")).toEqual([
            "PM - Taiwan",
            "LOC - Conditions CP, Deterrence DA, T Small Arms",
            "Block - Deterrence DA",
            "PMR - Condo",
        ]);
        const pf = reportPlaceholder(makeFlowRound({ event: "pf", firstSide: "neg" }));
        expect(pf.split("\n").map((l) => l.split(" - ")[0])).toEqual(["NC", "AC", "NF", "AF"]);
    });
});

describe("reportTitle", () => {
    it.each([
        ["1. Taiwan", "Taiwan"],
        ["1.Taiwan", "Taiwan"],
        ["12) Cap K", "Cap K"],
        ["  3.  Deterrence DA ", "Deterrence DA"],
        ["1.2. T Small Arms", "T Small Arms"],
        ["1. 50 States CP", "50 States CP"],
        ["Conditions CP", "Conditions CP"],
        ["1.5 degrees", "1.5 degrees"],
        ["50 States CP", "50 States CP"],
        ["1.", ""],
        ["  ", ""],
    ])("reads %j as %j", (title, tidy) => {
        expect(reportTitle(title)).toBe(tidy);
    });
});

describe("draftReport", () => {
    const POLICY: SheetInput[] = [
        { title: "1. Taiwan", group: "aff", spoken: ["1ac", "1nc", "2ac", "2ar"] },
        { title: "2. Relations", group: "aff", spoken: ["1ac", "1nc", "2ac"] },
        { title: "1. Conditions CP", group: "neg", spoken: ["1nc", "2ac", "block"] },
        { title: "2. Deterrence DA", group: "neg", spoken: ["1nc", "2ac", "2nr", "2ar"] },
        { title: "3. T Small Arms", group: "neg", spoken: ["1nc"] },
    ];

    it("names the sheets each speech has text on", () => {
        expect(textOf(roundOf({}, POLICY))).toBe(
            [
                "1AC - Taiwan, Relations",
                "1NC - Case, Conditions CP, Deterrence DA, T Small Arms",
                "2NR - Deterrence DA",
                "2AR - Case, Deterrence DA",
            ].join("\n"),
        );
    });

    it("goes by sheet order and not by where the array keeps them", () => {
        const round = roundOf({}, POLICY);
        expect(textOf({ ...round, sheets: [...round.sheets].reverse() })).toBe(textOf(round));
    });

    it("drafts an LD round", () => {
        const round = roundOf({ event: "ld" }, [
            { title: "1. Kant", group: "aff", spoken: ["1ac", "1nc", "1ar"] },
            { title: "1. Nebel T", group: "neg", spoken: ["1nc", "1ar", "2nr", "2ar"] },
        ]);
        expect(textOf(round)).toBe("1AC - Kant\n1NC - Case, Nebel T\n2NR - Nebel T\n2AR - Nebel T");
    });

    it("drafts a Parliamentary round", () => {
        const round = roundOf({ event: "parli" }, [
            { title: "1. Carbon tax", group: "aff", spoken: ["pm", "loc", "mgc", "block", "pmr"] },
            { title: "1. Politics", group: "neg", spoken: ["loc", "mgc", "block", "pmr"] },
        ]);
        expect(textOf(round)).toBe(
            "PM - Carbon tax\nLOC - Case, Politics\nBlock - Case, Politics\nPMR - Case, Politics",
        );
    });

    it("drafts a Public Forum round whichever side speaks first", () => {
        const sheets: SheetInput[] = [
            { title: "1. Growth", group: "aff", spoken: ["ac", "nr", "af", "nf"] },
            { title: "1. Inflation", group: "neg", spoken: ["nc", "ar", "nf"] },
        ];
        expect(textOf(roundOf({ event: "pf", firstSide: "aff" }, sheets))).toBe(
            "AC - Growth\nNC - Inflation\nAF - Case\nNF - Case, Inflation",
        );
        expect(textOf(roundOf({ event: "pf", firstSide: "neg" }, sheets))).toBe(
            "NC - Inflation\nAC - Growth\nNF - Case, Inflation\nAF - Case",
        );
    });

    it("goes by title for an aff sheet a later aff speech opened", () => {
        const round = roundOf({}, [
            { title: "1. Taiwan", group: "aff", spoken: ["1ac", "1nc"] },
            { title: "2. Condo", group: "aff", spoken: ["2ac", "block", "1ar", "2nr", "2ar"] },
        ]);
        expect(textOf(round)).toBe("1AC - Taiwan\n1NC - Case\n2NR - Condo\n2AR - Condo");
    });

    it("still reads an aff sheet as the case when the 1AC was not flowed", () => {
        const round = roundOf({}, [
            { title: "1. Taiwan", group: "aff", spoken: ["1nc", "2ac", "2ar"] },
        ]);
        expect(textOf(round)).toBe("1AC - \n1NC - Case\n2NR - \n2AR - Case");
    });

    it("keeps the line of a speech nobody flowed", () => {
        const round = roundOf({}, [
            { title: "1. Taiwan", group: "aff", spoken: ["1ac"] },
            { title: "1. Cap K", group: "neg", spoken: ["1nc", "2ac"] },
        ]);
        expect(textOf(round)).toBe("1AC - Taiwan\n1NC - Cap K\n2NR - \n2AR - ");
    });

    it("leaves out a sheet with only its default title, and counts it once", () => {
        const round = roundOf({}, [
            { title: "1. Taiwan", group: "aff", spoken: ["1ac"] },
            { title: "1.", group: "neg", spoken: ["1nc", "2nr", "2ar"] },
            { title: "2. Cap K", group: "neg", spoken: ["1nc"] },
        ]);
        expect(draftReport(round)).toEqual({
            ok: true,
            text: "1AC - Taiwan\n1NC - Cap K\n2NR - \n2AR - ",
            unnamed: 1,
        });
    });

    it("needs no title to call an aff sheet the case", () => {
        const round = roundOf({}, [
            { title: "1.", group: "aff", spoken: ["1ac", "1nc"] },
            { title: "1. Cap K", group: "neg", spoken: ["1nc", "2nr"] },
        ]);
        expect(draftReport(round)).toEqual({
            ok: true,
            text: "1AC - \n1NC - Case, Cap K\n2NR - Cap K\n2AR - ",
            unnamed: 1,
        });
    });

    it("names two sheets of one title once", () => {
        const round = roundOf({}, [
            { title: "1. Cap K", group: "neg", spoken: ["1nc"] },
            { title: "2. Cap K", group: "neg", spoken: ["1nc"] },
        ]);
        expect(textOf(round).split("\n")[1]).toBe("1NC - Cap K");
    });

    it("never reads the cross-ex sheet, or a cell of spaces", () => {
        const round = roundOf({}, [{ title: "1. Cap K", group: "neg", spoken: [] }]);
        round.sheets.find((s) => s.kind === "cx")!.data = [["who pays?", "the fed"]];
        round.sheets.find((s) => s.kind !== "cx")!.data = [["  ", null]];
        expect(draftReport(round)).toEqual({ ok: false, reason: "blank" });
    });

    it.each(["policy", "ld", "pf", "parli"] as const)(
        "has nothing to draft in a new %s round",
        (event) => {
            expect(draftReport(makeFlowRound({ event }))).toEqual({ ok: false, reason: "blank" });
        },
    );

    it("says when text is there and no sheet has a title", () => {
        const round = roundOf({}, [
            { title: "1.", group: "aff", spoken: ["1ac"] },
            { title: "1.", group: "neg", spoken: ["1nc"] },
        ]);
        expect(draftReport(round)).toEqual({ ok: false, reason: "unnamed" });
    });

    it("has nothing to draft when only the middle speeches have text", () => {
        const round = roundOf({}, [{ title: "1. Cap K", group: "neg", spoken: ["2ac", "block"] }]);
        expect(draftReport(round)).toEqual({ ok: false, reason: "blank" });
    });
});

describe("a report in the flow file", () => {
    it("comes back as it was written", () => {
        const round = makeFlowRound();
        round.scouting.report = "1AC - Taiwan\n1NC - Conditions CP\n2NR - \n2AR - Condo";
        expect(parseFlowFile(serializeFlow(round)).scouting.report).toBe(round.scouting.report);
    });

    it("is absent from a file that never had one", () => {
        expect(serializeFlow(makeFlowRound())).not.toContain('"report"');
    });
});
