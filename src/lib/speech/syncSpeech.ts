/**
 * Keeping a speech on the flow and its speech doc in CardMirror the same.
 *
 * One loop waits on the doc and one ear is on the flow, and either has a pass
 * made. A pass gets both lists of lines, works out what both should have from
 * them and from what they had last, changes the doc, and then changes the flow.
 * CardMirror makes a whole list of changes or none, so a pass that is refused has
 * done nothing, and the next one starts over from what is there.
 *
 * What was agreed on is what tells a line that is new on one side from one that
 * was deleted on the other. It is written down only once both sides have it, and
 * a start that cannot be sure of it trusts only the lines it finds in all three.
 *
 * Off is dead. Nothing here runs, and nothing is asked of CardMirror, until a
 * sync is started, and stopping one ends its timers and the last call it made.
 */

import { toast } from "sonner";

import {
    liveDoc,
    type Applied,
    type DocChange,
    type LiveDocPort,
    type SpeechDoc,
} from "@/lib/bridge/liveDoc";
import { liveCells } from "@/lib/collab/doc";
import { expire } from "@/lib/collab/presence";
import { getReplica, replicaActor } from "@/lib/collab/replica";
import { getActiveHot, getActiveSheetId, getActiveSpacers } from "@/lib/grid/hotInstance";
import { movingBlock } from "@/lib/grid/moveSession";
import { numberSettingsOf } from "@/lib/grid/numberRules";
import { getPresences } from "@/lib/grid/presenceBridge";
import type { FlowRound, FlowSheet } from "@/lib/model/flow";
import { focusedSheetId, useFlowStore, type FlowState } from "@/lib/store/useFlowStore";
import {
    SYNC_OFF,
    useSpeechSync,
    type SyncAnswer,
    type SyncPause,
    type SyncQuestion,
} from "@/lib/store/useSpeechSync";

import { oneLine } from "./cellLine";
import { docAfter, docChanges, idsIn } from "./docEdits";
import { editFlow, type Cell } from "./flowEdits";
import { flowAuthor, writeFromDoc } from "./flowPort";
import { cellId, headingKey, newCellId, uuidFrom } from "./lineIds";
import { changesTo } from "./mergeLines";
import { agreedOn, mergeSpeech } from "./mergeSpeech";
import { hatsFor, headingsFor, nameCells, pagesFor, pagesIn, strayHeadings } from "./naming";
import { readDoc, type DocLine, type DocReading } from "./readDoc";
import { speechLines, type SpeechLine, type SpeechSettings } from "./speechLines";
import { columnOf } from "./speechNumbers";
import {
    blankMemory,
    holdsDoc,
    letGoOfDoc,
    recall,
    remember,
    takeDoc,
    type DocMemory,
} from "./syncMemory";
import { docName, headingName, speechesOf, speechFrom } from "./whichSpeech";

/** How long the flow has to be still before a pass, and the longest it can put one off. */
const STILL_MS = 500;
const MOST_MS = 2_000;
/** How often to look for a CardMirror that is not running. */
const CLOSED_MS = 3_000;
/** How long before asking again of one that is there and cannot answer yet. */
const RETRY_MS = 1_000;
/** How long before asking again while the debater is being asked to allow ebb. */
const CONSENT_MS = 3_000;
/** How often to try a cell that somebody is typing in. */
const TYPING_MS = 400;
/**
 * How long what was agreed on waits to be written down. It is longer than the flow
 * takes to be saved, so a crash never leaves ebb surer of a line than the flow is.
 */
const REMEMBER_MS = 3_000;
/** How many times a call with no answer is sent again before the doc is read instead. */
const MOST_TRIES = 6;
/** What it takes for lines going from the doc to be asked about. */
const MANY_GONE = 5;
/** How often in a row the flow can come out other than it should before ebb gives up. */
const MOST_MISSES = 5;
/** How often in a row CardMirror can refuse before ebb stops saying the two are the same. */
const MOST_REFUSALS = 12;

/** Who started a sync, which is who hears why one cannot be made. */
export type StartedBy = "hand" | "setting";

/** The doc as it was last heard of. */
interface Heard {
    doc: SpeechDoc;
    lines: DocLine[];
    /** Whether CardMirror listed it, or ebb worked it out from what it changed. */
    listed: boolean;
}

/** One pass: what each side has, and what both should. */
interface Plan {
    memory: DocMemory;
    heard: Heard;
    base: SpeechLine[];
    flow: SpeechLine[];
    /** The doc's lines that are the flow's too. */
    lines: SpeechLine[];
    merged: SpeechLine[];
    blank: ReadonlySet<string>;
}

const cellsOf = (lines: readonly SpeechLine[]) => lines.filter(({ role }) => !role);

const some = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

/** The settings a sync reads, for hearing when one of them changes. */
const settingsKey = (s: FlowState) =>
    JSON.stringify([numberSettingsOf(s), s.speechHeadings, s.speechAfterNumber, s.speechBlockName]);

export class SpeechSync {
    private stopped = false;
    private readonly timers = new Set<ReturnType<typeof setTimeout>>();
    private readonly waiting = new Set<() => void>();
    private readonly unsubscribe: () => void;

    // --- The doc -------------------------------------------------------------
    private heard: Heard | null = null;
    private rev: number | null = null;
    /** Goes up with everything sent, so a list from before it is known to be old. */
    private sent = 0;
    private run: number | null = null;

