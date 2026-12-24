/** A flow in the store being synced with a fake CardMirror, with nothing on screen. */

import { vi } from "vitest";

import { projectDoc } from "@/lib/collab/doc";
import type { CollabOp } from "@/lib/collab/ops";
import { getReplica, recordOp } from "@/lib/collab/replica";
import type { CellMeta, FlowRound } from "@/lib/model/flow";
import { SpeechSync, type StartedBy } from "@/lib/speech/syncSpeech";
import { useFlowStore } from "@/lib/store/useFlowStore";

import { FakeCardMirror, type FakeLine } from "./fakeCardMirror";
import { DRAWN, roundOf, type PageSource } from "./speechRound";

/** Changes the flow the way the debater at this computer does. */
export function doOps(ops: readonly CollabOp[]): void {
    const { round, applyRemoteRound } = useFlowStore.getState();
    const before = getReplica()!;
    for (const op of ops) recordOp(op);
    applyRemoteRound(projectDoc(getReplica()!, round!, before));
}

export const round = (): FlowRound => useFlowStore.getState().round!;

export function sheetOf(sheetId: string) {
    return round().sheets.find(({ id }) => id === sheetId)!;
}

/** The row of a cell in a column, by what its first line says. */
export function rowOf(sheetId: string, text: string, col = 2): number {
    const row = sheetOf(sheetId).data.findIndex((line) => line[col]?.split("\n")[0] === text);
    if (row === -1) throw new Error(`"${text}" is not on ${sheetId}`);
    return row;
}

export const marksAt = (sheetId: string, row: number, col = 2): CellMeta =>
    sheetOf(sheetId).meta[`${row},${col}`] ?? {};

export const column = (sheetId: string, col = 2): string[] =>
    sheetOf(sheetId)
        .data.map((line) => line[col] ?? "")
        .filter((text) => text !== "");

export function write(
    sheetId: string,
    row: number,
    text: string | null,
    meta?: CellMeta,
    col = 2,
): void {
    const at = { sheetId, col, row };
    // An emptied cell has nothing left to be marked as.
    const marks = text === null ? {} : meta;
    doOps([
        { kind: "cellText", ...at, text },
        ...(marks ? [{ kind: "cellMeta", ...at, meta: marks } as const] : []),
    ]);
}

/** Lets everything that is on its way arrive. */
export const settle = (ms = 8_000) => vi.advanceTimersByTimeAsync(ms);

export interface Syncing {
    fake: FakeCardMirror;
    sync: SpeechSync;
}

export function loadPages(...pages: PageSource[]): FlowRound {
    const loaded = roundOf(...pages);
    useFlowStore.setState({ ...DRAWN, speechNumberLine: "argument" });
    useFlowStore.getState().loadRound(loaded);
    return loaded;
}

export function startSync(fake = new FakeCardMirror(), by: StartedBy = "hand"): Syncing {
    return { fake, sync: new SpeechSync(round().id, by, fake) };
}

export const line = (id: string, text: string, rest: Partial<FakeLine> = {}): FakeLine => ({
    id,
    kind: "analytic",
    text,
    ...rest,
});
