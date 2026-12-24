/**
 * A debater working on the flow and in the doc at once, at random, and what has
 * to be true of both once everything has arrived.
 *
 * Every line has a word of its own that no edit touches, so a line that is lost,
 * or is there twice, is known by its word whatever else has been done to it.
 */

import { expect } from "vitest";

import type { CollabOp } from "@/lib/collab/ops";
import { numberSettingsOf, type NumberSettings } from "@/lib/grid/numberRules";
import type { CellMeta, FlowRound } from "@/lib/model/flow";
import { kindOf, oneLine } from "@/lib/speech/cellLine";
import { cellsOn, type NumberLineStyle } from "@/lib/speech/speechLines";
import type { SpeechSync } from "@/lib/speech/syncSpeech";
import { useFlowStore } from "@/lib/store/useFlowStore";
import { useSpeechSync, type SyncQuestion } from "@/lib/store/useSpeechSync";

import { FakeCardMirror, type FakeLine } from "./fakeCardMirror";
import type { Dice } from "./speechFlow";
import type { PageSource } from "./speechRound";
import { doOps, round } from "./syncing";

const TOKEN = /#[A-Za-z]\w*/g;
/** What debaters write again and again, under one argument after another. */
const SAME = "Conceded";
/** The formats a number is drawn in, by seed. */
const FORMATS = ["", "%Speech% #%Number%:", "%Number%.", "(%Number%)"];
/**
 * An answer's number at the start of a line, as it is typed in a cell or put in front of
 * one in the doc. What goes after it is there once at most.
 */
