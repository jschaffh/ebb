/**
 * What ebb can read of a cell ebb+ wrote.
 *
 * The two share files and rounds, and each keeps to its own idea of what a cell
 * may carry. ebb refuses a flow file for one cell it cannot read, and in a live
 * round drops all of that cell's marks, so what leaves here has to fit ebb as it
 * was released and not only the parser beside this file.
 */

import type { CollabDoc } from "@/lib/collab/types";
import type { CellMeta, FlowRound } from "@/lib/model/flow";

/**
 * Which app knows each mark, and the only place that says so. A mark in neither
 * column does not compile. When a release of ebb takes one up, its word here
 * becomes "ebb" and the mark travels like bold does; `test/compat` fails on a
 * mark that says "plus" once ebb knows it.
 */
const KNOWN_TO: Record<keyof CellMeta, "ebb" | "plus"> = {
    bold: "ebb",
    highlight: "ebb",
    card: "ebb",
    group: "ebb",
    kicked: "ebb",
    extended: "ebb",
    answers: "ebb",
    // ebb hands a source back as it got it, so `ref` inside one is safe there.
    source: "ebb",
    starred: "plus",
    dropped: "plus",
    impact: "plus",
    kind: "plus",
    id: "plus",
    replyTo: "plus",
    extendOf: "plus",
    num: "plus",
    mark: "plus",
    block: "plus",
    runs: "plus",
};

/** The marks only ebb+ knows. ebb erases them whenever it restyles a cell. */
export const PLUS_MARKS: readonly string[] = Object.keys(KNOWN_TO).filter(
    (mark) => KNOWN_TO[mark as keyof CellMeta] === "plus",
);

/** Whether a cell can have such a mark at all, whichever app knows it. */
export const isKnownMark = (mark: string): boolean => Object.hasOwn(KNOWN_TO, mark);

/** A cell's marks split into what ebb knows and what it does not. */
export function split<T extends Record<string, unknown>>(marks: T): { shared: T; own: T } {
    const own: Record<string, unknown> = {};
    const shared: Record<string, unknown> = { ...marks };
    for (const mark of PLUS_MARKS) {
        if (!Object.hasOwn(shared, mark)) continue;
        own[mark] = shared[mark];
        delete shared[mark];
    }
    return { shared: shared as T, own: own as T };
}

/** The record with each value changed, or the same one when none was. */
export function mapValues<T>(from: Record<string, T>, change: (value: T, key: string) => T) {
    let changed = false;
    const entries = Object.entries(from).map(([key, value]): [string, T] => {
        const next = change(value, key);
        changed ||= next !== value;
        return [key, next];
    });
    return changed ? Object.fromEntries(entries) : from;
}

/**
 * The marks with a key on their source. A source with no key is an item no app
 * sent, which ebb+ says by leaving the key empty: ebb 1.9.2 makes such sources
 * without one, and refuses to read them back.
 */
export function withSourceKey<T extends Record<string, unknown> | CellMeta>(marks: T): T {
    const source = marks.source as Record<string, unknown> | null | undefined;
    if (typeof source !== "object" || source === null || Array.isArray(source)) return marks;
    return source.key === undefined || source.key === null
        ? { ...marks, source: { ...source, key: "" } }
        : marks;
}

/** The round with nothing in it that would keep ebb from opening the file. */
export function readableByEbb(round: FlowRound): FlowRound {
    let changed = false;
    const sheets = round.sheets.map((sheet) => {
        const meta = sheet.meta && mapValues(sheet.meta, withSourceKey);
        if (meta === sheet.meta) return sheet;
        changed = true;
        return { ...sheet, meta };
    });
    return changed ? { ...round, sheets } : round;
}

/**
 * As `readableByEbb`, for the replica kept beside a file. The two are repaired
 * alike or the sheet reads as drift. No stamp moves: what the marks say is
 * unchanged, and a new stamp would win over a partner's later restyle.
 */
export function readableDoc(doc: CollabDoc): CollabDoc {
    const sheets = mapValues(doc.sheets, (sheet) => {
        const cells = mapValues(sheet.cells, (cell) => {
            const meta = withSourceKey(cell.meta);
            return meta === cell.meta ? cell : { ...cell, meta };
        });
        return cells === sheet.cells ? sheet : { ...sheet, cells };
    });
    return sheets === doc.sheets ? doc : { ...doc, sheets };
}
