/**
 * Which computer syncs a speech doc that partners share, where they share the
 * flow as well.
 *
 * Two that both did it would each add the lines they see on one side to the
 * other, and every line would be there twice. So the computer hosting the flow
 * picks one of those that have the doc and asked to sync it: whoever asked
 * first, for as long as it stays. The rest keep up without writing anything, and
 * one cut off from the host waits, because the host cannot tell it what it has
 * picked meanwhile.
 *
 * With a doc or a flow that is not shared there is nobody to share the work with,
 * and nothing here has a say.
 */

import type { Decided, Picked, SyncWord } from "@/lib/collab/syncWord";

import { hostFlow, isGuest } from "./syncMemory";

/** What this computer does about a doc right now. */
export type Turn =
    /** Syncs it. `shared` when others could be the ones to. */
    | { is: "mine"; shared: boolean }
    /** Leaves it to another computer. */
    | { is: "theirs"; by: string; decided?: Decided }
    /** Has asked, and has not heard. */
    | { is: "waiting" }
    /** Is cut off from the computer that picks. */
    | { is: "lost" };

/** Somebody this computer is connected to for the flow. */
export interface Partner {
    id: string;
    name: string;
    /** Whether they can change the flow. */
    editor: boolean;
}

interface Peer extends Partner {
    /** When they were first told of a doc, which is what an answer is owed for. */
    since: number | null;
    word: SyncWord | null;
    /** Where they came in the order of who asked, by the doc they asked about. */
    asked: { doc: string; turn: number; at: number } | null;
    told: string;
}

/** How a session is spoken through. */
export interface SharedLink {
    /** This computer's EndpointId. */
    me: string;
    roundId: string;
    send(peer: string, word: SyncWord): void;
}

/**
 * How long a partner's ebb has to answer before it is taken for one that cannot
 * sync, since one that can answers as soon as it hears.
 */
const OLD_MS = 10_000;
/** The most lines to ask the others about at once. */
const MOST_MISSING = 500;

export class Sharing {
    private link: SharedLink | null = null;
    private readonly peers = new Map<string, Peer>();
    private doc: string | null = null;
    private decided: Decided | undefined;
    private mine: { doc: string; turn: number } | null = null;
    private turns = 0;
    private readonly picks = new Map<string, string>();
    private readonly listeners = new Set<() => void>();
    private timer: ReturnType<typeof setTimeout> | null = null;
    /** The flow, and whether it is known to be shared with nobody connected. */
    private roundId: string | null = null;
    private shared = () => false;
    /** When a partner was last connected, and when one last went. */
    metAt = 0;
    leftAt = 0;

    // --- The flow ------------------------------------------------------------------

    /** The flow whose doc is being synced, and how to tell whether it has partners. */
    about(roundId: string, shared: () => boolean): void {
        this.roundId = roundId;
        this.shared = shared;
    }

    /** A session is up. The first of its partners can have been heard from before it was. */
    connected(link: SharedLink): void {
        this.link = link;
        this.changed();
    }

    disconnected(): void {
        if (this.peers.size > 0) this.leftAt = Date.now();
        this.link = null;
        this.peers.clear();
        this.picks.clear();
        this.changed();
    }

    /** Everyone this computer is connected to now. */
    partners(now: readonly Partner[]): void {
        const here = new Set(now.map(({ id }) => id));
        for (const id of this.peers.keys()) {
            if (here.has(id)) continue;
            this.peers.delete(id);
            this.leftAt = Date.now();
        }
        for (const partner of now) {
            const known = this.peers.get(partner.id);
            if (known) Object.assign(known, partner);
            else {
                this.peers.set(partner.id, {
                    ...partner,
                    since: null,
                    word: null,
                    asked: null,
                    told: "",
                });
            }
        }
        this.changed();
    }

    /** A connection to somebody was made anew, so nothing said before it counts. */
    met(id: string): void {
        this.metAt = Date.now();
        const peer = this.peers.get(id);
        if (!peer) return;
        Object.assign(peer, { since: null, word: null, asked: null, told: "" });
        this.changed();
    }

    heard(from: string, word: SyncWord): void {
        const peer = this.peers.get(from);
        if (!peer) return;
        peer.word = word;
        if (!word.doc) peer.asked = null;
        else if (peer.asked?.doc !== word.doc) {
            peer.asked = { doc: word.doc, turn: ++this.turns, at: Date.now() };
        }
        this.changed();
    }