    // --- What is known of it -----------------------------------------------------
    private memory: DocMemory | null = null;
    /** Whether the doc and the flow have not been put side by side since a start. */
    private first = true;
    /** Whether they ever were, in this run or one before it. */
    private met = false;
    /** Lines whose words ebb has just changed, so their next stamp is of its making. */
    private touched = new Set<string>();
    /** Lines the debater asked to have deleted in the doc as well. */
    private doomed = new Set<string>();
    /** What they have said to go ahead with, until a pass has. */
    private readonly allowed = new Set<"lines" | "remove" | "restore">();
    private title = "";

    // --- Passes -----------------------------------------------------------------
    private passing: Promise<void> | null = null;
    private again = false;
    private due: ReturnType<typeof setTimeout> | null = null;
    private dueSince = 0;
    private misses = 0;
    private refusals = 0;
    private lastRound: FlowRound;
    private settings: string;

    constructor(
        private readonly roundId: string,
        private startedBy: StartedBy,
        private readonly port: LiveDocPort = liveDoc,
    ) {
        const state = useFlowStore.getState();
        this.lastRound = state.round!;
        this.settings = settingsKey(state);
        this.unsubscribe = useFlowStore.subscribe((now) => this.flowChanged(now));
        useSpeechSync.setState({ ...SYNC_OFF, status: { state: "starting" } });
        void this.listen();
    }

    // --- Timers -------------------------------------------------------------------

    private after(ms: number, then: () => void): ReturnType<typeof setTimeout> {
        const timer = setTimeout(() => {
            this.timers.delete(timer);
            if (!this.stopped) then();
        }, ms);
        this.timers.add(timer);
        return timer;
    }

    /** Resolves in a while, or as soon as the sync is stopped. */
    private wait(ms: number): Promise<void> {
        return new Promise((resolve) => {
            this.waiting.add(resolve);
            this.after(ms, () => {
                this.waiting.delete(resolve);
                resolve();
            });
        });
    }

    // --- Showing -------------------------------------------------------------------

    private show(): void {
        useSpeechSync.setState({
            status: { state: "synced", title: docName(this.title) },
            pages: this.memory?.pages ?? [],
            speech: this.memory?.speech ?? null,
        });
    }

    private pause(why: SyncPause): void {
        useSpeechSync.setState({ status: { state: "paused", title: docName(this.title), why } });
    }

    private ask(question: SyncQuestion): void {
        useSpeechSync.setState({ question });
        this.pause("asking");
        this.showQuestion();
    }

    /** Puts the question on screen once no cell is open, since it takes the keyboard. */
    private showQuestion(): void {
        if (!this.asking) return;
        if (getActiveHot()?.getActiveEditor?.()?.isOpened()) {
            this.after(TYPING_MS, () => this.showQuestion());
        } else useSpeechSync.getState().setAsking(true);
    }

    private get asking(): boolean {
        return useSpeechSync.getState().question !== null;
    }

    /** Ends a sync that cannot go on, and says why where somebody asked for it. */
    private giveUp(message: string, always = false): void {
        if (always || this.startedBy === "hand") toast(message);
        this.stop();
    }

    // --- Listening to the doc --------------------------------------------------------

    private async listen(): Promise<void> {
        while (!this.stopped) {
            const hello = await this.port.hello();
            if (this.stopped) return;
            if (!hello.ok) {
                await this.missed(hello.problem);
                continue;
            }
            if (this.run !== hello.run) {
                // Another run of CardMirror may not have saved all the last one did.
                this.run = hello.run;
                this.first = true;
                this.rev = null;
            }
            const sent = this.sent;
            const watched = await Promise.race([this.port.watch(this.rev), this.nudged()]);
            if (this.stopped) return;
            if (!watched) {
                this.rev = null;
                continue;
            }
            if (!watched.ok) {
                await this.missed(watched.problem);
                continue;
            }
            if (sent !== this.sent) {
                // Something was sent while this was on its way, so it can be from
                // before that, and would look like the doc had taken it back.
                this.rev = null;
                continue;
            }
            this.rev = watched.rev;
            if (watched.doc === null) {
                if (!this.heard) this.rev = null;
                continue;
            }
            this.hear(watched.doc, watched.lines);
            await this.pass();
            // A doc that keeps being other than it says is given time to settle.
            if (this.refusals > 3) await this.wait(RETRY_MS * Math.min(this.refusals - 3, 5));
        }
    }

    private nudge: (() => void) | null = null;

    /** Resolves when the doc has to be read again without waiting for it to change. */
    private nudged(): Promise<null> {
        return new Promise((resolve) => {
            this.nudge = () => resolve(null);
        });
    }

    /** Waits out whatever kept CardMirror from answering. */
    private async missed(problem: string): Promise<void> {
        if (problem === "off") return this.stop();
        if (problem === "unsupported") {
            // The usual CardMirror has been asked once and is not asked again: the
            // host remembers for as long as it runs.
            if (this.startedBy === "hand") {
                return this.giveUp("This CardMirror can't sync with ebb.");
            }
            useSpeechSync.setState({ status: { state: "off" } });
            return this.wait(CLOSED_MS);
        }
        if (problem === "no-answer") return this.wait(RETRY_MS);
        this.heard = null;
        this.rev = null;
        if (problem === "closed" || problem === "no-doc") {
            // What was agreed on may not have been saved there.
            this.first = true;
            this.withdraw();
            if (this.startedBy === "setting" && !this.memory) {
                useSpeechSync.setState({ status: { state: "off" } });
            } else this.pause(problem);
            // A watch for a speech doc has been held for as long as it can be.
            return this.wait(problem === "closed" ? CLOSED_MS : STILL_MS);
        }
        this.pause(problem === "denied" ? "denied" : "consent");
        return this.wait(problem === "denied" ? CLOSED_MS * 3 : CONSENT_MS);
    }

