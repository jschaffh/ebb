import { describe, expect, it } from "vitest";

import type { FlowHeader, ListedFlow } from "@/lib/plus/flowListing";
import {
    parseQuery,
    prepareFlows,
    searchFlows,
    snippetFor,
    type DecisionFilter,
} from "@/lib/plus/flowSearch";

const DIR = "/flows";
const none = { first: "", last: "" };

type Info = Partial<FlowHeader["scouting"]> & { event?: FlowHeader["event"]; sheets?: string[] };

/** One listed flow. Made at local noon on `day`, so its date is that day anywhere. */
function flow(
    name: string,
    { event = "policy", sheets = [], ...scouting }: Info = {},
    day = "2026-01-01",
) {
    const createdAt = new Date(`${day}T12:00`).getTime();
    const listed: ListedFlow = {
        path: `${DIR}/${name}.ebb`,
        mtimeMs: createdAt,
        cloudOnly: false,
        placeholder: false,
        header: {
            event,
            createdAt,
            updatedAt: createdAt,
            scouting: {
                aff: { first: none, second: none },
                neg: { first: none, second: none },
                ...scouting,
            },
            sheets,
        },
    };
    return listed;
}

const unread = (name: string, cloudOnly = false): ListedFlow => ({
    path: `${DIR}/${name}.ebb`,
    mtimeMs: 1,
    cloudOnly,
    placeholder: false,
    header: null,
});

function find(flows: ListedFlow[], query: string, decision?: DecisionFilter): string[] {
    return searchFlows(prepareFlows(DIR, flows), parseQuery(query), decision).map((f) =>
        f.path.slice(DIR.length + 1, -".ebb".length),
    );
}

function explain(listed: ListedFlow, query: string): string | null {
    const snippet = snippetFor(prepareFlows(DIR, [listed])[0], parseQuery(query));
    return (
        snippet && `${snippet.source}: ${snippet.before}[${snippet.hit}]${snippet.after}`.trimEnd()
    );
}

const WESTWOOD = {
    affSchool: "Westwood",
    aff: { first: { first: "Ada", last: "Gray" }, second: { first: "Mina", last: "Park" } },
};
const HARVARD = {
    negSchool: "Harvard-Westlake",
    neg: { first: { first: "Ben", last: "Stone" }, second: none },
};

describe("parseQuery", () => {
    const parse = (text: string) => parseQuery(text);

    it("reads loose words as free text", () => {
        expect(parse("  Berkeley  SMITH cap ")).toEqual({
            free: ["berkeley", "smith", "cap"],
            fielded: [],
            won: null,
        });
    });

    it("reads each prefix, short or spelled out", () => {
        expect(parse("t:a tournament:b r:3 round:4 j:c judge:d").fielded).toEqual([
            { field: "tournament", text: "a" },
            { field: "tournament", text: "b" },
            { field: "round", text: "3" },
            { field: "round", text: "4" },
            { field: "judge", text: "c" },
            { field: "judge", text: "d" },
        ]);
        expect(parse("aff:a gov:b neg:c opp:d sheet:e rfd:f report:g").fielded).toEqual([
            { field: "aff", text: "a" },
            { field: "aff", text: "b" },
            { field: "neg", text: "c" },
            { field: "neg", text: "d" },
            { field: "sheet", text: "e" },
            { field: "rfd", text: "f" },
            { field: "report", text: "g" },
        ]);
    });

    it("keeps a quoted value whole, and one still missing its closing quote", () => {
        expect(parse('t:"harvard  Westlake" cap')).toEqual({
            free: ["cap"],
            fielded: [{ field: "tournament", text: "harvard westlake" }],
            won: null,
        });
        expect(parse('T:"harvard wes').fielded).toEqual([
            { field: "tournament", text: "harvard wes" },
        ]);
        expect(parse('"cap k" smith').free).toEqual(["cap k", "smith"]);
    });

    it("asks nothing of a prefix with no value yet", () => {
        for (const text of ["t:", "won:", 't:"', '"', "t: r:"]) {
            expect(parse(text)).toEqual({ free: [], fielded: [], won: null });
        }
    });

    it("takes the next word for a prefix followed by a space", () => {
        expect(parse("t: berkeley").fielded).toEqual([{ field: "tournament", text: "berkeley" }]);
        expect(parse("t: r:3").fielded).toEqual([{ field: "round", text: "3" }]);
    });

    it("leaves a word that only looks like a prefix alone", () => {
        expect(parse("at: 2ac:cap report").free).toEqual(["at:", "2ac:cap", "report"]);
    });

    it("reads won: by the start of any side's name", () => {
        for (const [text, side] of [
            ["aff", "aff"],
            ["GOV", "aff"],
            ["neg", "neg"],
            ["opp", "neg"],
            ["negative", "neg"],
            ["none", "undecided"],
            ["undecided", "undecided"],
            ["judge", "unknown"],
        ]) {
            expect(parse(`won:${text}`).won).toBe(side);
        }
    });
});

