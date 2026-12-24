import { beforeEach, describe, expect, it } from "vitest";

import { makeFlowRound, makeFlowSheet } from "@/lib/model/flow";
import { serializeFlow } from "@/lib/persistence/flowFile";
import { createFlowFs } from "@/lib/persistence/flowFsMemory";
import { listingOf } from "@/lib/plus/flowListing";

const DIR = "/home/dev/Documents/ebb";

function flow(): string {
    const round = makeFlowRound({});
    round.createdAt = 1_790_000_000_000;
    round.updatedAt = 1_790_000_360_000;
    round.scouting.affSchool = "Westwood";
    round.scouting.aff.first = { first: "Ada", last: "Gray" };
    round.scouting.tournament = "Berkeley";
    round.scouting.report = "1AC - Taiwan";
    round.scouting.decision = {
        vote: "neg",
        rfd: "Conditions was dropped",
        peerNotes: { abc: "a partner's own words" },
    };
    const cap = makeFlowSheet({ title: "Cap K", group: "neg", order: 1 });
    cap.data = [[null, "the text of a cell"]];
    round.sheets = [round.sheets[0], cap];
    return serializeFlow(round);
}

const file = (path: string, text = flow()) => ({ path, text, mtimeMs: 7 });
const paths = (files: { path: string; text: string; mtimeMs: number }[]) =>
    listingOf(DIR, files).flows.map((f) => f.path);

describe("listingOf", () => {
    // The shell sends this same object for this same round, held on its side by
    // `a_listing_crosses_the_wire_in_camel_case` in library.rs.
    it("answers in the shape the shell answers in", () => {
        const none = { first: "", last: "" };
        expect(JSON.parse(JSON.stringify(listingOf(DIR, [file(`${DIR}/round.ebb`)])))).toEqual({
            flows: [
                {
                    path: `${DIR}/round.ebb`,
                    mtimeMs: 7,
                    cloudOnly: false,
                    placeholder: false,
                    header: {
                        event: "policy",
                        createdAt: 1_790_000_000_000,
                        updatedAt: 1_790_000_360_000,
                        scouting: {
                            affSchool: "Westwood",
                            aff: { first: { first: "Ada", last: "Gray" }, second: none },
                            neg: { first: none, second: none },
                            tournament: "Berkeley",
                            report: "1AC - Taiwan",
                            decision: { vote: "neg", rfd: "Conditions was dropped" },
                        },
                        sheets: ["Cap K"],
                    },
                },
            ],
            overCount: false,
            overDepth: false,
            unreadFolders: 0,
            missing: false,
        });
    });

    it("keeps to flows inside the folder", () => {
        expect(
            paths([
                file(`${DIR}/top.ebb`),
                file(`${DIR}/2026/berkeley/deep.ebb`),
                file(`${DIR}-old/elsewhere.ebb`),
                file("/home/dev/outside.ebb"),
                file(`${DIR}/notes.json`),
                file(`${DIR}/._top.ebb`),
            ]),
        ).toEqual([`${DIR}/top.ebb`, `${DIR}/2026/berkeley/deep.ebb`]);
    });

    it("lists a file that is not a flow by its name", () => {
        const [listed] = listingOf(DIR, [file(`${DIR}/broken.ebb`, "{ truncated")]).flows;
        expect(listed).toMatchObject({ path: `${DIR}/broken.ebb`, header: null, cloudOnly: false });
    });
});

describe("the browser's flows folder", () => {
    beforeEach(() => localStorage.clear());

    it("lists what the browser holds", async () => {
        const fs = createFlowFs();
        await fs.createFlow(DIR, "round.ebb", flow());
        const { flows } = await fs.listFlows(DIR);
        expect(flows).toHaveLength(1);
        expect(flows[0].path).toBe(`${DIR}/round.ebb`);
        expect(flows[0].mtimeMs).toBeGreaterThan(0);
        expect(flows[0].header?.scouting.tournament).toBe("Berkeley");
    });

    it("holds none for a folder nothing was saved in", async () => {
        expect((await createFlowFs().listFlows(DIR)).flows).toEqual([]);
    });
});
