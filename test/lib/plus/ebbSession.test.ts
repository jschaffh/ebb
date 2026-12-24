/**
 * A session with someone on ebb, over the in-process network.
 *
 * The peer here is this build with its greeting blanked and its grid's habit
 * acted out: a restyle writes back the marks ebb knows and no others. The real
 * ebb takes its place in `test/compat`; this is the part every run can hold.
 */

import { beforeEach, describe, expect, it } from "vitest";

import { liveCells, seedDoc } from "@/lib/collab/doc";
import { merge } from "@/lib/collab/merge";
import { applyOp, type CollabOp, type OpContext } from "@/lib/collab/ops";
import type { PeerConn, PeerLinkFactory, WireMessage } from "@/lib/collab/peerLink";
import { createMemoryNet } from "@/lib/collab/peerLinkMemory";
import { forgetRoundPeers } from "@/lib/collab/roundPeers";
import { startCollabSession, type CollabSession } from "@/lib/collab/session";
import { createClock } from "@/lib/collab/stamp";
import { encodeTicket } from "@/lib/collab/ticket";
import type { CollabDoc, Role } from "@/lib/collab/types";
import { makeFlowRound, type CellMeta, type FlowRound } from "@/lib/model/flow";
import { PLUS_MARKS } from "@/lib/plus/ebbCompat";
import { useFlowStore } from "@/lib/store/useFlowStore";

const [ALEX, RAE, SAM] = ["a", "b", "c"].map((letter) => letter.repeat(64));

const net = createMemoryNet();
let round: FlowRound;
let sheetId: string;
/** Every document message sent, by whoever sent it. */
let documents: { from: string; msg: WireMessage }[];
let due: { fn: () => void; at: number }[];
let now: number;

function schedule(fn: () => void, ms: number): () => void {
    const entry = { fn, at: now + ms };
    due.push(entry);
    return () => void (due = due.filter((other) => other !== entry));
}

/** Runs the clock forward in small steps, letting each answer be answered. */
async function run(ms: number): Promise<void> {
    for (const end = now + ms; now < end;) {
        now += 10;
        const ready = due.filter(({ at }) => at <= now);
        due = due.filter(({ at }) => at > now);
        for (const { fn } of ready) fn();
        for (let i = 0; i < 12; i++) await Promise.resolve();
    }
}

/** A network that keeps count, and takes the word ebb+ out of ebb's mouth. */
function linkFor(id: string, app: "ebb" | "plus"): PeerLinkFactory {
    const watch = (conn: PeerConn): PeerConn => ({
        ...conn,
        send(msg) {
            if (msg.type === "delta" || msg.type === "state") documents.push({ from: id, msg });
            const greeting = msg.type === "hello" || msg.type === "helloAck";
            conn.send(
                app === "ebb" && greeting ? ({ ...msg, capabilities: [] } as WireMessage) : msg,
            );
        },
    });
    return async (config) => {
        const link = await net.create(id)(config);
        return {
            ...link,
            dial: async (target, relay) => watch(await link.dial(target, relay)),
            listen: (onPeer) => link.listen((conn) => onPeer(watch(conn))),
        };
    };
}

interface Peer {
    id: string;
    session: CollabSession;
    doc(): CollabDoc;
    marks(): CellMeta;
    write(...ops: CollabOp[]): Promise<void>;
    /** Marks the cell. On ebb, that is all the cell is left with. */
    restyle(meta: CellMeta): Promise<void>;
}

async function sit(
    id: string,
    app: "ebb" | "plus",
    host?: Peer,
    role: Role = "editor",
    kept?: CollabDoc,
) {
    let doc = kept ?? seedDoc(round);
    const ctx: OpContext = { actor: id, clock: createClock(id, () => 1_000 + now) };
    const ticket = host && encodeTicket(await host.session.share(role));
    const session = (await startCollabSession({
        createLink: linkFor(id, app),
        roundId: round.id,
        appVersion: "1",
        doc: () => doc,
        apply(incoming) {
            const merged = merge(doc, incoming);
            doc = merged.doc;
            return merged.dropped;
        },
        schedule,
        ...(host ? { dial: [host.id], ticket } : {}),
    }))!;
    const peer: Peer = {
        id,
        session,
        doc: () => doc,
        marks: () => liveCells(doc.sheets[sheetId], 0)[0].meta as CellMeta,
        async write(...ops) {
            for (const op of ops) doc = applyOp(doc, op, ctx);
            session.notifyLocalChange();
            await run(200);
        },
        restyle: (meta) => peer.write({ kind: "cellMeta", sheetId, col: 0, row: 0, meta }),
    };
    await run(200);
    return peer;
}

beforeEach(() => {
    net.reset();
    forgetRoundPeers();
    documents = [];
    due = [];
    now = 0;
    useFlowStore.setState({ collabEnabled: true, collabRelayEnabled: true });
    round = makeFlowRound({});
    const sheet = round.sheets.find(({ kind }) => kind !== "cx")!;
    sheet.data = [["cap bad"]];
    sheetId = sheet.id;
});

describe("who is on ebb", () => {
    it("is known on both ends of a link, whichever side hosts", async () => {
        const host = await sit(ALEX, "plus");
        await sit(RAE, "ebb", host);
        const other = await sit(SAM, "plus", host);
        const onEbb = (peer: Peer) => peer.session.peers().map((p) => [p.endpointId, p.onEbb]);
        expect(onEbb(host)).toEqual([
            [RAE, true],
            [SAM, false],
        ]);
        expect(onEbb(other)).toEqual([[ALEX, false]]);

        net.reset();
        forgetRoundPeers();
        const hub = await sit(ALEX, "ebb");
        const guest = await sit(RAE, "plus", hub);
        expect(onEbb(guest)).toEqual([[ALEX, true]]);
    });
});

