/**
 * Finding which line of the doc each cell already is, and naming the cells that
 * are none.
 *
 * A cell and its line share an id, and the id is on the cell, so it can be lost:
 * two people marking one cell at once keep one set of marks, a cell can be cut
 * and pasted as text, and ebb can stop before a name it gave has been saved. A
 * cell that lost its name would go in the doc a second time. So before one is
 * given a new name, it is looked for among the lines that no cell has.
 */

import type { CollabOp } from "@/lib/collab/ops";
import { sortedSheets, type CellMeta, type FlowRound } from "@/lib/model/flow";

import { kindOf, labelled, oneLine, textInDoc } from "./cellLine";
import { headingKey, isUuid, madeFor, newCellId, numberIn, uuidFrom } from "./lineIds";
import type { DocLine } from "./readDoc";
import { cellsOn, type CellLine, type SpeechLine, type SpeechSettings } from "./speechLines";
import { columnOf } from "./speechNumbers";
import type { Vanished } from "./syncMemory";
import { reworks } from "./wording";

/** A line of the doc that no cell has, and the page it is on where the doc says. */
interface Unclaimed {
    id: string;
    kind: string;
    text: string;
    page: string | null;
    /** The number of the answer it is under in the doc, where that says one. */
    num?: string;
    /** Whether it is under a hat that is no page of the flow. */
    isApart?: boolean;
}

/** The sheets a speech has a column on, in the order they are listed. */
export const pagesFor = (round: FlowRound, speechId: string) =>
    sortedSheets(round).filter((sheet) => columnOf(round, sheet, speechId) !== null);

const alike = (a: string, b: string) => oneLine(a).toLowerCase() === oneLine(b).toLowerCase();

/**
 * The hats a doc already has for pages of the flow. One counts by its name, or
 * by what is under it, and only for a page that has no hat of ebb's there.
 */
export function hatsFor(
    round: FlowRound,
    speechId: string,
    doc: readonly DocLine[],
    known: readonly SpeechLine[],
    names: Readonly<Record<string, string>>,
): Record<string, string> {
    const found: Record<string, string> = {};
    const here = new Set(doc.map(({ id }) => id));
    const pageOf = new Map(known.filter(({ role }) => !role).map(({ id, page }) => [id, page]));
    const taken = new Set([...known.map(({ id }) => id), ...Object.values(names)]);
    for (const { id: page, title } of pagesFor(round, speechId)) {
        const key = headingKey("hat", page);
        if (here.has(names[key] ?? uuidFrom(key))) continue;
        const at = doc.findIndex(({ id, kind, text }, i) => {
            if (kind !== "hat" || taken.has(id)) return false;
            if (alike(text, title)) return true;
            const next = doc.findIndex(
                (line, n) => n > i && (line.kind === "hat" || line.kind === "pocket"),
            );
            const under = doc.slice(i + 1, next === -1 ? undefined : next);
            return under.some((line) => pageOf.get(line.id) === page);
        });
        if (at === -1) continue;
        found[key] = doc[at].id;
        taken.add(doc[at].id);
    }
    return found;
}

/**
 * The headings and number lines a doc already has that say just what ebb would
 * put there. A computer that has no memory of the doc finds its answers by these.
 */
export function headingsFor(
    lines: readonly SpeechLine[],
    doc: readonly DocLine[],
    pages: ReadonlyMap<string, string | null>,
): Record<string, string> {
    const found: Record<string, string> = {};
    const here = new Set(doc.map(({ id }) => id));
    const mine = new Set(lines.map(({ id }) => id));
    const free = doc.filter(({ id }) => !mine.has(id));
    for (const { id, role, parent, page, kind, text } of lines) {
        if (!role || role === "hat" || here.has(id)) continue;
        const at = free.findIndex(
            (line) =>
                line.kind === kind &&
                oneLine(line.text) === text &&
                (pages.get(line.id) ?? page) === page,
        );
        if (at === -1) continue;
        found[headingKey(role, parent)] = free[at].id;
        free.splice(at, 1);
    }
    return found;
}

