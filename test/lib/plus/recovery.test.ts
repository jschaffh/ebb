/**
 * Which names a round's cells come up under, for every way a file and a sidecar
 * can stand to each other. What the two apps then do with them between two
 * machines is held by `test/compat`.
 */

import { beforeEach, describe, expect, it } from "vitest";

import { liveCells, projectDoc, seedDoc } from "@/lib/collab/doc";
import { hashText } from "@/lib/collab/hash";
import { clearShellStrings } from "@/lib/collab/machineName";
import { merge } from "@/lib/collab/merge";
import { applyOp, type CollabOp, type OpContext } from "@/lib/collab/ops";
import { adoptJoinedDoc, persistReplica, recoverReplica } from "@/lib/collab/persist";
import {
    clearReplica,
    driftedSheetIds,
    getReplica,
    recordOp,
    replicaActor,
} from "@/lib/collab/replica";
import {
    forgetRoundPeers,
    knownRoundPeers,
    knownRoundRelays,
    knownRoundViewers,
    rememberRoundPeers,
    rememberRoundRelay,
    rememberRoundRole,
} from "@/lib/collab/roundPeers";
import { readSidecar, serializeSidecar } from "@/lib/collab/sidecar";
import { setSidecarFs } from "@/lib/collab/sidecarFs";
import { createClock } from "@/lib/collab/stamp";
import type { CollabDoc } from "@/lib/collab/types";
import { makeFlowRound, makeFlowSheet, type FlowRound, type FlowSheet } from "@/lib/model/flow";
import { serializeFlow } from "@/lib/persistence/flowFile";
import { beyond } from "@/lib/plus/docDiff";
import { wouldDouble } from "@/lib/plus/recovery";
import { useFlowStore } from "@/lib/store/useFlowStore";

const [ME, ALEX, KIM] = ["e", "a", "c"].map((letter) => letter.repeat(64));
const PATH = "/flows/round.ebb";

let own: Map<string, string>;
let ebbs: Map<string, string>;
/** The round as its file has it, which is what both are asked to match. */
let round: FlowRound;
let sheet: FlowSheet;
let alex: OpContext;

const sheetOf = (doc: CollabDoc) => doc.sheets[sheet.id];
const column = (doc: CollabDoc, col = 0) => liveCells(sheetOf(doc), col).map((c) => c.text);
const write = (doc: CollabDoc, by: OpContext, ...ops: CollabOp[]) =>
    ops.reduce((held, op) => applyOp(held, op, by), doc);
const text = (row: number, value: string): CollabOp => ({
    kind: "cellText",
    sheetId: sheet.id,
    col: 0,
    row,
    text: value,
});
const insert = (row: number): CollabOp => ({ kind: "insertCell", sheetId: sheet.id, col: 0, row });

/** Puts a sidecar in one app's folder, as written beside `beside` in `file`. */
function leave(
    where: Map<string, string>,
    doc: CollabDoc,
    beside: FlowRound,
    more: { peers?: string[]; viewers?: string[]; file?: string } = {},
): void {
    where.set(
        doc.roundId,
        serializeSidecar({
            roundId: doc.roundId,
            flowHash: hashText(serializeFlow(beside)),
            peers: [ALEX],
            viewers: [],
            relays: {},
            doc,
            ...more,
        }),
    );
}

/** Opens the round the way the editor does: the store first, then the disk. */
async function open(file = PATH, at = round): Promise<CollabDoc> {
    clearReplica();
    useFlowStore.getState().loadRound(at, { docPath: file });
    await recoverReplica(at, serializeFlow(at));
    return getReplica()!;
}

/** A round two people typed in, whose cells are named for who made them. */
let shared: CollabDoc;

beforeEach(() => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
        invoke: async (command: string) => (command === "collab_endpoint_id" ? ME : ""),
    };
    clearShellStrings();
    [own, ebbs] = [new Map(), new Map()];
    setSidecarFs({
        read: async (id) => own.get(id) ?? null,
        write: async (id, contents) => void own.set(id, contents),
        readEbb: async (id) => ebbs.get(id) ?? null,
    });
    clearReplica();
    forgetRoundPeers();
    useFlowStore.setState({ collabEnabled: true, round: null, docPath: null });

    round = makeFlowRound({});
    sheet = round.sheets.find(({ kind }) => kind !== "cx")!;
    sheet.data = [["perm"], ["cap bad"]];
    alex = { actor: ALEX, clock: createClock(ALEX, () => 5_000) };
    shared = write(seedDoc(round), alex, insert(1), text(1, "no link"), text(3, "last"));
    round = { ...projectDoc(shared, round), updatedAt: 6_000 };
    sheet = round.sheets.find(({ id }) => id === sheet.id)!;
});

