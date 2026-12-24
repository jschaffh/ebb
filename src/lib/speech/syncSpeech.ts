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
import { contactName } from "@/lib/collab/contacts";
import { liveCells } from "@/lib/collab/doc";
import { isForeignSource, sourceOwner } from "@/lib/collab/foreignSource";
import type { CollabOp } from "@/lib/collab/ops";
import { expire } from "@/lib/collab/presence";
import { getReplica, replicaActor } from "@/lib/collab/replica";
import { knownRoundPeers } from "@/lib/collab/roundPeers";
import type { Decided, SpeechStyle } from "@/lib/collab/syncWord";
import { getActiveHot, getActiveSheetId, getActiveSpacers } from "@/lib/grid/hotInstance";
import { movingBlock } from "@/lib/grid/moveSession";
import { numberSettingsOf } from "@/lib/grid/numberRules";
import { getPresences } from "@/lib/grid/presenceBridge";
import type { FlowRound, FlowSheet } from "@/lib/model/flow";
import { APP_NAME } from "@/lib/plus/brand";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { focusedSheetId, useFlowStore, type FlowState } from "@/lib/store/useFlowStore";
import {
    SYNC_OFF,
    useSpeechSync,
    type SyncAnswer,
    type SyncPause,
    type SyncQuestion,
} from "@/lib/store/useSpeechSync";

import { citeIn, oneLine } from "./cellLine";
import { bringsCard, docAfter, docChanges, idsIn } from "./docEdits";
import { cutLabels, rawText } from "./docLabels";
import { editFlow, type Cell } from "./flowEdits";
import { flowAuthor, writeFromDoc, type OpenCell } from "./flowPort";
import { cellId, headingKey, isUuid, madeFor, newCellId, uuidFrom } from "./lineIds";
import { changesTo } from "./mergeLines";
import { agreedOn, mergeSpeech } from "./mergeSpeech";
import {
    extraCopies,
    hatsFor,
    headingsFor,
    nameCells,
    oneOfEach,
    pagesFor,
    pagesIn,
    renameCell,
    sayingOf,
    strayHeadings,
} from "./naming";
import { MOST_HEADING, NumberWords } from "./numberWords";
import { readDoc, type DocLine, type DocReading } from "./readDoc";
import { headingCopies, pastedAs, putInTwice } from "./sameLine";
import { sharing, type Turn } from "./sharing";
import {
    cellsOn,
    speechLines,
    type CellLine,
    type SpeechLine,
    type SpeechSettings,
} from "./speechLines";
import { columnOf, namesInNumbers } from "./speechNumbers";
import {
    agreeOn,
    blankMemory,
    holdsDoc,
    letGoOfDoc,
    noteLabel,
    noteSent,
    recall,
    remember,
    rememberVanished,
    renameLine,
    takeDoc,
    type DocMemory,
    type Vanished,
} from "./syncMemory";
import { docName, headingName, speechesOf, speechFrom } from "./whichSpeech";
import { changedBetween, onlyThese } from "./whoseChange";

/** How long the flow has to be still before a pass, and the longest it can put one off. */
const STILL_MS = 500;
const MOST_MS = 2_000;
/** How long the first look for a speech doc waits for one to be marked. */
const FIRST_MS = 500;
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
/**
 * How long after another computer stops syncing before this one starts, for what it
 * did last to arrive by both ways.
 */
const TAKEOVER_MS = 2_000;
/** How long after a partner is connected again before anything is put on either side. */
const JOINED_MS = 1_500;
/** How long a partner has to put in a block that only their computer has the cards of. */
const AWAIT_MS = 5_000;
/**
 * How long a line can be on one side alone, with another computer syncing, before it
 * is taken for one that was left that way.
 */
const SETTLED_MS = 10_000;
/** How long after a line went from the doc one that says the same is taken for it, pasted. */
const PASTED_MS = 10 * 60_000;
/**
 * The same for a line of plain words that ebb has put back since. The next one that
 * says as much can then be another, and taking it for this one would take this one out.
 */
const PASTED_BACK_MS = 60_000;
/** How long a line another computer put in the doc can take before it is said. */
const HELD_MS = 10_000;
/** How long a line has to be in no copy of the doc for it not to be on its way. */
const NOWHERE_MS = 2_000;
/** How long a partner's computer has to say what it did to the doc once it is there. */
const HEARD_MS = 3_000;
/** How long before it is seen that a partner is not connected any more. */
const UNSEEN_MS = 5_000;
/** How many of the lines ebb took out it tells whoever syncs the doc next about. */
const MOST_TOLD = 100;
/** How many of the lines ebb took out it remembers for its own doing. */
const MOST_TAKEN_OUT = 400;
/** How often it is looked at what lines that are back bring back with them. */
const MOST_LOOKS = 4;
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

/** What waits for its card to come from a partner's computer. */
interface Waiting {
    /** The lines that do, by the names of their cells, and where all those cells are. */
    ids: Set<string>;
    places: Set<string>;
    /** Whose files the card in each place is in, whether or not it waits. */
    whose: Map<string, string>;
}

/** A line of the doc that is one too many, and the one that stays, where that is known. */
interface Copy {
    copy: DocLine;
    of?: DocLine;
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

/** Whether `said` is these words with something typed around them, or with a few others. */
function isMostly(said: string, words: string): boolean {
    if (said === "" || words === "") return false;
    if (said.startsWith(words) || said.endsWith(words)) return true;
    const [now, was] = [said.split(" "), words.split(" ")];
    const kept = was.filter((word) => now.includes(word)).length;
    return kept >= 2 && kept * 2 >= Math.max(now.length, was.length);
}

/** The settings a sync reads, for hearing when one of them changes. */
const settingsKey = (s: FlowState) =>
    JSON.stringify([
        numberSettingsOf(s),
        s.speechHeadings,
        s.speechHeadingText,
        s.speechAfterNumber,
        s.speechNumberLine,
        s.speechBlockName,
    ]);

export class SpeechSync {
    private stopped = false;
    private readonly timers = new Set<ReturnType<typeof setTimeout>>();
    private readonly waiting = new Set<() => void>();
    private readonly unsubscribe: () => void;

    // --- The doc -------------------------------------------------------------
    private heard: Heard | null = null;
    private rev: number | null = null;
    /** Whether CardMirror has been asked about the doc before. */
    private told = false;
    /** Goes up with everything sent, so a list from before it is known to be old. */
    private sent = 0;
    private run: number | null = null;

    // --- What is known of it -----------------------------------------------------
    private readonly startedAt = Date.now();
    private memory: DocMemory | null = null;
    /** Whether the doc and the flow have not been put side by side since a start. */
    private first = true;
    /** What is known of the doc that they were last put side by side in, since a start. */
    private settledWith: DocMemory | null = null;
    /** Whether they ever were, in this run or one before it. */
    private met = false;
    /** Lines whose words ebb has just changed, so their next stamp is of its making. */
    private touched = new Set<string>();
    /** What the doc was at after ebb changed it last, by CardMirror's number for that. */
    private changedAt: number | null = null;
    /** The last stamp that each line of the doc is known to have had. */
    private readonly stampsBefore: Record<string, string> = {};
    /** When lines that had gone from the doc were back in it. */
    private readonly returned = new Map<string, number>();
    /** Lines known again by a paste and not agreed on since. */
    private readonly pasted = new Map<string, SpeechLine>();
    /** Lines this computer has named or put in the doc. */
    private readonly named = new Set<string>();
    /** When it put each one in, and the ones it did while no partner could have told it so. */
    private readonly putAt = new Map<string, number>();
    private readonly putAlone = new Set<string>();
    /** Whether lines that ebb had taken out came back, for as long as that is not settled. */
    private isUndone = false;
    /** Whether the doc has yet to be gone through since it was given another speech. */
    private isSwitched = false;
    /** The lines that were just put in again, as another kind or with the card from a file. */
    private fetched: ReadonlySet<string> = new Set();
    /** Lines the debater asked to have deleted in the doc as well. */
    private doomed = new Set<string>();
    /** Lines ebb left in the doc whose answer goes on, and which have its number yet. */
    private stillNumbered = new Set<string>();
    /** What they have said to go ahead with, until a pass has. */
    private readonly allowed = new Set<"lines" | "remove" | "restore">();
    private title = "";

