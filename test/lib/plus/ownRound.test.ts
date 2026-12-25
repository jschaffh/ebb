import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { getReplica, replicaRoundId } from "@/lib/collab/replica";
import { makeFlowRound, type FlowRound } from "@/lib/model/flow";
import { goBy, savedAs } from "@/lib/plus/ownRound";
import { blankMemory, recall, remember } from "@/lib/speech/syncMemory";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { useFlowStore } from "@/lib/store/useFlowStore";
import { SYNC_OFF, useSpeechSync } from "@/lib/store/useSpeechSync";

let round: FlowRound;
beforeEach(() => {
    window.localStorage.clear();
    round = makeFlowRound({});
    useFlowStore.getState().loadRound(round, { docPath: "/flows/shell.ebb" });
});
afterEach(() => {
    useCollabStore.getState().reset();
    useSpeechSync.setState(SYNC_OFF);
    useFlowStore.setState({ round: null, docPath: null });
});

describe("Save As", () => {
    it("makes another round of it in another file", () => {
        const saved = savedAs(round, "/flows/round 1.ebb");
        expect(saved.id).not.toBe(round.id);
        expect({ ...saved, id: round.id }).toEqual(round);
    });

    it("leaves the round what it is in its own file", () => {
        expect(savedAs(round, "/flows/shell.ebb")).toBe(round);
    });

    it("moves the round while a partner is in it, or a speech doc is synced", () => {
        useCollabStore.getState().setStatus("connected");
        expect(savedAs(round, "/flows/round 1.ebb")).toBe(round);
        useCollabStore.getState().reset();
        useSpeechSync.setState({ status: { state: "synced", title: "Speech 2NC" } });
        expect(savedAs(round, "/flows/round 1.ebb")).toBe(round);
    });
});

it("keeps the cells' names and what is known of a speech doc under the new id", () => {
    remember(round.id, blankMemory("doc", "block"));
    const { sheets } = getReplica()!;
    goBy("round_new");
    expect(useFlowStore.getState().round!.id).toBe("round_new");
    expect(replicaRoundId()).toBe("round_new");
    expect(getReplica()!.sheets).toBe(sheets);
    expect(recall("round_new", "doc")).not.toBeNull();
    expect(recall(round.id, "doc")).not.toBeNull();
});
