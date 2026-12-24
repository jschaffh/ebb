/**
 * A speech on the flow as the list of lines its speech doc should have, top to
 * bottom: a hat for each page, a heading for each numbered answer, and one line
 * for each cell. An answer's number is in front of the words of its first cell,
 * or on a line of its own over a card.
 *
 * Nothing here is asked of CardMirror and nothing is written. What both apps had
 * after the last sync goes in as `agreed`, because three things about the list
 * can be told only from it: the order the debater has put the doc in, whether an
 * answer with another number is a new one, and how a heading has been reworded.
 */

import { sheetNumbers, storedCells, type SheetCells } from "@/lib/grid/answerNumbers";
import type { NumberSettings } from "@/lib/grid/numberRules";
import type { TextRun } from "@/lib/grid/textRuns";
import { sortedSheets, type CellMeta, type FlowRound, type FlowSheet } from "@/lib/model/flow";

import { kindOf, oneLine, runsInDoc, textInDoc, type LineKind } from "./cellLine";
import { cellId, headingKey, uuidFrom, type HeadingRole } from "./lineIds";
import { movedIds } from "./mergeLines";
import { headingOver } from "./numberWords";
import { columnOf, numbersIn, type SpeechNumbers } from "./speechNumbers";
import { reworded } from "./wording";

export interface SpeechLine {
    /**
     * The cell's saved id. A line with no cell hashes "page:<sheet>",
     * "head:<answer>" or "num:<answer>" into a UUID.
     */
    id: string;
    /**
     * The answer it belongs to: the id its first cell had when first synced. A
     * line in no numbered answer belongs to its page, by the sheet's id.
     */
    parent: string;
    kind: LineKind;
    /** What it says. For a cell that is its own words, without what is put in front. */
    text: string;
    runs?: TextRun[];
    /** Set when the full block or card has to come from a file. */
    ref?: string;
    /** The sheet it is on. */
    page: string;
    /** What a line with no cell is for. */
    role?: HeadingRole;
    /** The number its answer has, "3" or "2-3". */
    num?: string;
    /** What the doc has in front of a cell's own words, however that was reworded there. */
    label?: string;
    /**
     * What ebb wrote here last by itself: all of a heading or number line, or what goes in
     * front of a cell's words. The one the doc has can be reworded from it.
     */
    made?: string;
    /** What somebody else has written in the label the doc has. */
    added?: string;
}

/** What goes over an answer that was typed. */
export type HeadingStyle = "number" | "argument" | "none";

/**
 * What an answer's number is in front of: the answer's own first line, the argument it
 * answers, or nothing.
 */
export type NumberLineStyle = "own" | "argument" | "none";

export interface SpeechSettings {
    /** The sheets that are in the speech. */
    pages: ReadonlySet<string>;
    numbers: NumberSettings;
    headings: HeadingStyle;
    /** The template of a heading, in place of `headings`, where it is the debater's own. */
    headingText?: string;
    /** What goes after an answer's number, or nothing for "". */
    afterNumber: string;
    numberLine: NumberLineStyle;
    /** What a heading calls the speech, or nothing for "". */
    speechName: string;
    /** Leaves out a cell that has not been given an id yet. */
    namedOnly?: boolean;
    /** Headings and number lines that were deleted in the doc, and stay deleted. */
    gone?: ReadonlySet<string>;
    /** Lines somebody has worked on in the doc, which stay in it. */
    worked?: ReadonlySet<string>;
    /** Lines that stay of the kind they are, since ebb cannot put them in as another. */
    fixed?: ReadonlySet<string>;
    /** Lines the doc already had that stand for one of ebb's, by its key. */
    names?: ReadonlyMap<string, string>;
}

/** A cell that has a line, and where it is. */
export interface CellLine {
    sheetId: string;
    row: number;
    col: number;
    id: string;
    /** How much of the text is a number typed in front of the answer. */
    head: number;
    text: string;
    marks: CellMeta;
    /** The number of its answer, or "" where it has none. */
    num: string;
    /** What ebb puts in front of it in the doc. */
    label?: string;
}

// --- Cells ----------------------------------------------------------------------

/** The name a cell with no id goes by until it is given one. */
const unnamed = (sheetId: string, row: number, col: number) =>
    cellId(`cell:${sheetId}:${row},${col}`);

/**
 * Every cell of the speech on one sheet that has a line, top to bottom. A kicked
 * one has none, and neither does a blank one.
 */
