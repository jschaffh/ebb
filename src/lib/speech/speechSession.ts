/**
 * The one speech sync a window has, and what starts and ends it.
 *
 * A flow being open is what a sync belongs to. With the setting on automatic one
 * starts with the flow, and otherwise it waits for the debater to ask. Stopping
 * one by hand holds until they ask again or open a flow.
 */

import { toast } from "sonner";

import { cardmirrorJump } from "@/lib/bridge/cardmirror";
import { cardmirrorLive } from "@/lib/bridge/enabled";
import { useFlowStore, type SpeechSyncStart } from "@/lib/store/useFlowStore";
import { SYNC_OFF, useSpeechSync, type SyncAnswer } from "@/lib/store/useSpeechSync";

import { sharing } from "./sharing";
import { SpeechSync, whenStopped, type StartedBy } from "./syncSpeech";
import { speechesOf } from "./whichSpeech";

let sync: SpeechSync | null = null;
/** The flow that is open and whose replica is ready to be written to. */
let ready: string | null = null;
/** The flow the last sync was of. */
let last: string | null = null;
/** Stopped by hand, or by something that starting again would only run into. */
let held = false;

whenStopped((stopped) => {
    if (sync !== stopped) return;
    sync = null;
    held = true;
});

function start(by: StartedBy): void {
    const { round } = useFlowStore.getState();
    if (!cardmirrorLive() || !round || round.id !== ready) return;
    if (sync) return sync.byHand();
    held = false;
    last = round.id;
    sync = new SpeechSync(round.id, by);
}

/** What the setting said last, since turning it on asks for a sync that was stopped. */
let setting: SpeechSyncStart = "key";

/** Starts a sync if the settings say one starts by itself, and ends one with nothing to run on. */
export function followSettings(): void {
    const { speechSync } = useFlowStore.getState();
    if (speechSync !== setting) held = false;
    setting = speechSync;
    if (!cardmirrorLive()) {
        stopSync();
        held = false;
    } else if (!sync && !held && speechSync === "automatic") start("setting");
}

/** Whether the flow being read off the disk is one that was being synced. */
let resuming = false;

/**
 * A flow is about to be read off the disk again. The file can be behind what was
 * on screen, so a sync of it does not see one turn into the other, and starts over
 * once it is there.
 */
export function speechFlowReading(): void {
    resuming = sync !== null;
    ready = null;
    stopSync();
}

/** A flow is open. Called once its replica is the one it will keep. */
export function speechFlowOpened(roundId: string): void {
    const again = resuming;
    resuming = false;
    if (ready === roundId && sync) return;
    stopSync();
    ready = roundId;
    held = false;
    if (again && last === roundId) start("hand");
    else followSettings();
}

export function speechFlowClosed(): void {
    ready = null;
    resuming = false;
    stopSync();
    held = false;
}

/** Ends the sync, which stays ended until it is asked for again or a flow is opened. */
export function stopSync(): void {
    sync?.stop();
    sync = null;
    useSpeechSync.setState(SYNC_OFF);
}

/**
 * The key for syncing: starts it, or with one going opens its menu, which is
 * where it is stopped from.
 */
export function runSpeechSync(): void {
    if (!cardmirrorLive()) return;
    const { status, question, setAsking, setMenuOpen } = useSpeechSync.getState();
    if (sync && status.state !== "off") {
        sync.byHand();
        if (question) setAsking(true);
        else setMenuOpen(true);
        return;
    }
    if (sync) stopSync();
    start("hand");
}

/** The speeches a doc can be for, by the id of their column. */
export const speechChoices = (): { id: string; name: string }[] => {
    const { round } = useFlowStore.getState();
    return round ? speechesOf(round).map(({ id, name }) => ({ id, name })) : [];
};

export const answerSync = (answer: SyncAnswer) => sync?.answer(answer);

export const setSyncedSpeech = (speech: string) => sync?.setSpeech(speech);

/**
 * Has this computer sync a doc it shares though it cannot reach the one that says
 * who does, or has yet to get what that one put in the doc, for when that one is not
 * coming back.
 */
export function syncFromHere(): void {
    sync?.goOn();
    sharing.takeOver();
}

/** Puts a sheet in the speech or takes it out, for the sheet menus and the palette. */
export function toggleSpeechPage(sheetId: string): void {
    if (!sync) {
        if (cardmirrorLive()) toast("Sync with the speech doc first.");
        return;
    }
    sync.setPage(sheetId, !useSpeechSync.getState().pages.includes(sheetId));
}

/** Brings the speech doc to the front in CardMirror. */
export async function showSpeechDoc(): Promise<void> {
    const source = sync?.front();
    const jumped = source ? await cardmirrorJump(source) : null;
    if (!jumped?.ok || !jumped.value.ok) toast("CardMirror could not show the speech doc.");
}

/** Whether a synced doc has a cell's line, so its edits are not pushed another way. */
export const isSynced = (sheetId: string, col: number): boolean =>
    sync?.covers(sheetId, col) ?? false;

/** Where a cell's line is in the speech doc, for jumping to it. */
export const syncedSource = (id: string | undefined): string | null =>
    (id && sync?.sourceOf(id)) || null;

/** How long a window that is closing waits for the doc. */
const FLUSH_MS = 1_500;

/** Sends what is waiting before a window closes. Leaving is not conditional on it. */
export async function flushSpeechSync(): Promise<void> {
    if (!sync) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const enough = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, FLUSH_MS);
    });
    await Promise.race([sync.flush(), enough]);
    clearTimeout(timer);
}
