/**
 * What ebb remembers of a speech doc between one sync and the next, and across
 * a restart: the lines both apps agreed on, and what the debater has decided
 * about the ones that are on only one side.
 *
 * It is in `localStorage` and never in the flow, because it is about a doc on
 * this computer and not about the round.
 */

import type { CellMeta } from "@/lib/model/flow";

import type { SpeechLine } from "./speechLines";

/** A cell that was taken off the flow because its line was deleted in the doc. */
export interface TakenOff {
    text: string;
    marks: CellMeta;
    /** What its line said in front of that. */
    label?: string;
}

export interface DocMemory {
    /** CardMirror's id for the doc. */
    doc: string;
    /** The column of the flow it goes with. */
    speech: string;
    /** The lines both apps had after the last sync, in the doc's order. */
    lines: SpeechLine[];
    /** The cite each of them had. */
    cites: Record<string, string>;
    /** What each line's stamp was, to tell when somebody has worked on it since. */
    stamps: Record<string, string>;
    /** The stamp of a line that is still as ebb put it in, with nothing under it. */
    bare: Record<string, string>;
    /** The sheets that are in the speech. */
    pages: string[];
    /** Sheets taken out by hand, which nothing but the debater puts back. */
    out: string[];
    /** Lines of the doc that stay out of the flow. */
    left: string[];
    /** Headings of ebb's that were deleted in the doc. */
    gone: string[];
    /** Lines the debater has worked on in the doc, so ebb does not delete them. */
    worked: string[];
    /** Lines the doc had that stand for one of ebb's own, by its key. */
    names: Record<string, string>;
    /**
     * Lines that were in both and are not any more. An undo in the doc can bring one
     * back, and it goes where it was, or if it is a heading of ebb's, is known for
     * one and not taken for a line somebody wrote.
     */
    retired: Record<string, SpeechLine>;
    /** Lines whose file could not give their card, which are put in as they are. */
    noFile: string[];
    /** Cards ebb took out of the doc and cannot put back, since no file has them. */
    lost: string[];
    /** What came off the flow, by line, for the doc to bring back with an undo. */
    taken: Record<string, TakenOff>;
}

export const blankMemory = (doc: string, speech: string): DocMemory => ({
    doc,
    speech,
    lines: [],
    cites: {},
    stamps: {},
    bare: {},
    pages: [],
    out: [],
    left: [],
    gone: [],
    worked: [],
    names: {},
    retired: {},
    noFile: [],
    lost: [],
    taken: {},
});

/** The docs one round is remembered with. A tournament's worth of speeches is seven. */
const MOST_DOCS = 8;
/** The rounds remembered. The one synced longest ago goes first. */
const MOST_ROUNDS = 24;
/** The cells and the headings kept for an undo in the doc. */
const MOST_TAKEN = 200;
const MOST_RETIRED = 400;

const PREFIX = "ebb:sync:";
const ROUNDS = "ebb:sync-rounds";

function read<T>(key: string, blank: T): T {
    try {
        const stored: unknown = JSON.parse(window.localStorage.getItem(key) ?? "null");
        return stored !== null && typeof stored === typeof blank ? (stored as T) : blank;
    } catch {
        return blank;
    }
}

const strings = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((one) => typeof one === "string") : [];

function isLine(value: unknown): value is SpeechLine {
    const { id, parent, page, text, kind } = (value ?? {}) as Partial<SpeechLine>;
    return [id, parent, page, text, kind].every((part) => typeof part === "string");
}

/** A stored memory with anything unreadable in it left out. */
function memoryFrom(value: Partial<DocMemory>): DocMemory | null {
    if (typeof value.doc !== "string" || typeof value.speech !== "string") return null;
    return {
        ...blankMemory(value.doc, value.speech),
        lines: Array.isArray(value.lines) ? value.lines.filter(isLine) : [],
        cites: { ...value.cites },
        stamps: { ...value.stamps },
        bare: { ...value.bare },
        pages: strings(value.pages),
        out: strings(value.out),
        left: strings(value.left),
        gone: strings(value.gone),
        worked: strings(value.worked),
        names: { ...value.names },
        retired: Object.fromEntries(
            Object.entries({ ...value.retired }).filter(([, line]) => isLine(line)),
        ),
        noFile: strings(value.noFile),
        lost: strings(value.lost),
        taken: { ...value.taken },
    };
}

