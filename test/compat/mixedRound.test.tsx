/**
 * What sharing with someone on ebb is promised to do, held against ebb itself.
 *
 * Every test names an outcome a debater would see on one screen or the other.
 * The round is one round, so the tests of a block run in order and each starts
 * where the last one left it.
 */

import { act } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { CellMeta } from "@/lib/model/flow";
import { PLUS_MARKS } from "@/lib/plus/ebbCompat";

import { HELLO, HELLO_ACK, HOST_ID, TICKET } from "../support/wireSamples";
import { connected, pause, seated, settle, start, until, type App } from "./apps";
import { createNet, type Net } from "./net";

const HOST = "a".repeat(64);
const GUEST = "b".repeat(64);
const THIRD = "c".repeat(64);

/** Every mark ebb+ has and ebb does not, as they sit on "cap bad, no link". */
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
};

/** Puts marks on a cell the way a command does: grid, undo, store and replica. */
async function mark(app: App, row: number, col: number, marks: CellMeta): Promise<void> {
    const { commitMarks } = await app.load<typeof import("@/lib/commands/markCommands")>(
        "lib/commands/markCommands",
    );
    const { gridCol } = await app.load<typeof import("@/lib/grid/colSpace")>("lib/grid/colSpace");
    await act(async () => commitMarks(app.hot(), [[row, gridCol(col), marks]]));
}