    // --- Sharing it ----------------------------------------------------------------
    private was: Turn["is"] = "mine";
    /** Since when another computer has been syncing, or null while this one does. */
    private besideSince: number | null = null;
    /** When it is this computer's turn to write, after another's. */
    private startsAt = 0;
    /** How the computer that synced before this one wrote the speech out. */
    private style: SpeechStyle | null = null;
    /** Lines a partner changed on the flow that the doc does not have yet. */
    private theirs = new Set<string>();
    /** The lines that wait for a partner's computer to put their cards in. */
    private owing: ReadonlySet<string> = new Set();
    /** The ones another computer that syncs is waiting for. */
    private owed: ReadonlySet<string> = new Set();
    /** What each cell said when its name came from elsewhere, or when the doc said the same. */
    private readonly saidAs = new Map<string, string>();
    /** Whose files hold the card of a line, for the ones that are not this computer's. */
    private readonly owners = new Map<string, string>();
    /** When each of those was first seen, while it is waited for. */
    private readonly awaited = new Map<string, number>();
    /** The cells this computer named for its own cards, and when it saw others were named. */
    private readonly ownNames = new Set<string>();
    private readonly namedSince = new Map<string, number>();
    /** When each line that is on one side alone was first seen to be. */
    private readonly alone = new Map<string, number>();
    /**
     * Whether another computer has synced the doc and this one has not had all that it
     * put there, as far as is known.
     */
    private isAfterOther = false;
    /** Whether the debater has said to go on without waiting for that. */
    private isGoingOn = false;
    private readonly deaf: () => void;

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
        sharing.about(roundId, () => knownRoundPeers(roundId).length > 0);
        sharing.answerWith(
            (id) =>
                this.underWay.has(id) || (this.heard?.lines.some((line) => line.id === id) ?? true),
        );
        this.deaf = sharing.onChange(() => this.turned());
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
            // Until there is a doc, whether one is marked is wanted soon and not in a while.
            const hold = this.heard || this.told ? undefined : FIRST_MS;
            const watched = await Promise.race([this.port.watch(this.rev, hold), this.nudged()]);
            this.told = true;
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
            this.hear(watched.doc, watched.lines, watched.rev);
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
                return this.giveUp(`This CardMirror can't sync with ${APP_NAME}.`);
            }
            useSpeechSync.setState({ status: { state: "off" } });
            return this.wait(CLOSED_MS);
        }
        if (problem === "no-answer") return this.wait(RETRY_MS);
        this.heard = null;
        this.rev = null;
        this.sayDoc();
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
    private hear(doc: SpeechDoc, lines: DocLine[], rev: number): void {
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
            this.stillNumbered.clear();
            this.isAfterOther = false;
            this.isGoingOn = false;
            this.allowed.clear();
            this.withdraw();
            takeDoc(doc.id);
        }
        this.heard = { doc, lines, listed: true };
        this.noteStamps(lines, rev === this.changedAt);
        this.sayDoc();
        // It is asked again, about the doc as it is now, if there is still cause to.
        const { question } = useSpeechSync.getState();
        if (question && question.ask !== "speech") this.withdraw();
    }

    /**
     * Notes which lines have been worked on in the doc since ebb last looked: ones
     * whose stamp changed, and not by ebb's own hand. New words there count, since what
     * else was done along with them cannot be told. `alone` says that nothing but ebb
     * changed the doc since. Without that, a line ebb reworded can have been highlighted
     * as well.
     */
    private noteStamps(lines: readonly DocLine[], alone = true): void {
        const { memory } = this;
        if (!memory) return;
        const worked = new Set(memory.worked);
        const known = new Map(memory.lines.map((line) => [line.id, line]));
        Object.assign(this.stampsBefore, memory.stamps);
        const stamps: Record<string, string> = {};
        for (const { id, stamp } of lines) {
            const was = memory.stamps[id];
            const line = known.get(id);
            if (was !== undefined && was !== stamp) {
                const byEbb = this.touched.has(id);
                if (!byEbb || (!alone && !line?.role)) worked.add(id);
                else if (memory.bare[id] === was) memory.bare[id] = stamp;
                const gone = memory.vanished[id];
                if (byEbb && gone?.back === was) {
                    gone.back = stamp;
                    rememberVanished(this.roundId, memory);
                }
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
        const here = new Set(lines.map(({ id }) => id));
        memory.tookOut = memory.tookOut.filter((id) => !here.has(id)).slice(-MOST_TAKEN_OUT);
        // One that was cut is as worked on when it is pasted as it was before.
        memory.worked = [...worked].filter(
            (id) => id in stamps || known.has(id) || id in memory.vanished,
        );
        memory.bare = Object.fromEntries(
            Object.entries(memory.bare).filter(
                ([id]) => id in stamps || known.has(id) || id in memory.vanished,
            ),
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
        // How this computer writes a speech out is its own to say once it says so.
        if (restyled) this.style = null;
        // What came from the doc is what the last pass made of it.
        if (flowAuthor() === "doc") return;
        if (round !== before) {
            const mine = flowAuthor() === "me";
            if (mine || this.coEditing) this.joinWritten(before, round);
            this.noteWhose(before, round, mine);
        }
        if (restyled || round !== before) this.soon();
    }

    /** Notes which lines a partner changed last, for as long as the doc has them otherwise. */
    private noteWhose(before: FlowRound, now: FlowRound, mine: boolean): void {
        const { memory } = this;
        if (!memory || (mine && this.theirs.size === 0 && !this.coEditing)) return;
        const linesOf = (round: FlowRound) =>
            speechLines(round, memory.speech, this.settingsFor(round, memory), memory.lines);
        const after = linesOf(now);
        this.noteOut(now, after);
        const names = new Set(mine ? [] : namesOn(now));
        const inDoc = new Set(this.heard?.lines.map(({ id }) => id));
        for (const { id, text } of cellsOf(after)) {
            const isTheirs = names.has(id) && !this.named.has(id) && !inDoc.has(id);
            if (isTheirs && !this.saidAs.has(id)) this.saidAs.set(id, text);
        }
        for (const id of changedBetween(linesOf(before), after)) {
            if (mine) this.theirs.delete(id);
            else this.theirs.add(id);
        }
    }

    /**
     * Puts a page in the speech when something is written on it at this computer, or
     * at any of them where they share the doc.
     */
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

    private styleFor(round: FlowRound, memory: DocMemory): SpeechStyle {
        const style = this.style ?? this.ownStyle(round, memory);
        const isOlder = style.numberLine === "own" && sharing.hasOlder();
        return isOlder ? { ...style, numberLine: "argument" } : style;
    }

    /** How this computer is set to write a speech out. */
    private ownStyle(round: FlowRound, memory: DocMemory): SpeechStyle {
        const state = useFlowStore.getState();
        return {
            numbers: numberSettingsOf(state),
            headings: state.speechHeadings === "custom" ? "number" : state.speechHeadings,
            ...(state.speechHeadings === "custom" && {
                headingText: state.speechHeadingText.slice(0, MOST_HEADING),
            }),
            afterNumber: state.speechAfterNumber,
            numberLine: state.speechNumberLine,
            speechName: headingName(round, memory.speech, this.title, state.speechBlockName),
        };
    }

    private settingsFor(round: FlowRound, memory: DocMemory): SpeechSettings {
        return {
            ...this.styleFor(round, memory),
            pages: new Set(memory.pages),
            namedOnly: true,
            gone: new Set(memory.gone),
            worked: new Set([...memory.worked, ...this.unsure]),
            fixed: new Set(
                memory.lines.flatMap(({ id }) => {
                    const isPlain = id in memory.bare && memory.bare[id] === memory.stamps[id];
                    return isPlain && !memory.worked.includes(id) ? [] : [id];
                }),
            ),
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
        // Whoever else syncs it can have done so while this computer was not.
        this.isAfterOther = true;
        // File search can have been turned on since, or a card put back in its file.
        this.memory = { ...known, noFile: [] };
        this.noteStamps(this.heard!.lines);
        return this.memory;
    }

    /** Starts on a doc this flow was never synced with. */
    private meet(round: FlowRound, doc: string, speech: string): DocMemory {
        this.met = false;
        const pages = writtenOn(round, speech, this.coEditing);
        this.memory = { ...blankMemory(doc, speech), pages };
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
            toast(`Another ${APP_NAME} window is syncing this doc, so this one has stopped.`);
            return this.stop();
        }
        if (useCollabStore.getState().selfRole === "viewer") {
            return this.giveUp(
                "You are viewing this round, so its speech is not synced from here.",
            );
        }
        const turn = this.turnNow();
        if (turn.is === "waiting") return;
        if (turn.is === "lost") return this.pause("partner");
        if (turn.is === "theirs") return this.standBy(round, heard, turn);
        this.besideSince = null;
        // What a partner did while they were gone comes in on the flow and in the doc,
        // one after the other, and half of it looks like something else.
        const joined = turn.shared ? sharing.metAt + JOINED_MS - Date.now() : 0;
        if (joined > 0) this.soon(joined);
        if (joined > 0 || Date.now() < this.startsAt) {
            // What a first pass goes by is not for one that settles nothing to use up.
            if (!this.first) this.keepUp(round, heard);
            return;
        }
        // Stopped meanwhile, or the doc is to be read again first, after which there is
        // another pass.
        const isOver = () => this.stopped || this.heard !== heard;
        const repeated = turn.shared ? extraCopies(heard.lines) : [];
        if (
            await this.dropCopies(
                heard,
                repeated.map((copy) => ({ copy })),
            )
        )
            return;
        if (isOver()) return;

        const memory = this.memoryFor(round, heard);
        if (!memory || this.asking) return;
        if (heard.doc.locked) return this.pause("locked");
        if (this.isBehind(round, memory, heard)) {
            if (!this.first) this.keepUp(round, heard);
            this.soon(RETRY_MS);
            return this.pause("behind");
        }
        this.cut(round, memory, heard);
        const copies = this.recognise(round, memory, heard.lines, turn.shared);
        if ((await this.dropCopies(heard, copies)) || isOver()) return;

        const plan = this.plan(this.round()!, memory, heard);
        if (!plan) return;
        // Whoever syncs it next goes by this, so it is said before it is acted on.
        this.sayDoc();
        const done = await this.changeDoc(plan);
        if (this.stopped || !done || this.turnNow().is !== "mine") return;
        this.changeFlow(plan, done);
        this.sayDoc();
    }

    // --- Sharing it ------------------------------------------------------------------------

    /**
     * The cells whose lines are in the doc on a partner's computer, as far as their names
     * tell, and have never been in this one's copy of it. With `certain`, only the ones
     * that got their name by being put there.
     */
    private notHere(round: FlowRound, memory: DocMemory, heard: Heard, certain = false): string[] {
        if (!this.coEditing || this.isGoingOn) return [];
        const known = new Set([
            ...heard.lines.map(({ id }) => id),
            ...memory.lines.map(({ id }) => id),
            ...Object.keys(memory.retired),
            ...Object.keys(memory.taken),
            ...this.named,
        ]);
        const numbers = this.styleFor(round, memory).numbers;
        const missing = pagesFor(round, memory.speech)
            .filter(({ id }) => memory.pages.includes(id))
            .flatMap((sheet) => cellsOn(round, sheet, memory.speech, numbers).cells)
            .flatMap(({ marks: { id, source } }) => {
                if (!id || known.has(id)) return [];
                // A cell gets a name when another is linked to it, too.
                return certain && madeFor(id) === null && !source?.token ? [] : [id];
            });
        sharing.askAfter(missing);
        for (const id of missing) {
            if (!sharing.isNowhere(id)) this.nowhereSince.delete(id);
            else if (!this.nowhereSince.has(id)) this.nowhereSince.set(id, Date.now());
        }
        if (missing.some((id) => sharing.isNowhere(id))) this.soon(NOWHERE_MS);
        // One that was deleted in the doc, or never got there, is not on its way.
        return missing.filter((id) => {
            const since = this.nowhereSince.get(id);
            return since === undefined || Date.now() - since < NOWHERE_MS;
        });
    }

    /**
     * Whether this computer took over from another one before its copy of the doc had
     * all that one put in it. Putting it in here as well would have it there twice as
     * soon as the two copies meet.
     */
    private isBehind(round: FlowRound, memory: DocMemory, heard: Heard): boolean {
        if (!this.isAfterOther) return false;
        const isBehind = this.notHere(round, memory, heard).length > 0;
        this.isAfterOther = isBehind;
        return isBehind;
    }

    private readonly heldSince = new Map<string, number>();
    /** The ones of those that the debater has been told of. */
    private readonly heldSaid = new Set<string>();
    /** Since when each line is known to be in nobody's copy of the doc. */
    private readonly nowhereSince = new Map<string, number>();
    /** Lines that are being put in the doc right now. */
    private underWay: ReadonlySet<string> = new Set();

    /**
     * Has lines wait that another computer has put in its copy of the doc, as with the
     * cards of its own files, and says so once that takes long.
     */
    private holdBack(ids: readonly string[], held: Set<string>): void {
        for (const id of this.heldSince.keys()) if (!ids.includes(id)) this.heldSince.delete(id);
        for (const id of ids) {
            held.add(id);
            if (!this.heldSince.has(id)) this.heldSince.set(id, Date.now());
        }
        if (ids.length === 0) return;
        const left = Math.min(...this.heldSince.values()) + HELD_MS - Date.now();
        if (left > 0) return this.soon(left);
        if (ids.every((id) => this.heldSaid.has(id))) return;
        for (const id of ids) this.heldSaid.add(id);
        toast(
            ids.length === 1
                ? "A line your partner's computer put in the doc has not reached it here."
                : `${ids.length} lines your partner's computer put in the doc have not reached it here.`,
            {
                id: "sync-held",
                duration: 30_000,
                action: { label: "Put in here", onClick: () => this.goOn() },
            },
        );
    }

    /** Has this computer go on with the doc as it is here, whatever is still to come. */
    goOn(): void {
        const { memory, heard } = this;
        const round = this.round();
        if (!memory || !heard || !round) return;
        this.isGoingOn = true;
        this.isAfterOther = false;
        this.soon(0);
    }

    /** The cells that a partner's ebb may have taken lines out for, while they were out. */
    private readonly wasOut = new Set<string>();

    /**
     * Notes the cells that are on the flow and not in the speech. Another computer's ebb
     * takes the line of one out of its copy of the doc, and that can come here long after
     * the cell is back, for as long as the two copies are apart.
     */
    private noteOut(round: FlowRound, speech: readonly SpeechLine[]): void {
        if (!this.coEditing) return;
        const out = new Set(namesOn(round));
        for (const { id } of speech) out.delete(id);
        for (const id of out) this.wasOut.add(id);
    }

    /** Whether partners on the flow have the doc open too. */
    private get coEditing(): boolean {
        const turn = this.turnNow();
        return turn.is === "theirs" || (turn.is === "mine" && turn.shared);
    }

    private turnNow(): Turn {
        const doc = this.heard?.doc ?? null;
        return sharing.turn(doc && !doc.locked ? doc.shared : undefined);
    }

    /** Says which shared doc this computer can sync, and what has been decided about it. */
    private sayDoc(): void {
        const { heard, memory, first } = this;
        const doc = (heard && !heard.doc.locked && heard.doc.shared) || null;
        const round = this.round();
        if (!doc || !memory || !round || first || this.was !== "mine") return sharing.ask(doc);
        const { speech, pages, out, left, gone, names, worked } = memory;
        const style = this.styleFor(round, memory);
        // What another computer cannot see for itself is which lines are still just as
        // ebb put them in, which are the only ones ebb takes out.
        const plain = this.plainLines(memory, heard!.lines);
        const decided = { speech, style, pages, out, left, gone, names };
        sharing.ask(
            doc,
            structuredClone({
                ...decided,
                worked,
                plain,
                owed: [...this.owing],
                tookOut: memory.tookOut.slice(-MOST_TOLD),
            }),
        );
    }

    /** The stamps of the lines that are still as ebb put them in the doc. */
    private plainLines(
        { bare, worked }: DocMemory,
        doc: readonly DocLine[],
    ): Record<string, string> {
        const had = new Set(worked);
        const plain = doc.filter(({ id, stamp }) => stamp && bare[id] === stamp && !had.has(id));
        return Object.fromEntries(plain.map(({ id, stamp }) => [id, stamp]));
    }

    private turnSaid = "";
    private wasOlder = false;

    /** Hears that whose turn it is may have changed. */
    private turned(): void {
        if (this.stopped) return;
        // One that went was not there for a while before that was seen, or was back
        // before it ever was.
        for (const [id, at] of this.putAt) {
            const { leftAt, metAt } = sharing;
            if ([leftAt, metAt].some((when) => Math.abs(at - when) < UNSEEN_MS)) {
                this.putAlone.add(id);
            }
        }
        if (!this.heard) return;
        // The doc is written another way for as long as an older ebb has it as well.
        const isOlder = sharing.hasOlder();
        if (isOlder !== this.wasOlder) this.soon();
        this.wasOlder = isOlder;
        const turn = this.turnNow();
        const said = JSON.stringify(turn);
        if (said === this.turnSaid) {
            // What was said can be that nobody has the lines that are being held back.
            if (this.heldSince.size > 0) this.soon();
            return;
        }
        this.turnSaid = said;
        const had = this.was;
        this.was = turn.is;
        if (turn.is !== "mine") this.withdraw();
        else if (had === "theirs" || had === "lost") {
            this.isAfterOther = true;
            this.startsAt = Date.now() + TAKEOVER_MS;
            this.after(TAKEOVER_MS, () => this.reread());
            return;
        }
        void this.pass();
    }

    /**
     * Tells what ebb puts in front of each line's words from the words, going by what is
     * known of the lines by now. It can be done again once more is.
     */
    private cut(round: FlowRound, memory: DocMemory, heard: Heard): void {
        const settings = this.settingsFor(round, memory);
        const flow = speechLines(round, memory.speech, settings, memory.lines);
        heard.lines = this.cutBeside(memory, heard.lines, flow);
        // One that is known for a label now can be there again after it was taken off, as
        // when CardMirror opens the doc as it was saved.
        for (const { id, label, made } of heard.lines) {
            if (label !== undefined && made !== undefined) noteLabel(memory, id, { label, made });
        }
    }

    /** Lines of the doc with what ebb puts in front cut off, beside what the flow has. */
    private cutBeside(
        memory: DocMemory,
        doc: readonly DocLine[],
        flow: readonly SpeechLine[],
    ): DocLine[] {
        const { vanished, retired, lines, labels } = memory;
        const known = [
            ...Object.values(vanished).map(({ line }) => line),
            ...Object.values(retired),
            ...lines,
        ];
        return cutLabels(doc, {
            written: labels,
            was: new Map(known.map((line) => [line.id, line])),
            ever: known,
            flow: new Map(flow.map((line) => [line.id, line])),
            reader: this.reader(memory),
            isOld: this.first,
            isShared: this.coEditing,
        });
    }

    /** Reads the numbers ebb writes in the doc, in the format and the words set for it. */
    private reader(memory: DocMemory): NumberWords {
        const round = this.round();
        const style = round && this.styleFor(round, memory);
        const [speech, own] = round ? namesInNumbers(round, memory.speech) : [];
        const marks = (round?.sheets ?? []).flatMap(({ meta }) =>
            Object.values(meta).flatMap(({ mark }) => (mark ? [oneLine(mark)] : [])),
        );
        return new NumberWords({
            format: style?.numbers.argMarker ?? "",
            speech: speech ?? null,
            ...(own && { own }),
            marks,
            after: style?.afterNumber ?? "",
            heading: style?.headingText ?? null,
        });
    }

    /** Has the whole doc read again, whatever is known of it. */
    private reread(): void {
        this.heard = null;
        this.rev = null;
        this.nudge?.();
    }

    /**
     * Finds the lines ebb knows that CardMirror has given another id, by a paste or
     * when two computers had each put one in, and has them go by that. Answers with
     * the copies that are one too many.
     */
    private recognise(
        round: FlowRound,
        memory: DocMemory,
        doc: readonly DocLine[],
        shared: boolean,
    ): Copy[] {
        const here = new Map(doc.map((line) => [line.id, line]));
        const known = new Map(
            [...Object.values(memory.retired), ...memory.lines].map((line) => [line.id, line]),
        );
        const { vanished, former } = memory;
        this.noteJoined(memory, doc, known);
        this.noteSplit(memory, doc, known);
        const had = JSON.stringify(vanished);
        this.noteVanished(memory, here);
        const onFlow = new Set(namesOn(round));
        const settings = this.settingsFor(round, memory);
        const flow = speechLines(round, memory.speech, settings, memory.lines);
        // What ebb put in right before it was cut off is not remembered, and nor is what
        // a partner's computer did. But those cells have their names, and what became of
        // the lines since can be a cut. A line that was made in the doc was there.
        const isUnsure = this.first || shared;
        const named = new Set(
            cellsOf(flow).flatMap(({ id, parent }) => (onFlow.has(id) ? [id, parent] : [])),
        );
        for (const line of this.met ? flow : []) {
            const { id, role, parent } = line;
            const was = vanished[id];
            if (was && this.first) was.or = [...new Set([...(was.or ?? []), line.text])];
            if (here.has(id) || was || role === "hat") continue;
            if (!isUnsure && madeFor(id) !== null) continue;
            if (!named.has(role ? parent : id)) continue;
            vanished[id] = { line, at: Date.now(), unsure: true };
        }
        if (JSON.stringify(vanished) !== had) rememberVanished(this.roundId, memory);
        const left = new Set(memory.left);
        const isNew = ({ id }: DocLine) => !known.has(id) && !onFlow.has(id) && !left.has(id);
        const isUnknown = (line: DocLine) =>
            isNew(line) && (madeFor(line.id) === null || line.id in former);

        const rename = (line: SpeechLine, to: string) => {
            renameLine(memory, line, to);
            this.named.add(to);
            writeFromDoc(renameCell(this.round()!, line.id, to));
        };
        const says = new Map(flow.map(({ id, text }) => [id, text]));
        // Long after the two were last apart, one like it was copied by the debater.
        const apartAt = sharing.isAlone() ? Date.now() : sharing.metAt;
        const isMine = (id: string) =>
            this.putAlone.has(id) &&
            Date.now() - Math.max(apartAt, this.putAt.get(id) ?? 0) < PASTED_MS;
        const twins = putInTwice(doc, isMine, isNew, says);
        const copies = twins.map(({ mine, other }): Copy => {
            if (!other.cite || mine.cite) return { copy: other, of: mine };
            // The other has the card, so it is the line from here on.
            rename(known.get(mine.id) ?? flow.find(({ id }) => id === mine.id)!, other.id);
            return { copy: mine, of: other };
        });
        if (copies.length > 0) return copies;
        const unknown = doc.filter(isUnknown);
        if (unknown.length === 0) return [];

        // One whose cell has gone can be one that a partner's computer knew again, and
        // then that is where it is.
        const isCell = ({ line }: Vanished) => onFlow.has(line.id);
        const isElsewhere = ({ line }: Vanished) =>
            !line.role && flow.some(({ kind, text }) => kind === line.kind && text === line.text);
        const gone = Object.values(vanished).filter(({ line: { id }, at, cite }) => {
            const now = here.get(id);
            return !now || cite || now.cite || Date.now() - at < PASTED_BACK_MS;
        });
        const pasted = pastedAs(
            unknown,
            [...gone.filter(isCell), ...gone.filter((was) => !isCell(was) && !isElsewhere(was))],
            new Set(here.keys()),
        );
        // The one that went back in goes first, so that whatever happens in between,
        // what was pasted is still known for it.
        const again = doc.filter(({ id }) => pasted.has(id));
        if (again.length > 0) {
            return again.map((copy) => {
                vanished[copy.id].back = "";
                return { copy, of: here.get(pasted.get(copy.id)!) };
            });
        }
        for (const [from, to] of pasted) {
            const { line, stamp } = vanished[from];
            const now = here.get(to)!.stamp;
            rename(line, to);
            // Worked on right before it was cut, which only shows now.
            if (stamp !== undefined && stamp !== now) memory.worked.push(to);
            memory.stamps[to] = now;
            known.set(to, { ...line, id: to });
            this.pasted.set(to, { ...line, id: to });
            // What the flow says since is a change to what it says there.
            // And one that is not there by now was not deleted there, since it is here.
            const isThere = line.role !== undefined || onFlow.has(from);
            memory.lines = memory.lines.flatMap((l) =>
                l.id !== to ? l : isThere ? { ...l, text: line.text } : [],
            );
        }
        if (pasted.size > 0) rememberVanished(this.roundId, memory);

        const rest = unknown.filter(isUnknown);
        const headings = headingCopies(
            rest,
            [...known.values(), ...flow],
            memory.said,
            this.reader(memory),
        );
        // Copied along with an answer. It says nothing that has to be on the flow.
        memory.left = [...memory.left, ...headings.map(({ id }) => id)];
        for (const line of headings) this.copies.set(line.id, rawText(line));
        // CardMirror opened the doc as it was before ebb took out what it had put back.
        return rest.flatMap((copy): Copy[] => {
            const of = here.get(former[copy.id]);
            return of && !headings.includes(copy) && of.stamp === copy.stamp ? [{ copy, of }] : [];
        });
    }

    /**
     * Has a cell go by its answer's number line, where its words were put behind the number
     * there and their own line is gone. That takes back what `noteSplit` is for.
     */
    private noteJoined(
        memory: DocMemory,
        doc: readonly DocLine[],
        known: Map<string, SpeechLine>,
    ): void {
        const here = new Set(doc.map(({ id }) => id));
        for (const line of doc) {
            const number = known.get(line.id);
            const all = oneLine(rawText(line));
            if (number?.role !== "num" || all === number.text) continue;
            if (!all.startsWith(number.text)) continue;
            const said = all.slice(number.text.length).trim();
            const cell = memory.lines.find((l) => !l.role && l.parent === number.parent);
            if (!cell || here.has(cell.id) || !isMostly(said, cell.text)) continue;
            const { text: label, made = label } = number;
            memory.lines = memory.lines.filter(({ id }) => id !== line.id);
            memory.worked = memory.worked.filter((id) => id !== line.id);
            delete memory.names[headingKey("num", number.parent)];
            const now = { ...cell, id: line.id, label, made };
            renameLine(memory, cell, line.id);
            memory.lines = memory.lines.map((l) => (l.id === line.id ? now : l));
            noteLabel(memory, line.id, { label, made });
            this.named.add(line.id);
            writeFromDoc(renameCell(this.round()!, cell.id, line.id));
            known.delete(cell.id);
            known.set(line.id, now);
            const added = label === made ? "" : this.reader(memory).added(label);
            const front = { label, made, ...(added && { added }) };
            Object.assign(line, { raw: rawText(line), text: said, ...front });
        }
    }

    /**
     * Has a cell go by the line its words are on, where they were put on one of their own
     * right under its number in the doc. The number is a line by itself from then on.
     */
    private noteSplit(
        memory: DocMemory,
        doc: readonly DocLine[],
        known: Map<string, SpeechLine>,
    ): void {
        const here = new Set(doc.map(({ id }) => id));
        doc.forEach((line, at) => {
            const cell = memory.lines.find(({ id }) => id === line.id);
            const next = doc[at + 1];
            if (!cell || cell.role || line.text !== "" || !line.label || !next) return;
            const isNew = !known.has(next.id) && madeFor(next.id) === null;
            if (!isNew || cell.parent === cell.page) return;
            // What ebb had after the number can be on the new line as well.
            const front = cell.label ?? "";
            const after = front.startsWith(line.label) ? front.slice(line.label.length).trim() : "";
            const isEbbs = after !== "" && !this.reader(memory).added(front);
            const all = oneLine(next.text);
            const said = isEbbs && all.startsWith(`${after} `) ? all.slice(after.length + 1) : all;
            if (!isMostly(said, cell.text)) return;
            if (said !== all) {
                Object.assign(next, { raw: rawText(next), label: after, made: after, text: said });
            }
            const { made: _made, label: _label, ...bare } = cell;
            const key = headingKey("num", cell.parent);
            if (here.has(memory.names[key] ?? uuidFrom(key))) return;
            renameLine(memory, bare, next.id);
            this.named.add(next.id);
            writeFromDoc(renameCell(this.round()!, cell.id, next.id));
            const { parent, page, num } = cell;
            const number: SpeechLine = {
                id: line.id,
                parent,
                page,
                kind: "analytic",
                role: "num",
                text: line.label,
                made: line.label,
                ...(num && { num }),
            };
            memory.names[key] = line.id;
            memory.gone = memory.gone.filter((id) => id !== line.id);
            delete memory.former[line.id];
            memory.lines = memory.lines.flatMap((one) =>
                one.id === next.id ? [number, { ...bare, id: next.id }] : [one],
            );
            memory.worked.push(line.id);
            known.set(line.id, number);
            known.set(next.id, { ...bare, id: next.id });
            // It is all of what it says from here on.
            delete line.label;
            line.text = rawText(line);
        });
    }

    /**
     * Notes which lines the doc had and has no more. One the flow had changed goes back
     * in as its words alone, or as its file has it. What was cut can still be pasted, and
     * then it is the same line with all that was under it.
     */
    private noteVanished(memory: DocMemory, here: ReadonlyMap<string, DocLine>): void {
        const { vanished } = memory;
        const since = Date.now() - PASTED_MS;
        for (const [id, was] of Object.entries(vanished)) {
            const now = here.get(id);
            if (now && was.back === "" && (!now.cite || was.line.ref)) was.back = now.stamp;
            const putBack = this.putAt.has(id) ? memory.bare[id] : undefined;
            // With no stamp, ebb has just reworded it and CardMirror has yet to say.
            const isBack =
                now &&
                (was.unsure || (now.stamp && now.stamp !== was.back && now.stamp !== putBack));
            if (isBack && !was.unsure) this.returned.set(id, Date.now());
            if (isBack || was.at < since) delete vanished[id];
        }
        // One that was pasted can be cut again before both sides have agreed on it.
        for (const { id } of memory.lines) this.pasted.delete(id);
        // So can one that was only left there, with its cell out of the speech.
        const left = memory.left.flatMap((id) => memory.retired[id] ?? []);
        for (const line of [...memory.lines, ...left, ...this.pasted.values()]) {
            const was = vanished[line.id];
            if (here.has(line.id) || (was && !was.back)) continue;
            if (was) {
                // Only what ebb had put back went, and what was cut can be pasted yet.
                const { back: _back, ...cut } = was;
                const or = [...new Set([...(was.or ?? []), line.text])];
                vanished[line.id] = { ...cut, cite: undefined, or, at: Date.now() };
                continue;
            }
            // What was written down last can be from before the cite was changed.
            const cite = this.first ? undefined : (memory.cites[line.id] ?? "");
            const stamp = this.stampsBefore[line.id];
            const unsure = this.first ? { unsure: true } : {};
            vanished[line.id] = { line, cite, stamp, at: Date.now(), ...unsure };
        }
    }

    /** What was taken for a copy of a heading, and what it said then. */
    private readonly copies = new Map<string, string>();

    /** Takes copies of lines out of the doc. Answers whether there were any. */
    private async dropCopies({ doc }: Heard, copies: readonly Copy[]): Promise<boolean> {
        if (copies.length === 0) return false;
        const changes = copies.flatMap(({ copy: { id, stamp }, of }): DocChange[] => [
            // Refused where the other has gone meanwhile, as when a paste was undone.
            ...(of && rawText(of)
                ? [{ do: "text", id: of.id, was: rawText(of), text: rawText(of) } as const]
                : []),
            { do: "remove", id, stamp },
        ]);
        await this.send(doc.id, changes, false);
        // Whatever came of it, the doc is to be looked at again.
        this.reread();
        return true;
    }

    /**
     * Keeps up with a doc another computer is syncing: what both sides have by now is
     * agreed on, so that this one can take over, and nothing is written on either.
     * But the cards of a block come from the files of whoever put it on the flow.
     */
    private async standBy(
        round: FlowRound,
        heard: Heard,
        { by, decided }: Extract<Turn, { is: "theirs" }>,
    ): Promise<void> {
        useSpeechSync.setState({
            status: { state: "standby", title: docName(this.title), by },
        });
        const memory = this.keepUp(round, heard, decided);
        if (!memory) return;
        this.owed = new Set(decided?.owed);
        const seen = new Set<string>();
        const lines = heard.lines.filter(({ id }) => !seen.has(id) && seen.add(id));
        await this.putOwnBlocks(round, memory, { ...heard, lines });
    }

    /** Agrees on what both sides have by now. Answers with what is known of the doc. */
    private keepUp(round: FlowRound, heard: Heard, decided?: Decided): DocMemory | null {
        const memory = this.memoryBeside(round, heard, decided);
        if (!memory) return null;
        this.cut(round, memory, heard);
        const { first } = this;
        const seen = new Set<string>();
        const lines = heard.lines.filter(({ id }) => !seen.has(id) && seen.add(id));
        this.noteVanished(memory, new Map(lines.map((line) => [line.id, line])));
        if (first) this.findHeadings(round, memory, lines);
        const settings = this.settingsFor(round, memory);
        const flow = speechLines(round, memory.speech, settings, memory.lines);
        this.knowHeadings(round, memory, flow, lines);
        this.noteOut(round, flow);
        const onFlow = new Set(flow.map(({ id }) => id));
        // Off the flow because it went from the doc, where an undo has brought it back.
        const isEcho = (id: string) =>
            !onFlow.has(id) &&
            seen.has(id) &&
            Date.now() - (this.returned.get(id) ?? 0) < SETTLED_MS;
        const trustedLines = first ? trusted(memory.lines, flow, seen) : memory.lines;
        const base = trustedLines.filter(({ id }) => !isEcho(id));
        const reading = this.read(memory, lines, base, flow);
        const before = memory.lines;
        agreeOn(memory, agreedOn(base, flow, reading.lines));
        if (this.run !== null) memory.run = this.run;
        const agreed = new Map(memory.lines.map((line) => [line.id, line]));
        for (const line of before) if (!agreed.has(line.id)) memory.retired[line.id] = line;
        for (const line of lines) {
            if (!agreed.has(line.id)) continue;
            delete memory.retired[line.id];
            if (line.cite) memory.cites[line.id] = line.cite;
            memory.stamps[line.id] ??= line.stamp;
        }
        this.noteAlone(flow, lines, memory);
        sharing.sayTookOut(memory.tookOut.filter((id) => onFlow.has(id) && !seen.has(id)));
        sharing.sayPlain(this.plainLines(memory, lines));
        this.theirs = new Set([...this.theirs].filter((id) => this.alone.has(id)));
        this.first = false;
        this.met = true;
        this.writeDown();
        useSpeechSync.setState({ pages: memory.pages, speech: memory.speech });
        return memory;
    }

    /** What is known of a doc another computer is syncing, with what is decided there. */
    private memoryBeside(
        round: FlowRound,
        { doc }: Heard,
        decided: Decided | undefined,
    ): DocMemory | null {
        if (!this.memory) {
            const known = recall(this.roundId, doc.id);
            const speech = decided?.speech ?? known?.speech ?? speechFrom(doc.title, round);
            if (!speech) return null;
            if (known) {
                this.met = true;
                this.memory = known;
                this.noteStamps(this.heard!.lines);
            } else this.meet(round, doc.id, speech);
        }
        const memory = this.memory!;
        if (decided) {
            const { style, worked, plain = {}, ...others } = structuredClone(decided);
            const { owed: _owed, tookOut = [], ...rest } = others;
            Object.assign(memory, rest);
            this.style = style;
            // It can stop before it has put one of them in again for a cell that is back.
            const inDoc = new Set(this.heard!.lines.map(({ id }) => id));
            const more = tookOut.filter((id) => !inDoc.has(id) && !memory.tookOut.includes(id));
            memory.tookOut.push(...more);
            // What its ebb reworded looks worked on from here.
            if (worked) memory.worked = worked;
            for (const { id, stamp } of this.heard!.lines) {
                if (stamp && plain[id] === stamp) memory.bare[id] = stamp;
            }
        }
        return memory;
    }

    /** Notes since when each line has been on one side and not on the other. */
    private noteAlone(
        flow: readonly SpeechLine[],
        doc: readonly DocLine[],
        { left }: DocMemory,
    ): void {
        const onFlow = new Set(flow.map(({ id }) => id));
        const inDoc = new Set(doc.map(({ id }) => id));
        const alone = [...onFlow, ...inDoc].filter(
            (id) => onFlow.has(id) !== inDoc.has(id) && !left.includes(id),
        );
        const since = new Map(this.alone);
        this.alone.clear();
        for (const id of alone) this.alone.set(id, since.get(id) ?? Date.now());
    }

    /**
     * What was on one side for as long as another computer was syncing was left so,
     * and what for is not known here. So it is no longer taken for something agreed on
     * and since deleted, which would delete it: one that is on the flow goes in the
     * doc again, and one that is in the doc is asked about.
     */
    private forgetAlone(memory: DocMemory): void {
        const old = new Set(
            [...this.alone].filter(([, at]) => Date.now() - at >= SETTLED_MS).map(([id]) => id),
        );
        this.alone.clear();
        if (old.size === 0) return;
        memory.lines = memory.lines.filter(({ id }) => !old.has(id));
        this.doubtful = old;
    }

    /** Lines to ask about before they go on the flow, though the two are already synced. */
    private doubtful = new Set<string>();

    /** The cells of the speech whose cards are in a file, on the pages that are in it. */
    private cellsFromFiles(round: FlowRound, memory: DocMemory): CellLine[] {
        const numbers = this.styleFor(round, memory).numbers;
        return pagesFor(round, memory.speech)
            .filter(({ id }) => memory.pages.includes(id))
            .flatMap((sheet) => cellsOn(round, sheet, memory.speech, numbers).cells)
            .filter(({ marks }) => marks.source?.ref && !marks.extended);
    }

    /** Whose files the card of a cell is in, or null when they are this computer's. */
    private ownerOf({ sheetId, row, col, marks }: CellLine): string | null {
        const known = marks.id && this.owners.get(marks.id);
        if (known) return known;
        const owner = sourceOwner(getReplica()?.sheets[sheetId], col, row);
        const me = replicaActor();
        // With no session this computer has no name to know its own cells by.
        const foreign = me
            ? isForeignSource(owner, me)
            : owner !== null && knownRoundPeers(this.roundId).includes(owner);
        return foreign ? owner : null;
    }

    /** Puts in the doc what this computer put on the flow from its own files. */
    private async putOwnBlocks(round: FlowRound, memory: DocMemory, heard: Heard): Promise<void> {
        // The one that syncs can have put them in as tags just before it heard of this one.
        this.besideSince ??= Date.now();
        const joined = Math.max(this.besideSince, sharing.metAt) + NOWHERE_MS - Date.now();
        if (joined > 0) return this.soon(joined);
        const inDoc = new Set(heard.lines.map(({ id }) => id));
        const known = new Set([
            ...inDoc,
            ...memory.lines.map(({ id }) => id),
            ...Object.keys(memory.retired),
            ...memory.left,
        ]);
        const isThere = (id: string) =>
            inDoc.has(id) || (!this.owed.has(id) && (known.has(id) || this.isComing(id)));
        const typing = cellsBeingTyped(round, memory.speech);
        const open = new Set(typing.map(placeOf));
        const own = this.cellsFromFiles(round, memory).filter(
            (cell) =>
                !this.ownerOf(cell) &&
                !open.has(placeOf(cell)) &&
                !(cell.marks.id && isThere(cell.marks.id)),
        );
        if (own.length === 0) return;
        const places = new Set(own.map(placeOf));
        writeFromDoc(
            nameCells({
                ...this.namingFor(round, memory, heard.lines),
                skip: (cell) => !places.has(placeOf(cell)),
            }),
        );
        const named = this.round();
        if (!named) return;
        const ids = new Set(
            this.cellsFromFiles(named, memory).flatMap((cell) =>
                places.has(placeOf(cell)) && cell.marks.id ? [cell.marks.id] : [],
            ),
        );
        for (const id of ids) this.ownNames.add(id);
        const settings = this.settingsFor(named, memory);
        const flow = speechLines(named, memory.speech, settings, memory.lines);
        const { lines, blank } = this.read(memory, heard.lines, memory.lines, flow);
        const merged = mergeSpeech(memory.lines, flow, lines);
        const noFile = new Set(memory.noFile);
        const changes = docChanges({
            doc: heard.lines,
            from: lines,
            to: onlyThese(lines, merged, ids, false),
            blank,
            runs: new Map(),
            canFetch: ({ id }) => !noFile.has(id),
            remade: new Map(),
        }).filter((change) => change.do === "insert");
        if (changes.length === 0) return;
        const { run } = this;
        const answer = await this.send(heard.doc.id, changes);
        if (this.stopped) return;
        if (this.run !== run) return this.reread();
        if (!answer.ok) this.refused(answer, changes, memory);
        else {
            this.noteMade(memory, flow, changes, answer.made);
            // So that they are not put in again before the doc is next heard from.
            const after = docAfter(heard.lines, changes, answer.made);
            this.heard = { ...heard, lines: after, listed: false };
            this.rev = null;
            this.changedAt = answer.rev;
        }
    }

    /**
     * Whether a card is on its way here as its tag. The computer that syncs names a cell
     * as it puts it in the doc, which it does itself once it has waited long enough for
     * the one that has the card.
     */
    private isComing(id: string): boolean {
        if (this.ownNames.has(id)) return false;
        const since = this.namedSince.get(id) ?? Date.now();
        this.namedSince.set(id, since);
        const left = since + NOWHERE_MS - Date.now();
        if (left > 0) this.soon(left);
        return left > 0;
    }

    /**
     * Sorts out the cells whose cards only a partner's computer has. That one puts
     * them in a doc they share, and until it has, or has had long enough, they are
     * left out of the speech here. Anywhere else they go in by their tags.
     */
    private leaveToPartners(round: FlowRound, memory: DocMemory, doc: readonly DocLine[]): Waiting {
        const ids = new Set<string>();
        const places = new Set<string>();
        const whose = new Map<string, string>();
        const here = new Map(doc.map((line) => [line.id, line]));
        const agreed = new Set(memory.lines.map(({ id }) => id));
        const awaited = new Map(this.awaited);
        this.awaited.clear();
        for (const cell of this.cellsFromFiles(round, memory)) {
            const owner = this.ownerOf(cell);
            if (!owner) continue;
            whose.set(placeOf(cell), owner);
            const { id } = cell.marks;
            const place = deriveName(cell, 0);
            if (id) {
                this.owners.set(id, owner);
                if (agreed.has(id)) continue;
                if (!memory.noFile.includes(id)) memory.noFile.push(id);
                if (here.has(id)) continue;
            } else if (oneLine(here.get(place)?.text ?? "") === sayingOf(cell)) {
                // The card is in the doc, and the name it was given there is on its way.
                continue;
            }
            if (!this.coEditing) continue;
            // Another card can come to be where one was cleared off the flow.
            const what = `${id ?? place} ${cell.marks.source?.ref}`;
            const since = awaited.get(what) ?? Date.now();
            this.awaited.set(what, since);
            // From when the one who has it could put it in, which has to come first.
            const left = Math.max(since, sharing.hereSince(owner)) + AWAIT_MS - Date.now();
            if (left <= 0) continue;
            if (id) ids.add(id);
            places.add(placeOf(cell));
            this.soon(left);
        }
        return { ids, places, whose };
    }

    /** Says whose computer has the cards of lines that went in as tags. */
    private sayWhose(changes: readonly DocChange[], lines: ReadonlyMap<string, SpeechLine>): void {
        const { contacts } = useFlowStore.getState();
        const { peers } = useCollabStore.getState();
        const tags = new Map<string, number>();
        for (const change of changes) {
            if (change.do !== "insert" || !("lines" in change)) continue;
            for (const { id } of change.lines) {
                const owner = this.owners.get(id);
                const line = lines.get(id);
                if (!owner || !line || !bringsCard(line)) continue;
                const name = peers.find(({ endpointId }) => endpointId === owner)?.name;
                const who = name ?? contactName(contacts, owner);
                tags.set(who, (tags.get(who) ?? 0) + 1);
            }
        }
        for (const [who, count] of tags) {
            toast(
                count === 1
                    ? `A card went in as its tag. Its text is on ${who}'s computer.`
                    : `${count} cards went in as tags. Their text is on ${who}'s computer.`,
            );
        }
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
        // What was taken for a copy of a heading can have been a line somebody had only
        // begun to write.
        const saysNow = new Map(heard.lines.map((line) => [line.id, rawText(line)]));
        for (const [id, text] of this.copies) {
            if (saysNow.get(id) === text) continue;
            this.copies.delete(id);
            if (here.has(id)) memory.left = memory.left.filter((one) => one !== id);
        }

        // What a partner's ebb put in is as much ebb's to take out as what this one did.
        for (const { id, stamp } of this.coEditing ? heard.lines : []) {
            if (id in memory.bare || !stamp || !sharing.isPlain(id, stamp)) continue;
            memory.bare[id] = stamp;
            if (memory.retired[id]?.role) memory.left = memory.left.filter((one) => one !== id);
        }
        this.forgetAlone(memory);
        // CardMirror gives some lines an id it would not take from anybody else.
        memory.names = Object.fromEntries(
            Object.entries(memory.names).filter(([, id]) => here.has(id) || isUuid(id)),
        );
        // One that is pasted or typed again with its page's name is that page's.
        const pageHats = new Set(pages.map((id) => this.hatOf(memory, id)));
        const isOther = ({ id, kind }: DocLine) =>
            (kind === "hat" || kind === "pocket") && !pageHats.has(id);
        if (first || heard.lines.some(isOther)) this.findHats(round, memory, heard.lines);
        // A page the doc has is in the speech, whoever put it there.
        for (const page of pages) {
            if (!here.has(this.hatOf(memory, page))) continue;
            if (memory.pages.includes(page) || memory.out.includes(page)) continue;
            memory.pages = [...memory.pages, page];
        }
        if (this.coEditing) {
            writeFromDoc(
                oneOfEach(
                    round,
                    speech,
                    this.settingsFor(round, memory),
                    heard.lines,
                    memory.lines,
                ),
            );
            round = this.round()!;
        }
        writeFromDoc(this.nameOutside(round, memory, heard.lines));
        round = this.round()!;
        const { ids: held, places, whose } = this.leaveToPartners(round, memory, heard.lines);
        this.owing = new Set(held);
        // One being typed in is named once the editor has closed on it, and has no
        // line until then.
        const typing = cellsBeingTyped(round, speech);
        let skipped = false;
        const names = nameCells({
            ...this.namingFor(round, memory, heard.lines),
            skip: (cell) => {
                if (!cell.marks.id && places.has(placeOf(cell))) return true;
                const open = typing.some(
                    ({ sheetId, row }) => cell.sheetId === sheetId && cell.row === row,
                );
                skipped ||= open;
                return open;
            },
        });
        for (const op of names) {
            if (op.kind !== "cellMeta" || !op.meta.id) continue;
            const { id } = op.meta;
            this.named.add(id);
            // To name a cell is to write on it, after which it looks like this computer's.
            const owner = whose.get(placeOf(op));
            if (!owner) continue;
            this.owners.set(id, owner);
            if (!memory.noFile.includes(id)) memory.noFile.push(id);
        }
        writeFromDoc(names);
        if (skipped) this.soon(TYPING_MS);
        round = this.round()!;
        // A cell that has just been found to be a line of the doc can say what is its own.
        if (names.length > 0) this.cut(round, memory, heard);
        if (first) this.findHeadings(round, memory, heard.lines, false);

        this.holdBack(this.notHere(round, memory, heard, true), held);
        const allLines = (agreed: readonly SpeechLine[]) =>
            speechLines(round, speech, this.settingsFor(round, memory), agreed);
        const linesNow = (agreed: readonly SpeechLine[]) =>
            withoutHeld(allLines(agreed), held, here);
        memory.gone = memory.gone.filter((id) => !this.isHatOfNothing(id, memory, heard.lines));
        const { unsettled, back, said } = this.compare(memory, allLines(memory.lines), heard);
        for (const id of unsettled) this.keepBoth(id);
        round = this.round()!;
        const all = allLines(memory.lines);
        const says = new Map(heard.lines.map(({ id, text }) => [id, oneLine(text)]));
        for (const { id, text } of cellsOf(all)) {
            // A name given here can be one a partner's computer comes to as well, for what
            // was typed there in the same place. Then what the doc has is not this line.
            const there = says.get(id);
            const isKnown = there === text || (there === undefined && !this.named.has(id));
            if (isKnown && !this.saidAs.has(id)) this.saidAs.set(id, text);
        }
        let flow = linesNow(memory.lines);
        let base = first ? trusted(memory.lines, flow, here) : memory.lines;
        this.knowHeadings(round, memory, flow, heard.lines);
        const agreedIds = new Set(memory.lines.map(({ id }) => id));
        // What is back can change which answer the rest is in, and so which headings of
        // that are back as well.
        for (let looked = 0; looked < MOST_LOOKS; looked++) {
            const now = new Set(flow.map(({ id }) => id));
            // Back on the flow, or over something that is, so it is nobody's to leave out.
            const more = memory.left.filter((id) => now.has(id));
            for (const id of more) back.add(id);
            memory.left = memory.left.filter((id) => !back.has(id));
            if (back.size === 0 || (looked > 0 && more.length === 0)) break;
            base = this.withPlaces(memory, base, flow, back, heard.lines);
            const known = base.filter(({ id }) => back.has(id) && !agreedIds.has(id));
            flow = linesNow(first ? [...memory.lines, ...known] : base);
        }
        // The ones over an answer that goes by another line now are ebb's all the same.
        this.knowHeadings(round, memory, flow, heard.lines);
        base = base.map((line) => ({ ...line, text: said.get(line.id) ?? line.text }));
        const wanted = new Set(flow.map(({ id }) => id));
        this.noteOut(round, all);
        const leaving = this.leaveOutside(round, memory, all, base, heard.lines);
        this.isUndone ||= leaving.size > 0;
        base = base.filter(({ id }) => !leaving.has(id));
        const reading = this.read(memory, heard.lines, base, flow);
        // Written under a page that is not in the speech, it is not either, for as long
        // as that is so. Nor is what is under a speech that was just changed for another.
        const isNew = ({ id, role }: SpeechLine) => !role && reading.fresh.includes(id);
        const off = reading.lines.filter(
            (line) => isNew(line) && (this.isSwitched || !memory.pages.includes(line.page)),
        );
        if (off.length > 0) {
            const ids = new Set(off.map(({ id }) => id));
            if (this.isSwitched) memory.left = [...memory.left, ...ids];
            reading.lines = reading.lines.filter(({ id }) => !ids.has(id));
            reading.fresh = reading.fresh.filter((id) => !ids.has(id));
        }
        if (!this.settleNew(round, memory, heard, reading)) return null;

        // Taken out by another computer's ebb while the two were apart, and its cell is on
        // the flow after all, so nobody deleted it.
        const tookOut = new Set(memory.tookOut);
        const isTaken = (id: string) =>
            !here.has(id) &&
            this.coEditing &&
            (tookOut.has(id) || sharing.wasTakenOut(id) || this.wasOut.has(id));
        base = base.filter(({ id }) => !(wanted.has(id) && isTaken(id)));
        // One who has only just come has yet to say what their ebb took out, and this
        // computer has yet to hear it when it has only just come itself.
        const isMet = heard.doc.shared && sharing.isFlowShared() && !sharing.isAlone();
        const since = Math.max(this.coEditing ? sharing.lastHere() : 0, isMet ? this.startedAt : 0);
        const heardIn = since + HEARD_MS - Date.now();
        if (heardIn > 0 && cellsOf(base).some(({ id }) => wanted.has(id) && !here.has(id))) {
            this.soon(heardIn);
            return null;
        }
        const missing = this.missing(base, flow, here, this.isUndone);
        if (missing === "ask") return null;
        const agreed = missing === "restore" ? base.filter(({ id }) => here.has(id)) : base;
        if (missing === "restore") {
            // Pasted as well, they are there twice, which is what the debater has done.
            for (const { id } of base) if (!here.has(id)) delete memory.vanished[id];
        }
        // A heading of ebb's that has gone from the doc was deleted there. A hat that
        // went with all of its page is not missed until something is under it again.
        const left = new Set(reading.lines.map(({ page }) => page));
        const gone = agreed
            // One that ebb took out itself was not deleted there.
            .filter(({ id, role }) => role && !here.has(id) && !memory.tookOut.includes(id))
            .filter(({ role, page }) => role !== "hat" || left.has(page))
            .map(({ id }) => id);
        if (gone.length > 0) {
            memory.gone = [...new Set([...memory.gone, ...gone])];
            flow = linesNow(agreed);
        }

        const kept = this.keepWorked(memory, agreed, flow, reading, off);
        const lines = reading.lines.filter(({ id }) => !kept.has(id));
        const trustedBase = agreed.filter(({ id }) => !kept.has(id));
        const merged = mergeSpeech(trustedBase, flow, lines);
        return { memory, heard, base: trustedBase, flow, lines, merged, blank: reading.blank };
    }

    /**
     * The names of cells that are out of the speech and lost theirs on the way, as when a
     * partner crossed one out before they heard its name. The line the doc has for one of
     * those would otherwise come on the flow as another.
     */
    private nameOutside(round: FlowRound, memory: DocMemory, doc: readonly DocLine[]): CollabOp[] {
        const onFlow = new Set(namesOn(round));
        const lines = new Map(
            doc.flatMap(({ id, text }) =>
                madeFor(id) === "cell" && !onFlow.has(id) ? [[id, oneLine(text)] as const] : [],
            ),
        );
        if (lines.size === 0) return [];
        return pagesFor(round, memory.speech).flatMap((sheet): CollabOp[] => {
            const col = columnOf(round, sheet, memory.speech)!;
            const isOut = !memory.pages.includes(sheet.id);
            return sheet.data.flatMap((cells, row): CollabOp[] => {
                const meta = sheet.meta[`${row},${col}`] ?? {};
                if (!cells[col] || meta.id || !(isOut || meta.kicked)) return [];
                const at = { sheetId: sheet.id, col, row };
                const id = deriveName(at, 0);
                const said = lines.get(id);
                // It can have a number in front that was typed.
                const isIt = said && oneLine(cells[col].split("\n")[0]).endsWith(said);
                return isIt ? [{ kind: "cellMeta", ...at, meta: { ...meta, id } }] : [];
            });
        });
    }

    /**
     * Goes through the lines that the two sides have in other words. `said` is what one
     * said when the two last had it alike, where that is not what was written down of it
     * last. Of the lines nothing was agreed on about, `back` are those for which that is
     * known after all, and for the ones that are `unsettled` nothing says which side has
     * the newer words. What the two do have alike is agreed on, even where a question
     * holds up the rest.
     */
    private compare(
        memory: DocMemory,
        flow: readonly SpeechLine[],
        { lines }: Heard,
    ): { unsettled: string[]; back: Set<string>; said: Map<string, string> } {
        const inDoc = new Map(lines.map(({ id, text }) => [id, oneLine(text)]));
        const stamps = new Map(lines.map(({ id, stamp }) => [id, stamp]));
        const unsettled: string[] = [];
        const back = new Set<string>();
        const said = new Map<string, string>();
        // CardMirror can have opened the doc as it was saved some time before.
        const isReopened = this.first && memory.run !== undefined && memory.run !== this.run;
        // ebb was there until it closed, so what was cut short in it is from before that,
        // from the middle of typing it. Someone else's doc can have been worked on since.
        const isSaved = isReopened && this.settledWith === memory && !this.coEditing;
        const alike = new Map(
            cellsOf(flow).flatMap(({ id, text }) =>
                inDoc.get(id) === text ? [[id, text] as const] : [],
            ),
        );
        agreeOn(
            memory,
            memory.lines.map((line) => ({ ...line, text: alike.get(line.id) ?? line.text })),
        );
        const agreed = new Map(memory.lines.map(({ id, text }) => [id, text]));
        const reader = this.reader(memory);
        for (const { id, role, text, made } of flow) {
            const there = inDoc.get(id);
            if (!there || there === text) continue;
            const was = agreed.get(id);
            // Only a partner's ebb gives a heading another number and nothing else.
            const isRenumbered =
                role && made && reader.unnumbered(there) === reader.unnumbered(made);
            if (this.coEditing && was !== undefined && isRenumbered) {
                said.set(id, there);
                continue;
            }
            const all = memory.said[id] ?? [];
            const from = was ?? memory.retired[id]?.text ?? this.saidAs.get(id);
            const at = from === undefined ? 0 : all.lastIndexOf(from);
            const since = isReopened ? all : at === -1 ? [from!] : all.slice(at);
            // What ebb sent can be in the doc though it never heard so, and then the doc
            // says what the flow did. The flow has been changed since, unless it is as it
            // was saved some time before.
            const isSent = memory.sent[id]?.includes(there);
            const isOld = this.first && since.includes(text);
            // Nobody has touched one that is just as ebb put it in, so the flow has been
            // changed since, whoever's ebb that was.
            const isPlain = was === undefined && !this.first && memory.bare[id] === stamps.get(id);
            const isCutShort = isSaved && !role && was === text && text.startsWith(there);
            const isTheirs = isCutShort || ((isSent || isPlain) && !isOld);
            const last = isTheirs ? there : lastAlike(text, there, since);
            if (last !== null && (!role || was !== undefined)) said.set(id, last);
            if (role || was !== undefined) continue;
            if (said.has(id) || id in memory.retired || this.saidAs.has(id)) back.add(id);
            else unsettled.push(id);
        }
        return { unsettled, back, said };
    }

    /**
     * Has a cell be another line than the one in the doc that goes by its name and says
     * something else. Which was changed last cannot be told, so both stay to be seen.
     */
    private keepBoth(id: string): void {
        const round = this.round()!;
        const onFlow = new Set(namesOn(round));
        const names = Array.from({ length: onFlow.size + 1 }, (_, n) => cellId(`${n}:${id}`));
        const to = names.find((name) => !onFlow.has(name))!;
        const owner = this.owners.get(id);
        if (owner) this.owners.set(to, owner);
        this.named.add(to);
        writeFromDoc(renameCell(round, id, to));
    }

    /**
     * Leaves in the doc what is there of cells that are on the flow and not in the
     * speech: kicked, on a page that was taken out, or in another speech. An undo in the
     * doc brings such a line back, and one can be reworded there just as its cell goes.
     * One that ebb has yet to take out, as it was agreed on, is not among them.
     */
    private leaveOutside(
        round: FlowRound,
        memory: DocMemory,
        flow: readonly SpeechLine[],
        base: readonly SpeechLine[],
        doc: readonly DocLine[],
    ): Set<string> {
        const outside = new Set(namesOn(round));
        for (const { id } of flow) outside.delete(id);
        const was = new Map(base.map((line) => [line.id, line]));
        const left = new Set(memory.left);
        const leaving = doc
            .filter(({ id, text }) => outside.has(id) && was.get(id)?.text !== oneLine(text))
            .map(({ id }) => id)
            .filter((id) => !left.has(id));
        for (const id of leaving) {
            const line = was.get(id);
            if (line) memory.retired[id] = line;
        }
        memory.left = [...memory.left, ...leaving];
        return new Set(leaving);
    }

    /**
     * What was agreed on, with lines that were left in the doc and are the flow's
     * again. They are taken to have been where the doc has them, so that where the
     * flow has them now is where they were moved to, and to have said what they did
     * when the two last had them alike, so that new words on either side are kept.
     */
    private withPlaces(
        memory: DocMemory,
        base: readonly SpeechLine[],
        flow: readonly SpeechLine[],
        back: ReadonlySet<string>,
        doc: readonly DocLine[],
    ): SpeechLine[] {
        const others = flow.filter(({ id, role }) => role || !back.has(id));
        const { lines } = this.read(memory, doc, base, others);
        const next = base.filter(({ id }) => !back.has(id));
        const now = new Map(flow.map((line) => [line.id, line]));
        const asWas = (line: SpeechLine): SpeechLine => {
            const was = memory.retired[line.id];
            if (!line.role) {
                return { ...line, text: was?.text ?? this.saidAs.get(line.id) ?? line.text };
            }
            const made = was?.made ?? now.get(line.id)?.made ?? line.text;
            return { ...line, text: made, made };
        };
        lines.forEach((read, i) => {
            if (!back.has(read.id)) return;
            const line = asWas(read);
            const above = lines.slice(0, i).findLast(({ id }) => next.some((l) => l.id === id));
            const at = above ? next.findIndex(({ id }) => id === above.id) + 1 : 0;
            next.splice(at, 0, line);
        });
        return next;
    }

    /** Whether an id is a deleted hat's whose page has nothing left in the doc. */
    private isHatOfNothing(id: string, memory: DocMemory, doc: readonly DocLine[]): boolean {
        const hat = Object.entries(memory.names).find(([, name]) => name === id)?.[0];
        const page = pagesFor(this.round()!, memory.speech).find(({ id: sheet }) => {
            const key = headingKey("hat", sheet);
            return key === hat || uuidFrom(key) === id;
        });
        if (!page) return false;
        const under = new Set(
            memory.lines.filter((line) => line.page === page.id).map((line) => line.id),
        );
        return !doc.some((line) => under.has(line.id));
    }

    /** What naming the cells of the speech goes by. */
    private namingFor(round: FlowRound, memory: DocMemory, doc: readonly DocLine[]) {
        return {
            reader: this.reader(memory),
            round,
            speechId: memory.speech,
            settings: this.settingsFor(round, memory),
            agreed: memory.lines,
            doc,
            first: this.first,
            met: this.met,
            apart: this.coEditing,
            derive: deriveName,
            past: new Set([
                ...Object.keys(memory.retired),
                ...Object.keys(memory.taken),
                ...memory.left,
            ]),
            kept: memory.left.flatMap((id) => memory.retired[id] ?? []),
            vanished: memory.vanished,
        };
    }

    /** The doc's lines in their answers. */
    private read(
        memory: DocMemory,
        doc: readonly DocLine[],
        agreed: readonly SpeechLine[],
        flow: readonly SpeechLine[],
    ): DocReading {
        return readDoc(doc, agreed, flow, new Set(memory.left), [
            ...Object.values(memory.retired),
            ...memory.lines,
        ]);
    }

    /** The id of a page's hat, or the one it would have. */
    private hatOf(memory: DocMemory, page: string): string {
        const key = headingKey("hat", page);
        return memory.names[key] ?? uuidFrom(key);
    }

    private findHats(round: FlowRound, memory: DocMemory, doc: readonly DocLine[]): void {
        const known = [
            ...memory.lines,
            ...speechLines(round, memory.speech, this.settingsFor(round, memory), []),
        ];
        const hats = hatsFor(round, memory.speech, doc, known, memory.names);
        Object.assign(memory.names, hats);
    }

    /** Finds which lines a doc already has say what ebb's own headings would. */
    private findHeadings(
        round: FlowRound,
        memory: DocMemory,
        doc: readonly DocLine[],
        hats = true,
    ): void {
        if (hats) this.findHats(round, memory, doc);
        const { speech } = memory;
        const lines = speechLines(round, speech, this.settingsFor(round, memory), memory.lines);
        const places = pagesIn(round, speech, new Map(Object.entries(memory.names)), doc);
        Object.assign(memory.names, headingsFor(lines, doc, places));
    }

    /** Number lines that are ebb's by their ids, and that this computer knows nothing of. */
    private readonly unsure = new Set<string>();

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
            this.reader(memory),
        );
        for (const line of strays) {
            memory.retired[line.id] = line;
            // Whether anybody has worked on it cannot be told, so it stays as it is.
            if (line.role === "num") this.unsure.add(line.id);
        }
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
        // Above every hat, in a doc with nothing of the flow's, there is nothing to say
        // which page a line is on, so it is the one the debater is on.
        const hat = lines.findIndex(({ kind }) => kind === "hat" || kind === "pocket");
        const top = new Set(lines.slice(0, hat === -1 ? undefined : hat).map(({ id }) => id));
        const above = reading.stray.filter((id) => top.has(id));
        const page = above.length > 0 ? this.pageInView(round, memory) : null;
        const fresh = [...reading.fresh, ...(page ? above : [])];
        const elsewhere = reading.stray.filter((id) => !page || !top.has(id));
        // A doc full of somewhere else's lines can be another round's, so nothing is
        // put in it either before that is answered.
        const unmet = this.first && memory.lines.length === 0;
        const news = this.first
            ? [...fresh, ...(unmet ? elsewhere : [])]
            : fresh.filter((id) => this.doubtful.has(id));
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
        if (elsewhere.length > 0 && unmet) {
            const what = `${some(elsewhere.length, "line")} in "${docName(doc.title)}"`;
            toast(
                elsewhere.length === 1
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
     * is more likely a slip than a decision, so it is asked about. So is any that goes
     * just as others come `back` that ebb had taken out, which is an undo there of the
     * speech or a page being changed for another.
     */
    private missing(
        base: readonly SpeechLine[],
        flow: readonly SpeechLine[],
        here: ReadonlySet<string>,
        back: boolean,
    ): "remove" | "restore" | "ask" {
        const onFlow = new Set(flow.map(({ id }) => id));
        const gone = base.filter(({ id, role }) => !here.has(id) && (role ? true : onFlow.has(id)));
        const cells = cellsOf(gone);
        const many = gone.length >= MANY_GONE && gone.length * 2 >= base.length;
        const all = gone.length === base.length && base.length > 1;
        if (cells.length === 0 || !(many || all || back)) return "remove";
        if (this.allowed.has("remove")) return "remove";
        if (this.allowed.has("restore")) return "restore";
        this.ask({ ask: "gone", title: docName(this.title), count: cells.length });
        return "ask";
    }

    /**
     * Lines that are off the flow and that somebody wrote in the doc or has worked on
     * there. ebb takes out only what it put in, as it put it in, since what is written
     * in the doc is nowhere else. The rest stay and are no longer ebb's, with the
     * headings over them, and it says so.
     */
    private keepWorked(
        memory: DocMemory,
        base: readonly SpeechLine[],
        flow: readonly SpeechLine[],
        reading: DocReading,
        off: readonly SpeechLine[],
    ): Set<string> {
        const onFlow = new Set(flow.map(({ id }) => id));
        const worked = new Set(memory.worked);
        const was = new Map(base.map((line) => [line.id, line]));
        const stamps = new Map(this.heard!.lines.map(({ id, stamp }) => [id, stamp]));
        const isEbbs = ({ id }: SpeechLine) => {
            if (worked.has(id)) return false;
            const { [id]: plain } = memory.bare;
            // One that ebb has just reworded has no stamp until it is listed again.
            const isPlain = plain !== undefined && (!stamps.get(id) || stamps.get(id) === plain);
            return isPlain || was.get(id)?.ref !== undefined;
        };
        const cells = cellsOf(reading.lines).filter(
            (line) => !isEbbs(line) && !onFlow.has(line.id) && was.get(line.id)?.text === line.text,
        );
        const headings = reading.lines.filter(
            (line) =>
                line.role && !onFlow.has(line.id) && (!isEbbs(line) || line.text !== line.made),
        );
        const left = memory.left.flatMap((id) => memory.retired[id] ?? []);
        const staying = [...cells, ...off, ...left.filter(({ role }) => !role)];
        const answers = new Set(flow.map(({ parent }) => parent));
        const pages = new Set(flow.map(({ page }) => page));
        const over = reading.lines.filter(
            ({ id, role, parent, page }) =>
                role &&
                !onFlow.has(id) &&
                (role === "hat"
                    ? !pages.has(page) && staying.some((cell) => cell.page === page)
                    : !answers.has(parent) && staying.some((cell) => cell.parent === parent)),
        );
        const lines = [...headings, ...over, ...cells];
        const ids = lines.map(({ id }) => id);
        if (ids.length === 0) return new Set();
        // The answer goes on without it, and has its number on another line then.
        for (const { id, parent, label } of cells) {
            if (label !== undefined && answers.has(parent)) this.stillNumbered.add(id);
        }
        // What it said when the two last had it alike is wanted once it is back, and that
        // can be before this pass is through.
        for (const line of lines) memory.retired[line.id] = was.get(line.id) ?? line;
        memory.left = [...new Set([...memory.left, ...ids])];
        const said = [...cells, ...headings.filter(({ role }) => role !== "hat")];
        if (said.length > 0) {
            const what = said.length === 1 ? `"${said[0].text}" is` : `${said.length} lines are`;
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
        const noFile = new Set(memory.noFile);
        for (const { id, kind } of lines) {
            const now = onFlow.get(id);
            const raw = heard.lines.find((line) => line.id === id)!;
            // Marked as a card since, or no longer one, or a card that can be got from its
            // file after all, with nothing under it to lose.
            if (!now || now.role || !raw.stamp || memory.bare[id] !== raw.stamp) continue;
            if (now.kind !== kind || (bringsCard(now) && !noFile.has(id))) {
                remade.set(id, now.kind);
            }
        }
        this.fetched = new Set(remade.keys());
        const edit = {
            blank,
            runs: new Map(plan.base.map(({ id, runs }) => [id, runs])),
            canFetch: ({ id }: SpeechLine) => !noFile.has(id),
        };
        const inDocNow = new Set(heard.lines.map(({ id }) => id));
        const fresh = new Set(merged.flatMap(({ id }) => (inDocNow.has(id) ? [] : [id])));
        for (const id of writtenElsewhere(this.round()!)) if (fresh.has(id)) this.theirs.add(id);
        const { theirs } = this;
        this.theirs = new Set();
        const said = new Map(merged.map((line) => [line.id, line]));
        let doc = heard.lines;
        let from = lines;
        // Known for ebb's own from here on, whether or not it hears that they went in.
        const claimed = () => {
            for (const line of merged) if (line.role) memory.retired[line.id] ??= line;
        };
        /** Sends one list of changes, and has the doc be what it is then. */
        const make = async (changes: DocChange[], undo: boolean): Promise<boolean> => {
            // What ebb has just reworded has a stamp only CardMirror can say, and without
            // it a line would go whatever was done to it there since.
            if (!this.heard?.listed && changes.some((c) => c.do === "remove" && !c.stamp)) {
                for (const id of theirs) this.theirs.add(id);
                this.reread();
                return false;
            }
            claimed();
            const again = changes.flatMap(idsIn).flatMap((id) => memory.vanished[id] ?? []);
            for (const was of again) if (!was.unsure) was.back ??= "";
            // Should ebb be cut off before it hears what came of it, that the doc says
            // this is still no reason to take it for something written there.
            const words = changes.flatMap((change): { id: string; text: string }[] =>
                change.do === "text" ? [change] : "lines" in change ? change.lines : [],
            );
            for (const { id, text } of words) {
                const line = said.get(id);
                // Words that are only sent back as they are were not said by ebb.
                const there = heard.lines.find((l) => l.id === id);
                if (!line || !there || line.text !== oneLine(there.text)) {
                    noteSent(memory, id, line?.text ?? text);
                }
                if (line?.label === undefined || line.made === undefined) continue;
                noteLabel(memory, id, { label: line.label, made: line.made });
            }
            if (again.length > 0 || words.length > 0) rememberVanished(this.roundId, memory);
            this.met = true;
            const { run } = this;
            const answer = await this.send(heard.doc.id, changes, undo);
            if (this.stopped) return false;
            if (this.run !== run) {
                // Made in the doc as another run of CardMirror opened it, which need not
                // have what this was worked out from.
                for (const id of theirs) this.theirs.add(id);
                this.reread();
                return false;
            }
            if (!answer.ok) {
                for (const id of theirs) this.theirs.add(id);
                this.refused(answer, changes, memory);
                return false;
            }
            this.refusals = 0;
            doc = this.cutBeside(memory, docAfter(doc, changes, answer.made), merged);
            this.noteMade(memory, plan.flow, changes, answer.made);
            this.sayWhose(changes, said);
            this.heard = { ...heard, lines: doc, listed: false };
            // Only CardMirror can say what the stamps are now.
            this.rev = null;
            this.changedAt = answer.rev;
            return true;
        };
        if (theirs.size > 0) {
            const to = onlyThese(lines, merged, theirs);
            const changes = docChanges({ ...edit, doc, from, to, remade: new Map() });
            if (changes.length > 0) {
                if (!(await make(changes, false))) return null;
                if (this.turnNow().is !== "mine") return null;
                from = to;
            }
        }
        const changes = docChanges({ ...edit, doc, from, to: merged, remade });
        const inDoc = new Map(doc.map((line) => [line.id, line]));
        for (const id of this.doomed) {
            const line = inDoc.get(id);
            if (line && memory.left.includes(id)) {
                changes.push({ do: "remove", id, ...(line.stamp && { stamp: line.stamp }) });
            }
        }
        for (const id of this.stillNumbered) {
            const line = inDoc.get(id);
            if (!line?.label) this.stillNumbered.delete(id);
            else {
                const text = [line.added, line.text].filter(Boolean).join(" ");
                changes.push({ do: "text", id, was: rawText(line), text });
            }
        }
        for (const line of merged) if (remade.has(line.id)) line.kind = remade.get(line.id)!;
        // Undo there is for what somebody wrote. A number that only follows would come back
        // wrong with it, and be put right again, so that no undo ever got past that.
        const was = new Map(doc.map((line) => [line.id, line.text]));
        const isNumbering = (change: DocChange): boolean => {
            if (change.do !== "text" || "runs" in change) return false;
            if (this.stillNumbered.has(change.id)) return true;
            const line = said.get(change.id);
            return line?.role !== undefined || line?.text === oneLine(was.get(change.id) ?? "");
        };
        const [follows, written] = [
            changes.filter(isNumbering),
            changes.filter((change) => !isNumbering(change)),
        ];
        if (written.length > 0 && !(await make(written, true))) return null;
        if (follows.length > 0) {
            if (written.length > 0 && this.turnNow().is !== "mine") return null;
            if (!(await make(follows, false))) return null;
        }
        this.doomed.clear();
        return doc;
    }

    /** Notes what ebb's own changes did to the lines they were made to. */
    private noteMade(
        memory: DocMemory,
        flow: readonly SpeechLine[],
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
                const line =
                    memory.lines.find(({ id }) => id === change.id) ?? memory.retired[change.id];
                if (line?.kind === "tag" && !line.ref && !(change.id in memory.bare)) {
                    lost.add(change.id);
                }
                memory.tookOut.push(change.id);
                delete memory.stamps[change.id];
                delete memory.bare[change.id];
                return;
            }
            if (change.do !== "insert") return;
            for (const { id, stamp } of made[i] ?? []) {
                memory.stamps[id] = stamp;
                memory.worked = memory.worked.filter((one) => one !== id);
                // It has what cite it went in with, so the cell's is not taken for deleted.
                delete memory.cites[id];
                this.named.add(id);
                this.putAt.set(id, Date.now());
                // In again, so from now on it only goes when somebody deletes it.
                this.wasOut.delete(id);
                if (this.coEditing && (this.isGoingOn || sharing.isAlone())) this.putAlone.add(id);
                const gone = memory.vanished[id];
                if (gone?.unsure) delete memory.vanished[id];
                else if (gone) gone.back = stamp;
                if (!("lines" in change)) continue;
                memory.bare[id] = stamp;
                if (lost.delete(id) && mine.get(id)?.kind === "tag") bareCards++;
            }
        });
        memory.lost = [...lost];
        if (Object.keys(memory.vanished).length > 0) rememberVanished(this.roundId, memory);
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
        this.underWay = new Set(changes.flatMap(idsIn));
        try {
            return await this.sendAgain(doc, changes, undo);
        } finally {
            this.underWay = new Set();
        }
    }

    private async sendAgain(
        doc: string,
        changes: readonly DocChange[],
        undo: boolean,
    ): Promise<Applied> {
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
            // Cut off from the partners it is shared with, this computer writes nothing.
            if (this.stopped || this.turnNow().is === "lost") return answer;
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
            return this.giveUp(
                `CardMirror would not take a change from ${APP_NAME}. Sync is off.`,
                true,
            );
        }
        // The doc is not what it was taken for, so it is read again before anything else.
        this.heard = null;
        this.rev = null;
        if (refused === "locked") {
            // CardMirror itself is changing those words, and will be done with them.
            this.pause("locked");
            this.after(RETRY_MS, () => this.nudge?.());
            return;
        }
        this.refusals++;
        if (this.refusals >= MOST_REFUSALS && refused) {
            return this.giveUp(
                `CardMirror keeps refusing changes from ${APP_NAME}. Sync is off.`,
                true,
            );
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
        // One whose cell went out of the speech in the meantime is on the flow as it is,
        // and what the doc says for it waits there.
        const outside = new Set(namesOn(round));
        for (const { id } of now) outside.delete(id);
        const target = (sameLines(now, flow) ? merged : mergeSpeech(flow, now, merged)).filter(
            ({ id, role }) => role || !outside.has(id),
        );
        const isOut = merged.some(({ id, role }) => !role && outside.has(id));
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
            shared: sharing.isFlowShared(),
        });
        // A card from a file comes with the words its file has, whatever the flow says.
        // It comes with the formatting it has there too, so the flow's is still to go.
        const settled = merged.map((line) => {
            const raw = inDoc.get(line.id);
            const said = raw && !plan.blank.has(line.id) ? oneLine(raw.text) : "";
            const isNew = this.fetched.has(line.id) || !plan.lines.some(({ id }) => id === line.id);
            if (!said || !line.ref || !isNew) return line;
            const { runs, ...rest } = line;
            if (runs) this.soon();
            return { ...rest, text: said };
        });
        // What does not get agreed on after all was still ebb's, and is known for it.
        for (const line of [...memory.lines, ...flow, ...settled]) memory.retired[line.id] = line;
        // What the flow said when this was worked out is in the doc now, whatever it says
        // since. One that was deleted meanwhile would otherwise look new in the doc.
        const were = agreedOn(plan.base, flow, settled);
        if (edit.blocked || !writeFromDoc(edit.ops, openCells())) {
            agreeOn(memory, agreedOn(were, now, settled));
            this.soon(TYPING_MS);
        } else {
            memory.taken = { ...memory.taken, ...edit.taken };
            const next = this.round() ?? round;
            const after = speechLines(next, memory.speech, settings, settled);
            const missed = changesTo(cellsOf(after), cellsOf(target)).length > 0;
            // Agreeing to what the flow does not say would have the next pass undo it
            // in the doc, so only what did come out alike is agreed on.
            const isWhole = !missed && !isOut;
            const lately = memory.lately.length;
            agreeOn(memory, isWhole ? settled : agreedOn(were, after, settled));
            if (memory.lately.length > lately) rememberVanished(this.roundId, memory);
            if (isOut) this.soon();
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
        this.settledWith = memory;
        if (this.run !== null) memory.run = this.run;
        this.isSwitched = false;
        this.isUndone = false;
        this.doubtful.clear();
        this.allowed.clear();
        if (this.isGoingOn && this.heard) {
            this.isGoingOn = false;
            this.isGoingOn = this.notHere(this.round() ?? round, memory, this.heard).length > 0;
        }
        this.writeDown();
        if (this.misses >= MOST_MISSES) {
            return this.giveUp(
                `${APP_NAME} could not match your flow to the speech doc. Sync is off.`,
                true,
            );
        }
        this.show();
        // Something can still differ: a card whose tag was reworded before it went
        // in from its file, or what came out other than it should. A pass that did
        // nothing about it would only do nothing again.
        if (!edit.blocked && (edit.ops.length > 0 || doc !== plan.heard.lines)) {
            const left = speechLines(this.round() ?? round, memory.speech, settings, memory.lines);
            if (changedBetween(memory.lines, left).length > 0) this.soon();
        }
    }

    private saving: ReturnType<typeof setTimeout> | null = null;
    private isStale = false;

    /**
     * Writes down what is known now, once the flow it goes with has been saved. What has
     * changed by then waits for its own turn, since the flow may not have it saved yet.
     */
    private writeDown(): void {
        if (!this.memory) return;
        if (this.saving !== null) {
            this.isStale = true;
            return;
        }
        this.isStale = false;
        const now = structuredClone(this.memory);
        this.saving = this.after(REMEMBER_MS, () => {
            this.saving = null;
            const { memory } = this;
            if (memory?.doc !== now.doc) return;
            memory.lately = memory.lately.slice(now.lately.length);
            remember(this.roundId, now);
            // These are written down as soon as they are known.
            rememberVanished(this.roundId, memory);
            if (this.isStale) this.writeDown();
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
        this.isSwitched = true;
        memory.pages = writtenOn(round, speech, this.coEditing);
        memory.out = [];
        this.reread();
    }

    /** Puts a page in the speech, or takes it and its lines out. */
    setPage(sheetId: string, on: boolean): void {
        const { memory } = this;
        if (!memory) return;
        memory.pages = memory.pages.filter((id) => id !== sheetId);
        memory.out = memory.out.filter((id) => id !== sheetId);
        (on ? memory.pages : memory.out).push(sheetId);
        useSpeechSync.setState({ pages: [...memory.pages] });
        // Once its hat is out of the doc, nothing says that a line was under it.
        this.reread();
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
        this.deaf();
        sharing.ask(null);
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

/**
 * What a line said when both sides last had it alike, from all that it is known to have
 * said, oldest first. The side that says something from among those has not changed it
 * since, or where both do, the one that says the older. Null where neither does.
 */
function lastAlike(flow: string, doc: string, said: readonly string[]): string | null {
    const [mine, theirs] = [said.lastIndexOf(flow), said.lastIndexOf(doc)];
    if (mine === -1 && theirs === -1) return null;
    if (mine === -1) return doc;
    return theirs === -1 || mine < theirs ? flow : doc;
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
 * put there on a flow the two are sharing, unless they share the doc as well.
 */
function writtenOn(round: FlowRound, speech: string, everyone: boolean): string[] {
    const replica = getReplica();
    const me = replicaActor();
    return pagesFor(round, speech)
        .filter((sheet) => {
            const col = columnOf(round, sheet, speech)!;
            const held = replica?.sheets[sheet.id];
            if (!held || everyone) {
                return columnText(sheet, col).some((text) => text.trim() !== "");
            }
            return liveCells(held, col).some(
                ({ text, textStamp }) =>
                    text?.trim() && (textStamp.actor === "" || textStamp.actor === me),
            );
        })
        .map(({ id }) => id);
}

/** Where a cell is on its sheet, for a speech has one column there. */
const placeOf = ({ sheetId, row }: { sheetId: string; row: number }) => `${sheetId}:${row}`;

/** A cell's name from what the replica calls it, which every computer sharing the flow agrees on. */
function deriveName(
    { sheetId, row, col }: { sheetId: string; row: number; col: number },
    again: number,
): string {
    const sheet = getReplica()?.sheets[sheetId];
    const cell = sheet && liveCells(sheet, col)[row];
    if (!cell) return newCellId();
    return cellId(
        `cell:${sheetId}:${col}|${cell.rank}|${cell.actor}${again > 0 ? `|${again}` : ""}`,
    );
}

/** The names of the cells whose words a partner wrote. */
function writtenElsewhere(round: FlowRound): string[] {
    const me = replicaActor();
    return round.sheets.flatMap(({ id: sheetId, meta }) => {
        const sheet = getReplica()?.sheets[sheetId];
        const columns = new Map<number, ReturnType<typeof liveCells>>();
        return Object.entries(meta).flatMap(([at, { id }]) => {
            if (!id || !sheet) return [];
            const [row, col] = at.split(",").map(Number);
            if (!columns.has(col)) columns.set(col, liveCells(sheet, col));
            const by = columns.get(col)![row]?.textStamp.actor;
            return by && by !== me ? [id] : [];
        });
    });
}

/** Every name that something on the flow has. A cell can keep one after it was emptied. */
const namesOn = (round: FlowRound): string[] =>
    round.sheets.flatMap(({ data, meta }) =>
        Object.entries(meta).flatMap(([at, { id }]) => {
            const [row, col] = at.split(",").map(Number);
            return id && data[row]?.[col]?.trim() ? [id] : [];
        }),
    );

/**
 * The lines of the speech without the ones that are to wait, and without a heading that
 * would be over nothing else, unless the doc has it.
 */
function withoutHeld(
    lines: SpeechLine[],
    held: ReadonlySet<string>,
    here: ReadonlySet<string>,
): SpeechLine[] {
    if (held.size === 0) return lines;
    const cells = cellsOf(lines);
    const waiting = cells.filter(({ id }) => held.has(id));
    const rest = cells.filter(({ id }) => !held.has(id));
    const isOver = ({ role, page, parent }: SpeechLine, cell: SpeechLine) =>
        role === "hat" ? cell.page === page : cell.parent === parent;
    return lines.filter((line) => {
        if (!line.role) return !held.has(line.id);
        const isForThem = waiting.some((cell) => isOver(line, cell));
        return !isForThem || here.has(line.id) || rest.some((cell) => isOver(line, cell));
    });
}

/** Every cell somebody has open to type in, here or on a partner's computer. */
function openCells(): OpenCell[] {
    const cells: OpenCell[] = [];
    const editor = getActiveHot()?.getActiveEditor?.();
    const shown = getActiveSheetId();
    if (editor?.isOpened() && shown && editor.row !== null && editor.col !== null) {
        cells.push({ sheetId: shown, row: editor.row, col: editor.col - getActiveSpacers() });
    }
    for (const { sheetId, row, col, editing } of expire(getPresences(), Date.now())) {
        if (editing) cells.push({ sheetId, row, col });
    }
    return cells;
}

/** The ones of those that are in the speech. */
function cellsBeingTyped(round: FlowRound, speech: string): Cell[] {
    return openCells().filter(({ sheetId, col }) => {
        const sheet = round.sheets.find(({ id }) => id === sheetId);
        return sheet !== undefined && columnOf(round, sheet, speech) === col;
    });
}
