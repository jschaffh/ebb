/**
 * Making the flow say what a sync settled on.
 *
 * The changes are worked out on the sheets in memory and come out as the ops a
 * partner would have sent, so they reach the grid, the store and every other
 * computer by the code that a partner's changes do.
 *
 * A cell is found by its line's id and never by its row, and what lands makes
 * room for itself the way a dropped piece does: every answer stays beside its
 * argument.
 */

import { CARDMIRROR_APP, marksForKind } from "@/lib/bridge/flowPlan";
import type { CollabOp } from "@/lib/collab/ops";
import { gridCells } from "@/lib/grid/answerNumbers";
import { DEFAULT_ARG_MARKER, formatArgMarker } from "@/lib/grid/argNumber";
import { isJoined } from "@/lib/grid/autoNumber";
import { formatOf, withFormat } from "@/lib/grid/cellFormat";
import { readMarks, writeMarks } from "@/lib/grid/cellMarks";
import { gridWidth } from "@/lib/grid/codec";
import { gridCol, type GridCol } from "@/lib/grid/colSpace";
import { answeredColumn } from "@/lib/grid/extendCells";
import { columnsForFlowSheet } from "@/lib/grid/flowColumns";
import { closeEmptyRows, isBlank, openRows } from "@/lib/grid/makeRoom";
import { sameMarks } from "@/lib/grid/metaUndo";
import { blockAcross, startsArgument } from "@/lib/grid/pieces";
import { sheetGrid, type SheetGrid } from "@/lib/grid/sheetGrid";
import { rebaseRuns } from "@/lib/grid/textRuns";
import type { CellMeta, FlowRound } from "@/lib/model/flow";

import { citeIn, kindOf, oneLine, textInDoc, withCite, withTextFromDoc } from "./cellLine";
import { uuidFrom } from "./lineIds";
import { changesTo } from "./mergeLines";
import type { DocLine } from "./readDoc";
import type { SpeechLine, SpeechSettings } from "./speechLines";
import { columnOf, numbersIn, type SpeechNumbers } from "./speechNumbers";
import type { TakenOff } from "./syncMemory";

/** A cell of the flow, by its sheet and its row in the speech's column. */
export interface Cell {
    sheetId: string;
    row: number;
}

export interface FlowEdit {
    round: FlowRound;
    speechId: string;
    settings: SpeechSettings;
    /** The flow's lines as they are, and as they should be. */
    from: readonly SpeechLine[];
    to: readonly SpeechLine[];
    /** The doc as it is, for the cites and where a new line came from. */
    doc: ReadonlyMap<string, DocLine>;
    /** The doc's name, kept on a cell that comes from it. */
    title: string;
    /** The cite each line had when it was last agreed on. */
    cites: ReadonlyMap<string, string | undefined>;
    taken: Readonly<Record<string, TakenOff>>;
    /** Whether somebody has an editor open on a cell of the speech's column. */
    editing: readonly Cell[];
    /**
     * Whether partners have the flow too. One can be typing in any cell there is,
     * and it is not known here until later, so what lands gets a cell nobody has
     * ever seen, and the ones there are keep what they have.
     */
    shared?: boolean;
}

export interface FlowEdited {
    ops: CollabOp[];
    /** What came off the flow, by line. */
    taken: Record<string, TakenOff>;
    /** Whether a cell with an editor open on it would have been changed. */
    blocked: boolean;
}

interface Content {
    text: string;
    marks: CellMeta;
}

/** A row that is followed while rows open and close around it. */
interface Followed {
    row: number;
}

/** One sheet of the speech, as it is while the changes are made. */
class Page {
    readonly ops: CollabOp[] = [];
    private readonly editing: readonly Followed[];
    private readonly followed: Followed[];
    /** The rows opened here, and the first one past all the page had. */
    private opened: Followed[] = [];
    private readonly end: Followed;
    private read: { numbers: SpeechNumbers | null } | null = null;
    blocked = false;

