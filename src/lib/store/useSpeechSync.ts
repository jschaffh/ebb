/**
 * useSpeechSync - what syncing with the speech doc shows on screen: the words
 * in the top bar, and whatever it has to ask before it goes on.
 *
 * The loop in `syncSpeech.ts` writes here and the components read. Nothing here
 * calls CardMirror.
 */

import { create } from "zustand";

import { APP_NAME } from "@/lib/plus/brand";

/** Why a sync is waiting, by what would let it go on. */
export type SyncPause =
    /** CardMirror is not running. */
    | "closed"
    /** No doc is marked as the speech doc. */
    | "no-doc"
    /** The doc is in read mode. */
    | "locked"
    /** CardMirror is asking whether ebb may. */
    | "consent"
    | "denied"
    /** The shared flow it goes through is out of reach. */
    | "partner"
    /** This computer's copy of the doc has yet to get what another one put in it. */
    | "behind"
    /** There is something to answer first. */
    | "asking";

export type SyncStatus =
    | { state: "off" }
    | { state: "starting" }
    | { state: "synced"; title: string }
    /** A partner's computer is syncing the doc for both. */
    | { state: "standby"; title: string; by: string }
    | { state: "paused"; title: string; why: SyncPause };

export type SyncQuestion =
    /** Which speech a doc is for, when its name does not say. */
    | { ask: "speech"; title: string; speeches: { id: string; name: string }[] }
    /** Whether lines the doc already has go on the flow. */
    | { ask: "lines"; title: string; count: number }
    /** Whether lines that all went from the doc at once come off the flow. */
    | { ask: "gone"; title: string; count: number };

export type SyncAnswer =
    | { ask: "speech"; speech: string }
    | { ask: "lines"; add: boolean }
    | { ask: "gone"; remove: boolean };

interface SpeechSyncState {
    status: SyncStatus;
    question: SyncQuestion | null;
    /** The sheets in the speech, for the menu that puts them in and takes them out. */
    pages: readonly string[];
    /** The speech being synced, by the id of its column. */
    speech: string | null;
    /** Whether the question is on screen. Put off, it waits behind the words in the top bar. */
    asking: boolean;
    /** Whether the menu in the top bar is open, which a key can do too. */
    menuOpen: boolean;
    setAsking(asking: boolean): void;
    setMenuOpen(open: boolean): void;
}

const NO_PAGES: readonly string[] = [];

export const SYNC_OFF = {
    status: { state: "off" },
    question: null,
    pages: NO_PAGES,
    speech: null,
    asking: false,
    menuOpen: false,
} as const satisfies Partial<SpeechSyncState>;

export const useSpeechSync = create<SpeechSyncState>((set) => ({
    ...SYNC_OFF,
    setAsking: (asking) => set({ asking }),
    setMenuOpen: (menuOpen) => set({ menuOpen }),
}));

/** What a pause is waiting for, in the words the debater reads. */
export const PAUSE_TEXT: Record<SyncPause, string> = {
    closed: "Open CardMirror to go on.",
    "no-doc": "Mark a doc as the speech doc in CardMirror.",
    locked: "The speech doc is in read mode.",
    consent: "Click Always Allow in CardMirror.",
    denied: `CardMirror is blocking ${APP_NAME}. Allow it under External apps in its settings.`,
    partner: "Waiting for the computer that hosts the flow.",
    behind: "Lines put in on your partner's computer have not reached this doc yet.",
    asking: "Answer the question to go on.",
};
