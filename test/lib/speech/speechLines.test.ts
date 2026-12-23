import { describe, expect, it } from "vitest";

import type { FlowRound } from "@/lib/model/flow";
import { speechLines, type SpeechLine, type SpeechSettings } from "@/lib/speech/speechLines";

import { roundOf, settingsFor, shown, TYPED } from "../../support/speechRound";

/** An offcase page: 1NC, 2AC, Block. */
const off = (title: string, rows: string) => ({ title, group: "neg" as const, rows });
/** A case page: 1AC, 1NC, 2AC, Block. */
const onCase = (title: string, rows: string) => ({ title, group: "aff" as const, rows });

const lines = (
    round: FlowRound,
    changes: Partial<SpeechSettings> = {},
    agreed: SpeechLine[] = [],
    speech = "block",
) => speechLines(round, speech, settingsFor(round, changes), agreed);

const say = (...args: Parameters<typeof lines>) => shown(lines(...args));

describe("the lines of a speech", () => {
    const round = roundOf(
        off(
            "Deterrence DA",
            `shell |                                |
                   |                                | Overview {num=-} {id=o}
                   | No link, plan is defensive     | Link is about signal, not intent {id=a}
                   | No impact                      | Link---Signaling {block} {block=b} {id=b}
                   |                                | Arms sales signal resolve / Smith 24 {card} {block=b} {ref=r1} {id=c}`,
        ),
        off(
            "Politics DA",
            `shell |                    |
                   | Bill will not pass | It passes now {card} {id=d}`,
        ),
    );
    // The overview pushes the page down a row, so their first argument is under it.
    round.sheets[1].data[1][1] = null;

    it("are a hat, then what has no number, then each answer under its heading and number", () => {
        expect(say(round)).toEqual([
            "hat: Deterrence DA",
            "analytic: Overview",
            "block: AT: 2AC 1---2NC",
            "analytic: 2AC 1 [xxx] No link, plan is defensive",
            "analytic: Link is about signal, not intent",
            // A block keeps its own name, and its number goes under that.
            "block: Link---Signaling",
            "analytic: 2AC 2 [xxx] No impact",
            "tag: Arms sales signal resolve <r1>",
            "hat: Politics DA",
            "block: AT: 2AC 1---2NC",
            "analytic: 2AC 1 [xxx] Bill will not pass",
            "tag: It passes now",
        ]);
    });

    it("carry the cell's id, and the id of the answer its first cell gave it", () => {
        const cells = lines(round).filter(({ role }) => !role);
        expect(cells.map(({ id, parent }) => [id, parent])).toEqual([
            ["o", "Deterrence DA"],
            ["a", "a"],
            ["b", "b"],
            ["c", "b"],
            ["d", "d"],
        ]);
    });

    it("give a line with no cell the same id every time, in the shape of a UUID", () => {
        const own = lines(round).filter(({ role }) => role);
        expect(new Set(own.map(({ id }) => id)).size).toBe(own.length);
        for (const { id } of own) expect(id).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
        expect(lines(structuredClone(round))).toEqual(lines(round));
    });

    it("leave a page out until it is in the speech", () => {
        expect(say(round, { pages: new Set(["Politics DA"]) })[0]).toBe("hat: Politics DA");
        expect(say(round, { pages: new Set() })).toEqual([]);
    });
});

describe("what a cell is in the doc", () => {
    const only = (cell: string, changes?: Partial<SpeechSettings>) =>
        say(roundOf(off("DA", `| No link | ${cell}`)), changes).slice(3);

    it("leaves out a kicked cell and a blank one", () => {
        expect(say(roundOf(off("DA", "| a | {id=x} \n | b | gone {kicked}")))).toEqual([]);
    });

    it("is an analytic for an extended card, with no card text", () => {
        expect(only("Arms sales / Smith 24 {card} {extended} {ref=r}")).toEqual([
            "analytic: Arms sales",
        ]);
    });

    it("keeps a cite and a note out of a tag, and all of an analytic on one line", () => {
        expect(only("Arms sales / Smith 24 / read this first {card}")).toEqual(["tag: Arms sales"]);
        expect(only("No link. / They concede it")).toEqual(["analytic: No link. They concede it"]);
    });
});