const docsOf = (roundId: string) =>
    read<Partial<DocMemory>[]>(PREFIX + roundId, []).flatMap((doc) => memoryFrom(doc) ?? []);

/** What is remembered of a doc, or null for one this round was never synced with. */
export function recall(roundId: string, doc: string): DocMemory | null {
    return docsOf(roundId).find((memory) => memory.doc === doc) ?? null;
}

/**
 * Keeps what is known of a doc. Answers whether it was kept: with nothing
 * remembered, the next start asks about every line instead of losing one.
 */
export function remember(roundId: string, memory: DocMemory): boolean {
    const latest = <T>(all: Record<string, T>, most: number): Record<string, T> =>
        Object.fromEntries(Object.entries(all).slice(-most));
    const taken = latest(memory.taken, MOST_TAKEN);
    const retired = latest(memory.retired, MOST_RETIRED);
    const others = docsOf(roundId).filter(({ doc }) => doc !== memory.doc);
    const docs = [{ ...memory, taken, retired }, ...others].slice(0, MOST_DOCS);
    const rounds = [roundId, ...strings(read(ROUNDS, [])).filter((id) => id !== roundId)];
    try {
        for (const old of rounds.slice(MOST_ROUNDS)) window.localStorage.removeItem(PREFIX + old);
        window.localStorage.setItem(ROUNDS, JSON.stringify(rounds.slice(0, MOST_ROUNDS)));
        window.localStorage.setItem(PREFIX + roundId, JSON.stringify(docs));
        return true;
    } catch {
        return false;
    }
}

// --- Who hosts the flow -------------------------------------------------------------

/** The flows this computer took from somebody else's, newest first. */
const JOINED = "ebb:sync-joined";
const MOST_JOINED = 200;

function noteGuest(roundId: string, guest: boolean): void {
    const others = strings(read(JOINED, [])).filter((id) => id !== roundId);
    const joined = guest ? [roundId, ...others].slice(0, MOST_JOINED) : others;
    try {
        window.localStorage.setItem(JOINED, JSON.stringify(joined));
    } catch {
        // With no memory of having joined, the computers settle it by their ids.
    }
}

/**
 * Notes that this computer joined a flow another one hosts. It lasts past a
 * restart, since the two have to go on agreeing about which of them picks who
 * syncs a speech doc they share.
 */
export const joinFlow = (roundId: string): void => noteGuest(roundId, true);

/** Notes that this computer hosts the flow, as when it gives out a code for it. */
export const hostFlow = (roundId: string): void => noteGuest(roundId, false);

export const isGuest = (roundId: string): boolean => strings(read(JOINED, [])).includes(roundId);

// --- One window to a doc ----------------------------------------------------------

/** The window writing to each doc, so that two never put the same line in twice. */
const HELD = "ebb:sync-held";

const me = Math.random().toString(36).slice(2);

/** Makes this the window that syncs a doc. Any other lets go when it next looks. */
export function takeDoc(doc: string): void {
    try {
        window.localStorage.setItem(HELD, JSON.stringify({ ...read(HELD, {}), [doc]: me }));
    } catch {
        // Out of reach for this window is out of reach for the others.
    }
}

/** Whether no other window has taken the doc since this one did. */
export function holdsDoc(doc: string): boolean {
    const holder = read<Record<string, string>>(HELD, {})[doc];
    return holder === undefined || holder === me;
}

export function letGoOfDoc(doc: string): void {
    const held = read<Record<string, string>>(HELD, {});
    if (held[doc] !== me) return;
    delete held[doc];
    try {
        window.localStorage.setItem(HELD, JSON.stringify(held));
    } catch {
        // As above.
    }
}
