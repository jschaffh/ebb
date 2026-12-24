/**
 * The debater's files, through the live routes of a CardMirror fork that has
 * them. The wire contract is `reference-docs/live-bridge.md` in that fork.
 *
 * As with the older routes in `cardmirror.ts`, the Rust host owns the
 * transport. Every answer is another program's, so its shape is read and not
 * trusted, and every failure is a value that names what the debater can do.
 */

import { APP_NAME } from "@/lib/plus/brand";

import { call, type BridgeFailure } from "./cardmirror";
import { cardmirrorLive } from "./enabled";

export interface FileEntry {
    /** Names the file to CardMirror. Handed back as it came, and never read. */
    file: string;
    name: string;
    /** Where the file is inside its search folder, or empty at the top of it. */
    folder: string;
    modified: number;
    pinned: boolean;
}

const LINE_KINDS = ["pocket", "hat", "block", "tag", "analytic"] as const;

export type LineKind = (typeof LINE_KINDS)[number];

/** One heading of a file. What is under it is every deeper line that follows. */
export interface OutlineLine {
    /**
     * Names the heading to CardMirror. Two headings of a Word file can share
     * one, when they say the same thing over the same cards.
     */
    ref: string;
    level: number;
    kind: LineKind;
    text: string;
    cite?: string;
}

/** Why there are no files to show, by what would change it. */
export type FileProblem =
    | "off"
    | "closed"
    | "unsupported"
    | "files-disabled"
    | "no-folders"
    | "no-file"
    | "no-window"
    | "consent"
    | "denied"
    | "no-answer";

export type FileAnswer<T> = { ok: true; value: T } | { ok: false; problem: FileProblem };

/** What to tell the debater. The integration being off shows nothing at all. */
export const PROBLEM_TEXT: Record<Exclude<FileProblem, "off">, string> = {
    closed: "Open CardMirror to see your files.",
    unsupported: `This CardMirror can't share its file list with ${APP_NAME}.`,
    "files-disabled": "Allow file search for other apps in CardMirror's settings.",
    "no-folders": "Add a search folder in CardMirror's settings.",
    "no-file": "CardMirror can't open that file. It may have been moved or deleted.",
    "no-window": "Open a window in CardMirror to see your files.",
    consent: "Click Always Allow in CardMirror to see your files.",
    denied: `CardMirror is blocking ${APP_NAME}. Allow it under External apps in its settings.`,
    "no-answer": "CardMirror did not answer. Press Enter to try again.",
};

const TRANSPORT: Record<BridgeFailure, FileProblem> = {
    "not-registered": "closed",
    "not-running": "closed",
    timeout: "no-answer",
    "bad-response": "no-answer",
    unsupported: "off",
};

const REFUSAL: Record<string, FileProblem> = {
    // The host's own word for a CardMirror that answers 404.
    "no-route": "unsupported",
    "files-disabled": "files-disabled",
    "no-folders": "no-folders",
    "no-file": "no-file",
    "no-window": "no-window",
    "not-allowed": "denied",
    "inserts-disabled": "denied",
    unidentified: "denied",
};

const asRecord = (value: unknown): Record<string, unknown> =>
    value && typeof value === "object" ? (value as Record<string, unknown>) : {};

const asText = (value: unknown): string => (typeof value === "string" ? value : "");

/** Asks one route. The gate is here, so with the integration off nothing is called. */
async function ask(
    route: "hello" | "files" | "outline",
    body: Record<string, unknown> = {},
): Promise<FileAnswer<Record<string, unknown>>> {
    if (!cardmirrorLive()) return { ok: false, problem: "off" };
    const sent = await call<unknown>("cardmirror_live", { route, body });
    if (!sent.ok) return { ok: false, problem: TRANSPORT[sent.error] };
    const answer = asRecord(sent.value);
    if (answer.ok === true) return { ok: true, value: answer };
    // Named before the error, which reads as a refusal while the question is
    // still on screen in CardMirror.
    if (answer.pending === "consent") return { ok: false, problem: "consent" };
    const error = asText(answer.error);
    return { ok: false, problem: Object.hasOwn(REFUSAL, error) ? REFUSAL[error] : "no-answer" };
}

/**
 * Whether the CardMirror that is running shares its files. Ask this first: the
 * usual one does not know these routes, and hears nothing more from ebb. The
 * host remembers the answer for as long as that CardMirror runs.
 */
export async function sharesFiles(): Promise<FileAnswer<true>> {
    const hello = await ask("hello");
    if (!hello.ok) return hello;
    const { features } = hello.value;
    return Array.isArray(features) && features.includes("files")
        ? { ok: true, value: true }
        : { ok: false, problem: "unsupported" };
}

/** Reads a list out of an answer. An entry that cannot be read is left out. */
function listOf<T>(value: unknown, read: (entry: Record<string, unknown>) => T | null): T[] {
    if (!Array.isArray(value)) return [];
    return value.flatMap((entry) => read(asRecord(entry)) ?? []);
}

/** CardMirror's own file search. No words asks for the pinned files, then recent ones. */
export async function findFiles(query: string, limit: number): Promise<FileAnswer<FileEntry[]>> {
    const answer = await ask("files", { query, limit });
    if (!answer.ok) return answer;
    const files = listOf<FileEntry>(answer.value.files, (entry) => {
        const [file, name] = [asText(entry.file), asText(entry.name)];
        if (!file || !name) return null;
        return {
            file,
            name,
            folder: asText(entry.folder),
            modified: typeof entry.modified === "number" ? entry.modified : 0,
            pinned: entry.pinned === true,
        };
    });
    return { ok: true, value: files };
}

/** Every heading in a file, top to bottom. */
export async function fileOutline(file: string): Promise<FileAnswer<OutlineLine[]>> {
    const answer = await ask("outline", { file });
    if (!answer.ok) return answer;
    const lines = listOf<OutlineLine>(answer.value.lines, (entry) => {
        const ref = asText(entry.ref);
        const kind = LINE_KINDS.find((known) => known === entry.kind);
        const { level } = entry;
        if (!ref || !kind || typeof level !== "number" || !Number.isInteger(level)) return null;
        const cite = asText(entry.cite);
        return { ref, level, kind, text: asText(entry.text), ...(cite && { cite }) };
    });
    return { ok: true, value: lines };
}