    /** Takes in a list CardMirror gave of the doc. */
    private hear(doc: SpeechDoc, lines: DocLine[]): void {
        const other = this.heard ? this.heard.doc.id !== doc.id : this.memory?.doc !== doc.id;
        this.title = doc.title;
        if (other) {
            if (this.memory) {
                remember(this.roundId, this.memory);
                letGoOfDoc(this.memory.doc);
            }
            this.memory = null;
            this.first = true;
            this.touched.clear();
            this.doomed.clear();
            this.allowed.clear();
            this.withdraw();
            takeDoc(doc.id);
        }
        this.heard = { doc, lines, listed: true };
        this.noteStamps(lines);
        // It is asked again, about the doc as it is now, if there is still cause to.
        const { question } = useSpeechSync.getState();
        if (question && question.ask !== "speech") this.withdraw();
    }

    /**
     * Notes which lines have been worked on in the doc since ebb last looked: ones
     * whose stamp changed, and not by ebb's own hand.
     */
    private noteStamps(lines: readonly DocLine[]): void {
        const { memory } = this;
        if (!memory) return;
        const worked = new Set(memory.worked);
        const known = new Map(memory.lines.map((line) => [line.id, line]));
        const stamps: Record<string, string> = {};
        for (const { id, stamp, text } of lines) {
            const was = memory.stamps[id];
            const line = known.get(id);
            if (was !== undefined && was !== stamp) {
                // New words are on the flow too. Whether a card was highlighted at the
                // same time cannot be told, so for a card they count.
                const under = line?.text === oneLine(text) || line?.kind === "tag";
                if (!this.touched.has(id)) {
                    if (under) worked.add(id);
                } else if (memory.bare[id] === was) memory.bare[id] = stamp;
            }
            if (line || was !== undefined) stamps[id] = stamp;
        }
        for (const { id, kind, ref } of memory.lines) {
            const left = id in memory.stamps && !(id in stamps);
            if (left && kind === "tag" && !ref && !(id in memory.bare)) {
                memory.lost = [...new Set([...memory.lost, id])];
            }
        }
        memory.stamps = stamps;
        memory.worked = [...worked].filter((id) => id in stamps);
        memory.bare = Object.fromEntries(
            Object.entries(memory.bare).filter(([id]) => id in stamps),
        );
        this.touched.clear();
    }

    // --- Listening to the flow ---------------------------------------------------------

    private flowChanged(now: FlowState): void {
        if (this.stopped) return;
        const { round } = now;
        if (!round || round.id !== this.roundId) return;
        const settings = settingsKey(now);
        const before = this.lastRound;
        if (round === before && settings === this.settings) return;
        this.lastRound = round;
        const restyled = settings !== this.settings;
        this.settings = settings;
        // What came from the doc is what the last pass made of it.
        if (flowAuthor() === "doc") return;
        if (round !== before && flowAuthor() === "me") this.joinWritten(before, round);
        if (restyled || round !== before) this.soon();
    }

    /** Puts a page in the speech when something is written on it at this computer. */
    private joinWritten(before: FlowRound, now: FlowRound): void {
        const { memory } = this;
        if (!memory) return;
        for (const sheet of pagesFor(now, memory.speech)) {
            if (memory.pages.includes(sheet.id) || memory.out.includes(sheet.id)) continue;
            const was = before.sheets.find(({ id }) => id === sheet.id);
            if (was !== sheet && wrote(now, was, sheet, memory.speech)) {
                memory.pages = [...memory.pages, sheet.id];
            }
        }
    }

    /** Has a pass made once the flow has been still, or has kept it waiting long enough. */
    private soon(ms = STILL_MS): void {
        const now = Date.now();
        if (this.due === null) this.dueSince = now;
        else {
            clearTimeout(this.due);
            this.timers.delete(this.due);
        }
        const left = Math.max(this.dueSince + MOST_MS - now, 0);
        this.due = this.after(Math.min(ms, left), () => {
            this.due = null;
            void this.pass();
        });
    }

    // --- Passes ------------------------------------------------------------------------

    /** Makes a pass, or has the one being made go round again. */
    private pass(): Promise<void> {
        if (this.passing) {
            this.again = true;
            return this.passing;
        }
        const passing = (async () => {
            do {
                this.again = false;
                await this.once();
            } while (this.again && !this.stopped);
        })().finally(() => {
            this.passing = null;
        });
        this.passing = passing;
        return passing;
    }

    private round(): FlowRound | null {
        const { round } = useFlowStore.getState();
        return round?.id === this.roundId ? round : null;
    }

    private settingsFor(round: FlowRound, memory: DocMemory): SpeechSettings {
        const state = useFlowStore.getState();
        return {
            pages: new Set(memory.pages),
            numbers: numberSettingsOf(state),
            headings: state.speechHeadings,
            afterNumber: state.speechAfterNumber,
            speechName: headingName(round, memory.speech, this.title, state.speechBlockName),
            namedOnly: true,
            gone: new Set(memory.gone),
            names: new Map(Object.entries(memory.names)),
        };
    }