describe("a block with six cards beside one argument", () => {
    const cards = Array.from({ length: 6 }, (_, i) => `| | Card ${i} {card} {block=b} {id=c${i}}`);
    const round = roundOf(
        off("DA", ["| No link | Signal {block} {block=b} {id=b}", ...cards].join("\n")),
    );

    it("has one heading, which is its name, and one number line", () => {
        const all = lines(round);
        expect(all.filter(({ kind }) => kind === "block")).toHaveLength(1);
        expect(all.filter(({ role }) => role === "num")).toHaveLength(1);
        expect(all.filter(({ kind }) => kind === "tag")).toHaveLength(6);
    });

    it("is the same list after a row is added above it", () => {
        const before = lines(round);
        const after = structuredClone(round);
        const sheet = after.sheets[1];
        sheet.data.unshift([null, null, null]);
        sheet.meta = Object.fromEntries(
            Object.entries(sheet.meta).map(([key, meta]) => {
                const [row, col] = key.split(",").map(Number);
                return [`${row + 1},${col}`, meta];
            }),
        );
        expect(lines(after, {}, before)).toEqual(before);
    });
});

describe("cells that share a number", () => {
    it("share one heading and one number line, wherever they sit", () => {
        const rows = `| a | first {id=x}
                      | b | second {id=y}
                      |   | more of one {id=z} {num=1}`;
        expect(say(roundOf(off("DA", rows)))).toEqual([
            "hat: DA",
            "block: AT: 2AC 1---2NC",
            "analytic: 2AC 1 [xxx] a",
            "analytic: first",
            "analytic: more of one",
            "block: AT: 2AC 2---2NC",
            "analytic: 2AC 2 [xxx] b",
            "analytic: second",
        ]);
    });

    it("say both numbers and both arguments when they answer two", () => {
        const rows = "| a | both {num=1-2}\n| b |";
        expect(say(roundOf(off("DA", rows))).slice(1, 3)).toEqual([
            "block: AT: 2AC 1-2---2NC",
            "analytic: 2AC 1-2 [xxx] a / b",
        ]);
    });
});

describe("the settings", () => {
    const round = roundOf(off("DA", "| 2AC #1 No link | Signal {id=x}"));

    it("name the argument in the heading, or leave the heading out", () => {
        expect(say(round, { headings: "argument" })[1]).toBe("block: AT: No link---2NC");
        expect(say(round, { headings: "none" })).toEqual([
            "hat: DA",
            "analytic: 2AC 1 [xxx] No link",
            "analytic: Signal",
        ]);
    });

    it("change what goes after the number, for all of them or for one", () => {
        expect(say(round, { afterNumber: "" })[2]).toBe("analytic: 2AC 1 No link");
        const marked = structuredClone(round);
        marked.sheets[1].meta["0,2"].mark = "[start here]";
        expect(say(marked)[2]).toBe("analytic: 2AC 1 [start here] No link");
        marked.sheets[1].meta["0,2"].mark = "";
        expect(say(marked)[2]).toBe("analytic: 2AC 1 No link");
    });

    it("leave the name of the speech off the heading", () => {
        expect(say(round, { speechName: "" })[1]).toBe("block: AT: 2AC 1");
    });
});

describe("a linked answer", () => {
    it("names the argument it is linked to", () => {
        const rows = `| 2AC #1 No link | 
                      |                | 
                      | 2AC #2 Turn {id=t} | Signal {id=x} {num=1}
                      |  | On the turn {id=y} {replyTo=t}`;
        const all = say(roundOf(off("DA", rows)));
        expect(all).toContain("analytic: 2AC 1 [xxx] No link");
        expect(all).toContain("analytic: 2AC 2 [xxx] Turn");
    });
});

