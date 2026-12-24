/**
 * Two debaters' computers sharing a flow, a speech doc, or both. Each has the
 * whole of ebb to itself, with stores and a replica of its own, and what goes
 * between them goes over links that are slow and can drop.
 */

import { vi } from "vitest";

import type { CollabDoc } from "@/lib/collab/types";
import type { FlowRound } from "@/lib/model/flow";
import type { SpeechSync } from "@/lib/speech/syncSpeech";

import { CoEdited, Wire } from "./coEditedDoc";
import { FakeCardMirror } from "./fakeCardMirror";
import type { Dice } from "./speechFlow";
import { DRAWN, TYPED } from "./speechRound";
import { Chaos, flowCells, tokensIn, type Desk, type numbersFor } from "./syncChaos";

/** How both computers have numbers look in the doc. */
type NumberLook = ReturnType<typeof numbersFor>;

export interface Computer {
    name: string;
    fake: FakeCardMirror;
    doc: CoEdited;
    desk: Desk;
    chaos: Chaos;
    sync: SpeechSync | null;
    /** Starts syncing, the way pressing the key does. */
    start(): void;
    stop(): void;
    status(): string;
    /** Whose computer it says is syncing. */
    by(): string | null;
    /** Makes this one that may only view the flow. */
    view(): void;
    /** What the replica has, to send. */
    flow(): CollabDoc;
    /** Takes in the other's flow. */
    takeIn(theirs: CollabDoc): void;
    toasts: string[];
    load(round: FlowRound, isTyped: boolean, numbers: NumberLook): void;
    met(other: Computer): void;
    alone(): void;
    heard(from: string, word: unknown): void;
    /** Whether the last word from the other had a list by that name with anything in it. */
    heardOf(list: string): boolean;
    takeOver(): void;
}