    /** What is known of the doc, or null when the debater has to say which speech it is. */
    private memoryFor(round: FlowRound, { doc }: Heard): DocMemory | null {
        if (this.memory) return this.memory;
        const known = recall(this.roundId, doc.id);
        const speech = known?.speech ?? speechFrom(doc.title, round);
        if (!speech || !speechesOf(round).some(({ id }) => id === speech)) {
            if (!this.asking) {
                this.ask({
                    ask: "speech",
                    title: docName(doc.title),
                    speeches: speechesOf(round).map(({ id, name }) => ({ id, name })),
                });
            }
            return null;
        }
        if (!known) return this.meet(round, doc.id, speech);
        this.met = true;
        this.memory = known;
        this.noteStamps(this.heard!.lines);
        return known;
    }

    /** Starts on a doc this flow was never synced with. */
    private meet(round: FlowRound, doc: string, speech: string): DocMemory {
        this.met = false;
        this.memory = { ...blankMemory(doc, speech), pages: writtenOn(round, speech) };
        // That the two have met is known from here on, whatever becomes of this run.
        remember(this.roundId, this.memory);
        this.noteStamps(this.heard!.lines);
        return this.memory;
    }

    private async once(): Promise<void> {
        const round = this.round();
        const { heard } = this;
        if (!round || !heard) return;
        // The grid shows a move that has not been made yet, so what it has is not the flow.
        if (movingBlock()) return void this.soon();
        if (!holdsDoc(heard.doc.id)) {
            toast("Another ebb window is syncing this doc, so this one has stopped.");
            return this.stop();
        }
        const memory = this.memoryFor(round, heard);
        if (!memory || this.asking) return;
        if (heard.doc.locked) return this.pause("locked");

        const plan = this.plan(round, memory, heard);
        if (!plan) return;
        const done = await this.changeDoc(plan);
        if (this.stopped || !done) return;
        this.changeFlow(plan, done);
    }

    /** Works out what both sides should have, and names what has no name yet. */
    private plan(started: FlowRound, memory: DocMemory, heard: Heard): Plan | null {
        const { first } = this;
        let round = started;
        const here = new Set(heard.lines.map(({ id }) => id));
        const { speech } = memory;
        const pages = pagesFor(round, speech).map(({ id }) => id);
        memory.pages = memory.pages.filter((id) => pages.includes(id));
        memory.gone = memory.gone.filter((id) => !here.has(id));
        memory.left = memory.left.filter((id) => here.has(id));

        if (first) {
            const known = [
                ...memory.lines,
                ...speechLines(round, speech, this.settingsFor(round, memory), []),
            ];
            const hats = hatsFor(round, speech, heard.lines, known, memory.names);
            Object.assign(memory.names, hats);
        }
        // A page the doc has is in the speech, whoever put it there.
        for (const page of pages) {
            const key = headingKey("hat", page);
            if (!here.has(memory.names[key] ?? uuidFrom(key))) continue;
            if (memory.pages.includes(page) || memory.out.includes(page)) continue;
            memory.pages = [...memory.pages, page];
        }
        // One being typed in is named once the editor has closed on it, and has no
        // line until then.
        const typing = cellsBeingTyped(round, speech);
        let skipped = false;
        const names = nameCells({
            round,
            speechId: speech,
            settings: this.settingsFor(round, memory),
            agreed: memory.lines,
            doc: heard.lines,
            first,
            met: this.met,
            derive: deriveName,
            past: new Set([
                ...Object.keys(memory.retired),
                ...Object.keys(memory.taken),
                ...memory.left,
            ]),
            skip: ({ sheetId, row }) => {
                const open = typing.some((cell) => cell.sheetId === sheetId && cell.row === row);
                skipped ||= open;
                return open;
            },
        });
        writeFromDoc(names);
        if (skipped) this.soon(TYPING_MS);
        round = this.round()!;
        if (first) {
            const lines = speechLines(round, speech, this.settingsFor(round, memory), memory.lines);
            const places = pagesIn(
                round,
                speech,
                new Map(Object.entries(memory.names)),
                heard.lines,
            );
            Object.assign(memory.names, headingsFor(lines, heard.lines, places));
        }

        const settings = this.settingsFor(round, memory);
        let flow = speechLines(round, speech, settings, memory.lines);
        const wanted = new Set(flow.map(({ id }) => id));
        // Back on the flow, or over something that is, so it is nobody's to leave out.
        memory.left = memory.left.filter((id) => !wanted.has(id));
        const base = first ? trusted(memory.lines, flow, here) : memory.lines;
        this.knowHeadings(round, memory, flow, heard.lines);
        const reading = readDoc(heard.lines, base, flow, new Set(memory.left), [
            ...Object.values(memory.retired),
            ...memory.lines,
        ]);
        if (first && !this.settleNew(round, memory, heard, reading)) return null;

        const missing = this.missing(base, flow, here);
        if (missing === "ask") return null;
        const agreed = missing === "restore" ? base.filter(({ id }) => here.has(id)) : base;
        // A heading of ebb's that has gone from the doc was deleted there.
        const gone = agreed.filter(({ id, role }) => role && !here.has(id)).map(({ id }) => id);
        if (gone.length > 0) {
            memory.gone = [...new Set([...memory.gone, ...gone])];
            flow = speechLines(round, speech, this.settingsFor(round, memory), agreed);
        }

        const kept = this.keepWorked(memory, agreed, flow, reading);
        const lines = reading.lines.filter(({ id }) => !kept.has(id));
        const trustedBase = agreed.filter(({ id }) => !kept.has(id));
        const merged = mergeSpeech(trustedBase, flow, lines);
        return { memory, heard, base: trustedBase, flow, lines, merged, blank: reading.blank };
    }