describe("a restyle on ebb", () => {
    it("costs nobody on ebb+ a mark, and nobody has to say so", async () => {
        const host = await sit(ALEX, "plus");
        const ebb = await sit(RAE, "ebb", host);
        const other = await sit(SAM, "plus", host);
        await other.restyle({ starred: true, num: "3" });
        expect(host.marks()).toEqual({ starred: true, num: "3" });
        expect(ebb.marks()).toEqual({});

        documents = [];
        await ebb.restyle({ highlight: true });
        const all = { highlight: true, starred: true, num: "3" };
        expect(host.marks()).toEqual(all);
        expect(other.marks()).toEqual(all);
        expect(ebb.marks()).toEqual({ highlight: true });

        // Told to the host, passed on to the other, and then nothing, past two
        // of the repair ticks that would carry on an argument.
        const said = documents.length;
        expect(said).toBeLessThanOrEqual(3);
        await run(12_000);
        expect(documents).toHaveLength(said);
    });

    it("does not bring back a mark someone on ebb+ took off", async () => {
        const host = await sit(ALEX, "plus");
        const ebb = await sit(RAE, "ebb", host);
        const other = await sit(SAM, "plus", host);
        await host.restyle({ starred: true });
        await other.restyle({});
        await ebb.restyle({ bold: true });
        await run(12_000);
        for (const peer of [host, ebb, other]) expect(peer.marks()).toEqual({ bold: true });
    });

    it("settles with ebb as the hub, where each side's own marks stay its own", async () => {
        const hub = await sit(ALEX, "ebb");
        const one = await sit(RAE, "plus", hub);
        const two = await sit(SAM, "plus", hub);
        await one.restyle({ starred: true });
        await two.restyle({ impact: true });
        await hub.restyle({ highlight: true });
        expect(one.marks()).toEqual({ highlight: true, starred: true });
        expect(two.marks()).toEqual({ highlight: true, impact: true });

        const said = documents.length;
        await run(12_000);
        expect(documents).toHaveLength(said);
    });

    // With ebb in the middle each kept its own, and neither knew. A restyle by
    // one would then have taken off the other's.
    it("costs nothing later, when the two on ebb+ share the round directly", async () => {
        const hub = await sit(ALEX, "ebb");
        const one = await sit(RAE, "plus", hub);
        const two = await sit(SAM, "plus", hub);
        await one.restyle({ starred: true });
        await two.restyle({ impact: true });
        await hub.restyle({ bold: true });
        for (const { session } of [hub, one, two]) await session.stop();

        const host = await sit(RAE, "plus", undefined, "editor", one.doc());
        const guest = await sit(SAM, "plus", host, "editor", two.doc());
        const both = { bold: true, starred: true, impact: true };
        for (const peer of [host, guest]) expect(peer.marks()).toEqual(both);
        documents = [];
        await run(12_000);
        expect(documents).toEqual([]);
        await guest.restyle({ ...guest.marks(), highlight: true });
        expect(host.marks()).toEqual({ ...both, highlight: true });
    });

    it("leaves a viewer on ebb+ with the marks it had, and sends nothing", async () => {
        const hub = await sit(ALEX, "ebb");
        round.sheets[1].meta = { "0,0": { starred: true } };
        const viewer = await sit(RAE, "plus", hub, "viewer");
        expect(viewer.session.role()).toBe("viewer");
        documents = [];
        await hub.restyle({ highlight: true });
        expect(viewer.marks()).toEqual({ highlight: true, starred: true });
        expect(documents.filter(({ from }) => from === RAE)).toEqual([]);
    });
});

// What is typed with no session up is nobody's by name, and ebb answers a whole
// document with what is later than anything in it by anybody.
it("hears what someone on ebb typed alone, though the host typed alone later", async () => {
    const alone = (ms: number, row: number, line: string) =>
        applyOp(
            seedDoc(round),
            { kind: "cellText", sheetId, col: 0, row, text: line },
            { actor: "", clock: createClock("", () => ms) },
        );
    const host = await sit(ALEX, "plus", undefined, "editor", alone(500, 0, "typed later"));
    await sit(RAE, "ebb", host, "editor", alone(400, 1, "typed first"));
    const lines = liveCells(host.doc().sheets[sheetId], 0).map(({ text }) => text);
    expect(lines).toEqual(["typed later", "typed first"]);
});

it("puts nothing ebb does not know on a link to ebb", async () => {
    round.sheets[1].meta = { "0,0": { starred: true, kind: "block", bold: true } };
    const host = await sit(ALEX, "plus");
    const ebb = await sit(RAE, "ebb", host);
    await host.restyle({ id: "a", dropped: true, bold: true });
    await run(12_000);
    expect(documents.some(({ from }) => from === ALEX)).toBe(true);
    const sent = documents.flatMap(({ msg }) =>
        msg.type === "delta" || msg.type === "state" ? Object.values(msg.doc.sheets) : [],
    );
    const used = sent.flatMap(({ cells }) =>
        Object.values(cells).flatMap((c) => Object.keys(c.meta)),
    );
    expect(used).toContain("bold");
    expect(used.filter((mark) => PLUS_MARKS.includes(mark))).toEqual([]);
    expect(ebb.marks()).toEqual({ bold: true });
});
