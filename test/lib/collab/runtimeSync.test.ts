/** That a real session is what the computers settle who syncs a speech doc through. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PeerLink, PeerLinkConfig } from "@/lib/collab/peerLink";

vi.mock("sonner", () => ({
    toast: Object.assign(vi.fn(), {
        warning: vi.fn(),
        error: vi.fn(),
        success: vi.fn(),
        info: vi.fn(),
    }),
}));

const transport = vi.hoisted(() => ({
    link: null as ((config: PeerLinkConfig) => Promise<PeerLink>) | null,
}));

vi.mock("@/lib/collab/peerLink", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/collab/peerLink")>()),
    createPeerLinkFor: (config: PeerLinkConfig) => transport.link!(config),
}));

import { seedDoc } from "@/lib/collab/doc";
import { createMemoryNet } from "@/lib/collab/peerLinkMemory";
import { clearReplica } from "@/lib/collab/replica";
import { forgetRoundPeers, rememberRoundPeers } from "@/lib/collab/roundPeers";
import { endSession, startForRound, startPairing } from "@/lib/collab/runtime";
import { startCollabSession } from "@/lib/collab/session";
import type { SyncWord } from "@/lib/collab/syncWord";
import { makeFlowRound, type FlowRound } from "@/lib/model/flow";
import { sharing } from "@/lib/speech/sharing";
import { isGuest, joinFlow } from "@/lib/speech/syncMemory";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { useFlowStore } from "@/lib/store/useFlowStore";

const net = createMemoryNet();
const ME = "e".repeat(64);
const SAM = "b".repeat(64);

let round: FlowRound;

const settle = async () => {
    for (let i = 0; i < 40; i++) await Promise.resolve();
};

beforeEach(async () => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    await endSession();
    net.reset();
    clearReplica();
    forgetRoundPeers();
    window.localStorage.clear();
    useCollabStore.getState().reset();
    transport.link = net.create(ME);
    round = makeFlowRound({});
    useFlowStore.setState({ collabEnabled: true, collabListenEnabled: false, contacts: {}, round });
    sharing.about(round.id, () => true);
});
afterEach(async () => {
    sharing.ask(null);
    await endSession();
});

/** Sam's ebb, which this computer already shares the round with. */
async function sam(heard: SyncWord[]) {
    rememberRoundPeers(round.id, [SAM]);
    return (await startCollabSession({
        createLink: net.create(SAM),
        roundId: round.id,
        appVersion: "1.0.0",
        doc: () => seedDoc(round),
        apply: () => [],
        dial: [ME],
        onSync: (_, word) => heard.push(word),
    }))!;
}

describe("a session", () => {
    it("carries who syncs a doc, and forgets a partner who leaves", async () => {
        sharing.ask("room");
        await startForRound(round, [SAM]);
        const heard: SyncWord[] = [];
        const partner = await sam(heard);
        await settle();
        expect(heard.at(-1)).toMatchObject({ host: true, doc: "room" });

        partner.sendSync(ME, { host: false, doc: "room" });
        await settle();
        expect(heard.at(-1)).toMatchObject({ picked: { doc: "room", id: ME } });
        expect(sharing.turn("room")).toMatchObject({ is: "mine", shared: true });

        sharing.ask(null);
        await settle();
        expect(heard.at(-1)).toMatchObject({ doc: null, picked: { doc: "room", id: SAM } });
        expect(sharing.turn("room")).toMatchObject({ is: "theirs" });

        await partner.stop();
        await settle();
        sharing.ask("room");
        expect(sharing.turn("room")).toMatchObject({ is: "mine" });
    });

    it("has a guest wait once it ends", async () => {
        joinFlow(round.id);
        sharing.ask("room");
        await startForRound(round, []);
        await endSession();
        expect(sharing.turn("room")).toEqual({ is: "lost" });
    });

    it("makes whoever gives out a code for the flow the one hosting it", async () => {
        joinFlow(round.id);
        const hosted = await startPairing(round, "editor");
        expect(isGuest(round.id)).toBe(false);
        await hosted!.stop();
    });
});