    /** Has every heading of ebb's in the doc known for one, so that none is taken for a line. */
    private knowHeadings(
        round: FlowRound,
        memory: DocMemory,
        flow: readonly SpeechLine[],
        doc: readonly DocLine[],
    ): void {
        const cells = [...cellsOf(memory.lines), ...cellsOf(flow)];
        const strays = strayHeadings(
            doc,
            cells,
            new Set([
                ...[...flow, ...memory.lines].map(({ id }) => id),
                ...Object.keys(memory.retired),
                ...memory.left,
            ]),
            pagesIn(round, memory.speech, new Map(Object.entries(memory.names)), doc),
            this.pageInView(round, memory),
        );
        for (const line of strays) memory.retired[line.id] = line;
    }

    /**
     * Decides about lines the doc already has and the flow does not. Answers
     * whether to go on, which is not while the debater is being asked.
     */
    private settleNew(
        round: FlowRound,
        memory: DocMemory,
        { lines, doc }: Heard,
        reading: DocReading,
    ): boolean {
        // Above every hat there is nothing to say which page a line is on.
        const hat = lines.findIndex(({ kind }) => kind === "hat" || kind === "pocket");
        const top = new Set(lines.slice(0, hat === -1 ? undefined : hat).map(({ id }) => id));
        const above = reading.stray.filter((id) => top.has(id));
        const page = above.length > 0 ? this.pageInView(round, memory) : null;
        const news = [...reading.fresh, ...(page ? above : [])];
        if (news.length > 0 && !this.allowed.has("lines")) {
            this.ask({ ask: "lines", title: docName(doc.title), count: news.length });
            return false;
        }
        if (page && above.length > 0) {
            if (!memory.pages.includes(page)) memory.pages = [...memory.pages, page];
            const raw = new Map(lines.map((line) => [line.id, line]));
            const put = above.map((id): SpeechLine => {
                const { kind, text } = raw.get(id)!;
                return {
                    id,
                    parent: page,
                    page,
                    kind: kind as SpeechLine["kind"],
                    text: oneLine(text),
                };
            });
            reading.lines.unshift(...put);
        }
        const elsewhere = reading.stray.length - (page ? above.length : 0);
        if (elsewhere > 0 && memory.lines.length === 0) {
            const what = `${some(elsewhere, "line")} in "${docName(doc.title)}"`;
            toast(
                elsewhere === 1
                    ? `${what} is under no page of your flow, so it stays in the doc.`
                    : `${what} are under no page of your flow, so they stay in the doc.`,
                { id: "sync-elsewhere" },
            );
        }
        return true;
    }

    /** The page the debater is on, when the speech has a column there. */
    private pageInView(round: FlowRound, memory: DocMemory): string | null {
        const pages = pagesFor(round, memory.speech).map(({ id }) => id);
        const shown = focusedSheetId(useFlowStore.getState());
        return shown && pages.includes(shown) ? shown : (pages[0] ?? null);
    }

    /**
     * What to do about lines the doc no longer has. Most of a speech going at once
     * is more likely a slip than a decision, so it is asked about.
     */
    private missing(
        base: readonly SpeechLine[],
        flow: readonly SpeechLine[],
        here: ReadonlySet<string>,
    ): "remove" | "restore" | "ask" {
        const onFlow = new Set(flow.map(({ id }) => id));
        const gone = base.filter(({ id, role }) => !here.has(id) && (role ? true : onFlow.has(id)));
        const cells = cellsOf(gone);
        const many = gone.length >= MANY_GONE && gone.length * 2 >= base.length;
        const all = gone.length === base.length && base.length > 1;
        if (cells.length === 0 || !(many || all)) return "remove";
        if (this.allowed.has("remove")) return "remove";
        if (this.allowed.has("restore")) return "restore";
        this.ask({ ask: "gone", title: docName(this.title), count: cells.length });
        return "ask";
    }

    /**
     * Lines deleted on the flow that the debater has worked on in the doc. They
     * stay there and are no longer ebb's, and it says so.
     */
    private keepWorked(
        memory: DocMemory,
        base: readonly SpeechLine[],
        flow: readonly SpeechLine[],
        reading: DocReading,
    ): Set<string> {
        const onFlow = new Set(flow.map(({ id }) => id));
        const worked = new Set(memory.worked);
        const was = new Map(base.map((line) => [line.id, line]));
        const kept = reading.lines.filter(
            ({ id, text }) => worked.has(id) && !onFlow.has(id) && was.get(id)?.text === text,
        );
        const ids = kept.map(({ id }) => id);
        if (ids.length === 0) return new Set();
        memory.left = [...new Set([...memory.left, ...ids])];
        const cells = cellsOf(kept);
        if (cells.length > 0) {
            const what =
                cells.length === 1
                    ? `"${cells[0].text}" is`
                    : `${cells.length} lines you worked on are`;
            toast(`${what} still in the speech doc.`, {
                duration: 15_000,
                action: {
                    label: "Delete it there too",
                    onClick: () => {
                        for (const id of ids) this.doomed.add(id);
                        if (!this.stopped) void this.pass();
                    },
                },
            });
        }
        return new Set(ids);
    }