/** The same round, changed after the sidecar was written. */
function changed(data: (string | null)[][], more: Partial<FlowRound> = {}): FlowRound {
    const sheets = round.sheets.map((s) => (s.id === sheet.id ? { ...s, data } : s));
    return { ...round, sheets, updatedAt: 9_000, ...more };
}

describe("where the names come from", () => {
    it("is ebb's folder, for a round that was shared from there", async () => {
        leave(ebbs, shared, round);
        expect(await open()).toEqual(shared);
        expect(knownRoundPeers(round.id)).toEqual([ALEX]);
    });

    it("is written down here at once, and never there", async () => {
        leave(ebbs, shared, round);
        const theirs = ebbs.get(round.id);
        await open();
        await Promise.resolve();
        expect(readSidecar(own.get(round.id)!, round.id)).toMatchObject({
            file: PATH,
            peers: [ALEX],
            doc: shared,
        });
        expect(ebbs.get(round.id)).toBe(theirs);
    });

    it("is the same with shared editing off, and nobody is dialled", async () => {
        useFlowStore.setState({ collabEnabled: false });
        leave(ebbs, shared, round);
        clearReplica();
        useFlowStore.getState().loadRound(round, { docPath: PATH });
        expect(await recoverReplica(round, serializeFlow(round))).toEqual([]);
        expect(getReplica()).toEqual(shared);
        // Known all the same, for when it goes on.
        expect(knownRoundPeers(round.id)).toEqual([ALEX]);
    });

    it("keeps up with a shared round while shared editing is off", async () => {
        useFlowStore.setState({ collabEnabled: false });
        leave(own, shared, round, { file: PATH });
        await open();
        recordOp(text(4, "typed alone"));
        useFlowStore.getState().updateSheetData(sheet.id, [...sheet.data, ["typed alone"]], {});
        const typed = useFlowStore.getState().round!;
        await persistReplica(typed, serializeFlow(typed), PATH);
        const kept = readSidecar(own.get(round.id)!, round.id)!;
        expect(column(kept.doc)).toContain("typed alone");
    });

    // ebb seeds a round afresh when its own sidecar is behind, and then writes
    // one that fits the file and names nothing a partner has.
    it("is this app's, over one ebb made up since", async () => {
        const typed = changed([["perm"], ["no link"], ["cap bad"], ["last"], ["in ebb"]]);
        leave(own, shared, round, { file: PATH });
        leave(ebbs, seedDoc(typed), typed, { peers: [] });
        const doc = await open(PATH, typed);
        expect(column(doc)).toEqual(["perm", "no link", "cap bad", "last", "in ebb"]);
        expect(Object.keys(sheetOf(doc).cells)).toEqual(
            expect.arrayContaining(Object.keys(sheetOf(shared).cells)),
        );
    });

    it("is whichever of the two has everything the other has", async () => {
        const later = write(shared, alex, text(4, "shared from ebb, later"));
        const now = { ...projectDoc(later, round), updatedAt: 6_000 };
        leave(own, shared, round, { file: PATH });
        leave(ebbs, later, now);
        expect(await open(PATH, now)).toEqual(later);
        leave(own, later, now, { file: PATH });
        leave(ebbs, shared, round);
        expect(await open(PATH, now)).toEqual(later);
    });

    it("is the file, where a sidecar holds something no document does", async () => {
        const broken = structuredClone(shared) as unknown as Record<string, unknown>;
        broken.sheets = { [sheet.id]: { id: sheet.id, cells: { x: null }, fields: null } };
        leave(own, broken as unknown as CollabDoc, changed([["older"]]), { file: PATH });
        expect(column(await open())).toEqual(["perm", "no link", "cap bad", "last"]);
    });
});