    // --- This computer ----------------------------------------------------------------

    /** Whether the flow is one that others write on too, connected now or not. */
    isFlowShared(): boolean {
        const roundId = this.link?.roundId ?? this.roundId;
        return Boolean(roundId && (this.link || this.shared() || isGuest(roundId)));
    }

    /** Whether no partner is connected, on a flow that has some. */
    isAlone(): boolean {
        return this.isFlowShared() && this.peers.size === 0;
    }

    /** Since when a partner has had a doc to put lines in, or 0 for one that has none. */
    hereSince(id: string): number {
        const asked = this.peers.get(id)?.asked;
        return asked ? Math.max(asked.at, this.metAt) : 0;
    }

    /** When a partner last came to have a doc open that they had not said so of before. */
    lastHere(): number {
        return Math.max(0, ...[...this.peers.keys()].map((id) => this.hereSince(id)));
    }

    /** Says which shared doc this computer could sync, or none, and what is decided about it. */
    ask(doc: string | null, decided?: Decided): void {
        this.doc = doc;
        this.decided = decided;
        if (!doc) this.mine = null;
        else if (this.mine?.doc !== doc) this.mine = { doc, turn: ++this.turns };
        this.changed();
    }

    private missing: readonly string[] = [];
    private holds: (id: string) => boolean = () => true;

    /** Has the others say which of these lines are in their copy of the doc. */
    askAfter(ids: readonly string[]): void {
        if (ids.join() === this.missing.join()) return;
        this.missing = ids.slice(0, MOST_MISSING);
        this.changed();
    }

    private tookOut: readonly string[] = [];

    /**
     * Has the others know that ebb took these out of the doc here and nobody deleted them
     * there, for whoever syncs it to put them in again.
     */
    sayTookOut(ids: readonly string[]): void {
        if (ids.join() === this.tookOut.join()) return;
        this.tookOut = ids.slice(0, MOST_MISSING);
        this.changed();
    }

    private plain: Readonly<Record<string, string>> = {};

    /** Tells whoever syncs the doc which lines ebb put in from here, and their stamps. */
    sayPlain(stamps: Readonly<Record<string, string>>): void {
        if (JSON.stringify(stamps) === JSON.stringify(this.plain)) return;
        this.plain = stamps;
        this.changed();
    }

    /** Whether a line is just as the ebb of another computer put it in the doc. */
    isPlain(id: string, stamp: string): boolean {
        return [...this.peers.values()].some(({ word }) => word?.plain?.[id] === stamp);
    }

    /**
     * Whether a partner on the doc has an ebb that takes a number in front of a cell's
     * words for words. It can come to sync the doc, and would put them on the flow.
     */
    hasOlder(): boolean {
        return [...this.peers.values()].some(
            ({ word }) => word !== null && word.doc !== null && !word.labels,
        );
    }

    /** Whether it was another computer's ebb that took a line out of the doc. */
    wasTakenOut(id: string): boolean {
        return [...this.peers.values()].some(({ word }) => word?.tookOut?.includes(id));
    }

    /** Takes how to tell whether a line is in this computer's copy, or about to be. */
    answerWith(holds: (id: string) => boolean): void {
        this.holds = holds;
    }

    /** Whether no copy of the doc that can be asked about has a line. */
    isNowhere(id: string): boolean {
        const others = [...this.peers.values()].filter(({ word }) => word?.doc === this.doc);
        return others.length > 0 && others.every(({ word }) => word!.lacks?.includes(id));
    }

    /** Has this computer be the one that picks from now on, for when the one that did is gone. */
    takeOver(): void {
        if (this.roundId) hostFlow(this.roundId);
        this.changed();
    }

    /** Hears of anything that could change whose turn it is. */
    onChange(then: () => void): () => void {
        this.listeners.add(then);
        return () => this.listeners.delete(then);
    }

    turn(doc: string | undefined): Turn {
        const roundId = this.link?.roundId ?? this.roundId;
        if (!doc || !roundId || !this.isFlowShared()) {
            return { is: "mine", shared: false };
        }
        if (this.hosts(roundId)) {
            const picked = this.pick(doc);
            // Asked about before it has been said that this computer has it.
            if (!picked) return { is: "waiting" };
            return this.turnOf(picked);
        }
        const peers = [...this.peers.values()];
        const host = peers.find(({ word }) => word?.host);
        if (host) {
            const { picked } = host.word!;
            return picked?.doc === doc ? this.turnOf(picked) : { is: "waiting" };
        }
        if (peers.length === 0 || peers.some(({ word }) => word)) return { is: "lost" };
        // Nobody here can sync but this computer, however long they have had to say so.
        const quiet = peers.every(({ since }) => since !== null && Date.now() - since >= OLD_MS);
        return quiet ? { is: "mine", shared: false } : { is: "waiting" };
    }