    /** Has CardMirror change the doc. Answers with the doc as it is then, or null. */
    private async changeDoc(plan: Plan): Promise<DocLine[] | null> {
        const { memory, heard, lines, merged, blank } = plan;
        const onFlow = new Map(plan.flow.map((line) => [line.id, line]));
        const remade = new Map<string, SpeechLine["kind"]>();
        for (const { id, kind } of lines) {
            const now = onFlow.get(id);
            const raw = heard.lines.find((line) => line.id === id)!;
            // Marked as a card since, or no longer one, with nothing under it to lose.
            if (
                now &&
                !now.role &&
                now.kind !== kind &&
                memory.bare[id] === raw.stamp &&
                raw.stamp
            ) {
                remade.set(id, now.kind);
            }
        }
        const noFile = new Set(memory.noFile);
        const changes = docChanges({
            doc: heard.lines,
            from: lines,
            to: merged,
            blank,
            runs: new Map(plan.base.map(({ id, runs }) => [id, runs])),
            canFetch: ({ id }) => !noFile.has(id),
            remade,
        });
        const inDoc = new Map(heard.lines.map((line) => [line.id, line]));
        for (const id of this.doomed) {
            const line = inDoc.get(id);
            if (line && memory.left.includes(id)) {
                changes.push({ do: "remove", id, ...(line.stamp && { stamp: line.stamp }) });
            }
        }
        for (const line of merged) if (remade.has(line.id)) line.kind = remade.get(line.id)!;
        if (changes.length === 0) return heard.lines;

        // Known for ebb's own from here on, whether or not it hears that they went in.
        for (const line of merged) if (line.role) memory.retired[line.id] ??= line;
        const answer = await this.send(heard.doc.id, changes);
        if (this.stopped) return null;
        if (!answer.ok) {
            this.refused(answer, changes, memory);
            return null;
        }
        this.refusals = 0;
        this.doomed.clear();
        const after = docAfter(heard.lines, changes, answer.made);
        this.noteMade(memory, plan, changes, answer.made);
        this.heard = { ...heard, lines: after, listed: false };
        // Only CardMirror can say what the stamps are now.
        this.rev = null;
        return after;
    }

    /** Notes what ebb's own changes did to the lines they were made to. */
    private noteMade(
        memory: DocMemory,
        { flow }: Plan,
        changes: readonly DocChange[],
        made: readonly (readonly DocLine[])[],
    ): void {
        const mine = new Map(flow.map((line) => [line.id, line]));
        const lost = new Set(memory.lost);
        let bareCards = 0;
        changes.forEach((change, i) => {
            if (change.do === "text") {
                this.touched.add(change.id);
                return;
            }
            if (change.do === "remove") {
                const line = memory.lines.find(({ id }) => id === change.id);
                if (line?.kind === "tag" && !line.ref && !(change.id in memory.bare)) {
                    lost.add(change.id);
                }
                delete memory.stamps[change.id];
                delete memory.bare[change.id];
                return;
            }
            if (change.do !== "insert") return;
            for (const { id, stamp } of made[i] ?? []) {
                memory.stamps[id] = stamp;
                if (!("lines" in change)) continue;
                memory.bare[id] = stamp;
                if (lost.delete(id) && mine.get(id)?.kind === "tag") bareCards++;
            }
        });
        memory.lost = [...lost];
        if (bareCards > 0) {
            toast(
                bareCards === 1
                    ? "That card's text is not on the flow. Undo in CardMirror to bring it back."
                    : `The text of ${bareCards} cards is not on the flow. Undo in CardMirror to bring it back.`,
            );
        }
    }

    /** Sends a list of changes, and sends it again until it is known what came of it. */
    private async send(doc: string, changes: readonly DocChange[], undo = true): Promise<Applied> {
        const call = crypto.randomUUID();
        for (let tries = 1; ; tries++) {
            this.sent++;
            const answer = await this.port.apply(doc, call, changes, undo);
            this.sent++;
            if (answer.ok || answer.refused !== null) return answer;
            // The same call again does nothing twice, and says what the first did.
            if (answer.problem !== "no-answer" || tries >= MOST_TRIES || this.stopped)
                return answer;
            await this.wait(RETRY_MS * Math.min(tries, 3));
            if (this.stopped) return answer;
        }
    }

    private refused(
        answer: Exclude<Applied, { ok: true }>,
        changes: readonly DocChange[],
        memory: DocMemory,
    ): void {
        const { refused } = answer;
        if (refused === "stale-ref" || refused === "files-disabled") {
            // It can still go in by its tag, which is better than not at all.
            const change = answer.at === undefined ? undefined : changes[answer.at];
            const fetched = (c: DocChange) => c.do === "insert" && "ref" in c;
            const from = change && fetched(change) ? [change] : changes.filter(fetched);
            const ids = from.flatMap(idsIn);
            memory.noFile = [...new Set([...memory.noFile, ...ids])];
            toast(
                refused === "stale-ref"
                    ? "A card is no longer in its file, so only its tag went in the speech doc."
                    : "File search for other apps is off in CardMirror, so only tags went in the speech doc.",
                { id: `sync-${refused}` },
            );
            this.again = true;
            return;
        }
        if (refused === "bad-request") {
            return this.giveUp("CardMirror would not take a change from ebb. Sync is off.", true);
        }
        // The doc is not what it was taken for, so it is read again before anything else.
        this.heard = null;
        this.rev = null;
        this.refusals++;
        if (this.refusals >= MOST_REFUSALS && refused) {
            return this.giveUp("CardMirror keeps refusing changes from ebb. Sync is off.", true);
        }
        // Nothing may have changed there, and then a watch would hold on to the end.
        this.nudge?.();
        if (answer.refused === null && answer.problem === "closed") this.first = true;
    }