    constructor(
        readonly id: string,
        readonly grid: SheetGrid,
        readonly col: GridCol,
        /** The column of the arguments that are answered in this one. */
        readonly asks: GridCol | null,
        private readonly readNumbers: () => SpeechNumbers | null,
        editing: readonly number[],
        readonly shared: boolean,
    ) {
        this.editing = editing.map((row) => ({ row }));
        this.end = { row: grid.countRows() };
        this.followed = [...this.editing, this.end];
    }

    /** The numbers of the column as it is now. */
    numbers(): SpeechNumbers | null {
        this.read ??= { numbers: this.readNumbers() };
        return this.read.numbers;
    }

    follow(row: number): Followed {
        const followed = { row };
        this.followed.push(followed);
        return followed;
    }

    private isEdited(row: number): boolean {
        return this.editing.some((cell) => cell.row === row);
    }

    textAt(row: number): string {
        return (this.grid.getDataAtCell(row, this.col) as string | null) ?? "";
    }

    at(row: number): Content {
        return { text: this.textAt(row), marks: readMarks(this.grid, row, this.col) };
    }

    find(id: string): number {
        for (let row = 0; row < this.grid.countRows(); row++) {
            if (!isBlank(this.grid, row, this.col) && this.at(row).marks.id === id) return row;
        }
        return -1;
    }

    write(row: number, { text, marks }: Content): void {
        const was = this.at(row);
        const at = { sheetId: this.id, col: this.col, row };
        const changed = was.text !== text;
        const marked = !sameMarks(was.marks, marks);
        if (!changed && !marked) return;
        this.read = null;
        if (this.isEdited(row)) this.blocked = true;
        if (changed) {
            this.grid.apply([[row, this.col, text || null]]);
            this.ops.push({ kind: "cellText", ...at, text: text || null });
        }
        if (marked) writeMarks(this.grid, row, this.col, marks);
        // The marks go with new words though they are the same, for a partner who
        // deleted the cell meanwhile: its words come back, and are still the line's.
        this.ops.push({ kind: "cellMeta", ...at, meta: marks });
    }

    /** Opens a row across the whole page. */
    open(row: number): void {
        this.grid.growTo(Math.max(this.grid.countRows(), row) + 1);
        this.grid.apply(openRows(this.grid, row, 1));
        this.ops.push({ kind: "insertRow", sheetId: this.id, row, exact: true });
        for (const at of this.followed) if (at.row >= row) at.row++;
        this.opened.push(this.follow(row));
        this.read = null;
    }

    /** Whether the cells of a row are new, so that nobody else can have written in one. */
    isNew(row: number): boolean {
        return !this.shared || row >= this.end.row || this.opened.some((at) => at.row === row);
    }

    /**
     * Makes a new cell on a row of this column, and moves the one there down onto a
     * row opened for it. The cell itself moves and not only its words, so what a
     * partner is writing in it stays in it.
     */
    insertAt(row: number): void {
        this.open(row + 1);
        // In this column that row is for the cell that was here, which is not new.
        this.opened.pop();
        const { text, marks } = this.at(row);
        const at = { sheetId: this.id, col: this.col };
        // The row that was opened has a cell in this column that is one too many.
        this.ops.push(
            { kind: "insertCell", ...at, row, exact: true },
            { kind: "removeCell", ...at, row: row + 2 },
        );
        this.grid.apply([
            [row, this.col, null],
            [row + 1, this.col, text || null],
        ]);
        writeMarks(this.grid, row, this.col, {});
        writeMarks(this.grid, row + 1, this.col, marks);
        for (const followed of this.followed) if (followed.row === row) followed.row++;
        this.opened.push(this.follow(row));
        this.read = null;
    }

    /**
     * Closes a row nothing is left on, unless somebody is typing on it, or could be
     * without it being known here.
     */
    close(row: number): void {
        if (this.isEdited(row) || !this.isNew(row)) return;
        const { changes, closed } = closeEmptyRows(this.grid, [row]);
        if (closed.length === 0) return;
        this.grid.apply(changes);
        this.ops.push({ kind: "removeRow", sheetId: this.id, row });
        this.opened = this.opened.filter((at) => at.row !== row);
        for (const at of this.followed) if (at.row > row) at.row--;
        this.read = null;
    }