/**
 * Headings in the doc that ebb put there and does not remember, as when it
 * stopped before it heard that they went in. Whose each is comes from its id,
 * which is worked out from a cell's, where that cell is still anywhere. Where it
 * is not, the number it says is what is left to go by. `otherwise` is the page of
 * one the doc has under no hat and beside nothing that is on a page.
 */
export function strayHeadings(
    doc: readonly DocLine[],
    cells: readonly SpeechLine[],
    known: ReadonlySet<string>,
    pages: ReadonlyMap<string, string | null>,
    otherwise: string | null,
): SpeechLine[] {
    const unknown = doc.filter(({ id }) => !known.has(id) && madeFor(id) === "heading");
    if (unknown.length === 0) return [];
    const ids = new Set([...cells, ...doc].map(({ id }) => id));
    const owner = new Map(
        [...ids].flatMap((id) =>
            (["head", "num"] as const).map((role) => [uuidFrom(headingKey(role, id)), id] as const),
        ),
    );
    const pageOf = new Map(cells.map(({ id, page }) => [id, page]));
    const beside = (at: number) =>
        [...doc.slice(at), ...doc.slice(0, at).reverse()]
            .map((line) => pageOf.get(line.id))
            .find((page) => page !== undefined);
    return unknown.flatMap(({ id, kind, text: raw }): SpeechLine[] => {
        if (kind !== "block" && kind !== "analytic") return [];
        const text = oneLine(raw);
        const num = numberIn(text)?.[1];
        const own = owner.get(id);
        const page =
            (own && pageOf.get(own)) ??
            pages.get(id) ??
            beside(doc.findIndex((line) => line.id === id)) ??
            otherwise;
        if (!page) return [];
        const parent = own ?? uuidFrom(num ? `lost:${page}:${num}` : `lost:${id}`);
        const role = kind === "block" ? "head" : "num";
        return [{ id, parent, page, kind, role, text, made: text, ...(num && { num }) }];
    });
}

/** The page each line of the doc is on, going by the hats that are pages. */
export function pagesIn(
    round: FlowRound,
    speechId: string,
    names: ReadonlyMap<string, string>,
    doc: readonly DocLine[],
): Map<string, string | null> {
    const hats = hatsOf(round, speechId, names);
    let page: string | null = null;
    return new Map(
        doc.map(({ id, kind }) => {
            if (kind === "hat" || kind === "pocket") page = hats.get(id) ?? null;
            return [id, page] as const;
        }),
    );
}

/** The page each hat of ebb's is for, by the hat's id. */
function hatsOf(round: FlowRound, speechId: string, names: ReadonlyMap<string, string>) {
    return new Map(
        pagesFor(round, speechId).map(({ id }) => {
            const key = headingKey("hat", id);
            return [names.get(key) ?? uuidFrom(key), id] as const;
        }),
    );
}

export interface Naming {
    round: FlowRound;
    speechId: string;
    settings: SpeechSettings;
    agreed: readonly SpeechLine[];
    doc: readonly DocLine[];
    /**
     * Whether any line of the doc can be a cell that has no name, and not only
     * one both apps had. That is so when the two are first put side by side, and
     * would later take a line that only says the same thing for the cell.
     */
    first: boolean;
    /** Whether the two were ever side by side before, so what ebb made there was made here. */
    met: boolean;
    /**
     * Whether another computer has been putting lines in the doc for this flow. One
     * of those can be for a cell here whose name has not arrived, and then the cell
     * was moved. Only a line of some length is taken for it, since two short ones
     * can well say the same and be two.
     */
    apart?: boolean;
    /** Cells to leave with no name for now. */
    skip?: (cell: CellLine) => boolean;
    /** A name for a cell, from where it is. `again` counts the ones already used. */
    derive(cell: CellLine, again: number): string;
    /** Lines ebb knows went from the flow, so a new cell in the same place is not one. */
    past: ReadonlySet<string>;
    /** Lines whose cells are gone and that are still in the doc, for a cell put back. */
    kept?: readonly SpeechLine[];
    /** Lines that went from the doc a while ago, which can be pasted there yet. */
    vanished?: Readonly<Record<string, Vanished>>;
}

/**
 * The number of the answer each line of the doc is under, and whether the hat over it
 * is one that ebb does not know.
 */