export function cellsOn(
    round: FlowRound,
    sheet: FlowSheet,
    speechId: string,
    settings: NumberSettings,
    cells: SheetCells = storedCells(sheet),
): { cells: CellLine[]; numbers: SpeechNumbers | null } {
    const col = columnOf(round, sheet, speechId);
    if (col === null) return { cells: [], numbers: null };
    const numbers = numbersIn(round, sheet, speechId, settings, cells);
    const labels = sheetNumbers(round, sheet, cells, settings).get(col);
    const found: CellLine[] = [];
    for (let row = 0; row < cells.rows; row++) {
        const text = cells.text(row, col);
        if (!text) continue;
        const marks = cells.marks(row, col);
        const head = numbers?.headOf(text, marks) ?? 0;
        if (marks.kicked || !textInDoc(text, marks, head)) continue;
        const label = labels?.[row]?.mark === "extension" ? labels[row]!.text : undefined;
        found.push({
            sheetId: sheet.id,
            row,
            col,
            id: marks.id ?? unnamed(sheet.id, row, col),
            head,
            text,
            marks,
            num: numbers?.of[row] ?? "",
            ...(label && { label }),
        });
    }
    return { cells: found, numbers };
}

// --- Answers --------------------------------------------------------------------

/** The cells that share a number on one page, or the ones there with none. */
interface Group {
    page: string;
    num: string;
    cells: CellLine[];
    /** The answer's id, or the page's for cells with no number. */
    id: string;
}

/** What both apps had of one answer. */
interface Known {
    id: string;
    page: string;
    num: string;
    cells: string[];
}

function knownAnswers(agreed: readonly SpeechLine[]): Map<string, Known> {
    const answers = new Map<string, Known>();
    for (const { id, parent, page, num, role } of agreed) {
        if (parent === page) continue;
        const known = answers.get(parent) ?? { id: parent, page, num: num ?? "", cells: [] };
        answers.set(parent, known);
        if (!role) known.cells.push(id);
    }
    return answers;
}

/**
 * Which answer each group is. One whose cells all have the same new number was
 * renumbered and is still itself. Where only some do, those moved to another
 * answer, and the answer is where the rest are.
 */
function nameGroups(groups: readonly Group[], known: ReadonlyMap<string, Known>): void {
    const groupOf = new Map(groups.flatMap((group) => group.cells.map((c) => [c.id, group])));
    const claims = new Map<Group, { id: string; strength: number }>();
    for (const answer of known.values()) {
        const now = answer.cells.flatMap((id) => groupOf.get(id) ?? []).filter((g) => g.num !== "");
        const same = (g: Group) => g.page === answer.page && g.num === answer.num;
        const count = (g: Group) => now.filter((other) => other === g).length;
        // An answer the doc has only the heading of is there to be filled.
        const waiting = answer.cells.length === 0 ? groups.find(same) : undefined;
        const group =
            now.find(same) ??
            now.reduce<Group | undefined>(
                (best, g) => (best && count(best) >= count(g) ? best : g),
                undefined,
            ) ??
            waiting;
        if (!group) continue;
        const whole = group.cells[0]?.id === answer.cells[0] ? 1 : 0;
        const strength = group === waiting ? 0 : same(group) ? 4 : 1 + whole;
        const other = claims.get(group);
        if (!other || other.strength < strength) claims.set(group, { id: answer.id, strength });
    }
    const taken = new Set([...claims.values()].map(({ id }) => id));
    for (const group of groups) {
        if (group.num === "") continue;
        const claim = claims.get(group);
        const free = group.cells.find(({ id }) => !taken.has(id) && !known.has(id));
        group.id = claim?.id ?? free?.id ?? uuidFrom(`answer:${group.cells[0].id}:${group.num}`);
        taken.add(group.id);
    }
}

// --- Order -----------------------------------------------------------------------

/** The first number an answer has, to put answers in order by. */
const first = (num: string) => Number(num.split("-")[0]);

/** One thing in the order of the doc: a page, or an answer on one. */
interface Slot {
    id: string;
    page: string;
    num: string;
}

const isPage = ({ id, page }: Slot) => id === page;

