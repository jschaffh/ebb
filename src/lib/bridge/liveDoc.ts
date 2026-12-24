/**
 * The speech doc, through the live routes of a CardMirror fork that has them:
 * hearing what is in it as it changes, and changing it.
 *
 * As in `live.ts`, the gate is here, so with the integration off nothing is
 * called, and every answer is read rather than trusted. A list of lines that
 * cannot be read is no answer at all: a line left out of it would look like one
 * the debater had deleted.
 */

import type { TextRun } from "@/lib/grid/textRuns";
import type { DocLine } from "@/lib/speech/readDoc";

import { call } from "./cardmirror";
import { cardmirrorLive } from "./enabled";

export interface SpeechDoc {
    id: string;
    title: string;
    /** Whether it cannot be edited right now, as in read mode. */
    locked: boolean;
    /** The same on every computer it is being co-edited on, and absent on its own. */
    shared?: string;
}

/** Why CardMirror cannot be asked, by what would change it. */
export type LiveProblem =
    | "off"
    /** It is not running. */
    | "closed"
    /** It is the usual CardMirror, which has no such routes. */
    | "unsupported"
    /** It is asking the debater whether ebb may. */
    | "consent"
    | "denied"
    /** It is running and did not answer, or not in a way that can be read. */
    | "no-answer";

type Failed<T extends string = LiveProblem> = { ok: false; problem: T };

/** Makes a whole list of changes, or none of it. */
export type DocChange =
    | { do: "text"; id: string; was: string; text: string; runs?: TextRun[] }
    | { do: "insert"; after: string | null; lines: NewLine[] }
    | { do: "insert"; after: string | null; ref: string; ids: string[] }
    | { do: "move"; ids: string[]; after: string | null }
    | { do: "remove"; id: string; stamp?: string };

export interface NewLine {
    id: string;
    kind: DocLine["kind"];
    text: string;
    runs?: TextRun[];
}

export type Watched =
    | { ok: true; rev: number; doc: SpeechDoc; lines: DocLine[] }
    /** Nothing has changed since `rev`. */
    | { ok: true; rev: number; doc: null }
    | Failed<LiveProblem | "no-doc">;

/** Why CardMirror would not make a change. Nothing was changed. */
export type Refusal =
    | "changed"
    | "wrong-doc"
    | "locked"
    | "no-doc"
    | "stale-ref"
    | "files-disabled"
    | "bad-request";

export type Applied =
    /**
     * What each change put in, and what the doc is at now: a list that comes with the
     * same `rev` has only these changes in it since the one before.
     */
    | { ok: true; made: DocLine[][]; rev: number | null }
    | { ok: false; refused: Refusal; at?: number }
    /** It may or may not have happened. The same call asked again says which. */
    | { ok: false; refused: null; problem: LiveProblem };

export interface LiveDocPort {
    /** Which run of CardMirror this is, if it is one that can sync. */
    hello(): Promise<{ ok: true; run: number } | Failed>;
    /**
     * Waits for the doc to differ from what was told at `rev`, or says all of it for
     * null. `hold` is how long CardMirror is to wait, where that is not the usual.
     */
    watch(rev: number | null, hold?: number): Promise<Watched>;
    /** `call` names the request, so that sending it twice does it once. */
    apply(
        doc: string,
        call: string,
        changes: readonly DocChange[],
        undo: boolean,
    ): Promise<Applied>;
}

/** How long CardMirror is asked to hold a watch when nothing changes. */
const HOLD_MS = 20_000;

const asRecord = (value: unknown): Record<string, unknown> =>
    value && typeof value === "object" ? (value as Record<string, unknown>) : {};

const PROBLEMS: Record<string, LiveProblem> = {
    "no-route": "unsupported",
    "not-allowed": "denied",
    "inserts-disabled": "denied",
    unidentified: "denied",
};

const REFUSALS: Record<string, Refusal> = {
    changed: "changed",
    "wrong-doc": "wrong-doc",
    locked: "locked",
    "no-speech-doc": "no-doc",
    "stale-ref": "stale-ref",
    "files-disabled": "files-disabled",
    "bad-request": "bad-request",
};

