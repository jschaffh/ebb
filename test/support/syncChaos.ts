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

import type { FakeCardMirror, FakeLine } from "./fakeCardMirror";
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

export class Chaos {
    private made = 0;
    /** Lines that somebody deleted, which may or may not still be there. */
    readonly deleted = new Set<string>();
    /** Words the debater said to add a second line for, when ebb asked. */
    readonly twice = new Set<string>();
    /** Everything that happened, for saying how a failure came about. */
    readonly log: string[] = [];
    /** Whether some of what goes on the flow comes from this computer's files. */
    cards = false;
    /** Changes the flow with whatever is standing in for the grid. */
    flow: (ops: CollabOp[]) => void = doOps;

    constructor(
        readonly dice: Dice,
        readonly fake: FakeCardMirror,
        /** Set apart from the words another computer makes. */
        private readonly name = "",
        private readonly desk = HERE,
    ) {}

    word(): string {
        return `#${this.name}${(this.made++).toString(36)}`;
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
        if (what < 3 || !cell) {
            const text = `${this.phrase()} ${this.word()}`;
            const row = this.blank(sheetId);
            const ref = this.cards && chance(0.4) ? `ref-${tokensIn(text)[0]}` : undefined;
            if (ref) this.fake.files.set(ref, { kind: "tag", text, cite: "Lee 25", body: text });
            this.log.push(`flow: ${sheetId} ${row} "${text}"${ref ? " from a file" : ""}`);
            const source = { app: "cardmirror", token: "", key: "", ref };
            const card = ref ? { card: true, source } : { card: true };
            this.flow(put({ sheetId, row }, text, ref || chance(0.3) ? card : {}));
        } else if (what < 6) {
            const [first, ...rest] = cell.text.split("\n");
            const text = [this.reword(first), ...rest].join("\n");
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
            this.flow(put(cell, cell.text, num ? { ...meta, num } : meta));
        }
    }

    inDoc(): void {
        const { chance, pick, upTo } = this.dice;
        const { fake } = this;
        const what = upTo(10);
        const at = fake.lines.length > 0 ? upTo(fake.lines.length) : -1;
        if (what === 9) {
            const before = new Set(fake.lines.flatMap(({ text }) => tokensIn(text)));
            fake.undo();
            const after = new Set(fake.lines.flatMap(({ text }) => tokensIn(text)));
            for (const token of before) if (!after.has(token)) this.deleted.add(token);
            this.log.push("doc: undo");
            return;
        }
        if (at === -1) return;
        const line = fake.lines[at];
        const own = tokensIn(line.text).length > 0;
        if (what < 4) {
            const added: FakeLine = {
                id: this.id(),
                kind: pick(["tag", "analytic", "block"] as const),
                text: `${this.phrase()} ${this.word()}`,
            };
            if (added.kind === "tag") Object.assign(added, { cite: "Lee 25", body: added.text });
            this.log.push(`doc: "${added.text}" under "${line.text}"`);
            fake.edit((lines) => lines.toSpliced(at + 1, 0, added));
        } else if (what < 6) {
            const text = own ? this.reword(line.text) : line.text.replace("[xxx]", "[start]");
            this.log.push(`doc: "${line.text}" -> "${text}"`);
            fake.edit((lines) => void (lines[at].text = text));
        } else if (what === 6) {
            for (const token of own ? tokensIn(line.text) : []) this.deleted.add(token);
            this.log.push(`doc: delete "${line.text}"`);
            fake.edit((lines) => lines.toSpliced(at, 1));
        } else if (what === 7) {
            this.log.push(`doc: highlight "${line.text}"`);
            fake.edit((lines) => void (lines[at].highlighted = !lines[at].highlighted));
        } else if (line.kind !== "hat" || chance(0.2)) {
            // Under something always, so there is a page for it to be on.
            const to = 1 + upTo(fake.lines.length - 1);
            this.log.push(`doc: move "${line.text}" to ${to}`);
            fake.edit((lines) => {
                const [moved] = lines.splice(at, 1);
                lines.splice(lines.length > 0 ? Math.max(to, 1) : 0, 0, moved);
            });
        }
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
    chaos: Pick<Chaos, "log" | "twice" | "deleted">,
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
        expect(times, `${token} ${say}`).toBeLessThanOrEqual(chaos.twice.has(token) ? 2 : 1);
    }
    for (const token of new Set([...doc.keys(), ...flow.keys()])) {
        if (chaos.deleted.has(token)) continue;
        expect(doc.has(token), `${token} is in the doc\n${say}`).toBe(true);
        expect(flow.has(token), `${token} is on the flow\n${say}`).toBe(true);
    }

    // Every cell has its line, saying the same and in the same order in its answer.
    const texts = new Map(inDoc.map(({ id, text }) => [id, oneLine(text)]));
    for (const cell of cells) {
        const own = oneLine(cell.marks.card ? cell.text.split("\n")[0] : cell.text);
        expect(texts.get(cell.id), `"${own}" ${say}`).toBe(own);
    }
    const answers = new Map<string, string[]>();
    for (const { id, sheetId, num } of cells) {
        const answer = `${sheetId} ${num}`;
        answers.set(answer, [...(answers.get(answer) ?? []), id]);
    }
    for (const [answer, order] of answers) {
        const there = shared.filter(({ id }) => order.includes(id)).map(({ id }) => id);
        expect(there, `the order of ${answer} ${say}`).toEqual(order);
    }
    // A card made in the doc has its evidence still, unless it was taken out there.
    for (const { text, kind, body } of inDoc) {
        const [token] = tokensIn(text);
        if (kind !== "tag" || body === undefined) continue;
        // Two cards put in one cell at once leave the words of the one on the other.
        if (tokensIn(body).some((other) => chaos.deleted.has(other))) continue;
        expect(tokensIn(body), say).toContain(token);
    }
}