describe("numbers that are typed", () => {
    const round = roundOf(
        off(
            "DA",
            `| 2AC #1 No link | Overview {id=o}
             | 2AC #2 Turn    | 2AC #1. Signal {id=a}
             |                | and more {id=b}
             |                | 2AC #2 No turn {id=c}`,
        ),
    );

    it("are read off the start of the cell, and joined by what has none", () => {
        expect(say(round, { numbers: TYPED })).toEqual([
            "hat: DA",
            "analytic: Overview",
            "block: AT: 2AC 1---2NC",
            "analytic: 2AC 1 [xxx] No link",
            "analytic: Signal",
            "analytic: and more",
            "block: AT: 2AC 2---2NC",
            "analytic: 2AC 2 [xxx] Turn",
            "analytic: No turn",
        ]);
    });
});

describe("which speeches have headings", () => {
    const round = roundOf(
        onCase(
            "Case",
            `adv | No solvency {id=arg} | 2AC says yes {id=s} | Extend it {extended} {extendOf=arg} {id=e}`,
        ),
    );

    it("the 2AC has them on case, under the 1NC's numbers", () => {
        expect(say(round, { speechName: "2AC" }, [], "2ac")).toEqual([
            "hat: Case",
            "block: AT: 1NC 1---2AC",
            "analytic: 1NC 1 [xxx] No solvency",
            "analytic: 2AC says yes",
        ]);
    });

    it("the block has none on case, and its lines go in from the top down", () => {
        expect(say(round)).toEqual(["hat: Case", "analytic: Extend it"]);
    });

    it("an extension says its label when labels are on", () => {
        const numbers = { ...settingsFor(round).numbers, labelBlockExtensions: true };
        expect(say(round, { numbers })).toEqual([
            "hat: Case",
            "analytic: Extend 1NC #1: Extend it",
        ]);
    });
});

