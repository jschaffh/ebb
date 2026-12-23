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
import { sortedSheets, type FlowRound } from "@/lib/model/flow";

import { kindOf, labelled, oneLine, textInDoc } from "./cellLine";
import { headingKey, madeFor, newCellId, uuidFrom } from "./lineIds";
import type { DocLine } from "./readDoc";
import { cellsOn, type CellLine, type SpeechLine, type SpeechSettings } from "./speechLines";
import { columnOf } from "./speechNumbers";

/** A line of the doc that no cell has, and the page it is on where the doc says. */
interface Unclaimed {
    id: string;
    kind: string;
    text: string;
    page: string | null;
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

/** The number an answer's heading or number line says, as ebb writes them. */
const NUMBER = /^(?:AT: )?\S+ (\d{1,3}(?:-\d{1,3})?)(?=---| |$)/;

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
        const num = NUMBER.exec(text)?.[1];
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
    /** Cells to leave with no name for now. */
    skip?: (cell: CellLine) => boolean;
    /** A name for a cell, from where it is. */
    derive(cell: CellLine): string;
    /** Lines ebb knows went from the flow, so a new cell in the same place is not one. */
    past: ReadonlySet<string>;
}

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
    const names = settings.names ?? new Map<string, string>();
    const pages = pagesIn(round, speechId, names, doc);
    const own = new Set([...names.values(), ...hatsOf(round, speechId, names).keys()]);
    const free: Unclaimed[] = [
        ...agreed
            .filter(({ id, role }) => !role && !onFlow.has(id))
            .map(({ id, kind, text, page }) => ({ id, kind, text, page })),
        ...(first ? doc : [])
            .filter(({ id, kind }) => kind !== "hat" && kind !== "pocket" && !own.has(id))
            .filter(({ id }) => madeFor(id) !== "heading")
            .filter(({ id }) => !known.has(id) && !onFlow.has(id))
            .map(({ id, kind, text }) => ({
                id,
                kind,
                text: oneLine(text),
                page: pages.get(id) ?? null,
            })),
    ].filter(({ text }) => text !== "");
    // A line that is still in the doc is worth more than one that is in neither.
    free.sort((a, b) => Number(inDoc.has(b.id)) - Number(inDoc.has(a.id)));

    const unnamed: CellLine[] = [];
    const seen = new Set<string>();
    for (const sheet of round.sheets.filter(({ id }) => settings.pages.has(id))) {
        for (const cell of cellsOn(round, sheet, speechId, settings.numbers).cells) {
            const { id } = cell.marks;
            // A cell named by an answer to it can still be a line the doc has.
            const settledName =
                id && (!first || inDoc.has(id) || known.has(id) || pointedAt.has(id));
            if (settledName && !seen.has(id)) seen.add(id);
            else if (!skip?.(cell)) unnamed.push(cell);
        }
    }

    const wasOurs = (id: string) => known.has(id) || (met && madeFor(id) === "cell");
    const claim = (cell: CellLine): string | null => {
        const text = labelled(cell.label, textInDoc(cell.text, cell.marks, cell.head));
        const kind = kindOf(cell.marks);
        const fits = (line: Unclaimed) =>
            line.text === text && (line.page === null || line.page === cell.sheetId);
        const at = [
            free.findIndex((line) => fits(line) && line.kind === kind),
            free.findIndex(fits),
            // Moved to another page and unnamed on the way.
            free.findIndex((line) => line.text === text && line.kind === kind && wasOurs(line.id)),
        ].find((i) => i !== -1);
        return at === undefined ? null : free.splice(at, 1)[0].id;
    };
    // A name is never used again, since an undo in the doc can bring its line back.
    const taken = new Set([...onFlow, ...known, ...past, ...inDoc.keys()]);
    return unnamed.flatMap((cell): CollabOp[] => {
        const claimed = claim(cell);
        const current = cell.marks.id;
        if (!claimed && current && !seen.has(current)) {
            seen.add(current);
            return [];
        }
        let id = claimed ?? derive(cell);
        // The same name for the same place, and nothing known to have become of it: ebb
        // gave it to this cell and stopped before that was saved.
        const again = first && inDoc.has(id) && ![onFlow, known, past, seen].some((s) => s.has(id));
        if (!claimed && taken.has(id) && !again) id = newCellId();
        taken.add(id);
        seen.add(id);
        const { sheetId, col, row, marks } = cell;
        return [{ kind: "cellMeta", sheetId, col, row, meta: { ...marks, id } }];
    });
}
