/**
 * What the file panel shows of a file's outline, and what each key does to it.
 *
 * An outline is a flat list of lines, each at a level, and what is under a line
 * is every deeper one that follows. The depth buttons say how far down it is
 * open to begin with, and a line opened or closed by hand is an exception to
 * that. A filter shows the lines with its words, under the headings above them.
 */

import type { OutlineLine } from "@/lib/bridge/live";

/** Down to pockets, hats, blocks, or everything. These are the lines' own levels. */
export type Depth = 1 | 2 | 3 | 4;

export const DEPTHS: readonly { depth: Depth; label: string; name: string }[] = [
    { depth: 1, label: "POC", name: "down to pockets" },
    { depth: 2, label: "HAT", name: "down to hats" },
    { depth: 3, label: "BLK", name: "down to blocks" },
    { depth: 4, label: "All", name: "everything" },
];

/** A file's outline, with what is asked of it on every key worked out once. */
export interface Outline {
    lines: readonly OutlineLine[];
    /** Per line, the line it is under, or -1. */
    parents: readonly number[];
    /** Per line, the first line after everything under it. */
    ends: readonly number[];
    /** Per line, what a filter looks through. */
    words: readonly string[];
    /** The shallowest level in the file, which need not have pockets. */
    top: number;
}

export function readOutline(lines: readonly OutlineLine[]): Outline {
    const parents: number[] = [];
    const ends = lines.map(() => lines.length);
    const above: number[] = [];
    lines.forEach(({ level }, i) => {
        while (above.length > 0 && lines[above[above.length - 1]].level >= level) {
            ends[above.pop()!] = i;
        }
        parents.push(above.length > 0 ? above[above.length - 1] : -1);
        above.push(i);
    });
    return {
        lines,
        parents,
        ends,
        words: lines.map(({ text, cite }) => `${text} ${cite ?? ""}`.toLowerCase()),
        top: lines.reduce((least, { level }) => Math.min(least, level), Infinity),
    };
}

/** What decides which lines are on screen. */
export interface Shown {
    depth: Depth;
    /** The lines opened and closed by hand. */
    opened: ReadonlyMap<number, boolean>;
    filter: string;
}

export interface PanelRow {
    /** Which line of the outline it is. */
    index: number;
    indent: number;
    /** Whether anything under it shows. Null for a line with nothing under it. */
    open: boolean | null;
    /** Whether everything right under it shows. */
    whole: boolean;
}

const wordsIn = (filter: string) => filter.toLowerCase().split(/\s+/).filter(Boolean);

const matches = (outline: Outline, index: number, words: readonly string[]) =>
    words.every((word) => outline.words[index].includes(word));

export function panelRows(outline: Outline, { depth, opened, filter }: Shown): PanelRow[] {
    const { lines, parents, ends, top } = outline;
    const words = wordsIn(filter);
    const wanted = lines.map(() => false);
    if (words.length === 0) {
        const limit = Math.max(depth, top);
        lines.forEach(({ level }, i) => (wanted[i] = level <= limit));
    } else {
        for (let i = lines.length - 1; i >= 0; i--) {
            // Bottom up, so a heading has heard from everything under it.
            wanted[i] ||= matches(outline, i, words);
            if (wanted[i] && parents[i] >= 0) wanted[parents[i]] = true;
        }
    }

    const rows: PanelRow[] = [];
    const rowOf = new Map<number, PanelRow>();
    lines.forEach(({ level }, index) => {
        const parent = parents[index];
        const above = rowOf.get(parent);
        if (parent >= 0 && !above) return;
        const by = opened.get(parent);
        if (by === false || (!wanted[index] && by !== true)) {
            if (above) above.whole = false;
            return;
        }
        if (above) above.open = true;
        const leaf = ends[index] === index + 1;
        const row = { index, indent: level - top, open: leaf ? null : false, whole: true };
        rows.push(row);
        rowOf.set(index, row);
    });
    return rows;
}

// --- Opening and closing ---------------------------------------------------------

type Opened = Shown["opened"];