    /** Has the flow say what the two settled on, and writes that down. */
    private changeFlow(plan: Plan, doc: DocLine[]): void {
        const { memory, flow, merged } = plan;
        const round = this.round();
        if (!round) return;
        const settings = this.settingsFor(round, memory);
        const inDoc = new Map(doc.map((line) => [line.id, line]));
        // The flow can have been written on while CardMirror was being asked.
        const now = speechLines(round, memory.speech, settings, plan.base);
        const target = sameLines(now, flow) ? merged : mergeSpeech(flow, now, merged);
        const edit = editFlow({
            round,
            speechId: memory.speech,
            settings,
            from: now,
            to: target,
            doc: inDoc,
            title: docName(this.title),
            cites: new Map(memory.lines.map(({ id }) => [id, memory.cites[id]])),
            taken: memory.taken,
            editing: cellsBeingTyped(round, memory.speech),
        });
        // A card from a file comes with the words its file has, whatever the flow says.
        const settled = merged.map((line) => {
            const raw = inDoc.get(line.id);
            const said = raw && !plan.blank.has(line.id) ? oneLine(raw.text) : "";
            return said && line.ref && !plan.lines.some(({ id }) => id === line.id)
                ? { ...line, text: said }
                : line;
        });
        // What does not get agreed on after all was still ebb's, and is known for it.
        for (const line of [...memory.lines, ...flow, ...settled]) memory.retired[line.id] = line;
        if (edit.blocked) {
            memory.lines = agreedOn(plan.base, now, settled);
            this.soon(TYPING_MS);
        } else {
            writeFromDoc(edit.ops);
            memory.taken = { ...memory.taken, ...edit.taken };
            const next = this.round() ?? round;
            const after = speechLines(next, memory.speech, settings, settled);
            const missed = changesTo(cellsOf(after), cellsOf(target)).length > 0;
            // Agreeing to what the flow does not say would have the next pass undo it
            // in the doc, so only what did come out alike is agreed on.
            memory.lines = missed ? agreedOn(plan.base, after, settled) : settled;
            this.misses = missed ? this.misses + 1 : 0;
        }
        for (const { id } of memory.lines) delete memory.retired[id];
        for (const { id } of settled) {
            const cite = inDoc.get(id)?.cite;
            if (cite) memory.cites[id] = cite;
            else delete memory.cites[id];
            if (!(id in memory.stamps) && inDoc.get(id)?.stamp) {
                memory.stamps[id] = inDoc.get(id)!.stamp;
            }
        }
        this.first = false;
        this.met = true;
        this.allowed.clear();
        this.writeDown();
        if (this.misses >= MOST_MISSES) {
            return this.giveUp(
                "ebb could not match your flow to the speech doc. Sync is off.",
                true,
            );
        }
        this.show();
        // Something can still differ: a card whose tag was reworded before it went
        // in from its file, or what came out other than it should. A pass that did
        // nothing about it would only do nothing again.
        if (!edit.blocked && (edit.ops.length > 0 || doc !== plan.heard.lines)) {
            const left = speechLines(this.round() ?? round, memory.speech, settings, memory.lines);
            if (changesTo(memory.lines, left).length > 0) this.soon();
        }
    }

    private saving: ReturnType<typeof setTimeout> | null = null;

    private writeDown(): void {
        if (this.saving !== null) return;
        this.saving = this.after(REMEMBER_MS, () => {
            this.saving = null;
            if (this.memory) remember(this.roundId, this.memory);
        });
    }

    // --- What the debater does ----------------------------------------------------------

    private withdraw(): void {
        if (this.asking) useSpeechSync.setState({ question: null, asking: false });
    }

    answer(answer: SyncAnswer): void {
        const { question } = useSpeechSync.getState();
        const { heard, memory } = this;
        this.withdraw();
        if (question?.ask !== answer.ask || !heard) return;
        const round = this.round();
        if (answer.ask === "speech" && round) {
            this.meet(round, heard.doc.id, answer.speech);
        } else if (answer.ask === "lines" && memory) {
            if (answer.add) this.allowed.add("lines");
            else {
                const known = new Set(memory.lines.map(({ id }) => id));
                const flow = round
                    ? speechLines(
                          round,
                          memory.speech,
                          this.settingsFor(round, memory),
                          memory.lines,
                      )
                    : [];
                const { fresh, stray } = readDoc(heard.lines, memory.lines, flow);
                memory.left = [...fresh, ...stray].filter((id) => !known.has(id));
            }
        } else if (answer.ask === "gone") this.allowed.add(answer.remove ? "remove" : "restore");
        void this.pass();
    }

    /** Has the doc go with another speech. What it had of the last one comes out of it. */
    setSpeech(speech: string): void {
        const round = this.round();
        const { memory } = this;
        if (!round) return;
        if (!memory) {
            this.answer({ ask: "speech", speech });
            return;
        }
        if (memory.speech === speech) return;
        memory.speech = speech;
        memory.pages = writtenOn(round, speech);
        memory.out = [];
        void this.pass();
    }