/** Puts a page after the ones listed before it, with all their answers. */
function placePage(order: Slot[], slot: Slot, listed: readonly string[]): void {
    const at = listed.indexOf(slot.page);
    const above = order.findLast((s) => isPage(s) && listed.indexOf(s.page) < at);
    if (!above) {
        order.unshift(slot);
        return;
    }
    let after = order.indexOf(above) + 1;
    while (after < order.length && !isPage(order[after])) after++;
    order.splice(after, 0, slot);
}

/** Puts an answer after the one on its page with the next lower number. */
function placeAnswer(order: Slot[], slot: Slot): void {
    const n = first(slot.num);
    let after = order.findIndex((s) => s.id === slot.page);
    let best = -1;
    order.forEach((s, i) => {
        if (isPage(s) || s.page !== slot.page) return;
        const other = first(s.num);
        if (other <= n && other >= best) [best, after] = [other, i];
    });
    order.splice(after + 1, 0, slot);
}

/**
 * The order the doc should have: the one it has, with what is new put in by
 * number, and what was given a number out of turn put where that number goes.
 */
function orderOf(
    slots: readonly Slot[],
    known: ReadonlyMap<string, Known>,
    agreed: readonly SpeechLine[],
    listed: readonly string[],
): Slot[] {
    const now = new Map(slots.map((slot) => [slot.id, slot]));
    const before = [...new Set(agreed.map(({ parent }) => parent))].flatMap(
        (id) => now.get(id) ?? [],
    );
    const moved = outOfTurn(before, known);
    const order = before.filter(({ id }) => !moved.has(id));
    const placed = new Set(order.map(({ id }) => id));
    for (const page of listed) {
        const slot = now.get(page);
        if (slot && !placed.has(page)) placePage(order, slot, listed);
    }
    slots
        .filter((slot) => !isPage(slot) && !placed.has(slot.id))
        .sort((a, b) => first(a.num) - first(b.num))
        .forEach((slot) => placeAnswer(order, slot));
    return order;
}

/**
 * The answers whose number now puts them somewhere else among the others, or
 * that are on another page. A number that goes up because all of them do moves
 * nothing.
 */
function outOfTurn(before: readonly Slot[], known: ReadonlyMap<string, Known>): Set<string> {
    const answers = before.filter((slot) => !isPage(slot));
    const wasOn = (slot: Slot) => known.get(slot.id) ?? slot;
    const inOrder = (at: (slot: Slot) => { page: string; num: string }) =>
        answers
            .toSorted((a, b) => first(at(a).num) - first(at(b).num))
            .map((slot) => ({ id: slot.id, parent: at(slot).page, text: "" }));
    return movedIds(
        inOrder(wasOn),
        inOrder((slot) => slot),
    );
}

// --- Lines ----------------------------------------------------------------------

/** Stands for a line that nothing is known of. */
const NOTHING: Pick<SpeechLine, "made" | "text"> = { text: "" };

/** A line of ebb's own as it is now, with whatever wording it was given in the doc. */
function heading(
    made: string,
    was: Pick<SpeechLine, "made" | "text"> | undefined,
    line: Omit<SpeechLine, "text" | "made">,
): SpeechLine {
    return { ...line, text: reworded(made, was?.made, was?.text) ?? made, made };
}

/** What goes after the number of this answer alone. */
const markOf = ({ cells }: Group): string | undefined =>
    // It was set on the first cell there was, which another can have gone over since.
    cells.find(({ marks }) => marks.mark !== undefined)?.marks.mark;

/** An answer's number, with what goes after it. */
function numberOf(group: Group, numbers: SpeechNumbers, settings: SpeechSettings): string {
    const after = oneLine(markOf(group) ?? settings.afterNumber);
    const mark = numbers.mark(group.num, group.cells.find(({ head }) => head > 0)?.text);
    return [mark, after].filter((part) => part !== "").join(" ");
}

/**
 * Whether what goes after this answer's number was set for it since ebb last wrote that.
 * What the doc says there is from before then, however it was reworded.
 */
function isMarkedNow(group: Group, made: string | undefined): boolean {
    const mark = oneLine(markOf(group) ?? "");
    return mark !== "" && made !== undefined && !made.includes(mark);
}

/** An answer's number on a line of its own, in front of what is answered or of nothing. */
function numberLine(group: Group, numbers: SpeechNumbers, settings: SpeechSettings): string {
    const [head] = group.cells;
    const argument =
        settings.numberLine === "argument" ? numbers.argument(group.num, head.marks.replyTo) : "";
    return [numberOf(group, numbers, settings), argument].filter((part) => part !== "").join(" ");
}