/** Loads ebb once more, for a computer of its own. */
async function computer(name: string, dice: Dice, send: Computer["heard"]): Promise<Computer> {
    vi.resetModules();
    const toasts: string[] = [];
    vi.doMock("sonner", () => {
        const say = (text: string) => void toasts.push(text);
        return { toast: Object.assign(say, { error: say, success: say, warning: say }) };
    });
    // Each computer has storage of its own, and here they are one page.
    vi.doMock("@/lib/speech/syncMemory", async () => {
        const real =
            await vi.importActual<typeof import("@/lib/speech/syncMemory")>(
                "@/lib/speech/syncMemory",
            );
        const own = (roundId: string) => `${name}:${roundId}`;
        return {
            ...real,
            recall: (roundId: string, doc: string) => real.recall(own(roundId), doc),
            remember: (roundId: string, memory: Parameters<typeof real.remember>[1]) =>
                real.remember(own(roundId), memory),
            rememberVanished: (roundId: string, memory: Parameters<typeof real.remember>[1]) =>
                real.rememberVanished(own(roundId), memory),
            joinFlow: (roundId: string) => real.joinFlow(own(roundId)),
            hostFlow: (roundId: string) => real.hostFlow(own(roundId)),
            isGuest: (roundId: string) => real.isGuest(own(roundId)),
        };
    });
    const { useFlowStore } = await import("@/lib/store/useFlowStore");
    const { useSpeechSync } = await import("@/lib/store/useSpeechSync");
    const { useCollabStore } = await import("@/lib/store/useCollabStore");
    const { projectDoc } = await import("@/lib/collab/doc");
    const replica = await import("@/lib/collab/replica");
    const { applyRemoteDoc } = await import("@/lib/collab/runtime");
    const { rememberRoundPeers } = await import("@/lib/collab/roundPeers");
    const { numberSettingsOf } = await import("@/lib/grid/numberRules");
    const { sharing } = await import("@/lib/speech/sharing");
    const { SpeechSync: Sync } = await import("@/lib/speech/syncSpeech");

    const fake = new FakeCardMirror();
    fake.doc = { ...fake.doc, id: `doc-${name}`, shared: "room" };
    const round = () => useFlowStore.getState().round!;
    const desk: Desk = {
        round,
        question: () => useSpeechSync.getState().question,
        numbers: () => numberSettingsOf(useFlowStore.getState()),
        state: () => useSpeechSync.getState().status.state,
    };
    const chaos = new Chaos(dice, fake, name, desk);
    let seen: CollabDoc | null = null;
    let last = "";
    /** Notes what each cell that was written since was given, and by whom. */
    const note = (byHand: boolean) => {
        const now = replica.getReplica()!;
        for (const [id, { cells }] of Object.entries(now.sheets)) {
            for (const [key, { text }] of Object.entries(cells)) {
                const had = seen?.sheets[id]?.cells[key]?.text;
                if ((text ?? "") === (had ?? "")) continue;
                if (!text) emptied.add(`${id} ${key}`);
                else if (byHand) {
                    for (const token of tokensIn(text)) typed.add(`${id} ${key} ${token}`);
                }
            }
        }
        seen = now;
    };
    chaos.flow = (ops) => {
        note(false);
        const before = replica.getReplica()!;
        for (const op of ops) replica.recordOp(op);
        note(true);
        useFlowStore
            .getState()
            .applyRemoteRound(projectDoc(replica.getReplica()!, round(), before));
    };
    const it: Computer = {
        name,
        fake,
        doc: new CoEdited(fake, name),
        desk,
        chaos,
        sync: null,
        toasts,
        start: () => {
            it.sync = new Sync(round().id, "hand", fake);
        },
        stop: () => {
            it.sync?.stop();
            it.sync = null;
        },
        status: () => useSpeechSync.getState().status.state,
        by: () => {
            const { status } = useSpeechSync.getState();
            return status.state === "standby" ? status.by : null;
        },
        view: () => useCollabStore.setState({ selfRole: "viewer" }),
        flow: () => replica.getReplica()!,
        takeIn: (theirs) => {
            note(false);
            const before = replica.getReplica()!;
            const names = new Map(flowCells(desk).map(({ id, text }) => [text, id]));
            for (const { text } of applyRemoteDoc(round(), theirs)) {
                for (const token of tokensIn(text ?? "")) chaos.deleted.add(token);
            }
            // The words of a cell and its name can come from two people who each put
            // something in it, and then it is not the line that the doc has.
            for (const { id, text } of flowCells(desk)) {
                if ((names.get(text) ?? id) === id) continue;
                for (const token of tokensIn(text)) chaos.twice.add(token);
            }
            for (const token of overwritten(before, theirs, replica.getReplica()!)) {
                chaos.deleted.add(token);
            }
            seen = replica.getReplica();
            for (const token of forked(desk)) {
                const once = (doc: CollabDoc) => wordsIn(doc).filter((t) => t === token).length < 2;
                if (once(before) && once(theirs)) chaos.twice.add(token);
            }
        },
        load: (loaded, isTyped, numbers) => {
            useFlowStore.setState({ ...(isTyped ? TYPED : DRAWN), ...numbers });
            useFlowStore.getState().loadRound(structuredClone(loaded));
            replica.adoptReplicaActor(name);
            sharing.connected({ me: name, roundId: loaded.id, send });
            note(true);
            chaos.meet();
        },
        met: (other) => {
            rememberRoundPeers(round().id, [other.name]);
            useCollabStore.setState({
                peers: [
                    {
                        endpointId: other.name,
                        name: other.name.toUpperCase(),
                        role: "editor",
                        connectionType: "direct",
                    },
                ],
            });
            sharing.partners([{ id: other.name, name: other.name.toUpperCase(), editor: true }]);
            sharing.met(other.name);
        },
        alone: () => {
            useCollabStore.setState({ peers: [] });
            sharing.partners([]);
        },
        heard: (from, word) => {
            last = JSON.stringify(word);
            sharing.heard(from, structuredClone(word) as never);
        },
        heardOf: (list) => last.includes(`"${list}":["`),
        takeOver: () => {
            it.sync?.goOn();
            sharing.takeOver();
        },
    };
    return it;
}

const wordsIn = (doc: CollabDoc): string[] =>
    Object.values(doc.sheets).flatMap((sheet) =>
        Object.values(sheet.cells).flatMap(({ text, deleted }) =>
            deleted ? [] : tokensIn(text ?? ""),
        ),
    );

/**
 * Words in two cells that do not go by one name or do not say the same, as when two
 * people moved a cell at once, or one moved it and the other reworded it.
 */
function forked(desk: Desk): string[] {
    const found = new Map<string, { ids: (string | undefined)[]; texts: string[] }>();
    for (const { text, marks } of flowCells(desk)) {
        for (const token of tokensIn(text)) {
            const { ids, texts } = found.get(token) ?? { ids: [], texts: [] };
            found.set(token, { ids: [...ids, marks.id], texts: [...texts, text] });
        }
    }
    return [...found].flatMap(([token, { ids, texts }]) => {
        const isFork = new Set(ids).size > 1 || new Set(texts).size > 1 || ids[0] === undefined;
        return ids.length > 1 && isFork ? [token] : [];
    });
}