/** Shows everything right under a line. The same map back means nothing changed. */
export function openLine(row: PanelRow, { opened }: Shown): Opened {
    if (row.open === null || row.whole) return opened;
    return new Map(opened).set(row.index, true);
}

export function closeLine(row: PanelRow, { opened }: Shown): Opened {
    return row.open ? new Map(opened).set(row.index, false) : opened;
}

/** Opens every line above one, so that it shows. */
export function revealLine(outline: Outline, shown: Shown, index: number): Opened {
    if (panelRows(outline, shown).some((row) => row.index === index)) return shown.opened;
    const opened = new Map(shown.opened);
    for (let at = outline.parents[index]; at >= 0; at = outline.parents[at]) opened.set(at, true);
    return opened;
}

// --- Moving ------------------------------------------------------------------------

export interface Step {
    by: 1 | -1;
    /** To the next block, past everything between. */
    blocks?: boolean;
}

const rowAt = (rows: readonly PanelRow[], index: number) =>
    rows.findIndex((row) => row.index === index);

/** The line a step from `index` lands on, which is itself where there is no other. */
export function stepRow(
    outline: Outline,
    rows: readonly PanelRow[],
    index: number,
    { by, blocks }: Step,
): number {
    for (let at = rowAt(rows, index) + by; at >= 0 && at < rows.length; at += by) {
        if (!blocks || outline.lines[rows[at].index].kind === "block") return rows[at].index;
    }
    return index;
}

/**
 * The line to be on when `index` may no longer show: itself, the nearest heading
 * above it that does, or the first line. Null when there are no lines.
 */
export function keepInView(
    outline: Outline,
    rows: readonly PanelRow[],
    index: number,
): number | null {
    for (let at = index; at >= 0; at = outline.parents[at] ?? -1) {
        if (rowAt(rows, at) >= 0) return at;
    }
    return rows[0]?.index ?? null;
}

/** The first line with the filter's words, rather than a heading kept above one. */
export function firstMatch(
    outline: Outline,
    rows: readonly PanelRow[],
    filter: string,
): number | null {
    const words = wordsIn(filter);
    return rows.find(({ index }) => matches(outline, index, words))?.index ?? null;
}

// --- Keys ---------------------------------------------------------------------------

export type PanelAction =
    | ({ do: "step" } & Step)
    | { do: "open" | "close" }
    | { do: "depth"; to: Depth }
    /** Opens the file, or puts the line on the flow. */
    | { do: "enter" }
    /** Back to the grid, with the panel left open. */
    | { do: "flow" }
    /** Back to the file list, and from there out of the panel. */
    | { do: "back" };

/** The parts of a key event the panel reads. */
export interface KeyPress {
    key: string;
    code: string;
    metaKey: boolean;
    ctrlKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
    isComposing?: boolean;
}

const PLAIN: Record<string, PanelAction> = {
    ArrowDown: { do: "step", by: 1 },
    ArrowUp: { do: "step", by: -1 },
    ArrowRight: { do: "open" },
    ArrowLeft: { do: "close" },
    Enter: { do: "enter" },
    Tab: { do: "flow" },
    Escape: { do: "back" },
};

/** What a key does, or null for one that is the filter's or the app's. */
export function panelKey(e: KeyPress, mac: boolean): PanelAction | null {
    if (e.isComposing || e.shiftKey) return null;
    const mod = mac ? e.metaKey : e.ctrlKey;
    if (mac ? e.ctrlKey : e.metaKey) return null;
    if (e.altKey) {
        // By the key and not the character, which Option changes on a Mac.
        const digit = /^Digit([1-4])$/.exec(e.code);
        return digit && !mod ? { do: "depth", to: Number(digit[1]) as Depth } : null;
    }
    if (mod) {
        if (e.key === "ArrowDown") return { do: "step", by: 1, blocks: true };
        if (e.key === "ArrowUp") return { do: "step", by: -1, blocks: true };
        return null;
    }
    return Object.hasOwn(PLAIN, e.key) ? PLAIN[e.key] : null;
}