function answersIn(
    doc: readonly DocLine[],
    known: ReadonlySet<string>,
): Map<string, Pick<Unclaimed, "num" | "isApart">> {
    let num: string | undefined;
    let isApart = false;
    return new Map(
        doc.map(({ id, kind, text }) => {
            if (kind === "hat" || kind === "pocket") {
                num = undefined;
                isApart = !known.has(id);
            } else if (kind !== "tag") num = numberIn(oneLine(text))?.[1] ?? num;
            return [id, { isApart, ...(num && { num }) }] as const;
        }),
    );
}

/** How many words it takes for two lines that say the same to be one. */
const ONE_LINE_WORDS = 3;

const isLong = (text: string) => oneLine(text).split(" ").length >= ONE_LINE_WORDS;

/** What a cell's line says. */
export const sayingOf = ({ label, text, marks, head }: CellLine) =>
    labelled(label, textInDoc(text, marks, head));

/** How many names one place on the flow is given before they stop being worked out. */
const MOST_NAMES = 50;

/** The ops that give every cell of the speech a name, and no two the same one. */
export function nameCells(naming: Naming): CollabOp[] {
    const { round, speechId, settings, agreed, doc, first, met, skip, derive, past } = naming;
    const onFlow = new Set<string>();
    const pointedAt = new Set<string>();
    for (const sheet of round.sheets) {
        for (const { id, replyTo, extendOf } of Object.values(sheet.meta)) {
            if (id) onFlow.add(id);
            for (const to of [replyTo, extendOf]) if (to) pointedAt.add(to);
        }
    }
    const inDoc = new Map(doc.map((line) => [line.id, line]));
    const known = new Set(agreed.map(({ id }) => id));
    const elsewhere = ({ id, text }: DocLine) =>
        madeFor(id) === "cell" && !past.has(id) && isLong(text);
    const names = settings.names ?? new Map<string, string>();
    const pages = pagesIn(round, speechId, names, doc);
    const own = new Set([...names.values(), ...hatsOf(round, speechId, names).keys()]);
    const kept = naming.kept ?? [];
    for (const { id } of kept) known.add(id);
    const under = answersIn(doc, own);
    const free: Unclaimed[] = [
        ...[...agreed, ...kept]
            .filter(({ id, role }) => !role && !onFlow.has(id))
            .map(({ id, kind, text, page }) => ({ id, kind, text, page })),
        ...doc
            .filter((line) => first || (naming.apart && elsewhere(line)))
            .filter(({ id, kind }) => kind !== "hat" && kind !== "pocket" && !own.has(id))
            .filter(({ id }) => madeFor(id) !== "heading")
            .filter(({ id }) => !known.has(id) && !onFlow.has(id))
            .map(({ id, kind, text }) => ({
                id,
                kind,
                text: oneLine(text),
                page: pages.get(id) ?? null,
                ...under.get(id),
            })),
    ].filter(({ text }) => text !== "");
    // A line that is still in the doc is worth more than one that is in neither.
    free.sort((a, b) => Number(inDoc.has(b.id)) - Number(inDoc.has(a.id)));

    const refs = new Map(agreed.map(({ id, ref }) => [id, ref]));
    /** Another card since put in its place, which cannot go under the line of the first. */
    const swapped = ({ marks }: CellLine) => {
        const was = marks.id && refs.get(marks.id);
        return Boolean(was && marks.source?.ref && marks.source.ref !== was);
    };
    const unnamed: CellLine[] = [];
    const seen = new Set<string>();
    for (const sheet of round.sheets.filter(({ id }) => settings.pages.has(id))) {
        for (const cell of cellsOn(round, sheet, speechId, settings.numbers).cells) {
            const { id } = cell.marks;
            // A cell named by an answer to it can still be a line the doc has.
            // CardMirror gives some lines an id it would not take from anybody else, so
            // one that is not in the doc now could never be put in it under that.
            const usable = id && (inDoc.has(id) || isUuid(id));
            const settledName =
                usable && (!first || inDoc.has(id) || known.has(id) || pointedAt.has(id));
            if (settledName && !seen.has(id) && !swapped(cell)) seen.add(id);
            else if (!skip?.(cell)) unnamed.push(cell);
        }
    }

    const wasOurs = (id: string) => known.has(id) || (met && madeFor(id) === "cell");
    const claim = (cell: CellLine): string | null => {
        const text = sayingOf(cell);
        const kind = kindOf(cell.marks);
        // Debaters write the same few words under one argument after another. A line that
        // came to be in the doc by itself is only the cell's where it can hardly be
        // another, since taking two for one loses one of them.
        const isIt = ({ id, num, isApart }: Unclaimed) => {
            if (wasOurs(id)) return true;
            if (!isLong(text) && (met || isApart)) return false;
            return !num || !cell.num || num === cell.num || (isLong(text) && !met);
        };
        const fits = (line: Unclaimed) =>
            line.text === text && (line.page === null || line.page === cell.sheetId) && isIt(line);
        const at = [
            free.findIndex((line) => fits(line) && line.kind === kind),
            free.findIndex(fits),
            // Reworded where it is and unnamed on the way, as when a partner did both
            // before hearing of the name.
            free.findIndex(
                (line) =>
                    line.id === derive(cell, 0) &&
                    line.kind === kind &&
                    (naming.apart || (known.has(line.id) && reworks(text, line.text))),
            ),
            // Moved to another page and unnamed on the way.
            free.findIndex((line) => line.text === text && line.kind === kind && wasOurs(line.id)),
        ].find((i) => i !== -1);
        return at === undefined ? null : free.splice(at, 1)[0].id;
    };
    // A name is never used again, since an undo in the doc can bring its line back.
    const vanished = naming.vanished ?? {};
    const taken = new Set([
        ...[...onFlow, ...known, ...past, ...inDoc.keys()],
        ...Object.keys(vanished),
    ]);
    /** The names that cells had and are getting another for. */
    const renamed = new Map<string, string>();
    const named = unnamed.flatMap((cell) => {
        const claimed = claim(cell);
        const current = cell.marks.id;
        const usable = current && (inDoc.has(current) || isUuid(current));
        if (!claimed && usable && !seen.has(current) && !swapped(cell)) {
            seen.add(current);
            return [];
        }
        // The same name for the same place, and nothing known to have become of it: it
        // was given to this cell, and ebb stopped before that was saved, or a partner's
        // computer gave it and that has not arrived.
        // One that says something else was put there since, and is a line of its own.
        const given = (id: string) => {
            if ([onFlow, known, past, seen].some((s) => s.has(id))) return false;
            const said = sayingOf(cell);
            const isIt = (line: string) =>
                line === said || Boolean(naming.apart && !cell.marks.source?.ref);
            const line = inDoc.get(id);
            if (line) return isIt(oneLine(line.text));
            const was = vanished[id];
            return was !== undefined && [was.line.text, ...(was.or ?? [])].some(isIt);
        };
        let id = claimed ?? derive(cell, 0);
        // The next one is worked out as well, so another computer comes to the same.
        for (let n = 1; !claimed && taken.has(id) && !given(id); n++) {
            id = n < MOST_NAMES ? derive(cell, n) : newCellId();
        }
        taken.add(id);
        seen.add(id);
        if (current && !usable) renamed.set(current, id);
        const { sheetId, col, row, marks } = cell;
        return [{ sheetId, col, row, meta: { ...marks, id } }];
    });
    const done = new Set(named.map(({ sheetId, row, col }) => `${sheetId} ${row},${col}`));
    return [
        ...named.map(({ meta, ...at }): CollabOp => ({
            kind: "cellMeta",
            ...at,
            meta: relinked(meta, renamed) ?? meta,
        })),
        ...relinkOps(round, renamed, (sheetId, at) => !done.has(`${sheetId} ${at}`)),
    ];
}

