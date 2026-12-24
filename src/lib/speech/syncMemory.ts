/**
 * What ebb remembers of a speech doc between one sync and the next, and across
 * a restart: the lines both apps agreed on, and what the debater has decided
 * about the ones that are on only one side.
 *
 * It is in `localStorage` and never in the flow, because it is about a doc on
 * this computer and not about the round.
 */

import type { CellMeta } from "@/lib/model/flow";

import type { Label } from "./docLabels";
import { headingKey } from "./lineIds";
import type { SpeechLine } from "./speechLines";

/** A cell that was taken off the flow because its line was deleted in the doc. */
export interface TakenOff {
    text: string;
    marks: CellMeta;
}

/** A line that went from the doc, as it was there. It may only have been cut. */
export interface Vanished {
    line: SpeechLine;
    /** Its cite, or undefined where that is not known. */
    cite?: string;
    /** Its stamp then, by which it is the very same line with all that is under it. */
    stamp?: string;
    /**
     * Whether it is not known to have been there, or to have been cut. It can be in
     * another computer's copy of the doc and not have reached this one, say.
     */
    unsure?: boolean;
    /** What else it can have said, where ebb was cut off and does not know. */
    or?: string[];
    /** When it went. */
    at: number;
    /**
     * Its stamp where ebb put it back since, with nothing of the debater's on it, or
     * empty for as long as ebb has not heard that it did, or that it took it out again.
     */
    back?: string;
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
    /** Lines ebb took out of the doc because their cells went, for if those come back. */
    tookOut: string[];
    /** What came off the flow, by line, for the doc to bring back with an undo. */
    taken: Record<string, TakenOff>;
    /** What went from the doc a while ago or less, for a paste to bring back. */
    vanished: Record<string, Vanished>;
    /** What lines went by before they were pasted, which an undo there brings back. */
    former: Record<string, string>;
    /** What each line has been agreed on to say, for a doc opened as it was some time ago. */
    said: Record<string, string[]>;
    /**
     * What lines were agreed on to say since the rest was written down, in order. This is
     * written down at once, so that it is known after a crash which side is ahead.
     */
    lately: { id: string; text: string }[];
    /** What ebb sent for lines since they were last agreed on, written down at once too. */
    sent: Record<string, string[]>;
    /**
     * What ebb has put in front of each cell's words lately, written down at once as well.
     * One that the doc has from among these was not reworded by anybody.
     */
    labels: Record<string, Label[]>;
    /** The run of CardMirror the rest was agreed on with. */
    run?: number;
}

/** How many wordings of a line are remembered. */
const MOST_SAID = 8;

/** Has a line be known to have said something, last of all that it has. */
function noteSaid(memory: DocMemory, id: string, text: string): void {
    const others = (memory.said[id] ?? []).filter((one) => one !== text);
    memory.said[id] = [...others, text].slice(-MOST_SAID);
}

/** Notes what ebb is about to have the doc say, whether or not it hears that it does. */
export function noteSent(memory: DocMemory, id: string, text: string): void {
    memory.sent[id] = [...(memory.sent[id] ?? []), text].slice(-MOST_SAID);
}

/** Notes what ebb is about to have the doc say in front of a cell's words. */
export function noteLabel(memory: DocMemory, id: string, label: Label): void {
    const others = (memory.labels[id] ?? []).filter((one) => one.label !== label.label);
    memory.labels[id] = [...others, label].slice(-MOST_SAID);
}

/** Has other lines be the ones agreed on, and keeps what each has said. */
export function agreeOn(memory: DocMemory, lines: SpeechLine[]): void {
    const was = new Map(memory.lines.map(({ id, text }) => [id, text]));
    for (const { id, text } of lines) {
        if (was.get(id) === text) continue;
        memory.lately.push({ id, text });
        noteSaid(memory, id, text);
        delete memory.sent[id];
    }
    memory.lines = lines;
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
    tookOut: [],
    taken: {},
    vanished: {},
    former: {},
    said: {},
    lately: [],
    sent: {},
    labels: {},
});

/** Has everything remembered of a line be remembered of it under another id. */
export function renameLine(memory: DocMemory, line: SpeechLine, to: string): void {
    const from = line.id;
    const renamed = (ids: string[]) => ids.map((id) => (id === from ? to : id));
    memory.lines = memory.lines.map((l) => (l.id === from ? { ...l, id: to } : l));
    for (const key of ["worked", "noFile", "lost", "tookOut"] as const)
        memory[key] = renamed(memory[key]);
    // Whatever it was left out for, whoever pastes it in the speech wants it there.
    memory.left = memory.left.filter((id) => id !== from);
    // A heading that is there again was not deleted after all.
    memory.gone = memory.gone.filter((id) => id !== from);
    delete memory.vanished[from];
    const { [to]: _back, ...former } = memory.former;
    memory.former = { ...former, [from]: to };
    for (const key of ["cites", "stamps", "bare", "taken", "said", "sent", "labels"] as const) {
        const held = memory[key] as Record<string, unknown>;
        if (!(from in held)) continue;
        held[to] = held[from];
        delete held[from];
    }
    memory.lately = memory.lately.map((one) => (one.id === from ? { ...one, id: to } : one));
    memory.retired[to] = { ...line, id: to };
    delete memory.retired[from];
    if (line.role) {
        const of = line.role === "hat" ? line.page : line.parent;
        memory.names[headingKey(line.role, of)] = to;
    }
}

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

