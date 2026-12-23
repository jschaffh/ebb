/**
 * Where the file panel was left, for the next time it opens: the file, the line
 * in each file, and the width. Kept in `localStorage` and not in the flow, since
 * it is about this debater's desk and not about the round.
 */

import type { FileEntry } from "@/lib/bridge/live";

const KEY = "ebb:files";

export const PANEL_WIDTH = 360;
export const PANEL_WIDTH_MIN = 280;
export const PANEL_WIDTH_MAX = 560;

/** The most files a line is remembered in. The one opened longest ago goes first. */
const MOST_FILES = 60;

export interface LineMark {
    ref: string;
    /** Which line it was, for when several have the ref or none does any more. */
    at: number;
}

export interface PanelMemory {
    /** The file that was open, if one was. */
    file: Pick<FileEntry, "file" | "name"> | null;
    lines: Record<string, LineMark>;
    width: number;
}

export function panelWidth(width: unknown): number {
    if (typeof width !== "number" || !Number.isFinite(width)) return PANEL_WIDTH;
    return Math.min(PANEL_WIDTH_MAX, Math.max(PANEL_WIDTH_MIN, Math.round(width)));
}

/** What is stored, with anything unreadable in it left out. */
export function readMemory(): PanelMemory {
    const memory: PanelMemory = { file: null, lines: {}, width: PANEL_WIDTH };
    try {
        const stored = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as Partial<PanelMemory>;
        memory.width = panelWidth(stored.width);
        const { file, name } = stored.file ?? {};
        if (typeof file === "string" && typeof name === "string") memory.file = { file, name };
        for (const [key, mark] of Object.entries(stored.lines ?? {})) {
            if (typeof mark?.ref !== "string" || !Number.isInteger(mark.at)) continue;
            memory.lines[key] = { ref: mark.ref, at: mark.at };
        }
    } catch {
        // Unreadable or out of reach. The panel opens as if for the first time.
    }
    return memory;
}

/** Changes what is stored, reading it afresh since another window writes it too. */
export function changeMemory(change: (memory: PanelMemory) => void): void {
    const memory = readMemory();
    change(memory);
    try {
        window.localStorage.setItem(KEY, JSON.stringify(memory));
    } catch {
        // No room or no storage. Only where the panel opens next is lost.
    }
}

export function rememberLine(file: string, mark: LineMark): void {
    changeMemory((memory) => {
        // Taken out first, so the file goes in again as the latest.
        delete memory.lines[file];
        memory.lines[file] = mark;
        const files = Object.keys(memory.lines);
        for (const old of files.slice(0, -MOST_FILES)) delete memory.lines[old];
    });
}

/** The remembered line in an outline read since: the nearest that still has its ref. */
export function findMark(lines: readonly { ref: string }[], { ref, at }: LineMark): number {
    let nearest = -1;
    lines.forEach((line, i) => {
        if (line.ref !== ref) return;
        if (nearest < 0 || Math.abs(i - at) < Math.abs(nearest - at)) nearest = i;
    });
    return nearest >= 0 ? nearest : Math.max(Math.min(at, lines.length - 1), 0);
}
