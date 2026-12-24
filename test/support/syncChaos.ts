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
import { oneLine } from "@/lib/speech/cellLine";
import { cellsOn } from "@/lib/speech/speechLines";
import type { SpeechSync } from "@/lib/speech/syncSpeech";
import { useFlowStore } from "@/lib/store/useFlowStore";
import { useSpeechSync, type SyncQuestion } from "@/lib/store/useSpeechSync";

import { FakeCardMirror, type FakeLine } from "./fakeCardMirror";
import type { Dice } from "./speechFlow";
import { doOps, round } from "./syncing";

const TOKEN = /#\w+/g;
export const tokensIn = (text: string): string[] => text.match(TOKEN) ?? [];

/** The ebb a debater is working in, for a test that has more than one. */
export interface Desk {
    round(): FlowRound;
    question(): SyncQuestion | null;
    numbers(): NumberSettings;
}

const HERE: Desk = {
    round,
    question: () => useSpeechSync.getState().question,
    numbers: () => numberSettingsOf(useFlowStore.getState()),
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
     * Lines that two computers each put in while their docs were apart. Once those come
     * together, only one that is still in the answer it was in can be known for a copy.
     */
    readonly apart?: ReadonlySet<string>;
    /** The cards that have evidence, and the ones whose evidence is only in the doc. */
    readonly cards: ReadonlySet<string>;
    readonly written: ReadonlySet<string>;
    /** The lines ebb asked about and was told to add, whatever they say. */
    readonly asked: ReadonlySet<string>;
    /** What was highlighted in the doc last, where nobody else is in it. */
    readonly lit?: ReadonlyMap<string, boolean>;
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
        cards: every((one) => one.cards),
        written: all[0].written,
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
    /** The ids of the lines that were pasted, by their words. */
    private readonly pasted = new Map<string, string>();
    /** Everything that happened, for saying how a failure came about. */
    readonly log: string[] = [];
    /** Whether some of what goes on the flow comes from this computer's files. */
    files = false;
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
        const token = `#${this.name}${(this.made++).toString(36)}`;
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

    /** Another way to put a line, with its own word where it was. */
    private reword(text: string): string {
        const words = text.split(" ");
        const at = words.findIndex((word) => word.startsWith("#"));
        const i = this.dice.upTo(words.length + 1);
        if (i === words.length || i === at) words.push(this.phrase());
        else words[i] = this.dice.pick(["yes", "maybe", "never"]);
        return words.join(" ");
    }

    private filled(): { sheetId: string; row: number; text: string; meta: CellMeta }[] {
        return this.desk
            .round()
            .sheets.filter(({ kind }) => kind !== "cx")
            .flatMap(({ id, data, meta }) =>
                data.flatMap((line, row) =>
                    line[2]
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
            if (line && oneLine(line.text) !== oneLine(cell.text.split("\n")[0])) {
                this.twice.add(token);
            }
        }
        if (what < 3 || !cell) {
            const text = `${this.phrase()} ${this.word()}`;
            const row = this.blank(sheetId);
            const ref = this.files && chance(0.4) ? `ref-${tokensIn(text)[0]}` : undefined;
            if (ref) {
                this.fake.files.set(ref, { kind: "tag", text, cite: "Lee 25", body: text });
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
            }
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

    /** Has something done to the doc by hand, and notes what that did to its lines. */
    private byHand(change: () => void): void {
        const words = () => new Set(this.fake.lines.flatMap(({ text }) => tokensIn(text)));
        const before = words();
        change();
        const after = words();
        for (const token of before) if (!after.has(token)) this.written.delete(token);
        for (const { text, highlighted, body } of this.fake.lines) {
            for (const token of tokensIn(text)) {
                this.lit.set(token, Boolean(highlighted));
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
        // One that says something else on the flow by now can be wanted both ways.
        const said = new Map(
            clip.flatMap(({ text }) => tokensIn(text).map((token) => [token, oneLine(text)])),
        );
        for (const { text } of flowCells(this.desk)) {
            const own = oneLine(text.split("\n")[0]);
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
        }
        const at = fake.lines.length > 0 ? 1 + this.dice.upTo(fake.lines.length) : 0;
        this.log.push(`doc: paste at ${at}`);
        this.byHand(() => fake.edit((now) => now.toSpliced(at, 0, ...lines)));
    }

    /**
     * ebb quit before it saved what it called some cells. Nothing says then that a
     * line somebody cut was theirs, so one that is pasted is another.
     */
    unnamed(): void {
        for (const { text, meta } of this.filled()) {
            if (!meta.id) for (const token of tokensIn(text)) this.twice.add(token);
        }
    }

    /** CardMirror quit, and has the doc as it was saved, with nothing cut any more. */
    crashed(): void {
        const there = new Set(this.fake.lines.flatMap(({ text }) => tokensIn(text)));
        for (const token of (this.clip ?? []).flatMap(({ text }) => tokensIn(text))) {
            if (!there.has(token)) this.deleted.add(token);
        }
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
                this.lit.set(token, Boolean(highlighted));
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
        const what = upTo(12);
        if (what > 9 && this.clip) return this.paste();
        const at = fake.lines.length > 0 ? upTo(fake.lines.length) : -1;
        if (what === 9) {
            const before = new Set(fake.lines.flatMap(({ text }) => tokensIn(text)));
            fake.undo();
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
            const count = 1 + upTo(4);
            this.clip = fake.lines.slice(at, at + count).map((line) => ({ ...line }));
            this.log.push(`doc: cut "${this.clip.map(({ text }) => text).join('", "')}"`);
            fake.edit((lines) => lines.toSpliced(at, count));
            // The one ebb put back, with the first already pasted beside it.
            const left = new Set(fake.lines.flatMap(({ text }) => tokensIn(text)));
            for (const token of this.clip.flatMap(({ text }) => tokensIn(text))) {
                if (left.has(token)) this.twice.add(token);
            }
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
            const text = own ? this.reword(line.text) : line.text.replace("[xxx]", "[start]");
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
            const remove = this.dice.chance(0.5);
            this.log.push(`answer: ${remove ? "remove" : "put back"}`);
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
    const isSplit = (token: string) => {
        const both = cells.filter(({ text }) => tokensIn(text).includes(token));
        const places = both.map(({ sheetId, num }) => `${sheetId} ${num}`);
        const texts = both.map(({ text }) => oneLine(text.split("\n")[0]));
        // Something pasted between the two just then can have parted a card from its tag.
        const bodies = both.map(({ id }) => fake.lines.find((l) => l.id === id)?.body ?? "");
        return [places, texts, bodies].some((all) => new Set(all).size > 1);
    };
    for (const [token, times] of [...doc, ...flow]) {
        const most = chaos.twice.has(token) || (chaos.apart?.has(token) && isSplit(token)) ? 2 : 1;
        expect(times, `${token} ${say}`).toBeLessThanOrEqual(most);
    }
    for (const token of chaos.all) {
        if (chaos.deleted.has(token)) continue;
        expect(doc.has(token), `${token} is in the doc\n${say}`).toBe(true);
        expect(flow.has(token), `${token} is on the flow\n${say}`).toBe(true);
    }

    // Every cell has its line, saying the same and in the same order in its answer.
    const texts = new Map(inDoc.map(({ id, text }) => [id, oneLine(text)]));
    for (const cell of cells) {
        if (tokensIn(cell.text).length === 0 && chaos.asked.has(cell.id)) continue;
        const own = oneLine(cell.marks.card ? cell.text.split("\n")[0] : cell.text);
        expect(texts.get(cell.id), `"${own}" ${say}`).toBe(own);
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
        // Of two, the other has it.
        if (chaos.twice.has(token)) continue;
        if (chaos.lit?.get(token)) expect(highlighted, `${token} is lit\n${say}`).toBe(true);
        // One from a file goes in by its tag where that computer is not there to put it in.
        const owed = chaos.lit ? chaos.cards : chaos.written;
        if (kind !== "tag" || !owed.has(token)) continue;
        expect(body, `${token} has its evidence\n${say}`).toBeDefined();
        // Two cards put in one cell at once leave the words of the one on the other.
        if (tokensIn(body!).some((other) => chaos.deleted.has(other))) continue;
        expect(tokensIn(body!), say).toContain(token);
    }
}