    private turnOf({ id, name, decided }: Picked): Turn {
        if (id === this.link?.me || id === ME) return { is: "mine", shared: true };
        const by = this.peers.get(id)?.name ?? name ?? "a partner";
        return { is: "theirs", by, ...(decided && { decided }) };
    }

    // --- The host --------------------------------------------------------------------------

    /**
     * Whether this computer picks. Two can both think so, after one took over from
     * another that came back, and then it is the one with the lower id.
     */
    private hosts(roundId: string): boolean {
        if (isGuest(roundId)) return false;
        const me = this.link?.me;
        return ![...this.peers.values()].some(({ id, word }) => word?.host && me && id < me);
    }

    private pick(doc: string): Picked | null {
        const asking = [...this.peers.values()].flatMap(({ id, editor, asked }) =>
            editor && asked?.doc === doc ? [{ id, turn: asked.turn }] : [],
        );
        const me = this.link?.me ?? ME;
        if (this.mine?.doc === doc) asking.push({ id: me, turn: this.mine.turn });
        const held = this.picks.get(doc);
        const first = asking.toSorted((a, b) => a.turn - b.turn)[0]?.id;
        const id = asking.some((one) => one.id === held) ? held : first;
        if (!id) {
            this.picks.delete(doc);
            return null;
        }
        this.picks.set(doc, id);
        const peer = this.peers.get(id);
        const decided = peer ? peer.word?.decided : this.decided;
        return { doc, id, ...(peer && { name: peer.name }), ...(decided && { decided }) };
    }

    // --- Saying so ----------------------------------------------------------------------------

    private wordFor({ word }: Peer): SyncWord {
        const roundId = this.link!.roundId;
        const host = this.hosts(roundId);
        const turn = this.doc ? this.turn(this.doc) : null;
        const picked = host && word?.doc ? this.pick(word.doc) : null;
        const isAny = Object.keys(this.plain).length > 0;
        return {
            host,
            doc: this.doc,
            ...(turn?.is === "mine" && this.decided && { decided: this.decided }),
            ...(picked && { picked }),
            ...(this.doc && this.missing.length > 0 && { missing: [...this.missing] }),
            ...(this.doc && this.tookOut.length > 0 && { tookOut: [...this.tookOut] }),
            ...(turn?.is === "theirs" && isAny && { plain: { ...this.plain } }),
            ...(this.doc && { labels: true as const }),
            ...(this.doc && word?.doc === this.doc && word.missing && { lacks: this.lacks(word) }),
        };
    }

    private lacks({ missing = [] }: SyncWord): string[] {
        return missing.filter((id) => !this.holds(id));
    }

    private changed(): void {
        if (this.link) {
            for (const peer of this.peers.values()) {
                // With neither side syncing anything there is nothing to say.
                if (!this.doc && !peer.word?.doc && peer.told === "") continue;
                const word = this.wordFor(peer);
                const said = JSON.stringify(word);
                if (said === peer.told) continue;
                peer.told = said;
                if (this.doc) peer.since ??= Date.now();
                this.link.send(peer.id, word);
            }
        }
        this.waitOut();
        for (const then of [...this.listeners]) then();
    }

    /** Looks again once everybody has had long enough to say something. */
    private waitOut(): void {
        if (this.timer !== null) clearTimeout(this.timer);
        this.timer = null;
        if (!this.doc || this.turn(this.doc).is !== "waiting") return;
        const quiet = [...this.peers.values()].filter(({ word }) => !word);
        if (quiet.length === 0) return;
        const last = Math.max(...quiet.map(({ since }) => since ?? Date.now()));
        this.timer = setTimeout(
            () => {
                this.timer = null;
                for (const then of [...this.listeners]) then();
            },
            Math.max(last + OLD_MS - Date.now(), 0),
        );
    }
}

/** What this computer goes by while it has no session, and so no id. */
const ME = "this computer";

export const sharing = new Sharing();