describe("matching", () => {
    const flows = [
        flow("berkeley-3", {
            ...WESTWOOD,
            ...HARVARD,
            tournament: "Berkeley",
            round: "Round 3",
            flight: "1",
            judge: "Smith, Okafor",
            date: "2026-02-14",
            sheets: ["Cap K", "Case"],
            report: "1AC - Taiwan\n2NR - Cap K",
            decision: { vote: "neg", rfd: "The permutation was\ndropped" },
        }),
        flow("glenbrooks-16", {
            affSchool: "Berkeley Prep",
            negSchool: "Westwood",
            tournament: "Glenbrooks",
            round: "R16",
            judge: "Lee",
            date: "2026-11-21",
            decision: { vote: "aff" },
        }),
        flow("open", { tournament: "Greenhill", round: "1", date: "2026-09-19" }),
    ];

    it("finds a word in any field, in any order and any case", () => {
        for (const text of [
            "WESTWOOD berkeley",
            "smith berkeley cap",
            "ada gray",
            "stone",
            "taiwan",
            "permutation",
            "berkeley-3",
            "2026-02-14",
            "feb 14",
            "berkeley r3",
            "berkeley round 3",
            "neg won",
            '"permutation was dropped"',
        ]) {
            expect(find(flows, text), text).toContain("berkeley-3");
        }
        expect(find(flows, "smith greenhill")).toEqual([]);
    });

    it("holds a prefix to its own field", () => {
        expect(find(flows, "t:berkeley")).toEqual(["berkeley-3"]);
        expect(find(flows, "aff:berkeley")).toEqual(["glenbrooks-16"]);
        expect(find(flows, "aff:westwood")).toEqual(["berkeley-3"]);
        expect(find(flows, "neg:westwood")).toEqual(["glenbrooks-16"]);
        expect(find(flows, 'aff:"westwood gp"')).toEqual(["berkeley-3"]);
        expect(find(flows, "neg:ben")).toEqual(["berkeley-3"]);
        expect(find(flows, "aff:ben")).toEqual([]);
        expect(find(flows, "j:okafor")).toEqual(["berkeley-3"]);
        expect(find(flows, "sheet:cap")).toEqual(["berkeley-3"]);
        expect(find(flows, "sheet:taiwan")).toEqual([]);
        expect(find(flows, "report:taiwan")).toEqual(["berkeley-3"]);
        expect(find(flows, "rfd:permutation")).toEqual(["berkeley-3"]);
        expect(find(flows, "t:berkeley j:lee")).toEqual([]);
        expect(find(flows, "t:berkeley cap won:neg")).toEqual(["berkeley-3"]);
    });

    it("reads a round by its number, however the round was written", () => {
        expect(find(flows, "r:3")).toEqual(["berkeley-3"]);
        expect(find(flows, "r:r3")).toEqual(["berkeley-3"]);
        expect(find(flows, 'r:"round 3"')).toEqual(["berkeley-3"]);
        expect(find(flows, "r:16")).toEqual(["glenbrooks-16"]);
        // Neither Round 16 nor Flight 1.
        expect(find(flows, "r:1")).toEqual(["open"]);
        expect(find(flows, "r:r1")).toEqual(["open"]);
    });

    it("filters by decision, typed or chosen", () => {
        expect(find(flows, "won:aff")).toEqual(["glenbrooks-16"]);
        expect(find(flows, "won:opp")).toEqual(["berkeley-3"]);
        expect(find(flows, "won:none")).toEqual(["open"]);
        expect(find(flows, "won:nobody")).toEqual([]);
        expect(find(flows, "", "undecided")).toEqual(["open"]);
        expect(find(flows, "westwood", "aff")).toEqual(["glenbrooks-16"]);
        expect(find(flows, "won:aff", "neg")).toEqual([]);
    });

    it("finds a flow nothing was read from by its name alone", () => {
        const mixed = [unread("2026/berkeley finals", true), unread("broken"), ...flows];
        expect(find(mixed, "finals")).toEqual(["2026/berkeley finals"]);
        expect(find(mixed, "2026/berk")).toEqual(["2026/berkeley finals"]);
        // What it says about a decision is not known, which is not "undecided".
        expect(find(mixed, "", "undecided")).toEqual(["open"]);
        expect(find(mixed, "won:none")).toEqual(["open"]);
    });

    it("reads a search for symbols as the symbols", () => {
        const odd = [flow("a", { tournament: "TOC (Gold) $" }), flow("b", { tournament: "TOC" })];
        expect(find(odd, "(gold)")).toEqual(["a"]);
        expect(find(odd, "t:$")).toEqual(["a"]);
        expect(explain(flow("c", { sheets: ["T (sub.)"] }), "(sub.)")).toBe("Sheets: T [(sub.)]");
    });
});