describe("a file that was worked on since", () => {
    const now = () =>
        changed([["perm"], ["opened in ebb"], ["no link"], ["cap good"], ["last"]], {
            event: "pf",
            scouting: { ...round.scouting, judge: "Kim" },
        });

    it("is what the replica says, under the names it had", async () => {
        leave(own, shared, round, { file: PATH });
        const doc = await open(PATH, now());
        expect(column(doc)).toEqual(["perm", "opened in ebb", "no link", "cap good", "last"]);
        expect(driftedSheetIds(now())).toEqual([]);
        expect(projectDoc(doc, now())).toEqual(now());
    });

    it("reaches a partner as the edits it was", async () => {
        leave(own, shared, round, { file: PATH });
        const doc = await open(PATH, now());
        const theirs = merge(shared, beyond(shared, doc)).doc;
        expect(projectDoc(theirs, now())).toEqual(now());
        // And one of theirs made after it stands.
        const after = { actor: ALEX, clock: createClock(ALEX, () => 9_500) };
        const both = merge(doc, write(shared, after, text(2, "cap very bad"))).doc;
        expect(column(both)).toEqual(["perm", "opened in ebb", "no link", "cap very bad", "last"]);
    });

    it("has the sheets and the names of sheets it has", async () => {
        const second = makeFlowSheet({ title: "DA", group: "neg", order: 1 });
        const both = { ...round, sheets: [...round.sheets, second] };
        leave(own, seedDoc(both), both, { file: PATH });
        const added = makeFlowSheet({ title: "T", group: "neg", order: 2 });
        added.data = [["violation"]];
        const kept = round.sheets.map((s) => (s.id === sheet.id ? { ...s, title: "Case" } : s));
        const file = { ...round, sheets: [...kept, added], updatedAt: 9_000 };
        const doc = await open(PATH, file);
        expect(projectDoc(doc, file)).toEqual(file);
        expect(doc.sheets[second.id].deleted).not.toBeNull();
    });

    it("is written here in this install's name", async () => {
        leave(own, shared, round, { file: PATH });
        await open(PATH, now());
        expect(replicaActor()).toBe(ME);
        const made = liveCells(sheetOf(getReplica()!), 0)[1];
        expect(made).toMatchObject({ text: "opened in ebb", actor: ME });
    });

    // A backup put back, or a crash before the last save landed.
    it("undoes nothing for a partner when it is the older of the two", async () => {
        leave(own, shared, round, { file: PATH });
        const old = changed([["perm"], ["cap bad"]], { updatedAt: 4_000 });
        const doc = await open(PATH, old);
        expect(column(doc)).toEqual(["perm", "cap bad"]);
        expect(column(merge(shared, beyond(shared, doc)).doc)).toEqual(column(shared));
        expect(column(merge(doc, shared).doc)).toEqual(column(shared));
    });

    it("takes in what is typed while the disk is still answering", async () => {
        leave(own, shared, round, { file: PATH });
        clearReplica();
        useFlowStore.getState().loadRound(round, { docPath: PATH });
        const opening = recoverReplica(round, serializeFlow(round));
        const data = [...sheet.data, ["typed at once"]];
        useFlowStore.getState().updateSheetData(sheet.id, data, {});
        await opening;
        expect(column(getReplica()!)).toEqual(data.map(([line]) => line));
        expect(driftedSheetIds(useFlowStore.getState().round!)).toEqual([]);
    });
});

// Save As keeps the round's id, so a folder can hold many flows under one, and
// only one of them is the round a sidecar was written for.
describe("another file that holds the same round", () => {
    const OTHER = "/flows/next-round.ebb";
    const next = () => changed([["perm"], ["a new round"], ["last"]]);

    beforeEach(() => leave(own, shared, round, { file: PATH }));

    it("keeps the names of the lines it has too, and says nothing about the rest", async () => {
        const doc = await open(OTHER, next());
        expect(column(doc)).toEqual(["perm", "a new round", "last"]);
        // The partner in the first one loses no line to this.
        const theirs = merge(shared, beyond(shared, doc)).doc;
        expect(column(theirs)).toEqual(expect.arrayContaining(column(shared)));
        expect(wouldDouble({ doc, shared: true }, shared)).toBe(false);
    });

    it("has none of its partners", async () => {
        rememberRoundPeers(round.id, [ALEX, KIM]);
        await open(OTHER, next());
        expect(knownRoundPeers(round.id)).toEqual([]);
    });

    it("leaves the first one its sidecar, until it is shared itself", async () => {
        const before = own.get(round.id);
        await open(OTHER, next());
        await persistReplica(next(), serializeFlow(next()), OTHER);
        expect(own.get(round.id)).toBe(before);
        rememberRoundPeers(round.id, [KIM]);
        await persistReplica(next(), serializeFlow(next()), OTHER);
        expect(readSidecar(own.get(round.id)!, round.id)).toMatchObject({ file: OTHER });
    });

    it("is taken for one even where it was saved over the first", async () => {
        const over = changed([["nothing"], ["of what"], ["was here"]]);
        const doc = await open(PATH, over);
        expect(knownRoundPeers(round.id)).toEqual([]);
        expect(column(merge(shared, beyond(shared, doc)).doc)).toEqual(
            expect.arrayContaining(column(shared)),
        );
    });

    it("does not write its cells into the one that is open", async () => {
        await open();
        const before = own.get(round.id);
        await persistReplica(next(), serializeFlow(next()), OTHER);
        expect(column(getReplica()!)).toEqual(column(shared));
        expect(own.get(round.id)).toBe(before);
    });

    it("does not write over what a join has just filed for a new one", async () => {
        await open();
        const theirs = write(shared, alex, text(4, "from the host"));
        await adoptJoinedDoc(theirs, "the new file", [ALEX], OTHER);
        await persistReplica(round, serializeFlow(round), PATH);
        expect(readSidecar(own.get(round.id)!, round.id)!.doc).toEqual(theirs);
    });
});