/** The cells that something was in and is not, and what was typed in which, on either. */
const emptied = new Set<string>();
const typed = new Set<string>();

/**
 * Words two people typed over each other in one cell at once, which keeps one of the
 * two, or that were typed in a cell while it was emptied on the other computer. What
 * ebb puts on the flow is never in a cell that somebody can be typing in, so losing
 * anything to that is not forgiven.
 */
function overwritten(mine: CollabDoc, theirs: CollabDoc, after: CollabDoc): string[] {
    const kept = wordsIn(after);
    return Object.entries(theirs.sheets).flatMap(([id, sheet]) =>
        Object.entries(sheet.cells).flatMap(([key, { text }]) => {
            const other = mine.sheets[id]?.cells[key]?.text;
            const at = `${id} ${key}`;
            if (text === other || ((!text || !other) && !emptied.has(at))) return [];
            const tokens = tokensIn(`${text} ${other}`);
            if (text && other && !tokens.every((token) => typed.has(`${at} ${token}`))) return [];
            // Either can be the one that goes, as the doc may have had the other by then.
            return tokens.some((token) => !kept.includes(token)) ? tokens : [];
        }),
    );
}

export interface Pair {
    a: Computer;
    b: Computer;
    /** What the two share the flow over, and the doc. */
    ebb: Wire;
    cardmirror: Wire;
    dropEbb(): void;
    mendEbb(): void;
    dropDoc(): void;
    mendDoc(): void;
}

/**
 * Two computers with everything between them up. The first hosts the flow and the
 * second joined it.
 */
export async function pairOf(
    round: FlowRound,
    dice: Dice,
    isTyped = false,
    numbers: NumberLook = { speechNumberLine: "argument", argMarker: "" },
): Promise<Pair> {
    emptied.clear();
    typed.clear();
    const delay = () => 20 + dice.upTo(400);
    const ebb = new Wire(delay);
    const cardmirror = new Wire(delay);
    const both: Record<string, Computer> = {};
    const sendTo = (from: string) => (to: string, word: unknown) => {
        const copy = structuredClone(word);
        ebb.send(`${from}>${to}`, () => both[to].heard(from, copy));
    };
    const a = await computer("a", dice, sendTo("a"));
    const setA = await import("@/lib/collab/replica");
    const b = await computer("b", dice, sendTo("b"));
    const setB = await import("@/lib/collab/replica");
    const { joinFlow } = await import("@/lib/speech/syncMemory");
    Object.assign(both, { a, b });
    a.load(round, isTyped, numbers);
    b.load(round, isTyped, numbers);
    joinFlow(round.id);

    // Changes to the flow go out a moment later, several at a time.
    const sharesFlow = (from: Computer, to: Computer) => {
        let due = false;
        const send = () => {
            if (due) return;
            due = true;
            setTimeout(() => {
                due = false;
                const flow = from.flow();
                ebb.send(`${from.name}>${to.name}`, () => to.takeIn(flow));
            }, 16);
        };
        return send;
    };
    const flowFromA = sharesFlow(a, b);
    const flowFromB = sharesFlow(b, a);
    setA.setLocalChangeListener(flowFromA);
    setB.setLocalChangeListener(flowFromB);
    const sharesDoc = (from: Computer, to: Computer) => () => {
        const copy = from.doc.copy();
        cardmirror.send(`${from.name}>${to.name}`, () => to.doc.merge(copy));
    };
    const docFromA = sharesDoc(a, b);
    const docFromB = sharesDoc(b, a);
    a.doc.onChange = docFromA;
    b.doc.onChange = docFromB;

    /** Goes up with each change of the link, so a late notice of an old one is ignored. */
    let run = 0;
    const meet = () => {
        a.met(b);
        b.met(a);
        flowFromA();
        flowFromB();
    };
    meet();
    return {
        a,
        b,
        ebb,
        cardmirror,
        dropEbb: () => {
            if (!ebb.up) return;
            ebb.drop();
            const now = ++run;
            // Neither end hears of it at once, or when the other does.
            for (const end of [a, b]) {
                setTimeout(() => now === run && end.alone(), dice.upTo(8_000));
            }
        },
        mendEbb: () => {
            if (ebb.up) return;
            run++;
            ebb.mend();
            meet();
        },
        dropDoc: () => cardmirror.drop(),
        mendDoc: () => {
            if (cardmirror.up) return;
            cardmirror.mend();
            docFromA();
            docFromB();
        },
    };
}