    /** Puts a page in the speech, or takes it and its lines out. */
    setPage(sheetId: string, on: boolean): void {
        const { memory } = this;
        if (!memory) return;
        memory.pages = memory.pages.filter((id) => id !== sheetId);
        memory.out = memory.out.filter((id) => id !== sheetId);
        (on ? memory.pages : memory.out).push(sheetId);
        useSpeechSync.setState({ pages: [...memory.pages] });
        void this.pass();
    }

    /** Whether a cell is in the speech, so its edits are this sync's to pass on. */
    covers(sheetId: string, col: number): boolean {
        const round = this.round();
        const sheet = round?.sheets.find(({ id }) => id === sheetId);
        if (!round || !sheet || !this.memory) return false;
        return (
            this.memory.pages.includes(sheetId) &&
            columnOf(round, sheet, this.memory.speech) === col
        );
    }

    /** What the older routes find a cell's line by, or null for one the doc does not have. */
    sourceOf(id: string): string | null {
        return this.heard?.lines.find((line) => line.id === id)?.source || null;
    }

    /** What brings the doc to the front: its first line. */
    front(): string | null {
        return this.heard?.lines[0]?.source || null;
    }

    byHand(): void {
        this.startedBy = "hand";
    }

    /** Sends what has not been sent yet, for a window that is about to close. */
    async flush(): Promise<void> {
        if (this.stopped || (this.due === null && !this.passing)) return;
        await this.pass();
    }

    stop(): void {
        if (this.stopped) return;
        this.stopped = true;
        this.unsubscribe();
        for (const timer of this.timers) clearTimeout(timer);
        this.timers.clear();
        for (const wake of this.waiting) wake();
        this.waiting.clear();
        if (this.memory) {
            remember(this.roundId, this.memory);
            letGoOfDoc(this.memory.doc);
        }
        useSpeechSync.setState(SYNC_OFF);
        onStopped?.(this);
    }
}

let onStopped: ((sync: SpeechSync) => void) | null = null;

/** Hears of a sync that ends, by itself or by hand. */
export function whenStopped(then: ((sync: SpeechSync) => void) | null): void {
    onStopped = then;
}

const sameLines = (a: readonly SpeechLine[], b: readonly SpeechLine[]) =>
    a.length === b.length &&
    a.every(
        ({ id, parent, text }, i) => id === b[i].id && parent === b[i].parent && text === b[i].text,
    );

/**
 * What of the agreed lines can still be gone by after a stop: those the flow and
 * the doc both have. One only the doc has may be a line whose cell was never
 * saved, and one only the flow has may have been lost from the doc the same way,
 * and taking either for a deletion would lose it for good.
 */
function trusted(
    lines: readonly SpeechLine[],
    flow: readonly SpeechLine[],
    here: ReadonlySet<string>,
): SpeechLine[] {
    const onFlow = new Set(flow.map(({ id }) => id));
    return lines.filter(({ id }) => here.has(id) && onFlow.has(id));
}

/** The text of a speech's column on a sheet, by row. */
const columnText = (sheet: FlowSheet | undefined, col: number) =>
    (sheet?.data ?? []).map((row) => row[col] ?? "");

/** Whether something was put in a speech's column on a sheet. */
function wrote(
    round: FlowRound,
    was: FlowSheet | undefined,
    now: FlowSheet,
    speech: string,
): boolean {
    const col = columnOf(round, now, speech);
    if (col === null) return false;
    const before = new Set(columnText(was, col));
    return columnText(now, col).some((text) => text.trim() !== "" && !before.has(text));
}

/**
 * The pages with something in the speech's column already, but for what a partner
 * put there on a flow the two are sharing.
 */
function writtenOn(round: FlowRound, speech: string): string[] {
    const replica = getReplica();
    const me = replicaActor();
    return pagesFor(round, speech)
        .filter((sheet) => {
            const col = columnOf(round, sheet, speech)!;
            const held = replica?.sheets[sheet.id];
            if (!held) return columnText(sheet, col).some((text) => text.trim() !== "");
            return liveCells(held, col).some(
                ({ text, textStamp }) =>
                    text?.trim() && (textStamp.actor === "" || textStamp.actor === me),
            );
        })
        .map(({ id }) => id);
}

/** A cell's name from what the replica calls it, which every computer sharing the flow agrees on. */
function deriveName({ sheetId, row, col }: { sheetId: string; row: number; col: number }): string {
    const sheet = getReplica()?.sheets[sheetId];
    const cell = sheet && liveCells(sheet, col)[row];
    return cell ? cellId(`cell:${sheetId}:${col}|${cell.rank}|${cell.actor}`) : newCellId();
}

/** The cells of the speech somebody has an editor open on, here or at a partner's. */
function cellsBeingTyped(round: FlowRound, speech: string): Cell[] {
    const cells: Cell[] = [];
    const inSpeech = (sheetId: string, col: number) => {
        const sheet = round.sheets.find(({ id }) => id === sheetId);
        return sheet !== undefined && columnOf(round, sheet, speech) === col;
    };
    const editor = getActiveHot()?.getActiveEditor?.();
    const shown = getActiveSheetId();
    if (editor?.isOpened() && shown && editor.row !== null && editor.col !== null) {
        const { row, col } = editor;
        if (inSpeech(shown, col - getActiveSpacers())) cells.push({ sheetId: shown, row });
    }
    for (const { sheetId, row, col, editing } of expire(getPresences(), Date.now())) {
        if (editing && inSpeech(sheetId, col)) cells.push({ sheetId, row });
    }
    return cells;
}