describe("who a round remembers", () => {
    it("is everyone from the sidecar and everyone from this run", async () => {
        leave(own, shared, round, { file: PATH, peers: [ALEX], viewers: [ALEX] });
        rememberRoundRole(round.id, KIM, "viewer");
        rememberRoundRelay(round.id, KIM, "https://kim.example/");
        await open();
        expect(knownRoundPeers(round.id)).toEqual([ALEX, KIM]);
        expect(knownRoundViewers(round.id)).toEqual([ALEX, KIM]);
        expect(knownRoundRelays(round.id)).toEqual({ [KIM]: "https://kim.example/" });
    });
});

describe("a round nobody has shared", () => {
    it("is written in nobody's name, as the same file elsewhere would be", async () => {
        await open();
        expect(replicaActor()).toBe("");
        expect(getReplica()).toEqual(seedDoc(round));
    });
});

describe("whether two copies would double", () => {
    /** This machine's copy, of a round someone else has been in unless said not. */
    const copy = (doc: CollabDoc, withSomeone = true) => ({ doc, shared: withSomeone });
    const me = (): OpContext => ({ actor: ME, clock: createClock(ME, () => 7_000) });

    it("is said of one that was named afresh from the file", () => {
        expect(wouldDouble(copy(seedDoc(round)), shared)).toBe(true);
        expect(wouldDouble(copy(shared), seedDoc(round))).toBe(true);
        expect(wouldDouble(copy(shared), shared)).toBe(false);
    });

    it("is not said of two people who typed the same words alone", () => {
        const mine = write(shared, me(), text(4, "perm"), text(5, "no link"), text(6, "mine"));
        const theirs = write(shared, alex, text(4, "no link"), text(5, "perm"), text(6, "theirs"));
        expect(wouldDouble(copy(mine), theirs)).toBe(false);
    });

    it("is said of two that share most of what each added", () => {
        const lines = ["one", "two", "three", "four"].map((line, i) => text(4 + i, line));
        const [mine, theirs] = [me(), alex].map((by) => write(shared, by, ...lines));
        expect(wouldDouble(copy(mine), theirs)).toBe(true);
    });

    // Neither had sharing on, so all either has is the file, and both read the
    // names of the cells off its rows.
    it.each([
        ["a row was opened in", [["perm"], ["NEW"], ["no link"], ["turn"], ["kick it"]]],
        ["a line was reworded in", [["perm"], ["no link, 2AC"], ["turn"], ["kick it"]]],
        ["a blank was filled in", [["perm", "an answer"], ["no link"], ["turn"], ["kick it"]]],
    ])("is said of a file that %s after a copy was sent over", (_, data) => {
        const sent = seedDoc(changed([["perm", null], ["no link"], ["turn"], ["kick it"]]));
        const since = seedDoc(changed(data));
        expect(wouldDouble(copy(sent, false), since)).toBe(true);
        expect(wouldDouble(copy(since, false), sent)).toBe(true);
        expect(wouldDouble(copy(since, false), since)).toBe(false);
    });

    describe("in a file two people typed in before they shared it", () => {
        const file = () => seedDoc(changed([["perm"], ["no link"], [null]]));
        const nobody = (at: number): OpContext => ({ actor: "", clock: createClock("", () => at) });

        it("is said when both wrote on one row", () => {
            const mine = write(file(), nobody(1_000), text(2, "mine"));
            const theirs = write(file(), nobody(2_000), text(2, "theirs"));
            expect(wouldDouble(copy(mine, false), theirs)).toBe(true);
            // Emptied again is written on: the blank would win.
            const undone = write(mine, nobody(3_000), text(2, ""));
            expect(wouldDouble(copy(undone, false), theirs)).toBe(true);
            // Read back out of the file since, it has no time to go by.
            const read = seedDoc(changed([["perm"], ["no link"], ["mine"]]));
            expect(wouldDouble(copy(read, false), theirs)).toBe(true);
        });

        it("is not said when each wrote on rows of their own", () => {
            const mine = write(file(), nobody(1_000), text(2, "mine"));
            const theirs = write(file(), nobody(2_000), text(4, "theirs"));
            expect(wouldDouble(copy(mine, false), theirs)).toBe(false);
            expect(wouldDouble(copy(file(), false), theirs)).toBe(false);
        });

        // ebb writes in nobody's name whenever it is alone, so in a round that has
        // been shared this is only a later edit of the same line.
        it("is not said of an edit in a round the two have shared", () => {
            const before = write(file(), nobody(1_000), text(2, "together"));
            const after = write(before, nobody(2_000), text(2, "edited alone, on ebb"));
            expect(wouldDouble(copy(before), after)).toBe(false);
            expect(wouldDouble(copy(after), before)).toBe(false);
        });
    });
});
