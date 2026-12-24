/**
 * One speech doc open in two fake CardMirrors at once, over a link that is slow
 * and can drop. Each line is kept by a key of its own, as co-editing keeps it, so
 * two lines put in with one id at the same moment are both there afterwards.
 */

import { movedIds } from "@/lib/speech/mergeLines";

import { FakeCardMirror, type FakeLine } from "./fakeCardMirror";

type When = [count: number, who: string];
const later = (a: When, b: When) => a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);

interface Node {
    line: FakeLine;
    said: When;
    at: number;
    placed: When;
    dead: boolean;
    died: When;
}

/** One computer's copy of the doc. */
export class CoEdited {
    private nodes = new Map<string, Node>();
    private count = 0;
    private made = 0;
    private healed = 0;
    /** Told when this computer changed the doc. */
    onChange: () => void = () => {};

    constructor(
        readonly fake: FakeCardMirror,
        private readonly who: string,
    ) {
        fake.changedHere = () => this.note();
        this.note();
    }

    private now = (): When => [++this.count, this.who];

    private alive(): [string, Node][] {
        return [...this.nodes]
            .filter(([, { dead }]) => !dead)
            .toSorted(([a, m], [b, n]) => m.at - n.at || (a < b ? -1 : 1));
    }

    /** Works out what was just done to the doc here. */
    private note(): void {
        const { lines } = this.fake;
        const seen = new Set<string>();
        for (const line of lines) {
            if (!line.key || seen.has(line.key)) line.key = `${this.who}${this.made++}`;
            seen.add(line.key);
        }
        const byKey = (keys: string[]) => keys.map((id) => ({ id, parent: "", text: "" }));
        const before = this.alive().map(([key]) => key);
        const moved = movedIds(byKey(before), byKey(lines.map(({ key }) => key!)));
        for (const key of before) {
            if (seen.has(key)) continue;
            Object.assign(this.nodes.get(key)!, { dead: true, died: this.now() });
        }
        const settled = (key: string) =>
            !moved.has(key) && this.nodes.has(key) && !this.nodes.get(key)!.dead;
        let last = 0;
        lines.forEach((line, i) => {
            const key = line.key!;
            const node = this.nodes.get(key);
            if (node && settled(key)) {
                last = node.at;
                if (FakeCardMirror.stamp(node.line) !== FakeCardMirror.stamp(line)) {
                    Object.assign(node, { line: { ...line }, said: this.now() });
                }
                return;
            }
            // What each computer puts in one place stays together, the one's all over the
            // other's, as in a list that keeps what was put in one after another.
            const next = lines.slice(i + 1).find((other) => settled(other.key!));
            const before = lines.slice(0, i).findLast((other) => settled(other.key!));
            const low = before ? this.nodes.get(before.key!)!.at : 0;
            const room = (next ? this.nodes.get(next.key!)!.at : low + 1_024) - low;
            const start = low + (this.who === "a" ? 0 : room / 2);
            const at = Math.max(start, last) + room / 50 / lines.length;
            last = at;
            this.nodes.set(key, {
                line: { ...line },
                said: this.now(),
                at,
                placed: this.now(),
                dead: false,
                died: this.now(),
            });
        });
        // Nothing fits between two lines put in one place at once, so all are placed anew.
        if (this.alive().some(([key], i) => key !== lines[i].key)) {
            lines.forEach(({ key }, i) => {
                Object.assign(this.nodes.get(key!)!, { at: i + 1, placed: this.now() });
            });
        }
        this.onChange();
    }

    /** All of it, to send. */
    copy(): Map<string, Node> {
        return structuredClone(this.nodes);
    }

    /** Takes in what the other computer has. */
    merge(theirs: Map<string, Node>): void {
        const before = this.fake.lines;
        for (const [key, node] of theirs) {
            const mine = this.nodes.get(key);
            this.count = Math.max(this.count, node.said[0], node.placed[0], node.died[0]);
            if (!mine) {
                this.nodes.set(key, structuredClone(node));
                continue;
            }
            if (later(node.said, mine.said)) {
                Object.assign(mine, { line: { ...node.line }, said: node.said });
            }
            if (later(node.placed, mine.placed)) {
                Object.assign(mine, { at: node.at, placed: node.placed });
            }
            if (later(node.died, mine.died)) {
                Object.assign(mine, { dead: node.dead, died: node.died });
            }
        }
        this.tellApart();
        const after = this.alive().map(([key, { line }]) => ({ ...line, key }));
        this.fake.takeIn(before, after);
    }

    /**
     * Gives every line after the first with one id a new one. Only one computer does
     * it, so that the two do not each give the same line another.
     */
    private tellApart(): void {
        if (this.who !== "a") return;
        const seen = new Set<string>();
        let healed = false;
        for (const [key, node] of this.alive()) {
            if (seen.has(node.line.id)) {
                const id = `dddddddd-0000-4000-8000-${(this.healed++).toString(16).padStart(12, "0")}`;
                Object.assign(node, { line: { ...node.line, id, key }, said: this.now() });
                healed = true;
            }
            seen.add(node.line.id);
        }
        if (healed) this.onChange();
    }
}

/** A link that delivers in order, late, or not at all once it has dropped. */
export class Wire {
    up = true;
    private readonly last = new Map<string, number>();
    /** Goes up each time it drops, so what was on its way then never lands. */
    private run = 0;

    constructor(private readonly delay: () => number) {}

    send(to: string, deliver: () => void): void {
        if (!this.up) return;
        const { run } = this;
        const at = Math.max(Date.now() + this.delay(), this.last.get(to) ?? 0);
        this.last.set(to, at);
        setTimeout(() => {
            if (this.up && run === this.run) deliver();
        }, at - Date.now());
    }

    drop(): void {
        this.up = false;
        this.run++;
    }

    mend(): void {
        this.up = true;
    }
}