/** The heading over an answer that was typed, or null for none. */
function headingText(
    group: Group,
    numbers: SpeechNumbers,
    settings: SpeechSettings,
): string | null {
    const [head] = group.cells;
    return headingOver(settings, numbers.title(group.num), {
        speech: numbers.speech,
        number: group.num,
        argument: numbers.argument(group.num, head.marks.replyTo),
        block: settings.speechName,
    });
}

/** What goes in front of a cell's words, and what was known of it before. */
interface Front {
    made: string;
    was?: Pick<SpeechLine, "made" | "label">;
}

/**
 * The cell of an answer whose words its number is in front of, or null where the number
 * has a line of its own. That is the first under any headers. A card keeps its tag as its
 * file has it, and a number line somebody has written on or worked on is left to say it.
 */
function numberedCell(
    group: Group,
    settings: SpeechSettings,
    id: string,
    line: SpeechLine | undefined,
): CellLine | null {
    const isKept = settings.worked?.has(id) || (line && line.text !== line.made);
    if (settings.numberLine !== "own" || isKept) return null;
    const first = group.cells.find(({ marks }) => kindOf(marks) !== "block");
    return first && kindOf(first.marks) === "analytic" ? first : null;
}

function cellLine(
    cell: CellLine,
    parent: string,
    was: SpeechLine | undefined,
    number?: Front,
): SpeechLine {
    const { marks, text, head, sheetId: page, num } = cell;
    const kind = kindOf(marks);
    // An extended argument is only named in the doc, so its card stays out.
    const ref = marks.extended ? undefined : marks.source?.ref;
    const front: Front | undefined = cell.label ? { made: cell.label, was } : number;
    const label =
        front && reworded(front.made, front.was?.made, front.was?.made && front.was.label);
    const runs = runsInDoc(text, marks, head);
    return {
        id: cell.id,
        parent,
        page,
        kind,
        text: textInDoc(text, marks, head),
        ...(num && { num }),
        ...(runs && { runs }),
        ...(ref && { ref }),
        ...(label && { label }),
        ...(front && { made: front.made }),
    };
}

/**
 * The lines of ebb's own in an answer, put in among its cells. One the doc has
 * already stays under the cell it was under.
 */
function withHeadings(
    cells: readonly SpeechLine[],
    own: readonly SpeechLine[],
    agreed: readonly SpeechLine[],
): SpeechLine[] {
    const lines = [...cells];
    const [opens] = cells;
    // A block that opens the answer is its heading, so its number goes under it,
    // unless the debater has since put it over that same block.
    const under = opens?.kind === "block" ? 1 : 0;
    const openedBy = agreed.find((l) => l.parent === opens?.parent && !l.role)?.id;
    let put = 0;
    for (const line of own) {
        const at = agreed.findIndex(({ id }) => id === line.id);
        const above =
            at === -1
                ? undefined
                : agreed.slice(0, at).findLast((l) => l.parent === line.parent && !l.role);
        const known = above ? lines.findIndex(({ id }) => id === above.id) : -1;
        const top = at !== -1 && !above && openedBy === opens?.id;
        const place = known !== -1 ? known + 1 : top ? 0 : under;
        // Two of them in one place keep their own order.
        let i = place;
        while (i < lines.length && lines[i].role && own.indexOf(lines[i]) < put) i++;
        lines.splice(i, 0, line);
        put++;
    }
    return lines;
}

/** An answer the doc has only the headings of, which are left as they are. */
function headingsOnly(
    agreed: readonly SpeechLine[],
    parent: string,
    gone: ReadonlySet<string> | undefined,
): SpeechLine[] {
    const lines = agreed.filter((line) => line.parent === parent);
    return lines.every(({ role }) => role) ? lines.filter(({ id }) => !gone?.has(id)) : [];
}