/** Asks one route. An answer that is not `ok` comes back too, for its error. */
async function ask(
    route: "hello" | "watch" | "apply",
    body: Record<string, unknown> = {},
): Promise<{ ok: true; answer: Record<string, unknown> } | Failed> {
    if (!cardmirrorLive()) return { ok: false, problem: "off" };
    const sent = await call<unknown>("cardmirror_live", { route, body });
    if (!sent.ok) {
        const closed = sent.error === "not-registered" || sent.error === "not-running";
        return { ok: false, problem: closed ? "closed" : "no-answer" };
    }
    const answer = asRecord(sent.value);
    // Before anything else, since a watch says `ok` with this and has no list.
    if (answer.pending === "consent") return { ok: false, problem: "consent" };
    const error = answer.ok === true ? "" : String(answer.error);
    if (Object.hasOwn(PROBLEMS, error)) return { ok: false, problem: PROBLEMS[error] };
    return { ok: true, answer };
}

const KINDS: readonly unknown[] = ["pocket", "hat", "block", "tag", "analytic"];

/** The lines of a list, or null when any of them cannot be read. */
function linesOf(value: unknown): DocLine[] | null {
    if (!Array.isArray(value)) return null;
    const lines: DocLine[] = [];
    for (const entry of value) {
        const { id, kind, text, cite, stamp, source } = asRecord(entry);
        if (typeof id !== "string" || !id || typeof text !== "string") return null;
        if (!KINDS.includes(kind) || typeof stamp !== "string") return null;
        lines.push({
            id,
            kind: kind as DocLine["kind"],
            text,
            stamp,
            source: typeof source === "string" ? source : "",
            ...(typeof cite === "string" && cite && { cite }),
        });
    }
    return lines;
}

const UNREADABLE: Failed = { ok: false, problem: "no-answer" };

export const liveDoc: LiveDocPort = {
    async hello() {
        const asked = await ask("hello");
        if (!asked.ok) return asked;
        const { features, run } = asked.answer;
        if (asked.answer.ok !== true) return UNREADABLE;
        if (!Array.isArray(features) || !features.includes("sync")) {
            return { ok: false, problem: "unsupported" };
        }
        return { ok: true, run: typeof run === "number" ? run : 0 };
    },

    async watch(rev, hold = HOLD_MS) {
        const asked = await ask("watch", { ...(rev !== null && { rev }), wait: hold });
        if (!asked.ok) return asked;
        const { answer } = asked;
        if (answer.error === "no-speech-doc") return { ok: false, problem: "no-doc" };
        if (answer.ok !== true || typeof answer.rev !== "number") return UNREADABLE;
        if (answer.doc === undefined) return { ok: true, rev: answer.rev, doc: null };
        const { id, title, locked, shared } = asRecord(answer.doc);
        const lines = linesOf(answer.lines);
        if (typeof id !== "string" || !id || !lines) return UNREADABLE;
        const doc: SpeechDoc = {
            id,
            title: typeof title === "string" ? title : "",
            locked: locked === true,
            ...(typeof shared === "string" && shared && { shared }),
        };
        return { ok: true, rev: answer.rev, doc, lines };
    },

    async apply(doc, id, changes, undo) {
        const asked = await ask("apply", { doc, call: id, undo, changes });
        if (!asked.ok) return { ...asked, refused: null };
        const { answer } = asked;
        const made = Array.isArray(answer.made) ? answer.made.map(linesOf) : null;
        if (answer.ok === true && made?.every((lines) => lines !== null)) {
            return { ok: true, made, rev: typeof answer.rev === "number" ? answer.rev : null };
        }
        const error = String(answer.error);
        if (answer.ok !== true && Object.hasOwn(REFUSALS, error)) {
            const { at } = answer;
            return { ok: false, refused: REFUSALS[error], ...(typeof at === "number" && { at }) };
        }
        return { ...UNREADABLE, refused: null };
    },
};