describe("order", () => {
    it("lists newest first, by the day the round was held and then when it was made", () => {
        const flows = [
            flow("feb-early", { date: "2026-02-14" }, "2026-02-14"),
            flow("undated-march", {}, "2026-03-01"),
            // Typed up long after the fact: it still belongs to its own day.
            flow("jan-late-entry", { date: "2026-01-05" }, "2026-06-01"),
            flow("nonsense-date", { date: "whenever" }, "2026-04-01"),
        ];
        flows.push({ ...flow("feb-later", { date: "2026-02-14" }, "2026-02-15") });
        expect(find(flows, "")).toEqual([
            "nonsense-date",
            "undated-march",
            "feb-later",
            "feb-early",
            "jan-late-entry",
        ]);
    });

    it("puts who and where above sheet titles, and both above what was written", () => {
        const flows = [
            flow("rfd", { decision: { rfd: "berkeley was better" }, date: "2026-12-01" }),
            flow("sheet", { sheets: ["Berkeley aff"], date: "2026-11-01" }),
            flow("school", { negSchool: "Berkeley Prep", date: "2026-10-01" }),
            flow("tournament", { tournament: "Berkeley", date: "2026-10-02" }),
            flow("report", { report: "1AC - Berkeley", date: "2026-12-02" }),
        ];
        expect(find(flows, "berkeley")).toEqual(["tournament", "school", "sheet", "report", "rfd"]);
    });

    it("never prefers the side that happens to be listed first", () => {
        const flows = [
            flow("aff-old", { ...HARVARD, affSchool: "Lexington", date: "2025-01-01" }),
            flow("neg-new", { ...WESTWOOD, negSchool: "Lexington", date: "2026-01-01" }),
        ];
        expect(find(flows, "lexington")).toEqual(["neg-new", "aff-old"]);
    });

    it("puts a word that starts a name above one buried in it", () => {
        const flows = [
            flow("inside", { judge: "Blacksmith", date: "2026-12-01" }),
            flow("start", { judge: "J. Smith", date: "2026-01-01" }),
        ];
        expect(find(flows, "smith")).toEqual(["start", "inside"]);
    });
});