describe("what the last sync settles", () => {
    const rows = (nums: [string, string, string]) => `
        | a | one {id=x} {num=${nums[0]}}
        | b | two {id=y} {num=${nums[1]}}
        | c | three {id=z} {num=${nums[2]}}`;
    const page = (...nums: [string, string, string]) => roundOf(off("DA", rows(nums)));
    const parents = (list: SpeechLine[]) =>
        Object.fromEntries(list.filter(({ role }) => !role).map(({ id, parent }) => [id, parent]));
    const order = (list: SpeechLine[]) => [...new Set(list.map(({ parent }) => parent))].slice(1);

    it("an answer whose cells all take one new number is still that answer", () => {
        const before = lines(page("1", "2", "3"));
        const after = lines(page("1", "2", "5"), {}, before);
        expect(parents(after)).toEqual({ x: "x", y: "y", z: "z" });
        expect(shown(after)).toContain("block: AT: 2AC 5---2NC");
    });

    it("cells that take a number apart from the rest move to another answer", () => {
        const before = lines(page("1", "1", "3"));
        expect(parents(before)).toEqual({ x: "x", y: "x", z: "z" });
        expect(parents(lines(page("1", "3", "3"), {}, before))).toEqual({ x: "x", y: "z", z: "z" });
        // With nobody there to join, it is an answer of its own.
        expect(parents(lines(page("1", "2", "3"), {}, before))).toEqual({ x: "x", y: "y", z: "z" });
    });

    it("the first cell of an answer can leave it without taking its name", () => {
        const before = lines(page("1", "1", "3"));
        expect(parents(lines(page("2", "1", "3"), {}, before))).toEqual({
            x: expect.not.stringMatching(/^x$/),
            y: "x",
            z: "z",
        });
    });

    it("answers put in another order in the doc stay in it", () => {
        const before = lines(page("1", "2", "3"));
        const of = (parent: string) => before.filter((line) => line.parent === parent);
        const agreed = [...of("DA"), ...of("z"), ...of("x"), ...of("y")];
        expect(order(lines(page("1", "2", "3"), {}, agreed))).toEqual(["z", "x", "y"]);
        // Only the one with a new number goes to where that number goes.
        expect(order(lines(page("1", "4", "3"), {}, agreed))).toEqual(["z", "y", "x"]);
    });

    it("a new answer goes after the one with the next lower number", () => {
        const before = lines(page("1", "3", "5"));
        const added = page("1", "3", "5");
        added.sheets[1].data.push([null, null, "new"]);
        added.sheets[1].meta["3,2"] = { id: "n", num: "4" };
        expect(order(lines(added, {}, before))).toEqual(["x", "y", "n", "z"]);
    });

    it("a new page goes in where the page list has it", () => {
        const two = roundOf(off("A", "| a | one {id=x}"), off("B", "| b | two {id=y}"));
        const only = lines(two, { pages: new Set(["B"]) });
        expect(shown(lines(two, {}, only)).filter((line) => line.startsWith("hat"))).toEqual([
            "hat: A",
            "hat: B",
        ]);
    });

    it("a heading reworded in the doc keeps its words", () => {
        const before = lines(page("1", "2", "3"));
        const agreed = before.map((line) =>
            line.text.startsWith("2AC 1") ? { ...line, text: "2AC 1 [start here] a" } : line,
        );
        expect(lines(page("1", "2", "3"), {}, agreed)).toEqual(agreed);
    });

    it("a heading deleted in the doc stays deleted", () => {
        const before = lines(page("1", "2", "3"));
        const gone = new Set([before[1].id]);
        expect(shown(lines(page("1", "2", "3"), { gone }, before.toSpliced(1, 1)))[1]).toBe(
            "analytic: 2AC 1 [xxx] a",
        );
    });

    it("an answer left with only its headings in the doc keeps them", () => {
        const before = lines(page("1", "2", "3"));
        const emptied = page("1", "2", "3");
        emptied.sheets[1].data[1][2] = null;
        emptied.sheets[1].meta["1,2"] = {};
        const agreed = before.filter(({ id }) => id !== "y");
        expect(lines(emptied, {}, agreed)).toEqual(agreed);
        // Deleted on the flow instead, it takes its headings with it.
        expect(order(lines(emptied, {}, before))).toEqual(["x", "z"]);
    });
});

describe("a heading that is reworded in the doc and then renumbered", () => {
    it("gets the new number and keeps the new words", () => {
        const round = (n: string) => roundOf(off("DA", `| No link | one {id=x} {num=${n}}`));
        const agreed = lines(round("1")).map((line) =>
            line.role === "num" ? { ...line, text: "2AC 1 [start here] No link" } : line,
        );
        // Argument 2 is not on the page, so the line has no words for it.
        expect(shown(lines(round("2"), {}, agreed))[2]).toBe("analytic: 2AC 2 [start here]");
    });

    it("moves no answer when all of the numbers go up", () => {
        const round = (by: number) =>
            roundOf(
                off(
                    "DA",
                    `| a | one {id=x} {num=${1 + by}}
                     | b | two {id=y} {num=${2 + by}}`,
                ),
            );
        const before = lines(round(0));
        const of = (parent: string) => before.filter((line) => line.parent === parent);
        const agreed = [...of("DA"), ...of("y"), ...of("x")];
        const after = lines(round(1), {}, agreed);
        expect(after.map(({ id }) => id)).toEqual(agreed.map(({ id }) => id));
    });

    it("keeps the words an extension label was given", () => {
        const round = roundOf(
            onCase(
                "Case",
                "adv | No solvency {id=arg} | | Extend it {extended} {extendOf=arg} {id=e}",
            ),
        );
        const numbers = { ...settingsFor(round).numbers, labelBlockExtensions: true };
        const agreed = lines(round, { numbers }).map((line) =>
            line.id === "e"
                ? { ...line, label: "On their 1:", text: "On their 1: Extend it" }
                : line,
        );
        expect(shown(lines(round, { numbers }, agreed))[1]).toBe("analytic: On their 1: Extend it");
    });
});