    /** Whether another of their arguments starts on a row. */
    starts(row: number): boolean {
        if (row >= this.grid.countRows() || this.asks === null) return false;
        const numbers = this.numbers();
        if (numbers && numbers.from === this.asks && numbers.theirs[row] != null) return true;
        return startsArgument(this.grid, row, this.asks);
    }

    /** Whether a line can go on a row as it is. */
    isFree(row: number): boolean {
        if (row >= this.grid.countRows()) return true;
        const marks = readMarks(this.grid, row, this.col);
        return (
            isBlank(this.grid, row, this.col) &&
            Object.keys(marks).length === 0 &&
            !this.isEdited(row)
        );
    }

    /** A row for a line right under `row`, still beside the same argument. */
    roomUnder(row: number): number {
        const below = row + 1;
        if (this.isFree(below) && !this.starts(below) && this.isNew(below)) {
            this.grid.growTo(below + 1);
        } else this.open(below);
        return below;
    }
}

/** The most times over a page's numbers are put right. Two is enough for any seen. */
const MOST_HOLDS = 6;

const BY_ANSWER = ["num", "replyTo", "mark"] as const;

/** The marks without the ones that say which argument the whole answer is to. */
function withoutAnswer(marks: CellMeta): CellMeta {
    const next = { ...marks };
    for (const key of BY_ANSWER) delete next[key];
    return next;
}

/** The marks with their formatting on the same letters of what the cell says now. */
function refitted(marks: CellMeta, before: string, after: string): CellMeta {
    if (!marks.runs || before === after) return marks;
    const { bold, runs } = formatOf(marks, before);
    return withFormat(marks, after, { bold, runs: rebaseRuns(before, after, runs) });
}

