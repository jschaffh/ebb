/**
 * A CardMirror fork with one speech doc in it, for syncing a flow with. It keeps
 * the rules of `reference-docs/live-bridge.md` in that fork, and it can be told to
 * be as slow, as busy and as forgetful as a real one.
 */

import type { Applied, DocChange, LiveDocPort, SpeechDoc, Watched } from "@/lib/bridge/liveDoc";
import { hashText } from "@/lib/collab/hash";
import type { DocLine } from "@/lib/speech/readDoc";

export interface FakeLine {
    id: string;
    kind: DocLine["kind"];
    text: string;
    cite?: string;
    /** The card under it. Losing this is losing a card. */
    body?: string;
    highlighted?: boolean;
    /** What co-editing knows the line by, which nothing else sees. */
    key?: string;
}

export interface FakeFile {
    kind: DocLine["kind"];
    text: string;
    cite?: string;
    body: string;
    /** How many more lines come with it, which for a block is its cards. */
    under?: number;
}

/** What goes wrong with one call. */
export type Trouble =
    | "refuse"
    /** Nothing happens, and nothing is said. */
    | "timeout"
    /** It happens, and nothing is said. */
    | "silent"
    | "busy";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export class FakeCardMirror implements LiveDocPort {
    doc: SpeechDoc = { id: "d1", title: "Speech 2NC 12-23 1-05PM.cmir", locked: false };
    lines: FakeLine[] = [];
    files = new Map<string, FakeFile>();
    running = true;
    marked = true;
    fork = true;
    runs = 1;
    /** Every call made, by route. */
    calls: { hello: number; watch: number; apply: number } = { hello: 0, watch: 0, apply: 0 };
    applied: { changes: readonly DocChange[]; undo: boolean }[] = [];
    refused: string[] = [];
    trouble: () => Trouble | null = () => null;

    /** Hears of every change made on this computer. */
    changedHere: () => void = () => {};

    private rev = 1000;
    private told: { rev: number; digest: string } | null = null;
    private seen = new Map<string, Applied>();
    private undos: FakeLine[][] = [];
    private waiting = new Set<() => void>();

    // --- What the debater does -------------------------------------------------------

    /** Edits the doc by hand, as one step of its own undo. */
    edit(change: (lines: FakeLine[]) => FakeLine[] | void): void {
        this.undos.push(this.lines);
        const copy = this.lines.map((line) => ({ ...line }));
        this.lines = change(copy) ?? copy;
        this.changedHere();
        this.stir();
    }

    at(id: string): FakeLine {
        const line = this.lines.find((l) => l.id === id);
        if (!line) throw new Error(`no line ${id}`);
        return line;
    }

    undo(): void {
        const before = this.undos.pop();
        if (!before) return;
        this.lines = before;
        this.changedHere();
        this.stir();
    }

    /** Closes it and opens it again, with the doc as it was last saved. */
    restart(saved = this.lines): void {
        this.running = true;
        this.runs++;
        this.seen.clear();
        this.told = null;
        this.undos = [];
        this.lines = saved.map((line) => ({ ...line }));
        this.changedHere();
        this.stir();
    }

    quit(): void {
        this.running = false;
        this.stir();
    }

    mark(doc: Partial<SpeechDoc>, lines: FakeLine[] = []): void {
        this.doc = { ...this.doc, ...doc };
        this.lines = lines;
        this.marked = true;
        this.stir();
    }

    /** Something to be heard of by whoever is watching. */
    stir(): void {
        for (const wake of [...this.waiting]) wake();
    }

    /** Takes in what a co-editor did, which is not this computer's to undo. */
    takeIn(before: readonly FakeLine[], after: FakeLine[]): void {
        const was = new Map(before.map((line) => [line.key, line]));
        const now = new Map(after.map((line) => [line.key, line]));
        this.undos = this.undos.map((lines) => {
            const kept = lines
                .filter(({ key }) => !was.has(key) || now.has(key))
                .map((line) => {
                    const [old, fresh] = [was.get(line.key), now.get(line.key)];
                    const theirs =
                        old && fresh && FakeCardMirror.stamp(old) !== FakeCardMirror.stamp(fresh);
                    return theirs ? { ...fresh } : line;
                });
            after.forEach((line, i) => {
                if (was.has(line.key) || kept.some(({ key }) => key === line.key)) return;
                const above = after
                    .slice(0, i)
                    .findLast(({ key }) => kept.some((l) => l.key === key));
                const at = above ? kept.findIndex(({ key }) => key === above.key) + 1 : 0;
                kept.splice(at, 0, { ...line });
            });
            return kept;
        });
        this.lines = after;
        this.stir();
    }

    // --- What it says ----------------------------------------------------------------

    static stamp({ kind, text, cite, body, highlighted }: FakeLine): string {
        return hashText(JSON.stringify([kind, text, cite, body, highlighted]));
    }

    list(): DocLine[] {
        return this.lines.map((line) => ({
            id: line.id,
            kind: line.kind,
            text: line.text,
            ...(line.cite && { cite: line.cite }),
            stamp: FakeCardMirror.stamp(line),
            source: `cmsrc1.${line.id}`,
        }));
    }

    texts(): string[] {
        return this.lines.map(({ kind, text }) => `${kind}: ${text}`);
    }

    /** Notes that ebb is told what the doc is now, and by which number. */
    private tell(): number {
        const digest = this.digest();
        if (this.told?.digest !== digest) this.told = { rev: ++this.rev, digest };
        return this.told.rev;
    }

    private digest(): string {
        return JSON.stringify([this.doc, this.lines]);
    }

    // --- The routes --------------------------------------------------------------------

    async hello(): ReturnType<LiveDocPort["hello"]> {
        this.calls.hello++;
        if (!this.running) return { ok: false, problem: "closed" };
        if (!this.fork) return { ok: false, problem: "unsupported" };
        return { ok: true, run: this.runs };
    }

    async watch(rev: number | null, hold = 20_000): Promise<Watched> {
        this.calls.watch++;
        const until = Date.now() + hold;
        // A call goes with the run it was made to, though another has started since.
        const { runs } = this;
        const isCutOff = () => !this.running || this.runs !== runs;
        for (;;) {
            if (isCutOff()) return { ok: false, problem: "closed" };
            const fresh = rev === null || rev !== this.told?.rev;
            if (this.marked && (fresh || this.told?.digest !== this.digest())) {
                // It is described once it has been still.
                await new Promise((resolve) => setTimeout(resolve, 250));
                if (isCutOff()) return { ok: false, problem: "closed" };
                if (!this.marked) continue;
                const now = this.tell();
                return { ok: true, rev: now, doc: { ...this.doc }, lines: this.list() };
            }
            if (Date.now() >= until) {
                return this.marked
                    ? { ok: true, rev: rev!, doc: null }
                    : { ok: false, problem: "no-doc" };
            }
            await new Promise<void>((resolve) => {
                const done = () => {
                    clearTimeout(timer);
                    this.waiting.delete(done);
                    resolve();
                };
                const timer = setTimeout(done, until - Date.now());
                this.waiting.add(done);
            });
        }
    }

    async apply(
        doc: string,
        call: string,
        changes: readonly DocChange[],
        undo: boolean,
    ): Promise<Applied> {
        this.calls.apply++;
        const trouble = this.trouble();
        const lost: Applied = { ok: false, refused: null, problem: "no-answer" };
        const { runs } = this;
        await new Promise((resolve) => setTimeout(resolve, trouble ? 200 : 20));
        if (!this.running || this.runs !== runs)
            return { ok: false, refused: null, problem: "closed" };
        if (trouble === "timeout" || trouble === "busy") return lost;
        const known = this.seen.get(call);
        const answer = known ?? this.run(doc, structuredClone(changes), undo, trouble === "refuse");
        this.seen.set(call, answer);
        return trouble === "silent" ? lost : answer;
    }

    private run(
        doc: string,
        changes: readonly DocChange[],
        undo: boolean,
        refuse: boolean,
    ): Applied {
        if (!this.marked) return { ok: false, refused: "no-doc" };
        if (doc !== this.doc.id) return { ok: false, refused: "wrong-doc" };
        if (this.doc.locked) return { ok: false, refused: "locked" };
        if (refuse) return { ok: false, refused: "changed", at: 0 };
        const now = this.lines.map((line) => ({ ...line }));
        const made: string[][] = [];
        for (const [at, change] of changes.entries()) {
            const refusal = this.make(now, change, made);
            if (refusal) {
                this.refused.push(`${refusal}: ${JSON.stringify(change)}`);
                return { ok: false, refused: refusal, at };
            }
        }
        if (undo) this.undos.push(this.lines);
        // Undo in the doc passes over what was not its own, which stays made.
        else this.undos = this.undos.map((lines) => replay(lines, changes, this));
        this.lines = now;
        this.changedHere();
        this.applied.push({ changes, undo });
        this.stir();
        const listed = new Map(this.list().map((line) => [line.id, line]));
        return {
            ok: true,
            made: made.map((ids) => ids.map((id) => listed.get(id)!)),
            rev: this.tell(),
        };
    }

    /** One change, or why it cannot be made. */
    make(
        now: FakeLine[],
        change: DocChange,
        made: string[][],
    ): "changed" | "stale-ref" | "bad-request" | null {
        const at = (id: string) => now.findIndex((line) => line.id === id);
        const below = (after: string | null) => (after === null ? 0 : at(after) + 1);
        if ("after" in change && change.after !== null && at(change.after) === -1) return "changed";
        if (change.do === "remove") {
            const found = now.findLastIndex(
                (line) =>
                    line.id === change.id &&
                    (change.stamp === undefined || FakeCardMirror.stamp(line) === change.stamp),
            );
            if (found === -1) return "changed";
            now.splice(found, 1);
            made.push([]);
        } else if (change.do === "text") {
            if (!change.text || /[\r\n]/.test(change.text)) return "bad-request";
            const found = at(change.id);
            if (found === -1 || now[found].text !== change.was) return "changed";
            now[found] = { ...now[found], text: change.text };
            made.push([]);
        } else if (change.do === "move") {
            if (change.after !== null && change.ids.includes(change.after)) return "bad-request";
            if (change.ids.some((id) => at(id) === -1)) return "changed";
            const moving = change.ids.map((id) => now[at(id)]);
            for (const id of change.ids) now.splice(at(id), 1);
            now.splice(below(change.after), 0, ...moving);
            made.push([]);
        } else {
            const ids = "lines" in change ? change.lines.map(({ id }) => id) : change.ids;
            if (!ids.every((id) => UUID.test(id))) return "bad-request";
            if (new Set(ids).size < ids.length || ids.some((id) => at(id) !== -1)) return "changed";
            let put: FakeLine[];
            if ("lines" in change) {
                if (change.lines.some(({ text }) => !text || /[\r\n]/.test(text))) {
                    return "bad-request";
                }
                put = change.lines.map(({ id, kind, text }) => ({ id, kind, text }));
            } else {
                const file = this.files.get(change.ref);
                if (!file || ids.length !== 1 + (file.under ?? 0)) return "stale-ref";
                const { under: _under, ...line } = file;
                put = [{ id: ids[0], ...line }];
            }
            now.splice(below(change.after), 0, ...put);
            made.push(ids);
        }
        return null;
    }
}

/** An earlier state of the doc with changes made to it that undo is to pass over. */
function replay(
    lines: FakeLine[],
    changes: readonly DocChange[],
    fake: FakeCardMirror,
): FakeLine[] {
    const now = lines.map((line) => ({ ...line }));
    for (const change of changes) {
        const made: string[][] = [];
        if (
            change.do !== "remove" &&
            "after" in change &&
            change.after !== null &&
            !now.some(({ id }) => id === change.after)
        ) {
            fake.make(now, { ...change, after: now.at(-1)?.id ?? null }, made);
        } else if (change.do === "remove") {
            fake.make(now, { do: "remove", id: change.id }, made);
        } else fake.make(now, change, made);
    }
    return now;
}