const docsSent = (net: Net) =>
    net.log.filter(({ line }) => /^{"type":"(delta|state)"/.test(line)).length;

/** Nothing either side said was dropped by the other as unreadable. */
function expectEveryLineRead(net: Net): void {
    expect(net.log.filter(({ read }) => !read)).toEqual([]);
    expect(net.log.length).toBeGreaterThan(0);
}

describe.each(["plus", "ebb"] as const)("a round hosted on %s", (hosting) => {
    let net: Net;
    let host: App;
    let guest: App;
    let plus: App;
    let ebb: App;
    let hostPath: string;
    let guestPath: string;

    beforeAll(async () => {
        net = createNet();
        host = await start(hosting, HOST, net);
        guest = await start(hosting === "ebb" ? "plus" : "ebb", GUEST, net);
        [plus, ebb] = hosting === "ebb" ? [guest, host] : [host, guest];
        hostPath = await host.create();
        await host.type(0, 0, "perm");
        await host.type(1, 0, TEXT);
        guestPath = await guest.join(await host.share());
        await until(() => host.peers().length === 1 && guest.peers().length === 1);
        await settle(net);
    });
    afterAll(async () => {
        await guest.close();
        await host.close();
    });

    it("opens for the guest with what was on it", () => {
        expect(guest.column(0)).toEqual(["perm", TEXT]);
        expect(guest.round().id).toBe(host.round().id);
    });

    it("tells ebb+ that the partner is on ebb, and ebb nothing it trips on", () => {
        expect(plus.peers()[0].onEbb).toBe(true);
        expect(ebb.peers()).toHaveLength(1);
        expectEveryLineRead(net);
    });

    it("carries typing both ways", async () => {
        await host.type(2, 0, "from the host");
        await settle(net);
        await guest.type(3, 0, "from the guest");
        await settle(net);
        const both = ["perm", TEXT, "from the host", "from the guest"];
        expect(host.column(0)).toEqual(both);
        expect(guest.column(0)).toEqual(both);
    });

    it("carries a cell inserted on either side", async () => {
        await ebb.run("cell.insert", 2, 0);
        await ebb.type(2, 0, "ebb's line");
        await settle(net);
        await plus.run("cell.insert", 3, 0);
        await plus.type(3, 0, "ebb+'s line");
        await settle(net);
        expect(plus.column(0).slice(2, 4)).toEqual(["ebb's line", "ebb+'s line"]);
        expect(ebb.column(0)).toEqual(plus.column(0));
    });

    it("carries the marks both have, both ways", async () => {
        await ebb.run("format.toggleBold", 0, 0);
        await ebb.run("format.toggleCard", 2, 0);
        await settle(net);
        await plus.run("format.toggleHighlight", 0, 0);
        await plus.run("format.toggleGroup", 2, 0);
        await plus.run("format.toggleKicked", 3, 0);
        await settle(net);
        for (const { sheet } of [plus, ebb]) {
            expect(sheet().meta["0,0"]).toEqual({ bold: true, highlight: true });
            expect(sheet().meta["2,0"]).toEqual({ card: true, group: true });
            expect(sheet().meta["3,0"]).toEqual({ kicked: true });
        }
    });

    it("keeps ebb+'s own marks off ebb", async () => {
        const { withFormat } =
            await plus.load<typeof import("@/lib/grid/cellFormat")>("lib/grid/cellFormat");
        // "bad" in bold.
        const marks = withFormat(OURS, TEXT, { bold: false, runs: [[4, 7, "b"]] });
        expect(Object.keys(marks).sort()).toEqual([...PLUS_MARKS].sort());
        await mark(plus, 1, 0, marks);
        await settle(net);
        expect(ebb.sheet().meta["1,0"]).toBeUndefined();
        expect(ebb.marks(1, 0)).toEqual({});
        expect(ebb.column(0)[1]).toBe(TEXT);
    });

    it("keeps them on ebb+ when the partner restyles the cell", async () => {
        await ebb.run("format.toggleHighlight", 1, 0);
        await settle(net);
        expect(plus.sheet().meta["1,0"]).toMatchObject({ ...OURS, highlight: true });
        expect(ebb.sheet().meta["1,0"]).toEqual({ highlight: true });

        await ebb.run("format.toggleHighlight", 1, 0);
        await settle(net);
        expect(plus.sheet().meta["1,0"].highlight).toBeUndefined();
        expect(plus.sheet().meta["1,0"]).toMatchObject(OURS);
    });

    it("keeps bold words bold when the partner edits around them", async () => {
        await ebb.type(1, 0, `the ${TEXT}`);
        await settle(net);
        expect(plus.column(0)[1]).toBe(`the ${TEXT}`);
        const { formatOf } =
            await plus.load<typeof import("@/lib/grid/cellFormat")>("lib/grid/cellFormat");
        const { runs } = formatOf(plus.sheet().meta["1,0"], `the ${TEXT}`);
        expect(runs).toEqual([[8, 11, "b"]]);
        expect(plus.sheet().meta["1,0"]).toMatchObject(OURS);
    });

    it("lets them go with the text when the partner empties the cell", async () => {
        await ebb.type(1, 0, "");
        await settle(net);
        expect(plus.marks(1, 0)).toEqual({});
        await ebb.type(1, 0, "something else");
        await settle(net);
        expect(plus.sheet().meta["1,0"]).toBeUndefined();
        expect(plus.column(0)[1]).toBe("something else");
    });

    it("carries sheets and round info, and keeps the round report on ebb", async () => {
        const report = "1AC - Taiwan\n1NC - Conditions CP";
        await act(async () => {
            plus.at.store.useFlowStore.getState().setScouting({ judge: "Kim", report });
            plus.at.store.useFlowStore.getState().renameSheet(plus.sheet().id, "Case");
        });
        await settle(net);
        await act(async () => {
            const { setScouting, addSheet, setActiveSheet } = ebb.at.store.useFlowStore.getState();
            const shown = ebb.sheet().id;
            setScouting({ tournament: "Berkeley" });
            addSheet({ group: "neg", title: "Cap K" });
            setActiveSheet(shown);
        });
        await settle(net);
        for (const { round } of [plus, ebb]) {
            expect(round().scouting).toMatchObject({ judge: "Kim", tournament: "Berkeley" });
            expect(round().scouting.report).toBe(report);
            const titles = round().sheets.map(({ title }) => title);
            expect(titles).toEqual(expect.arrayContaining(["Case", "Cap K"]));
        }
        expect(JSON.parse(await ebb.save()).round.scouting.report).toBe(report);
    });

    it("comes back after the connection drops, with what was typed meanwhile", async () => {
        await plus.run("format.toggleStarred", 0, 0);
        await settle(net);
        net.cut(HOST, GUEST);
        await settle(net);
        await host.type(0, 1, "host, cut off");
        await guest.type(4, 0, "guest, cut off");
        await until(() => host.peers().length === 1 && guest.peers().length === 1);
        await settle(net);
        for (const { column } of [host, guest]) {
            expect(column(1)[0]).toBe("host, cut off");
            expect(column(0)[4]).toBe("guest, cut off");
        }
        expect(guest.column(0)).toEqual(host.column(0));
        expect(plus.sheet().meta["0,0"].starred).toBe(true);
    });

    // One star is enough to go wrong here. Left on ebb's side it reads to ebb as
    // drift, and the repair for that is what doubles the sheet next time. On this
    // side a cell sent to CardMirror is: its link is put on it and told to nobody.
    it("holds every line once after either side works alone for a while", async () => {
        const paths = new Map([
            [host, hostPath],
            [guest, guestPath],
        ]);
        for (const [one, other] of [
            [ebb, plus],
            [plus, ebb],
        ]) {
            const before = one.column(0);
            if (one === plus) {
                await plus.run("cell.sendToDoc", 3, 0);
                await until(() => plus.sheet().meta["3,0"].source !== undefined);
            }
            await one.close();
            await one.openAlone(paths.get(one)!);
            await one.type(before.length, 0, `alone on ${one === ebb ? "ebb" : "ebb+"}`);
            await one.run("format.toggleHighlight", 2, 0);
            await one.close();
            await one.open(paths.get(one)!);
            // The one that hosted is dialled by the other and does not dial.
            await until(() => one.peers().length === 1 && other.peers().length === 1);
            await settle(net);
            expect(one.column(0)).toEqual([...before, expect.stringContaining("alone on")]);
            expect(other.column(0)).toEqual(one.column(0));
        }
        expect(plus.sheet().meta["0,0"].starred).toBe(true);
        expect(plus.sheet().meta["3,0"].source).toMatchObject({ token: "cm1", key: "" });
    });

    it("saves a file on each side that the other opens", async () => {
        const fromPlus = ebb.at.file.parseFlowFile(await plus.save());
        const fromEbb = plus.at.file.parseFlowFile(await ebb.save());
        const lines = (r: typeof fromEbb) =>
            r.sheets.map(({ id, title, data }) => ({ id, title, data }));
        expect(lines(fromPlus)).toEqual(lines(fromEbb));
        expect(fromPlus.scouting).toEqual(fromEbb.scouting);
    });

    it("never said a thing the other side could not read", () => {
        expectEveryLineRead(net);
    });
});

describe("three in a round", () => {
    /** Ends every app a test started, whether or not the test got to the end. */
    async function together(run: (join: typeof seat) => Promise<void>): Promise<void> {
        const seated: App[] = [];
        async function seat(app: "ebb" | "plus", id: string, net: Net, host?: App): Promise<App> {
            const one = await start(app, id, net);
            seated.push(one);
            if (!host) {
                await one.create();
                return one;
            }
            const here = host.peers().length;
            await one.join(await host.share());
            await until(() => host.peers().length === here + 1);
            await settle(net);
            return one;
        }
        try {
            await run(seat);
        } finally {
            for (const one of seated.reverse()) await one.close();
        }
    }

    it("settles with ebb+ hosting ebb and another ebb+", () =>
        together(async (seat) => {
            const net = createNet();
            const host = await seat("plus", HOST, net);
            await host.type(0, 0, "perm");
            await host.type(1, 0, "cap bad");
            const ebb = await seat("ebb", GUEST, net, host);
            const other = await seat("plus", THIRD, net, host);
            expect(host.peers().map(({ onEbb }) => onEbb)).toEqual([true, false]);

            await other.run("format.toggleStarred", 1, 0);
            await settle(net);
            await ebb.run("format.toggleHighlight", 1, 0);
            await settle(net);
            for (const { sheet } of [host, other]) {
                expect(sheet().meta["1,0"]).toEqual({ highlight: true, starred: true });
            }
            expect(ebb.sheet().meta["1,0"]).toEqual({ highlight: true });

            // One restyle, one round of news, and then silence.
            const said = docsSent(net);
            await pause(500);
            expect(docsSent(net)).toBe(said);

            // Taken off by a partner on ebb+, it stays off, whatever ebb does next.
            await other.run("format.toggleStarred", 1, 0);
            await settle(net);
            await ebb.run("format.toggleBold", 1, 0);
            await settle(net);
            for (const { sheet } of [host, other]) {
                expect(sheet().meta["1,0"]).toEqual({ bold: true, highlight: true });
            }
            expectEveryLineRead(net);
        }));

    it("settles with ebb hosting two on ebb+", () =>
        together(async (seat) => {
            const net = createNet();
            const ebb = await seat("ebb", HOST, net);
            await ebb.type(0, 0, "perm");
            await ebb.type(1, 0, "cap bad");
            const one = await seat("plus", GUEST, net, ebb);
            const two = await seat("plus", THIRD, net, ebb);

            await one.run("format.toggleStarred", 1, 0);
            await settle(net);
            await two.run("format.toggleImpact", 1, 0);
            await settle(net);
            await ebb.run("format.toggleHighlight", 1, 0);
            await settle(net);
            await two.type(2, 0, "third");
            await settle(net);

            // The hub has no word for the marks, so each stays with who made it.
            expect(one.sheet().meta["1,0"]).toEqual({ highlight: true, starred: true });
            expect(two.sheet().meta["1,0"]).toEqual({ highlight: true, impact: true });
            for (const { column } of [ebb, one, two]) {
                expect(column(0)).toEqual(["perm", "cap bad", "third"]);
            }

            const said = docsSent(net);
            await pause(500);
            expect(docsSent(net)).toBe(said);
            expectEveryLineRead(net);
        }));
});

describe("marks on a cell the partner worked on", () => {
    async function marked(seat: typeof start, host: "ebb" | "plus", guest: "ebb" | "plus") {
        const net = createNet();
        const a = await seat(host, HOST, net);
        const b = await seat(guest, GUEST, net);
        await a.create();
        for (const [row, line] of ["one", "two", "three"].entries()) await a.type(row, 0, line);
        await b.join(await a.share());
        await connected(a, b);
        await settle(net);
        return { net, a, b };
    }

    it("come back with the text when ebb deletes it and presses undo", () =>
        seated(async (seat) => {
            const { net, a: plus, b: ebb } = await marked(seat, "plus", "ebb");
            const marks = { starred: true, highlight: true, num: "7", id: "arg-1" };
            await mark(plus, 0, 0, marks);
            await mark(plus, 0, 1, { replyTo: "arg-1" });
            await settle(net);
            await act(async () => void ebb.hot().selectCell(0, 0));
            await ebb.press("Delete");
            await settle(net);
            expect(plus.column(0)[0] ?? "").toBe("");
            expect(plus.marks(0, 0)).toEqual({ highlight: true });
            await ebb.run("edit.undo", 0, 0);
            await settle(net);
            expect(plus.column(0)[0]).toBe("one");
            expect(plus.sheet().meta["0,0"]).toEqual(marks);
            expect(ebb.sheet().meta["0,0"]).toEqual({ highlight: true });
        }));

    it.each([
        ["ebb+", "ebb", ["plus", "ebb"]],
        ["ebb+", "ebb+", ["plus", "plus"]],
        ["ebb", "ebb+", ["ebb", "plus"]],
    ] as const)("stay when %s moves a cell in a round with %s", (_mover, _partner, [from, to]) =>
        seated(async (seat) => {
            const { net, a: mover, b: partner } = await marked(seat, from, to);
            const ours = from === "plus" ? mover : partner;
            await mark(ours, 0, 0, { highlight: true, starred: true, num: "7" });
            await mark(ours, 2, 0, { card: true, impact: true });
            await settle(net);

            await mover.run("cell.move", 2, 0);
            await mover.press("ArrowDown");
            await mover.press("Enter");
            await settle(net);
            await partner.type(0, 1, "and an answer");
            await settle(net);

            const moved = ["one", "two", null, "three"];
            for (const app of [mover, partner]) {
                expect(
                    app
                        .column(0)
                        .slice(0, 4)
                        .map((text) => text || null),
                ).toEqual(moved);
                const { starred, num, ...first } = app.sheet().meta["0,0"];
                const { impact, ...third } = app.sheet().meta["3,0"];
                expect([first, third]).toEqual([{ highlight: true }, { card: true }]);
                const own = app === ours || to === from;
                expect([starred, num, impact]).toEqual(
                    own ? [true, "7", true] : [undefined, undefined, undefined],
                );
            }
        }),
    );

    it("are both kept when two on ebb+ met through ebb and then share directly", () =>
        seated(async (seat) => {
            const { net, a: ebb, b: one } = await marked(seat, "ebb", "plus");
            const two = await seat("plus", THIRD, net);
            const theirs = await two.join(await ebb.share());
            await until(() => ebb.peers().length === 2);
            await settle(net);
            await one.run("format.toggleStarred", 1, 0);
            await settle(net);
            await two.run("format.toggleBold", 1, 0);
            await settle(net);
            for (const app of [two, one, ebb]) await app.close();
            await one.openAlone([...one.files.keys()][0]);
            expect(one.sheet().meta["1,0"]).toEqual({ bold: true, starred: true });

            await two.join(await one.share());
            expect(two.at.store.useFlowStore.getState().docPath).toBe(theirs);
            await connected(one, two);
            await settle(net);
            await two.run("format.toggleHighlight", 1, 0);
            await settle(net);
            for (const { sheet } of [one, two]) {
                expect(sheet().meta["1,0"]).toEqual({ bold: true, starred: true, highlight: true });
            }
        }));
});

describe("a flow file", () => {
    let plus: App;
    let ebb: App;
    let net: Net;

    beforeAll(async () => {
        net = createNet();
        plus = await start("plus", HOST, net);
        ebb = await start("ebb", GUEST, net);
        await plus.create();
        await plus.type(0, 0, TEXT);
        await plus.type(1, 0, "second");
    });
    afterAll(async () => {
        await ebb.close();
        await plus.close();
    });

    it("opens in ebb after a cell was sent to CardMirror", async () => {
        await plus.run("cell.sendToDoc", 0, 0);
        await until(() => plus.sheet().meta["0,0"]?.source !== undefined);
        const text = await plus.save();
        expect(ebb.at.file.parseFlowFile(text).sheets[1].meta["0,0"].source).toEqual({
            app: "cardmirror",
            token: "cm1",
            key: "",
            title: "1AR",
        });
    });

    it("opens in ebb once ebb+ has saved it, if an earlier build left the key out", async () => {
        const old = (await plus.save()).replace(/"key": "",\s*/, "");
        expect(() => ebb.at.file.parseFlowFile(old)).toThrow(/source\.key/);
        const opened = plus.at.file.parseFlowFile(old);
        expect(() => ebb.at.file.parseFlowFile(plus.at.file.serializeFlow(opened))).not.toThrow();
    });

    it("opens in ebb with every mark ebb+ has, and ebb keeps the text", async () => {
        await mark(plus, 0, 0, OURS);
        const path = `/flows/from-plus.ebb`;
        ebb.files.set(path, await plus.save());
        await ebb.openAlone(path);
        expect(ebb.column(0)).toEqual([TEXT, "second"]);
        await ebb.type(2, 0, "third");
        expect(plus.at.file.parseFlowFile(await ebb.save()).sheets[1].data).toHaveLength(3);
    });

    // The list of marks ebb does not know is only right about this release.
    it("has no mark ebb learned since", () => {
        const kept = Object.keys(ebb.sheet().meta["0,0"] ?? {});
        expect(PLUS_MARKS.filter((name) => kept.includes(name))).toEqual([]);
    });
});

// The two debaters here never installed ebb+, and were only sent a file.
describe("a flow marked in ebb+ and sent to two people on ebb", () => {
    it("is not doubled when they share it, work alone, and share it again", () =>
        seated(async (seat) => {
            const net = createNet();
            const coach = await seat("plus", THIRD, net);
            const path = await coach.create();
            for (const [row, line] of ["one", "two", "three"].entries()) {
                await coach.type(row, 0, line);
            }
            const marks = { starred: true, num: "4", highlight: true };
            await mark(coach, 1, 0, marks);
            await coach.close();

            const host = await seat("ebb", HOST, net);
            const guest = await seat("ebb", GUEST, net);
            for (const debater of [host, guest]) {
                debater.files.set(path, coach.files.get(path)!);
                // Read before anyone thought of sharing it.
                debater.sharing(false);
                await debater.open(path);
                expect(debater.sheet().meta["1,0"]).toEqual({ highlight: true });
                await debater.close();
                debater.sharing(true);
            }
            await host.open(path);
            expect(await guest.join(await host.share())).toBe(path);
            await connected(host, guest);
            await settle(net);
            await guest.type(3, 0, "together");
            await settle(net);

            await guest.close();
            await guest.openAlone(path);
            await guest.type(4, 0, "alone");
            await guest.run("cell.insert", 0, 0);
            await guest.type(0, 0, "above it all");
            await guest.close();
            await guest.open(path);
            await connected(host, guest);
            await settle(net);
            const all = ["above it all", "one", "two", "three", "together", "alone"];
            expect(guest.column(0)).toEqual(all);
            expect(host.column(0)).toEqual(all);

            // And back to the coach, with the marks on the line they were on.
            const { sheets } = coach.at.file.parseFlowFile(await host.save());
            expect(sheets[1].meta).toEqual({ "2,0": marks });
        }));
});

/**
 * The one way ebb comes to hold marks it does not know. It drops them from a
 * sheet as soon as it draws one, and keeps them in its replica, which is the
 * same drift a star sent over the wire would cause.
 */
describe.each(["ebb", "plus"] as const)("a flow both had, hosted on %s", (hosting) => {
    it("is not doubled when it is shared, worked on alone, and shared again", async () => {
        const net = createNet();
        const plus = await start("plus", GUEST, net);
        const ebb = await start("ebb", HOST, net);
        const [host, guest] = hosting === "ebb" ? [ebb, plus] : [plus, ebb];
        const sharing = (on: boolean) => {
            for (const { at } of [plus, ebb]) {
                at.store.useFlowStore.setState({ collabEnabled: on });
            }
        };

        // Before either had shared anything: made on ebb+, sent over, opened.
        sharing(false);
        const path = await plus.create();
        await plus.type(0, 0, "perm");
        await plus.type(1, 0, TEXT);
        await mark(plus, 1, 0, OURS);
        await plus.close();
        ebb.files.set(path, plus.files.get(path)!);
        await ebb.open(path);
        await ebb.close();
        sharing(true);

        await host.open(path);
        await guest.join(await host.share());
        const together = () => ebb.peers().length === 1 && plus.peers().length === 1;
        await until(together);
        await settle(net);
        await plus.run("cell.insert", 1, 0);
        await plus.type(1, 0, "inserted");
        await settle(net);
        await ebb.type(3, 0, "from ebb");
        await settle(net);
        expect(plus.sheet().meta["2,0"]).toMatchObject(OURS);

        await ebb.close();
        await ebb.openAlone(path);
        await ebb.type(4, 0, "alone");
        await ebb.close();
        await ebb.open(path);
        await until(together);
        await settle(net);
        const all = ["perm", "inserted", TEXT, "from ebb", "alone"];
        expect(ebb.column(0)).toEqual(all);
        expect(plus.column(0)).toEqual(all);
        expect(plus.sheet().meta["2,0"]).toMatchObject(OURS);
        await plus.close();
        await ebb.close();
    });
});

/** A round two people have shared, typed in from both sides and closed again. */
async function sharedOnce(net: Net, host: App, guest: App): Promise<[string, string]> {
    const path = await host.create();
    await host.type(0, 0, "perm");
    const theirs = await guest.join(await host.share());
    await connected(host, guest);
    await settle(net);
    await host.type(1, 0, "from the host");
    await settle(net);
    await guest.type(2, 0, "from the guest");
    await settle(net);
    // One made between two others, which nothing about its row gives away.
    await host.run("cell.insert", 1, 0);
    await host.type(1, 0, "no link");
    await settle(net);
    expect(guest.column(0)).toEqual(SHARED);
    await guest.close();
    await host.close();
    return [path, theirs];
}
const SHARED = ["perm", "no link", "from the host", "from the guest"];

// Installing ebb+ moves nothing but settings and recent flows, and starts with
// sharing off. The round is still the round, on this side and on the partner's.
describe.each(["ebb", "plus"] as const)(
    "a round shared from ebb with a partner on %s",
    (theirs) => {
        describe.each(["hosts", "joins"] as const)("and opened in ebb+, which %s", (does) => {
            it.each([
                ["with sharing on from the start", { on: true, alone: false }],
                [
                    "with sharing turned on while it is open, and typed in before",
                    { on: false, alone: true },
                ],
            ])("has every line once, %s", (_, { on, alone }) =>
                seated(async (seat) => {
                    const net = createNet();
                    const old = await seat("ebb", HOST, net);
                    const partner = await seat(theirs, GUEST, net);
                    const [mine] = await sharedOnce(net, old, partner);

                    const sam = await seat("plus", THIRD, net, old);
                    sam.sharing(on);
                    await sam.openAlone(mine);
                    expect(sam.column(0)).toEqual(SHARED);
                    // ebb's word for it, taken whole: the names, and who else has them.
                    const [kept] = [...sam.sidecars.values()].map((text) => JSON.parse(text));
                    expect(kept).toMatchObject({ peers: [GUEST], file: mine });
                    if (alone) {
                        await sam.type(4, 0, "typed alone");
                        await sam.type(1, 0, "no link, extended");
                    }
                    sam.sharing(true);
                    const all = alone
                        ? ["perm", "no link, extended", ...SHARED.slice(2), "typed alone"]
                        : SHARED;
                    if (does === "hosts") {
                        // ebb forgets who it has just joined when that opens a file,
                        // and connects only where the round was on screen already.
                        if (theirs === "ebb") await partner.openAlone(mine);
                        await partner.join(await sam.share());
                    } else {
                        // The partner's file is on their own disk, under the same name.
                        await partner.openAlone(mine);
                        await sam.join(await partner.share());
                    }
                    await connected(sam, partner);
                    await settle(net);
                    expect(sam.column(0)).toEqual(all);
                    expect(partner.column(0)).toEqual(all);

                    await partner.type(all.length, 0, "and on");
                    await settle(net);
                    expect(sam.column(0)).toEqual([...all, "and on"]);
                    expect(old.sidecars.size).toBe(1);
                }),
            );
        });
    },
);

describe("a round shared from ebb+ and shared again from ebb on the same computer", () => {
    it.each(["ebb", "plus"] as const)("has every line once, with a partner on %s", (theirs) =>
        seated(async (seat) => {
            const net = createNet();
            const ebb = await seat("ebb", HOST, net);
            const plus = await seat("plus", THIRD, net, ebb);
            const partner = await seat(theirs, GUEST, net);
            const mine = await plus.create();
            await plus.type(0, 0, "perm");
            await plus.type(1, 0, TEXT);
            await mark(plus, 1, 0, OURS);
            const theirFile = await partner.join(await plus.share());
            await connected(plus, partner);
            await partner.type(2, 0, "from the partner");
            await plus.run("cell.insert", 1, 0);
            await plus.type(1, 0, "between");
            await settle(net);
            await partner.save();
            await plus.save();
            await plus.toStart();
            await partner.toStart();

            await ebb.openAlone(mine);
            // ebb forgets who it has just joined when that opens a file, and connects
            // only where the round was on screen already.
            if (theirs === "ebb") await partner.openAlone(theirFile);
            await partner.join(await ebb.share());
            await connected(ebb, partner);
            await ebb.type(4, 0, "from ebb");
            await settle(net);
            const all = ["perm", "between", TEXT, "from the partner", "from ebb"];
            expect(ebb.column(0)).toEqual(all);
            expect(partner.column(0)).toEqual(all);
            expect(partner.files.get(theirFile)).toBeDefined();
            await ebb.save();
            await ebb.toStart();

            // And back again, with the marks only ebb+ knows where they were.
            await plus.openAlone(mine);
            expect(plus.column(0)).toEqual(all);
            expect(plus.sheet().meta["2,0"]).toMatchObject(OURS);
        }),
    );
});

describe("one flow, worked on in both apps by turns", () => {
    it.each(["ebb", "plus"] as const)("is not doubled when it is shared again, with %s", (theirs) =>
        seated(async (seat) => {
            const net = createNet();
            const ebb = await seat("ebb", HOST, net);
            const plus = await seat("plus", THIRD, net, ebb);
            const partner = await seat(theirs, GUEST, net);
            const [mine] = await sharedOnce(net, plus, partner);

            await ebb.openAlone(mine);
            await ebb.type(4, 0, "typed in ebb");
            await ebb.run("cell.insert", 0, 0);
            await ebb.type(0, 0, "above it all, in ebb");
            await ebb.close();

            await plus.openAlone(mine);
            await partner.join(await plus.share());
            await connected(plus, partner);
            await settle(net);
            const all = ["above it all, in ebb", ...SHARED, "typed in ebb"];
            expect(plus.column(0)).toEqual(all);
            expect(partner.column(0)).toEqual(all);
        }),
    );
});

describe("a round whose cells have lost their names", () => {
    it.each(["ebb", "plus"] as const)("is joined as a flow of its own, hosted on %s", (theirs) =>
        seated(async (seat) => {
            const net = createNet();
            const old = await seat("ebb", HOST, net);
            const partner = await seat(theirs, GUEST, net);
            const [mine] = await sharedOnce(net, old, partner);
            old.sidecars.clear();

            const sam = await seat("plus", THIRD, net, old);
            await sam.openAlone(mine);
            await sam.type(4, 0, "typed alone");
            const kept = [...SHARED, "typed alone"];
            await partner.openAlone(mine);
            const path = await sam.join(await partner.share());
            expect(path).not.toBe(mine);
            await connected(sam, partner);
            await settle(net);
            await sam.type(4, 0, "together again");
            await settle(net);
            for (const { column } of [sam, partner]) {
                expect(column(0)).toEqual([...SHARED, "together again"]);
            }
            await sam.close();
            // The first file is as it was left, and opening it reaches nobody.
            await sam.open(mine);
            await settle(net);
            expect(sam.peers()).toHaveLength(0);
            expect(sam.column(0)).toEqual(kept);
            expect(partner.column(0)).toEqual([...SHARED, "together again"]);
        }),
    );
});

describe("two partners who each worked alone", () => {
    it.each([
        ["plus", "plus"],
        ["plus", "ebb"],
        ["ebb", "plus"],
    ] as const)("keep all their lines, %s hosting %s", (hosting, joining) =>
        seated(async (seat) => {
            const net = createNet();
            const host = await seat(hosting, HOST, net);
            const guest = await seat(joining, GUEST, net);
            const [ours, theirs] = await sharedOnce(net, host, guest);
            const typed = new Map<App, string[]>();
            for (const [app, path] of [
                [host, ours],
                [guest, theirs],
            ] as const) {
                await app.openAlone(path);
                const lines = [1, 2, 3].map(
                    (n) => `${app === host ? "host" : "guest"}, alone ${n}`,
                );
                for (const [i, line] of lines.entries()) await app.type(4 + i, 0, line);
                typed.set(app, lines);
                await app.close();
            }
            await host.open(ours);
            await guest.open(theirs);
            await connected(host, guest);
            await settle(net);
            const all = host.column(0);
            expect(guest.column(0)).toEqual(all);
            expect(all.slice(0, 4)).toEqual(SHARED);
            expect(all.slice(4).toSorted()).toEqual([...typed.values()].flat().toSorted());
        }),
    );
});

describe("a round taken up again by a different host", () => {
    it.each([
        ["closed", "ebb"],
        ["closed", "plus"],
        ["open and waiting", "ebb"],
        ["open and waiting", "plus"],
    ] as const)("connects a guest whose copy is %s, hosted on %s", (state, hosting) =>
        seated(async (seat) => {
            const net = createNet();
            const first = await seat("plus", HOST, net);
            const guest = await seat("plus", GUEST, net);
            const other = await seat(hosting, THIRD, net);
            const path = await first.create();
            await first.type(0, 0, "perm");
            for (const app of [guest, other]) await app.join(await first.share());
            await until(() => first.peers().length === 2);
            await settle(net);
            await other.close();
            if (state === "closed") await guest.close();
            // The laptop everyone was connected to goes.
            await first.close();
            await settle(net);

            await other.openAlone(path);
            await guest.join(await other.share());
            await connected(guest, other);
            await other.type(1, 0, "from the new host");
            await settle(net);
            await guest.type(2, 0, "and back");
            await settle(net);
            for (const { column } of [guest, other]) {
                expect(column(0)).toEqual(["perm", "from the new host", "and back"]);
            }
        }),
    );
});

describe("the first words of a session", () => {
    it("are read by ebb as they were meant", async () => {
        const ebb = await start("ebb", HOST, createNet());
        expect(ebb.at.wire.PROTOCOL_MAJOR).toBe(HELLO.protocol);
        expect(ebb.at.wire.parseWireMessage({ ...HELLO })).toMatchObject(HELLO);
        expect(ebb.at.wire.parseWireMessage({ ...HELLO_ACK })).toMatchObject({
            ok: true,
            role: "editor",
        });
        expect(ebb.at.ticket.parseTicket(TICKET)?.endpointId).toBe(HOST_ID);
    });
});