const NUMBER = /^(?:2AC #\d+(?:-\d+)?[:.]?|\(\d+(?:-\d+)?\)|\d+(?:-\d+)?\.)(?: \[[a-z]+\])? /;
/** A cell's own words, on the flow or in the doc. */
const lineOf = (text: string) => oneLine(text.replace(NUMBER, ""));
export const isSame = (text: string) => lineOf(text) === SAME;

const cellSays = (text: string) => lineOf(text.split("\n")[0]);

/** How the seed has numbers look: in front of the cell's own words, for half of them. */
export const numbersFor = (seed: number, isTyped: boolean) => ({
    speechNumberLine: (seed % 2 === 0 ? "own" : "argument") as NumberLineStyle,
    // A number that is typed is read in the format it is typed in.
    argMarker: isTyped ? "" : FORMATS[Math.floor(seed / 2) % FORMATS.length],
});

/** A page to start with, with its numbers typed or drawn. */
export const startingPage = (title: string, isTyped: boolean): PageSource => ({
    title,
    group: "neg",
    rows: isTyped
        ? `| 2AC #1 No link   | 2AC #1 first #${title}0
           | 2AC #2 No impact |
           |                  | 2AC #2 second #${title}1 {card}
           | 2AC #3 Turn      | 2AC #3 third #${title}2`
        : `| No link   | first #${title}0
           | No impact |
           |           | second #${title}1 {card}
           | Turn      | third #${title}2`,
});

export const tokensIn = (text: string): string[] => text.match(TOKEN) ?? [];

/** The ebb a debater is working in, for a test that has more than one. */
export interface Desk {
    round(): FlowRound;
    question(): SyncQuestion | null;
    numbers(): NumberSettings;
    /** What its sync is at, by the name of the state. */
    state(): string;
}

const HERE: Desk = {
    round,
    question: () => useSpeechSync.getState().question,
    numbers: () => numberSettingsOf(useFlowStore.getState()),
    state: () => useSpeechSync.getState().status.state,
};

/** What one debater, or several, did, as far as it says what has to be there. */
export interface Doings {
    readonly log: readonly string[];
    /** The word of every line there ever was. */
    readonly all: ReadonlySet<string>;
    /** Lines that somebody deleted, which may or may not still be there. */
    readonly deleted: ReadonlySet<string>;
    /** Words the debater said to add a second line for, when ebb asked. */
    readonly twice: ReadonlySet<string>;
    /**
     * Lines that two computers each put in while their docs were apart. Only a run of them
     * that is there twice in one place can be known for a copy once those come together.
     */
    readonly apart?: ReadonlySet<string>;
    /** The cards that have evidence, and the ones whose evidence is only in the doc. */
    readonly cards: ReadonlySet<string>;
    readonly written: ReadonlySet<string>;
    /** The lines that can be a cell whatever they say, as when ebb asked and was told so. */
    readonly asked: ReadonlySet<string>;
    /** What was highlighted in the doc last, where nobody else is in it. */
    readonly lit?: ReadonlyMap<string, boolean>;
    /** How many lines there are that all say the same, where that can be told. */
    readonly same: number | null;
    /**
     * How many of those are one that two computers each put in while their docs were
     * apart. A word or two says nothing of which is a copy, so both stay to be seen.
     */
    readonly sameTwice?: number;
    /** The word each line was last given in place of others, which has to be there still. */
    readonly words: ReadonlyMap<string, string>;
    /** Lines that can say anything they ever did, as when both sides reworded one at once. */
    readonly anyWords: ReadonlySet<string>;
}

/** The doings of everybody together. */
export function together(log: readonly string[], all: readonly Doings[]): Doings {
    const every = (of: (one: Doings) => ReadonlySet<string>) =>
        new Set(all.flatMap((one) => [...of(one)]));
    return {
        log,
        all: every((one) => one.all),
        deleted: every((one) => one.deleted),
        twice: every((one) => one.twice),
        asked: every((one) => one.asked),
        // One that both of them reworded says what either of them did.
        words: new Map(all.flatMap((one) => [...one.words])),
        anyWords: every(
            (one) =>
                new Set([
                    ...one.anyWords,
                    ...[...one.words.keys()].filter((token) =>
                        all.some((other) => other !== one && other.words.has(token)),
                    ),
                ]),
        ),
        cards: every((one) => one.cards),
        written: all[0].written,
        same: all.reduce<number | null>(
            (sum, { same }) => (sum === null || same === null ? null : sum + same),
            0,
        ),
    };
}

export class Chaos implements Doings {
    private made = 0;
    readonly all = new Set<string>();
    readonly deleted = new Set<string>();
    readonly cards = new Set<string>();
    /** One set for everybody in the doc, since what one deletes is there for nobody. */
    written = new Set<string>();
    readonly lit = new Map<string, boolean>();
    /** What was cut out of the doc and not pasted yet. */
    private clip: FakeLine[] | null = null;
    readonly twice = new Set<string>();
    readonly asked = new Set<string>();
    readonly words = new Map<string, string>();
    readonly anyWords = new Set<string>();
    /** Until when ebb may not have seen that CardMirror was opened again. */
    private newUntil = 0;
    private quitAt = 0;
    private cutAt = 0;
    private sameAt = 0;
    /** Whether what was cut went while one of the two computers was not looking. */
    private isCutUnseen = false;
    private pastedAt = 0;
    /** When something came back into the doc by an undo, which takes a moment to be seen. */
    private undoneAt = 0;
    /** The ids of the lines that were pasted, by their words. */
    private readonly pasted = new Map<string, string>();
    private readonly pastedHeadings = new Set<string>();
    /** Everything that happened, for saying how a failure came about. */
    readonly log: string[] = [];
    /** Whether some of what goes on the flow comes from this computer's files. */
    files = false;
    /** Whether answers get their numbers typed. */
    typed = false;
    same: number | null = 0;
    /** The other debater's flow and copy of the doc, where there is one. */
    partner: (Desk & { fake: FakeCardMirror }) | null = null;
    /** Changes the flow with whatever is standing in for the grid. */
    flow: (ops: CollabOp[]) => void = doOps;

    constructor(
        readonly dice: Dice,
        readonly fake: FakeCardMirror,
        /** Set apart from the words another computer makes. */
        private readonly name = "",
        private readonly desk = HERE,
    ) {
        if (desk.round()) this.meet();
    }

    /** Takes in the lines the flow starts with. */
    meet(): void {
        for (const { text } of flowCells(this.desk)) {
            for (const token of tokensIn(text)) this.all.add(token);
        }
    }

    word(): string {
        const token = `#${this.name || "s"}${(this.made++).toString(36)}`;
        this.all.add(token);
        return token;
    }

    id(): string {
        const n = (this.made++).toString(16).padStart(8, "0");
        const whose = this.name ? this.name.charCodeAt(0) : 0;
        return `${n}-0000-4000-8000-${whose.toString(16).padStart(12, "0")}`;
    }

    private phrase(): string {
        const words = ["link", "turn", "no", "impact", "perm"];
        // Long enough with its own word that two of them saying the same are one line.
        return Array.from({ length: 2 + this.dice.upTo(2) }, () => this.dice.pick(words)).join(" ");
    }

    private lastWord = "";

    /** Notes the word a line is about to be given, unless its words differ already. */
    private noteWord(text: string): void {
        const [token] = tokensIn(text);
        const sides = [{ ...this.desk, fake: this.fake }, ...(this.partner ? [this.partner] : [])];
        const said = new Set(
            sides.flatMap(({ round, fake: { lines } }) => [
                ...round()
                    .sheets.flatMap(({ data }) => data.flat())
                    .flatMap((cell) => (cell?.includes(token) ? [cellSays(cell)] : [])),
                ...lines.filter((l) => l.text.includes(token)).map((l) => lineOf(l.text)),
            ]),
        );
        if (said.size > 1) this.anyWords.add(token);
        this.words.set(token, this.lastWord);
        // ebb quit before it wrote down that the two had it alike, and then nothing says
        // which side has been changed since. So both stay.
        if (Date.now() - this.quitAt < 10_000) this.twice.add(token);
    }

    /** Another way to put a line, with its own word where it was. */
    private reword(text: string): string {
        const number = NUMBER.exec(text)?.[0];
        if (number) return number + this.reword(text.slice(number.length));
        const words = text.split(" ");
        const at = words.findIndex((word) => word.startsWith("#"));
        const i = this.dice.upTo(words.length + 1);
        this.lastWord = `word${this.name}${(this.made++).toString(36)}`;
        if (i === words.length || i === at) words.push(this.phrase(), this.lastWord);
        else words[i] = this.lastWord;
        return words.join(" ");
    }

    private filled(): { sheetId: string; row: number; text: string; meta: CellMeta }[] {
        return this.desk
            .round()
            .sheets.filter(({ kind }) => kind !== "cx")
            .flatMap(({ id, data, meta }) =>
                data.flatMap((line, row) =>
                    line[2] && !isSame(line[2])
                        ? [{ sheetId: id, row, text: line[2], meta: meta[`${row},2`] ?? {} }]
                        : [],
                ),
            );
    }

    private sheet(sheetId: string) {
        return this.desk.round().sheets.find(({ id }) => id === sheetId)!;
    }

    private blank(sheetId: string): number {
        const { data } = this.sheet(sheetId);
        const free = Array.from({ length: data.length + 2 }, (_, row) => row).filter(
            (row) => !data[row]?.[2],
        );
        return this.dice.pick(free);
    }

    /** One change to the flow, all of it on `only` where a sheet has to be on screen. */
    onFlow(only?: string): void {
        const { chance, pick, upTo } = this.dice;
        const pages = this.desk.round().sheets.filter(({ kind }) => kind !== "cx");
        const sheetId = only ?? pick(pages).id;
        const cells = this.filled().filter((cell) => !only || cell.sheetId === only);
        const cell = cells.length > 0 ? pick(cells) : null;
        const put = (at: { sheetId: string; row: number }, text: string | null, meta: CellMeta) =>
            [
                { kind: "cellText", ...at, col: 2, text },
                { kind: "cellMeta", ...at, col: 2, meta },
            ] as CollabOp[];
        if (chance(0.1)) {
            const row = upTo(this.sheet(sheetId).data.length + 1);
            this.log.push(`flow: "${SAME}" on a new row ${sheetId} ${row}`);
            if (this.same !== null) this.same++;
            this.flow([{ kind: "insertRow", sheetId, row }, ...put({ sheetId, row }, SAME, {})]);
            return;
        }
        const what = upTo(10);
        if (cell && this.partner) {
            // Moved by one and reworded by the other at once, a line is in both places
            // on a shared flow, whether or not anything is synced.
            const [token] = tokensIn(cell.text);
            const theirs = flowCells(this.partner).find(({ text }) => text.includes(token));
            const same = theirs && theirs.sheetId === sheetId && theirs.row === cell.row;
            if (!same || theirs.text !== cell.text) this.twice.add(token);
            // And so is one that the doc has in other words, which are yet to come, or
            // that each computer put in while their docs were apart: moving it moves one.
            const line = this.fake.lines.find(({ text }) => text.includes(token));
            const other = this.partner.fake.lines.find(({ text }) => text.includes(token));
            if (line && other && line.key !== other.key) this.twice.add(token);
            if (line && lineOf(line.text) !== lineOf(cell.text.split("\n")[0])) {
                this.twice.add(token);
            }
        }
        if (what < 3 || !cell) {
            const said = `${this.phrase()} ${this.word()}`;
            const text = this.typed && chance(0.4) ? `2AC #${1 + upTo(4)} ${said}` : said;
            const row = this.blank(sheetId);
            const ref = this.files && chance(0.4) ? `ref-${tokensIn(text)[0]}` : undefined;
            if (ref) {
                this.fake.files.set(ref, { kind: "tag", text: said, cite: "Lee 25", body: said });
                this.cards.add(tokensIn(text)[0]);
            }
            this.log.push(`flow: ${sheetId} ${row} "${text}"${ref ? " from a file" : ""}`);
            const source = { app: "cardmirror", token: "", key: "", ref };
            const card = ref ? { card: true, source } : { card: true };
            this.flow(put({ sheetId, row }, text, ref || chance(0.3) ? card : {}));
        } else if (what < 6) {
            const [first, ...rest] = cell.text.split("\n");
            const text = [this.reword(first), ...rest].join("\n");
            // Before ebb can have seen that it was pasted, which is as good as at once.
            for (const token of tokensIn(cell.text)) {
                const id = this.pasted.get(token);
                if (id && cell.meta.id !== id) this.twice.add(token);
                // Nor can it be known for the line that the partner's computer put in for
                // it, before its name has come from there.
                if (!cell.meta.id && this.partner) this.twice.add(token);
                // CardMirror says nothing of what was just highlighted until the doc is
                // still, and then the tag's new words are there as well.
                if (Date.now() - (this.litAt.get(token) ?? 0) < 2_000) this.unseenLit.add(token);
                this.wordedAt.set(token, Date.now());
            }
            this.noteWord(cell.text);
            this.log.push(`flow: "${cell.text}" -> "${text}"`);
            this.flow(put(cell, text, cell.meta));
        } else if (what === 6) {
            for (const token of tokensIn(cell.text)) this.deleted.add(token);
            this.log.push(`flow: delete "${cell.text}"`);
            this.flow(put(cell, null, {}));
        } else if (what === 7) {
            const row = this.blank(sheetId);
            const { num: _num, block: _block, ...meta } = cell.meta;
            this.log.push(`flow: move "${cell.text}" to ${sheetId} ${row}`);
            this.flow([...put({ sheetId, row }, cell.text, meta), ...put(cell, null, {})]);
        } else if (what === 8) {
            const row = upTo(this.sheet(sheetId).data.length);
            this.log.push(`flow: open row ${sheetId} ${row}`);
            this.flow([{ kind: "insertRow", sheetId, row }]);
        } else {
            const num = pick(["1", "2", "3", "=", "-", undefined]);
            const { num: _num, ...meta } = cell.meta;
            this.log.push(`flow: number "${cell.text}" ${num}`);
            const marks = num ? { ...meta, num } : meta;
            this.flow(put(cell, cell.text, marks).filter(({ kind }) => kind === "cellMeta"));
        }
    }

    private readonly litAt = new Map<string, number>();
    private readonly wordedAt = new Map<string, number>();
    private readonly unseenLit = new Set<string>();

    private light(token: string, isLit: boolean): void {
        if (isLit && !this.lit.get(token)) {
            this.litAt.set(token, Date.now());
            if (Date.now() - (this.wordedAt.get(token) ?? 0) < 2_000) this.unseenLit.add(token);
        }
        this.lit.set(token, isLit && !this.unseenLit.has(token));
    }

    /** Has something done to the doc by hand, and notes what that did to its lines. */
    private byHand(change: () => void): void {
        const words = () => new Set(this.fake.lines.flatMap(({ text }) => tokensIn(text)));
        const before = words();
        change();
        const after = words();
        for (const token of before) if (!after.has(token)) this.written.delete(token);
        for (const { text, highlighted, body } of this.fake.lines) {
            for (const token of tokensIn(text)) {
                this.light(token, Boolean(highlighted));
                const isFiled = this.fake.files.has(`ref-${token}`);
                if (body && !isFiled && !before.has(token)) this.written.add(token);
            }
        }
    }

    /** Puts back what was cut, somewhere, the way CardMirror pastes: with new ids. */
    paste(): void {
        const { fake, clip } = this;
        if (!clip) return;
        this.clip = null;
        this.pastedAt = Date.now();
        // A line and what is pasted beside it do not come at once, unless from a partner.
        if (this.pastedAt === this.sameAt) this.same = null;
        // Nobody waits that long for a paste.
        if (Date.now() - this.cutAt > 9 * 60_000) {
            for (const { text } of clip) for (const token of tokensIn(text)) this.twice.add(token);
        }
        // One that says something else on the flow by now can be wanted both ways.
        const said = new Map(
            clip.flatMap(({ text }) => tokensIn(text).map((token) => [token, oneLine(text)])),
        );
        // One that is crossed out counts, since it can be back before the paste is seen.
        const sheets = [this.desk, ...(this.partner ? [this.partner] : [])].flatMap(
            ({ round: now }) => now().sheets,
        );
        for (const text of sheets.flatMap(({ data }) => data.flat())) {
            const own = cellSays(text ?? "");
            for (const token of tokensIn(own)) {
                if (said.has(token) && said.get(token) !== own) this.twice.add(token);
            }
        }
        // One that was moved on the other computer before it heard of the cut is there
        // twice by CardMirror's own doing.
        for (const { text } of this.partner?.fake.lines ?? []) {
            for (const token of tokensIn(text)) if (said.has(token)) this.twice.add(token);
        }
        const lines = clip.map(({ key: _key, ...line }) => ({ ...line, id: this.id() }));
        for (const { id, text } of lines) {
            for (const token of tokensIn(text)) this.pasted.set(token, id);
            // A heading reworded and cut in one go is one nobody has seen in those words.
            if (text.includes("[start]")) this.asked.add(id);
            if (tokensIn(text).length === 0) this.pastedHeadings.add(id);
            // One that had its number changed on one computer right before it was cut is
            // not known to the other for what it says.
            const isUnsure = this.isCutUnseen || this.partner !== null;
            if (tokensIn(text).length === 0 && isUnsure) this.asked.add(id);
        }
        const at = fake.lines.length > 0 ? 1 + this.dice.upTo(fake.lines.length) : 0;
        this.log.push(`doc: paste at ${at}`);
        this.byHand(() => fake.edit((now) => now.toSpliced(at, 0, ...lines)));
    }

    /**
     * Something was cut while ebb was not there to see it. It puts the lines back when it
     * is, and one of a few words that is pasted after that can as well be another.
     */
    /** Has words that were lost with an app that quit be missed by nobody. */
    private forgetWords(): void {
        const texts = [...flowCells(this.desk), ...this.fake.lines].map(({ text }) => text);
        for (const [token, word] of this.words) {
            if (!texts.some((text) => text.includes(word))) this.anyWords.add(token);
        }
    }

    /**
     * Some of the speech goes out of it, or comes back in, and what was cut from the doc
     * meanwhile goes in again with it, whether or not that is pasted later.
     */
    turned(what: string): void {
        this.log.push(what);
        this.same = null;
        this.unseen();
        // So can what was pasted just now, before it is seen that it was.
        if (Date.now() - this.pastedAt < 3_000) {
            for (const token of this.pasted.keys()) this.twice.add(token);
        }
    }

    /**
     * Has the debater cross a cell out, or put one back, which leaves what it says in the
     * doc or takes it out.
     */
    kick(): void {
        const cells = this.filled();
        if (cells.length === 0) return;
        const { sheetId, row, text, meta } = this.dice.pick(cells);
        const { kicked, ...rest } = meta;
        // Taken out of one copy of the doc while it was reworded in the other, it is gone
        // from both with its new words.
        const docs = [this.fake, ...(this.partner ? [this.partner.fake] : [])];
        for (const token of tokensIn(text)) {
            const said = docs.flatMap(({ lines }) =>
                lines.filter((line) => line.text.includes(token)).map((line) => line.text),
            );
            if (new Set(said).size > 1) this.anyWords.add(token);
        }
        this.turned(`flow: ${kicked ? "un" : ""}kick "${text}"`);
        const marks = kicked ? rest : { ...rest, kicked: true };
        this.flow([{ kind: "cellMeta", sheetId, col: 2, row, meta: marks }]);
    }

    /** Puts back every cell that is crossed out. */
    unkick(): void {
        const cells = this.filled().filter(({ meta }) => meta.kicked);
        for (const { sheetId, row, meta: marks } of cells) {
            const { kicked: _kicked, ...meta } = marks;
            this.flow([{ kind: "cellMeta", sheetId, col: 2, row, meta }]);
        }
    }

    private unseen(): void {
        for (const { text } of this.clip ?? []) {
            for (const token of tokensIn(text)) this.twice.add(token);
        }
    }

    /**
     * ebb quit, maybe before it saved what it called some cells. Nothing says then that
     * a line somebody cut was theirs, so one that is pasted is another.
     */
    quit(): void {
        // Any of them can be one that was never saved.
        this.same = null;
        this.forgetWords();
        // Quit again before it has come round to the last time, there is nothing to say
        // whether what the flow was saved with is older than what the doc has.
        const isAgain = Date.now() - this.quitAt < 5_000;
        const onFlow = flowCells(this.desk).map(({ text }) => text);
        for (const [token, word] of isAgain ? this.words : []) {
            if (!onFlow.some((text) => text.includes(word))) this.anyWords.add(token);
        }
        this.quitAt = Date.now();
        // Nor is it always known which side's words are newer, and then both stay.
        const inDoc = new Map(this.fake.lines.map(({ text }) => [tokensIn(text)[0], text]));
        for (const { text } of flowCells(this.desk)) {
            const [token] = tokensIn(text);
            const said = inDoc.get(token);
            if (said !== undefined && lineOf(said) !== cellSays(text)) this.twice.add(token);
        }
        this.unseen();
        for (const { text, meta } of this.filled()) {
            if (!meta.id) for (const token of tokensIn(text)) this.twice.add(token);
        }
    }

    /** CardMirror quit, and has the doc as it was saved, with nothing cut any more. */
    crashed(): void {
        this.same = null;
        this.forgetWords();
        // Both of them quit in a row, nothing says which side has the newer words of a
        // line that they never had alike in the older ones.
        if (Date.now() - this.quitAt < 10_000) {
            const texts = this.fake.lines.map(({ text }) => text);
            for (const [token, word] of this.words) {
                if (!texts.some((text) => text.includes(word))) this.anyWords.add(token);
            }
        }
        const there = new Set(this.fake.lines.flatMap(({ text }) => tokensIn(text)));
        for (const token of (this.clip ?? []).flatMap(({ text }) => tokensIn(text))) {
            if (!there.has(token)) this.deleted.add(token);
        }
        // Its cell went with the cut, or is about to, and it was pasted after the doc was
        // last saved.
        const onFlow = new Set(flowCells(this.desk).flatMap(({ text }) => tokensIn(text)));
        const isJust = Date.now() - this.pastedAt < 3_000;
        for (const token of this.pasted.keys()) {
            if (!there.has(token) && (isJust || !onFlow.has(token))) this.deleted.add(token);
        }
        this.newUntil = Date.now() + 1_500;
        // Evidence that was not saved, or was only on the clipboard, is gone for good.
        const whole = this.fake.lines.filter(({ body }) => body);
        const kept = new Set(whole.flatMap(({ text }) => tokensIn(text)));
        for (const token of this.cards) {
            if (!kept.has(token) && !this.fake.files.has(`ref-${token}`)) this.cards.delete(token);
        }
        this.clip = null;
        this.lit.clear();
        this.written.clear();
        for (const { text, highlighted, body } of this.fake.lines) {
            for (const token of tokensIn(text)) {
                this.light(token, Boolean(highlighted));
                if (body && !this.fake.files.size) this.written.add(token);
            }
        }
    }

    inDoc(): void {
        this.byHand(() => this.changeDoc());
    }

    private changeDoc(): void {
        const { chance, pick, upTo } = this.dice;
        const { fake } = this;
        const at = fake.lines.length > 0 ? upTo(fake.lines.length) : -1;
        if (at !== -1 && (isSame(fake.lines[at].text) || chance(0.1))) {
            this.log.push(`doc: "${SAME}" under "${fake.lines[at].text}"`);
            if (this.same !== null) this.same++;
            this.sameAt = Date.now();
            if (this.pastedAt === this.sameAt) this.same = null;
            const line: FakeLine = { id: this.id(), kind: "analytic", text: SAME };
            fake.edit((lines) => lines.toSpliced(at + 1, 0, line));
            return;
        }
        const what = upTo(12);
        if (what > 9 && this.clip) return this.paste();
        if (what === 9) {
            const before = new Set(fake.lines.flatMap(({ text }) => tokensIn(text)));
            const same = fake.lines.filter(({ text }) => isSame(text)).length;
            const said = new Map(fake.lines.map(({ text }) => [tokensIn(text)[0], text]));
            fake.undo();
            this.undoneAt = Date.now();
            for (const { text } of fake.lines) {
                const [token] = tokensIn(text);
                if (token && said.get(token) !== text) this.anyWords.add(token);
            }
            // Some of them went with it or came back, and what is asked then decides.
            if (fake.lines.filter(({ text }) => isSame(text)).length !== same) this.same = null;
            const after = new Set(fake.lines.flatMap(({ text }) => tokensIn(text)));
            for (const token of before) if (!after.has(token)) this.deleted.add(token);
            // Whoever syncs goes by a flow that this computer has taken them off.
            if (this.partner) {
                const own = new Set(flowCells(this.desk).flatMap(({ text }) => tokensIn(text)));
                for (const token of after) {
                    if (!before.has(token) && !own.has(token)) this.deleted.add(token);
                }
            }
            // Undoing the cut leaves nothing to paste.
            const isBack = (token: string) => after.has(token) && !before.has(token);
            const cut = (this.clip ?? []).flatMap(({ text }) => tokensIn(text));
            if (cut.some(isBack)) {
                this.clip = null;
                for (const token of cut) if (!after.has(token)) this.deleted.add(token);
            }
            this.log.push("doc: undo");
            return;
        }
        if (at === -1) return;
        if (what > 9) {
            const most = fake.lines.slice(at).findIndex(({ text }) => isSame(text));
            const count = Math.min(1 + upTo(4), most === -1 ? 4 : most);
            this.clip = fake.lines.slice(at, at + count).map((line) => ({ ...line }));
            if (chance(0.25)) {
                this.log.push(`doc: copy "${this.clip.map(({ text }) => text).join('", "')}"`);
                for (const { text } of this.clip) {
                    for (const token of tokensIn(text)) this.twice.add(token);
                }
                return;
            }
            this.log.push(`doc: cut "${this.clip.map(({ text }) => text).join('", "')}"`);
            this.cutAt = Date.now();
            this.isCutUnseen = [this.desk, ...(this.partner ? [this.partner] : [])].some(
                (one) => !["synced", "standby"].includes(one.state()),
            );
            fake.edit((lines) => lines.toSpliced(at, count));
            // The one ebb put back, with the first already pasted beside it.
            const left = new Set(fake.lines.flatMap(({ text }) => tokensIn(text)));
            for (const token of this.clip.flatMap(({ text }) => tokensIn(text))) {
                if (left.has(token)) this.twice.add(token);
            }
            // Nor can the other computer be sure of it when it takes over later.
            const isAway = this.partner?.state() === "off";
            const isNew = Date.now() < this.newUntil || Date.now() - this.undoneAt < 1_000;
            if (this.desk.state() !== "synced" || isAway || isNew) this.unseen();
            return;
        }
        const line = fake.lines[at];
        const own = tokensIn(line.text).length > 0;
        if (what < 4) {
            const added: FakeLine = {
                id: this.id(),
                kind: pick(["tag", "analytic", "block"] as const),
                text: `${this.phrase()} ${this.word()}`,
            };
            if (added.kind === "tag") {
                Object.assign(added, { cite: "Lee 25", body: added.text });
                this.cards.add(tokensIn(added.text)[0]);
            }
            this.log.push(`doc: "${added.text}" under "${line.text}"`);
            fake.edit((lines) => lines.toSpliced(at + 1, 0, added));
        } else if (what < 6) {
            // What is after the number is not the cell's to say.
            const isFront = !own || (line.text.includes("[xxx]") && chance(0.3));
            const text = isFront ? line.text.replace("[xxx]", "[start]") : this.reword(line.text);
            const isUnseen = this.pastedHeadings.has(line.id) || this.desk.state() !== "synced";
            if (!own && isUnseen) this.asked.add(line.id);
            if (!isFront) this.noteWord(line.text);
            // Nor is a line known for one that was cut once it says something else.
            const cell = flowCells(this.desk).find(({ text: said }) =>
                tokensIn(line.text).some((token) => said.includes(token)),
            );
            for (const token of tokensIn(line.text)) {
                if (this.pasted.get(token) === line.id && cell?.id !== line.id) {
                    this.twice.add(token);
                }
            }
            this.log.push(`doc: "${line.text}" -> "${text}"`);
            this.workOn(line);
            // Where the other computer has moved it on the flow, or has another copy.
            if (this.partner) {
                const { fake: other } = this.partner;
                const place = (desk: Desk) =>
                    flowCells(desk)
                        .filter((cell) => tokensIn(cell.text).some((t) => line.text.includes(t)))
                        .map(({ sheetId, row }) => `${sheetId} ${row}`)
                        .join();
                const theirs = other.lines.find(({ id }) => id === line.id);
                const isApart =
                    !theirs ||
                    theirs.key !== line.key ||
                    FakeCardMirror.stamp(theirs) !== FakeCardMirror.stamp(line) ||
                    place(this.partner) !== place(this.desk);
                if (isApart) for (const token of tokensIn(line.text)) this.twice.add(token);
            }
            fake.edit((lines) => void (lines[at].text = text));
        } else if (what === 6) {
            for (const token of own ? tokensIn(line.text) : []) this.deleted.add(token);
            this.log.push(`doc: delete "${line.text}"`);
            fake.edit((lines) => lines.toSpliced(at, 1));
        } else if (what === 7) {
            this.log.push(`doc: highlight "${line.text}"`);
            this.workOn(line);
            fake.edit((lines) => void (lines[at].highlighted = !lines[at].highlighted));
        } else if (line.kind !== "hat" || chance(0.2)) {
            // Under something always, so there is a page for it to be on.
            const to = 1 + upTo(fake.lines.length - 1);
            this.log.push(`doc: move "${line.text}" to ${to}`);
            this.workOn(line);
            fake.edit((lines) => {
                const [moved] = lines.splice(at, 1);
                lines.splice(lines.length > 0 ? Math.max(to, 1) : 0, 0, moved);
            });
        }
    }

    /**
     * Notes that something is done to a line. One of two that say the same, or one ebb
     * put back while what was cut is still to paste, has something of its own then.
     */
    private workOn(line: FakeLine): void {
        // The fake sends a line whole, so highlighting one takes its words back to what
        // they were in this copy of the doc.
        for (const { id, text } of this.partner?.fake.lines ?? []) {
            if (id !== line.id || text === line.text) continue;
            for (const token of tokensIn(text)) this.anyWords.add(token);
        }
        const others = [
            ...this.fake.lines.filter((one) => one !== line),
            ...(this.clip ?? []),
            // Another copy, which each computer had put in while their docs were apart.
            ...(this.partner?.fake.lines ?? []).filter(
                ({ id, key }) => id === line.id && key !== line.key,
            ),
        ];
        const words = new Set(others.flatMap((one) => tokensIn(one.text)));
        for (const token of tokensIn(line.text)) if (words.has(token)) this.twice.add(token);
    }

    /** Answers whatever ebb is asking, one way or the other. */
    answer(sync: SpeechSync): void {
        const question = this.desk.question();
        if (question?.ask === "lines") {
            this.log.push("answer: add them");
            const cells = flowCells(this.desk);
            const ids = new Set(cells.map(({ id }) => id));
            const there = new Set(cells.flatMap(({ text }) => tokensIn(text)));
            for (const { id, text } of this.fake.lines) {
                if (ids.has(id)) continue;
                this.asked.add(id);
                for (const token of tokensIn(text)) if (there.has(token)) this.twice.add(token);
            }
            sync.answer({ ask: "lines", add: true });
        } else if (question?.ask === "gone") {
            this.same = null;
            const remove = this.dice.chance(0.5);
            this.log.push(`answer: ${remove ? "remove" : "put back"}`);
            // What is put back is no longer waited for.
            if (!remove) this.unseen();
            sync.answer({ ask: "gone", remove });
        }
    }
}

/** The cells of the block column on the flow that should have a line. */
export function flowCells(desk: Desk = HERE) {
    const settings = desk.numbers();
    return desk
        .round()
        .sheets.filter(({ kind }) => kind !== "cx")
        .flatMap((sheet) => cellsOn(desk.round(), sheet, "block", settings).cells);
}

/** Everything that has to be true once both have settled. */
export function expectSame(
    chaos: Doings,
    fake: FakeCardMirror,
    why: string,
    desk: Desk = HERE,
): void {
    const say = `${why}\n${chaos.log.join("\n")}\nDOC\n${fake.lines
        .map((l) => `${l.id.slice(0, 8)} ${l.kind}: ${l.text}`)
        .join("\n")}\nFLOW\n${flowCells(desk)
        .map((c) => `${c.sheetId} ${c.row} (${c.num}) ${c.id.slice(0, 8)}: ${c.text}`)
        .join("\n")}`;
    expect(new Set(fake.lines.map(({ id }) => id)).size, say).toBe(fake.lines.length);

    const inDoc = fake.lines.filter(({ text }) => tokensIn(text).length > 0);
    // One that was worked on in the doc stays there when it is deleted on the flow.
    const cells = flowCells(desk);
    const ids = new Set(cells.map(({ id }) => id));
    const shared = inDoc.filter(({ id }) => ids.has(id));
    const count = (texts: string[]) => {
        const seen = new Map<string, number>();
        for (const token of texts.flatMap(tokensIn)) seen.set(token, (seen.get(token) ?? 0) + 1);
        return seen;
    };
    const [doc, flow] = [count(inDoc.map((l) => l.text)), count(cells.map((c) => c.text))];
    for (const [token, times] of [...doc, ...flow]) {
        const isLoose = chaos.twice.has(token) || chaos.apart?.has(token);
        const most = isLoose ? 4 : 1;
        expect(times, `${token} ${say}`).toBeLessThanOrEqual(most);
    }
    if (chaos.same !== null) {
        for (const [where, texts] of [
            ["in the doc", fake.lines.map(({ text }) => text)],
            ["on the flow", cells.map(({ text }) => text)],
        ] as const) {
            const same = texts.filter(isSame).length;
            expect(same, `${where} ${say}`).toBeGreaterThanOrEqual(chaos.same);
            const most = chaos.same + (chaos.sameTwice ?? 0);
            expect(same, `${where} ${say}`).toBeLessThanOrEqual(most);
        }
    }
    for (const token of chaos.all) {
        if (chaos.deleted.has(token)) continue;
        expect(doc.has(token), `${token} is in the doc\n${say}`).toBe(true);
        expect(flow.has(token), `${token} is on the flow\n${say}`).toBe(true);
    }

    // What a line was last reworded to is what it says, on whichever side that was.
    for (const [token, word] of chaos.words) {
        const isLoose = [chaos.anyWords, chaos.deleted, chaos.twice].some((s) => s.has(token));
        if (isLoose || chaos.apart?.has(token)) continue;
        for (const texts of [inDoc.map((l) => l.text), cells.map((c) => c.text)]) {
            const own = texts.filter((text) => tokensIn(text).includes(token));
            const isThere = own.length === 0 || own.some((text) => text.includes(word));
            expect(isThere, `${token} says ${word} ${say}`).toBe(true);
        }
    }

    // Every cell has its line, saying the same and in the same order in its answer.
    const texts = new Map(fake.lines.map(({ id, text }) => [id, lineOf(text)]));
    for (const cell of cells) {
        if (tokensIn(cell.text).length === 0 && chaos.asked.has(cell.id)) continue;
        // One of those can have been typed on since, and has no word of its own to go by.
        if (lineOf(cell.text).startsWith(SAME) || cell.text.includes("[start]")) continue;
        const own = lineOf(cell.marks.card ? cell.text.split("\n")[0] : cell.text);
        expect(texts.get(cell.id), `"${own}" ${say}`).toBe(own);
    }
    // An answer's number is right, and is in front of its first line and no other.
    const raws = new Map(inDoc.map(({ id, text }) => [id, oneLine(text)]));
    const firsts = new Map<string, string>();
    for (const { id, sheetId, num, marks, text } of cells) {
        // Reworded in the doc and cut before ebb had ever seen that, it is somebody's words.
        if (text.includes("[start]")) continue;
        const answer = `${sheetId} ${num}`;
        const front = NUMBER.exec(raws.get(id) ?? "")?.[0];
        const isFirst = !firsts.has(answer) && kindOf(marks) !== "block";
        if (isFirst) firsts.set(answer, id);
        if (front === undefined || chaos.anyWords.has(id)) continue;
        const said = /\d+(?:-\d+)?(?=\D*$)/.exec(front.replace(/^2AC/, ""))?.[0];
        expect(said, `the number of ${id} ${say}`).toBe(num);
        expect(firsts.get(answer), `the number of ${answer} ${say}`).toBe(id);
    }
    const answers = new Map<string, string[]>();
    for (const { id, sheetId, num, text } of cells) {
        if (tokensIn(text).length === 0) continue;
        const answer = `${sheetId} ${num}`;
        answers.set(answer, [...(answers.get(answer) ?? []), id]);
    }
    for (const [answer, order] of answers) {
        const there = shared.filter(({ id }) => order.includes(id)).map(({ id }) => id);
        expect(there, `the order of ${answer} ${say}`).toEqual(order);
    }
    // A card written in the doc is there until it is deleted there.
    for (const token of chaos.written) {
        expect(doc.has(token), `the card ${token} is in the doc\n${say}`).toBe(true);
    }
    // And one that is there has its evidence, and what was highlighted is.
    for (const { text, kind, body, highlighted } of inDoc) {
        const [token] = tokensIn(text);
        // One deleted there and changed here comes back as its words alone.
        if (chaos.deleted.has(token) && !chaos.written.has(token)) continue;
        // Of two, one of them has it.
        const others = inDoc.filter((line) => line.text !== text || line.body !== body);
        if (others.some((line) => line.body && tokensIn(line.text).includes(token))) continue;
        const isLit = chaos.lit?.get(token) && !chaos.twice.has(token);
        if (isLit) expect(highlighted, `${token} is lit\n${say}`).toBe(true);
        // One from a file goes in by its tag where that computer is not there to put it in.
        const owed = chaos.lit ? chaos.cards : chaos.written;
        if (kind !== "tag" || !owed.has(token)) continue;
        expect(body, `${token} has its evidence\n${say}`).toBeDefined();
        // Two cards put in one cell at once leave the words of the one on the other.
        if (tokensIn(body!).some((other) => chaos.deleted.has(other))) continue;
        expect(tokensIn(body!), say).toContain(token);
    }
}