/** A cell's marks with its links to cells that go by another name now, or null for none. */
function relinked(marks: CellMeta, renamed: ReadonlyMap<string, string>): CellMeta | null {
    const links = (["replyTo", "extendOf"] as const).flatMap((key) => {
        const to = marks[key] && renamed.get(marks[key]);
        return to ? [[key, to]] : [];
    });
    return links.length > 0 ? { ...marks, ...Object.fromEntries(links) } : null;
}

function relinkOps(
    round: FlowRound,
    renamed: ReadonlyMap<string, string>,
    isWanted: (sheetId: string, at: string) => boolean = () => true,
): CollabOp[] {
    if (renamed.size === 0) return [];
    return round.sheets.flatMap(({ id: sheetId, meta }) =>
        Object.entries(meta).flatMap(([at, marks]): CollabOp[] => {
            const next = isWanted(sheetId, at) && relinked(marks, renamed);
            if (!next) return [];
            const [row, col] = at.split(",").map(Number);
            return [{ kind: "cellMeta", sheetId, col, row, meta: next }];
        }),
    );
}

/** The ops that give a cell the name its line has in the doc by now. */
export function renameCell(round: FlowRound, from: string, to: string): CollabOp[] {
    const cells = round.sheets.flatMap(({ id: sheetId, meta }) =>
        Object.entries(meta).flatMap(([at, marks]): CollabOp[] => {
            if (marks.id !== from) return [];
            const [row, col] = at.split(",").map(Number);
            return [{ kind: "cellMeta", sheetId, col, row, meta: { ...marks, id: to } }];
        }),
    );
    return cells.length > 0 ? [...cells, ...relinkOps(round, new Map([[from, to]]))] : [];
}