describe("what a row says", () => {
    const row = (listed: ListedFlow) => prepareFlows(DIR, [listed])[0];

    it("names the round, its sides in the event's own words, and its folder", () => {
        expect(
            row(
                flow("2026/practice/a", {
                    ...WESTWOOD,
                    ...HARVARD,
                    event: "parli",
                    round: "4",
                    flight: "2",
                    date: "2026-02-14",
                    decision: { vote: "aff" },
                }),
            ),
        ).toMatchObject({
            label: "Westwood GP vs Harvard-Westlake BS",
            round: "Round 4 Flight 2",
            date: "Feb 14, 2026",
            winner: { side: "aff", label: "Gov" },
            folder: "2026/practice/",
        });
    });

    it("goes by the file name until the round is scouted", () => {
        expect(row(flow("policy-2026-01-01"))).toMatchObject({
            label: "policy-2026-01-01",
            date: "Jan 1, 2026",
            winner: null,
            folder: "",
            unread: false,
        });
        expect(row(unread("broken", true))).toMatchObject({
            label: "broken",
            unread: true,
            cloudOnly: true,
        });
    });

    it("reads a folder off a Windows path", () => {
        const listed = { ...unread("x"), path: "C:\\Users\\a\\ebb\\2026\\finals\\r1.ebb" };
        expect(prepareFlows("C:\\Users\\a\\ebb\\", [listed])[0]).toMatchObject({
            label: "r1",
            folder: "2026/finals/",
        });
    });

    it("shows no date rather than a wrong one for a stamp no calendar holds", () => {
        const listed = flow("a");
        listed.header!.createdAt = 1e300;
        expect(row(listed).date).toBe("");
    });
});

describe("snippetFor", () => {
    const long = "I start with the framework debate. ".repeat(5);
    const round = flow("glen-octas", {
        ...WESTWOOD,
        tournament: "Glenbrooks",
        sheets: ["Case", "Cap K"],
        report: "1AC - Taiwan\n1NC - Conditions CP",
        decision: { rfd: `${long}Conditions was dropped in the 1AR.\n${long}` },
    });

    it("says nothing when the row already shows every word", () => {
        expect(explain(round, "glenbrooks westwood")).toBeNull();
        expect(explain(round, "t:glen")).toBeNull();
        expect(explain(round, "")).toBeNull();
    });

    it("quotes a sheet title, a report or a debater for the word the row lacks", () => {
        expect(explain(round, "glenbrooks cap")).toBe("Sheets: Case, [Cap] K");
        expect(explain(round, "taiwan")).toBe("Report: 1AC - [Taiwan] 1NC - Conditions CP");
        expect(explain(round, "ada")).toBe("Debaters: [Ada] Gray, Mina Park");
        expect(explain(round, "aff:mina")).toBe("Debaters: Ada Gray, [Mina] Park");
        expect(explain(round, "octas")).toBe("File: glen-[octas].ebb");
    });

    it("cuts a long RFD to the words around the hit", () => {
        const snippet = explain(round, "dropped")!;
        expect(snippet).toMatch(/^RFD: \.\.\.debate\. Conditions was \[dropped\] in the 1AR\. I/);
        expect(snippet).toMatch(/\.\.\.$/);
        expect(snippet.length).toBeLessThan(130);
    });

    it("quotes the field a prefix asked for, over an earlier hit elsewhere", () => {
        expect(explain(round, "report:conditions")).toBe(
            "Report: 1AC - Taiwan 1NC - [Conditions] CP",
        );
        expect(explain(round, "rfd:conditions")).toMatch(/^RFD: .*\[Conditions\] was dropped/);
    });
});