const isLabel = (value: unknown): value is Label => {
    const { label, made } = (value ?? {}) as Partial<Label>;
    return typeof label === "string" && typeof made === "string";
};

/** Stored words by line, with anything unreadable in them left out. */
const wordsFrom = (value: unknown): Record<string, string[]> =>
    Object.fromEntries(
        Object.entries({ ...(value as object) }).map(([id, texts]) => [id, strings(texts)]),
    );

/**
 * How a memory is written down. In the first way, what is in front of a cell's words was
 * in its text too.
 */
const WAY = 2;

/** A line as it was written down the first way, with its own words alone. */
function apart(line: SpeechLine): SpeechLine {
    const { label, text } = line;
    const isWhole = !line.role && label && text.startsWith(`${label} `);
    return isWhole ? { ...line, text: text.slice(label.length + 1) } : line;
}

/** A stored memory with anything unreadable in it left out. */
function memoryFrom(value: Partial<DocMemory> & { way?: unknown }): DocMemory | null {
    if (typeof value.doc !== "string" || typeof value.speech !== "string") return null;
    const own = (line: SpeechLine) => (value.way === WAY ? line : apart(line));
    return {
        ...blankMemory(value.doc, value.speech),
        lines: Array.isArray(value.lines) ? value.lines.filter(isLine).map(own) : [],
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
            Object.entries({ ...value.retired }).flatMap(([id, line]) =>
                isLine(line) ? [[id, own(line)]] : [],
            ),
        ),
        noFile: strings(value.noFile),
        lost: strings(value.lost),
        tookOut: strings(value.tookOut),
        taken: { ...value.taken },
        vanished: Object.fromEntries(
            Object.entries({ ...value.vanished }).flatMap(([id, was]) =>
                isLine(was?.line) ? [[id, { ...was, line: own(was.line) }]] : [],
            ),
        ),
        former: { ...value.former },
        said: wordsFrom(value.said),
        sent: wordsFrom(value.sent),
        labels: Object.fromEntries(
            Object.entries({ ...value.labels }).map(([id, all]) => [
                id,
                (Array.isArray(all) ? all : []).filter(isLabel),
            ]),
        ),
        lately: (Array.isArray(value.lately) ? value.lately : []).filter(
            (one) => typeof one?.id === "string" && typeof one.text === "string",
        ),
        ...(typeof value.run === "number" && { run: value.run }),
    };
}

const docsOf = (roundId: string) =>
    read<Partial<DocMemory>[]>(PREFIX + roundId, []).flatMap((doc) => memoryFrom(doc) ?? []);

/** What is remembered of a doc, or null for one this round was never synced with. */
export function recall(roundId: string, doc: string): DocMemory | null {
    const known = docsOf(roundId).find((memory) => memory.doc === doc) ?? null;
    for (const { id, text } of known?.lately ?? []) noteSaid(known!, id, text);
    return known;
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
    const former = latest(memory.former, MOST_RETIRED);
    const said = latest(memory.said, MOST_RETIRED);
    const sent = latest(memory.sent, MOST_RETIRED);
    const labels = latest(memory.labels, MOST_RETIRED);
    const others = docsOf(roundId).filter(({ doc }) => doc !== memory.doc);
    const lately = memory.lately.slice(-MOST_RETIRED);
    const kept = { ...memory, taken, retired, former, said, lately, sent, labels };
    const docs = [kept, ...others].slice(0, MOST_DOCS).map((doc) => ({ ...doc, way: WAY }));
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

/** Has what is remembered of a flow's docs known for another flow that is made from it. */
export function copySyncMemory(from: string, to: string): void {
    for (const memory of docsOf(from).toReversed()) remember(to, memory);
}

/**
 * Keeps what went from a doc, what its lines were last agreed on to say and which of
 * them are ebb's headings, and nothing else that has changed since the rest was kept.
 * That waits for the flow to be saved, and what was cut can be pasted sooner.
 */
export function rememberVanished(roundId: string, memory: DocMemory): void {
    const { vanished, names, former, lately, sent, labels } = memory;
    const kept = recall(roundId, memory.doc);
    if (!kept) return;
    const headings = Object.entries(memory.retired).filter(([, { role }]) => role);
    const retired = { ...kept.retired, ...Object.fromEntries(headings) };
    remember(roundId, { ...kept, vanished, names, former, retired, lately, sent, labels });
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