export function editFlow(edit: FlowEdit): FlowEdited {
    const { round, speechId, settings, doc, from, to } = edit;
    const pages = new Map<string, Page>();
    const pageOf = (sheetId: string): Page | null => {
        const known = pages.get(sheetId);
        if (known) return known;
        const sheet = round.sheets.find(({ id }) => id === sheetId);
        const col = sheet && columnOf(round, sheet, speechId);
        if (!sheet || col == null) return null;
        const columns = columnsForFlowSheet(round, sheet);
        const grid = sheetGrid(sheet, gridWidth(columns, sheet.data));
        const asks = answeredColumn(columns, col);
        const page = new Page(
            sheetId,
            grid,
            gridCol(col),
            asks === null ? null : gridCol(asks),
            () => numbersIn(round, sheet, speechId, settings.numbers, gridCells(grid, 0)),
            edit.editing.filter((cell) => cell.sheetId === sheetId).map(({ row }) => row),
            edit.shared ?? false,
        );
        pages.set(sheetId, page);
        return page;
    };

    const cells = (lines: readonly SpeechLine[]) => lines.filter(({ role }) => !role);
    const was = new Map(from.map((line) => [line.id, line]));
    /** The answer each cell is in at this point, and the page it is on. */
    const now = new Map(cells(from).map(({ id, parent, page }) => [id, { parent, page }]));
    const taken: Record<string, TakenOff> = {};
    const blocks = new Map<string, string>();
    const wanted = new Map(cells(to).map(({ id, num }) => [id, num ?? ""]));

    /** The cells of an answer, top to bottom. */
    const rowsOf = (page: Page, parent: string, except?: string): number[] =>
        [...now]
            .filter(([id, at]) => at.parent === parent && at.page === page.id && id !== except)
            .map(([id]) => page.find(id))
            .filter((row) => row >= 0)
            .sort((a, b) => a - b);

    /** Makes the cell on a row answer what its answer does, whatever is around it. */
    const holdNumber = (page: Page, row: number, num: string) => {
        const numbers = page.numbers();
        if (!numbers || numbers.of[row] === num) return;
        const { text, marks } = page.at(row);
        if (settings.numbers.argNumbering === "automatic") {
            const first = numbers.kept[row];
            const set = (at: number) => {
                const { replyTo: _replyTo, ...rest } = page.at(at).marks;
                page.write(at, { text: page.textAt(at), marks: { ...rest, num: num || "-" } });
            };
            if (first === row || wanted.get(page.at(first).marks.id ?? "") === num) set(first);
            else {
                // The rest of its block is another answer now, so it leaves the block.
                const { block: _block, group: _group, ...rest } = marks;
                page.write(row, { text, marks: rest });
                if (page.numbers()?.kept[row] === row) set(row);
            }
        } else if (num) {
            const said = formatArgMarker(settings.numbers.argMarker, numbers.speech, num);
            const readable = numbers.headOf(`${said}x`, {}) > 0;
            const head = readable ? said : formatArgMarker(DEFAULT_ARG_MARKER, numbers.speech, num);
            const next = head + text.slice(numbers.headOf(text, marks));
            page.write(row, { text: next, marks: refitted(marks, text, next) });
        }
    };

    /**
     * The text without anything at the start of it that would be read as a number.
     * With numbers typed, that would put the cell in another answer than its own.
     */
    const unnumbered = (page: Page, text: string): string => {
        if (settings.numbers.argNumbering === "automatic") return text;
        let own = text;
        for (;;) {
            const cut = page.numbers()?.headOf(own, {}) ?? 0;
            if (cut === 0) return own;
            own = own.slice(cut);
        }
    };

    /**
     * What a cell is without what it says for its whole answer, which is its
     * number, typed or set, the argument it is linked to, and the text after the
     * number.
     */
    const bare = (page: Page, { text, marks }: Content): Content & { head: string } => {
        const cut = page.numbers()?.headOf(text, marks) ?? 0;
        const own = text.slice(cut);
        return {
            text: own,
            marks: refitted(withoutAnswer(marks), text, own),
            head: text.slice(0, cut),
        };
    };

    /** Makes `row` the first cell of the answer that `first` was the first of. */
    const lead = (page: Page, row: number, first: Content) => {
        const { text, marks } = page.at(row);
        const { head } = bare(page, first);
        const next = withoutAnswer(marks);
        for (const key of BY_ANSWER) {
            const value = first.marks[key] ?? marks[key];
            // One that only went along with the cell above has no number to say.
            if (value !== undefined && !(key === "num" && isJoined(value))) {
                Object.assign(next, { [key]: value });
            }
        }
        const own = marks.num;
        if (own && !isJoined(own)) next.num = own;
        const said = head && bare(page, { text, marks }).head === "" ? head + text : text;
        page.write(row, { text: said, marks: refitted(next, text, said) });
    };

    /** Takes a line's cell off the flow, and answers with what was in it. */
    const lift = (id: string): (Content & { from: Followed; page: Page }) | null => {
        const at = now.get(id);
        const page = at && pageOf(at.page);
        const row = page?.find(id) ?? -1;
        if (!at || !page || row < 0) return null;
        const content = page.at(row);
        const left = page.follow(row);
        const others = rowsOf(page, at.parent, id);
        page.write(row, { text: "", marks: {} });
        now.delete(id);
        const num = was.get(id)?.num ?? "";
        if (at.parent !== at.page && others.length > 0 && row < others[0]) {
            lead(page, others[0], content);
            holdNumber(page, others[0], num);
        }
        return { ...content, from: left, page };
    };

    /** Finds a row for the first cell of an answer the flow has nothing of. */
    const newAnswer = (page: Page, num: string): number => {
        const numbers = page.numbers();
        const argument = numbers?.theirs.indexOf(Number(num.split("-")[0])) ?? -1;
        // Everything under a number that is typed goes with it, so the cells that
        // have none have to stay above.
        const typed = settings.numbers.argNumbering !== "automatic";
        const above = typed ? (rowsOf(page, page.id).at(-1) ?? -1) : -1;
        if (argument < 0) {
            let last = page.grid.countRows() - 1;
            while (last >= 0 && page.isFree(last)) last--;
            return page.roomUnder(last);
        }
        if (above >= argument) return page.roomUnder(above);
        let row = argument;
        if (page.isFree(row) && blockAcross(page.grid, row + 1, page.col) === null) {
            if (!page.isNew(row)) page.insertAt(row);
            return row;
        }
        for (;;) {
            // A block is one answer from its first cell to its last.
            if (blockAcross(page.grid, row + 1, page.col) !== null) row++;
            else if (page.isFree(row + 1) || page.starts(row + 1)) break;
            else row++;
        }
        return page.roomUnder(row);
    };

    /** What the cell that was first said for its answer, for the one that now is. */
    let waiting: Content | null = null;

    /** Finds the row for a line, and makes it free. */
    const place = (page: Page, line: SpeechLine, after: string | null): number => {
        const above = after === null ? -1 : page.find(after);
        if (above >= 0) return page.roomUnder(above);
        const [first] = rowsOf(page, line.parent, line.id);
        const numbered = page.numbers() !== null;
        if (line.parent !== page.id) {
            if (first === undefined) return newAnswer(page, line.num ?? "");
            // It takes the first one's place beside the argument.
            const content = page.at(first);
            const rest = bare(page, content);
            const below = page.shared ? first + 1 : page.roomUnder(first);
            if (page.shared) page.insertAt(first);
            // A number that is typed is some of the cell's words, which a partner can be
            // changing. With the same one over it, it says nothing new, so it stays.
            if (!page.shared || rest.head === "") {
                page.write(below, { text: rest.text, marks: { ...rest.marks, num: "=" } });
            }
            if (!page.shared) page.write(first, { text: "", marks: {} });
            waiting = content;
            return first;
        }
        if (first === undefined) {
            // The row their first argument is on is for the answer to it.
            if (page.isFree(0) && page.isNew(0) && !(numbered && page.starts(0))) {
                page.grid.growTo(1);
                return 0;
            }
            page.open(0);
            return 0;
        }
        const over = first - 1;
        if (over >= 0 && page.isFree(over) && page.isNew(over) && !numbered) return over;
        page.open(first);
        return first;
    };
    const put = (line: SpeechLine, after: string | null, content: Content) => {
        const page = pageOf(line.page);
        if (!page) return;
        const row = place(page, line, after);
        const above = after === null ? null : page.at(page.find(after)).marks;
        const { block: _block, ...marks } = content.marks;
        const heading = kindOf(marks) === "block";
        const text = unnumbered(page, content.text);
        const block = heading ? blocks.get(line.id) : above?.block;
        const answered = line.parent !== page.id && page.numbers() !== null;
        page.write(row, {
            text,
            marks: {
                ...refitted(marks, content.text, text),
                id: line.id,
                ...(block && { block }),
                ...(answered && after !== null && { num: "=" }),
            },
        });
        now.set(line.id, { parent: line.parent, page: page.id });
        if (waiting) lead(page, row, waiting);
        waiting = null;
        holdNumber(page, row, line.num ?? "");
    };

    /** A cell for a line the flow has not had, or the one it had before. */
    const fresh = ({ id, kind, text }: SpeechLine): Content => {
        const line = doc.get(id);
        const before = edit.taken[id];
        if (before) {
            const marks = withoutAnswer(before.marks);
            const next = text || textInDoc(before.text, marks);
            const said = withTextFromDoc(before.text, marks, next);
            return { text: said, marks: refitted(marks, before.text, said) };
        }
        const cite = kind === "tag" && line?.cite ? `\n${oneLine(line.cite)}` : "";
        return {
            text: text + cite,
            marks: {
                ...marksForKind(line?.kind ?? kind),
                ...(line?.source && {
                    source: {
                        app: CARDMIRROR_APP,
                        token: line.source,
                        // ebb 1.9.2 refuses to open a flow with a source without one.
                        key: "",
                        ...(edit.title && { title: edit.title }),
                    },
                }),
            },
        };
    };

    for (const change of changesTo(cells(from), cells(to))) {
        if (change.do === "remove") {
            const off = lift(change.id);
            if (!off) continue;
            const { text, marks } = bare(off.page, off);
            taken[change.id] = { text, marks };
            off.page.close(off.from.row);
        } else if (change.do === "text") {
            const page = pageOf(now.get(change.id)?.page ?? "");
            const row = page?.find(change.id) ?? -1;
            if (!page || row < 0) continue;
            const { text, marks } = page.at(row);
            if (!change.text) continue;
            const head = page.numbers()?.headOf(text, marks) ?? 0;
            const typed = withTextFromDoc(text, marks, change.text, head);
            const said = head ? typed : unnumbered(page, typed);
            const after = refitted(marks, text, said);
            // It opens with its answer's number since, which is words there. Set by hand,
            // the cell has that number, and does not go by what it opens with.
            const { headOf, of } = page.numbers() ?? {};
            const isRead = !head && !after.num && (headOf?.(said, after) ?? 0) > 0;
            const num = isRead ? of?.[row] : undefined;
            page.write(row, { text: said, marks: num ? { ...after, num } : after });
        } else if (change.do === "move") {
            const off = lift(change.line.id);
            if (!off) continue;
            const { block } = off.marks;
            // A heading that leaves some of its block behind starts one of its own.
            const split = block && pageHas(off.page, block);
            if (block)
                blocks.set(change.line.id, split ? uuidFrom(`${block}:${change.line.id}`) : block);
            const { text, marks } = bare(off.page, off);
            put(change.line, change.after, { text, marks });
            off.page.close(off.from.row);
        } else {
            const { line, after } = change;
            if (kindOf(marksForKind(line.kind)) === "block") {
                blocks.set(line.id, uuidFrom(`block:${line.id}`));
            }
            put(line, after, fresh(line));
        }
    }

    // A number set by hand moves every one below it, so taking away the cell it was
    // set on would renumber answers nobody touched.
    for (const page of pages.values()) {
        if (page.ops.length === 0 || !page.numbers()) continue;
        const held = cells(to)
            .filter(({ page: on }) => on === page.id)
            .map((line) => ({ row: page.find(line.id), num: line.num ?? "" }))
            .filter(({ row }) => row >= 0)
            .sort((a, b) => a.row - b.row);
        // A cell is let out of its block one time, and given its number the next,
        // since the block runs on over it for as long as any cell below is in it.
        for (let times = 0; times < MOST_HOLDS; times++) {
            const before = page.ops.length;
            for (const { row, num } of held) holdNumber(page, row, num);
            if (page.ops.length === before) break;
        }
    }

    // A cite is no line of its own, so it is copied onto the cell it goes with.
    for (const { id, page: on } of cells(to)) {
        const line = doc.get(id);
        const page = pageOf(now.get(id)?.page ?? on);
        const row = page?.find(id) ?? -1;
        if (!line || !page || row < 0 || line.kind !== "tag") continue;
        const { text, marks } = page.at(row);
        const known = edit.cites.has(id);
        const [cite, had] = [oneLine(line.cite ?? ""), edit.cites.get(id) ?? ""];
        if (kindOf(marks) !== "tag" || (known ? cite === oneLine(had) : !cite)) continue;
        const under = citeIn(text);
        // One typed on the flow stands until the doc's own changes.
        if (cite ? !known && under : under !== oneLine(had)) continue;
        const said = withCite(text, cite);
        if (said !== text) page.write(row, { text: said, marks: refitted(marks, text, said) });
    }

    return {
        ops: [...pages.values()].flatMap(({ ops }) => ops),
        taken,
        blocked: [...pages.values()].some(({ blocked }) => blocked),
    };
}

const pageHas = (page: Page, block: string): boolean =>
    Array.from({ length: page.grid.countRows() }, (_, row) => row).some(
        (row) => readMarks(page.grid, row, page.col).block === block,
    );