/**
 * The ops that leave each name on one cell. Two have the same one when two
 * computers each put the same line of the doc on a flow they share, or each moved
 * the same cell, or typed over it. A cell goes only when what it says is on the one
 * that keeps the name, word for word or as that one's words before they were
 * changed, which are the ones in the doc or the ones last `agreed` on. Any other
 * stays, and gets a name of its own.
 */
export function oneOfEach(
    round: FlowRound,
    speechId: string,
    settings: SpeechSettings,
    doc: readonly DocLine[],
    agreed: readonly SpeechLine[],
): CollabOp[] {
    const cells = new Map<string, CellLine[]>();
    for (const sheet of pagesFor(round, speechId)) {
        for (const cell of cellsOn(round, sheet, speechId, settings.numbers).cells) {
            const { id } = cell.marks;
            if (id) cells.set(id, [...(cells.get(id) ?? []), cell]);
        }
    }
    const inDoc = new Map(doc.map(({ id, text }) => [id, oneLine(text)]));
    const before = new Map(agreed.map(({ id, text }) => [id, text]));
    return [...cells].flatMap(([id, found]): CollabOp[] => {
        if (found.length < 2) return [];
        // The one with a place in a file first, since that is what finds its card.
        const same = found.toSorted(
            (a, b) => Number(!a.marks.source?.ref) - Number(!b.marks.source?.ref),
        );
        // What it said last, and before that.
        const was = [inDoc.get(id), before.get(id)].filter((text) => text !== undefined);
        const old = (cell: CellLine) => was.includes(sayingOf(cell));
        const latest =
            same.find((cell) => !old(cell) && was.some((text) => reworks(sayingOf(cell), text))) ??
            same.find((cell) => sayingOf(cell) === was[0]) ??
            same.find(old);
        const kept = latest ?? same[0];
        return same.flatMap((cell): CollabOp[] => {
            if (cell === kept) return [];
            const { sheetId, col, row, marks } = cell;
            const at = { sheetId, col, row };
            if (sayingOf(cell) === sayingOf(kept) || (latest && old(cell))) {
                return [
                    { kind: "cellText", ...at, text: null },
                    { kind: "cellMeta", ...at, meta: {} },
                ];
            }
            const { id: _id, ...rest } = marks;
            return [{ kind: "cellMeta", ...at, meta: rest }];
        });
    });
}

/**
 * The copies of a line to take out of the doc where it is there more than once,
 * which is what two computers that both put it in leave behind. The one kept has
 * a cite, since that is the one with its card, and otherwise the choice only has
 * to be the same on every computer: two that each kept another one would leave
 * none.
 */
export function extraCopies(doc: readonly DocLine[]): DocLine[] {
    const copies = new Map<string, DocLine[]>();
    for (const line of doc) copies.set(line.id, [...(copies.get(line.id) ?? []), line]);
    return [...copies.values()].flatMap((same) => {
        const best = same.toSorted(
            (a, b) =>
                Number(Boolean(b.cite)) - Number(Boolean(a.cite)) || (a.stamp < b.stamp ? 1 : -1),
        )[0];
        return same.filter((line) => line !== best);
    });
}