export function speechLines(
    round: FlowRound,
    speechId: string,
    settings: SpeechSettings,
    agreed: readonly SpeechLine[],
): SpeechLine[] {
    const was = new Map(agreed.map((line) => [line.id, line]));
    const known = knownAnswers(agreed);
    const sheets = sortedSheets(round).filter(({ id }) => settings.pages.has(id));
    const idOf = (role: HeadingRole, of: string) => {
        const key = headingKey(role, of);
        return settings.names?.get(key) ?? uuidFrom(key);
    };

    const groups: Group[] = [];
    const numbersOn = new Map<string, SpeechNumbers>();
    const seen = new Set<string>();
    for (const sheet of sheets) {
        const { cells, numbers } = cellsOn(round, sheet, speechId, settings.numbers);
        if (numbers) numbersOn.set(sheet.id, numbers);
        const byNumber = new Map<string, Group>();
        for (const cell of cells) {
            // Two cells with one id cannot both be its line.
            if (seen.has(cell.id) || (settings.namedOnly && !cell.marks.id)) continue;
            seen.add(cell.id);
            const group = byNumber.get(cell.num) ?? {
                page: sheet.id,
                num: cell.num,
                cells: [],
                id: sheet.id,
            };
            byNumber.set(cell.num, group);
            group.cells.push(cell);
        }
        groups.push(...byNumber.values());
    }
    nameGroups(groups, known);
    const groupBy = new Map(groups.map((group) => [group.id, group]));

    // A heading the debater has emptied in the doc is still there to write under.
    const kept = new Map<string, SpeechLine[]>();
    for (const { id, page } of known.values()) {
        if (groupBy.has(id) || !settings.pages.has(page)) continue;
        const lines = headingsOnly(agreed, id, settings.gone);
        if (lines.length > 0) kept.set(id, lines);
    }
    const slots: Slot[] = groups
        .filter(({ num }) => num !== "")
        .map(({ id, page, num }) => ({ id, page, num }));
    for (const [id, [line]] of kept) slots.push({ id, page: line.page, num: line.num ?? "" });
    const used = new Set([...groups, ...slots].map(({ page }) => page));
    for (const { id: page } of sheets) {
        const lines = agreed.filter((line) => line.page === page);
        const bare = lines.length > 0 && lines.every(({ role }) => role);
        if (used.has(page) || bare) slots.push({ id: page, page, num: "" });
    }

    const listed = sheets.map(({ id }) => id);
    const titles = new Map(sheets.map(({ id, title }) => [id, oneLine(title)]));
    return orderOf(slots, known, agreed, listed).flatMap((slot) => {
        const { id: parent, page, num } = slot;
        const group = groupBy.get(parent);
        const own: SpeechLine[] = [];
        let number: (Front & { id: string }) | undefined;
        const add = (
            role: HeadingRole,
            kind: LineKind,
            text: string | null,
            before: Pick<SpeechLine, "made" | "text"> | undefined = was.get(idOf(role, parent)),
        ) => {
            const id = idOf(role, parent);
            if (text === null || settings.gone?.has(id)) return;
            const line = { id, parent, page, kind, role, ...(num && { num }) };
            own.push(heading(text, before, line));
        };
        if (isPage(slot)) add("hat", "hat", titles.get(page) || "Untitled");
        else {
            const numbers = numbersOn.get(page);
            if (!group || !numbers) return kept.get(parent) ?? [];
            const [{ id: top, marks }] = group.cells;
            const isFixed = settings.fixed?.has(top) && was.get(top)?.kind !== "block";
            if (kindOf(marks) !== "block" || isFixed)
                add("head", "block", headingText(group, numbers, settings));
            const line = was.get(idOf("num", parent));
            const first = numberedCell(group, settings, idOf("num", parent), line);
            // Its wording is the answer's, and goes along when another cell comes first.
            const last = agreed.find((l) => l.parent === parent && !l.role && l.made !== undefined);
            const known = line ?? last;
            const isNew = isMarkedNow(group, known?.made);
            if (!first) {
                // One that was taken out of the front of a cell's words stays out.
                const isOut = !line && last && last.label === undefined;
                const before = line ?? (last && { made: last.made, text: last.label ?? "" });
                const text = numberLine(group, numbers, settings);
                if (!isOut) add("num", "analytic", text, isNew ? NOTHING : (before ?? NOTHING));
            } else if (!settings.gone?.has(idOf("num", parent))) {
                const made = numberOf(group, numbers, settings);
                number = {
                    id: first.id,
                    made,
                    was: isNew ? undefined : was.get(first.id)?.made ? was.get(first.id) : last,
                };
            }
        }
        const cells = (group?.cells ?? []).map((cell) =>
            cellLine(cell, parent, was.get(cell.id), cell.id === number?.id ? number : undefined),
        );
        // A hat goes over everything on its page, block or not.
        return isPage(slot) ? [...own, ...cells] : withHeadings(cells, own, agreed);
    });
}
