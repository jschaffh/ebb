/**
 * The shorthand list while a debater is editing it.
 *
 * The saved table can only hold finished entries, one to a trigger, and what is
 * in a half-typed row is neither. So the page edits rows, and what the table
 * says is worked out from them after every keystroke: a row that cannot be
 * saved is said to be so and changes nothing.
 */

import {
    type Abbreviations,
    DEFAULT_ABBREVIATIONS,
    isTrigger,
    MAX_ABBREVIATIONS,
    MAX_EXPANSION,
    MAX_TRIGGER,
} from "./abbreviations";

export interface Row {
    id: number;
    trigger: string;
    words: string;
    /** Rises with each trigger typed. Of two rows with one trigger the older has it. */
    since: number;
    /**
     * The entry the row held when it was last left in order, which stands for as
     * long as the row says something that cannot be saved. Clearing a trigger to
     * type another passes through a state with none, and a page closed there
     * must not have lost the entry.
     */
    kept: [trigger: string, words: string] | null;
}

export function rowsFrom(table: Abbreviations): Row[] {
    return Object.entries(table).map(([trigger, words], id) => ({
        id,
        trigger,
        words,
        since: 0,
        kept: [trigger, words],
    }));
}

/** An id or an age no row has yet. */
function fresh(rows: Row[]): number {
    return rows.reduce((top, row) => Math.max(top, row.id, row.since), 0) + 1;
}

export function isBlank(row: Row): boolean {
    return row.trigger === "" && row.words === "";
}

/** The row each trigger belongs to. */
function owners(rows: Row[]): Map<string, Row> {
    const owner = new Map<string, Row>();
    for (const row of rows) {
        const has = owner.get(row.trigger);
        if (!has || row.since < has.since) owner.set(row.trigger, row);
    }
    return owner;
}

export interface Problem {
    message: string;
    /** The field to put right. */
    field: "trigger" | "words";
    /** It is still empty, which is no mistake while the row is being typed. */
    unfinished: boolean;
}

function problemWith(row: Row, owner: Map<string, Row>): Problem | null {
    const { trigger, words } = row;
    const wrong = (field: Problem["field"], message: string, unfinished = false) => ({
        message: `Not saved. ${message}`,
        field,
        unfinished,
    });
    if (trigger === "") return wrong("trigger", "It needs a trigger.", true);
    if (/\s/.test(trigger)) return wrong("trigger", "A trigger cannot have a space in it.");
    if (!isTrigger(trigger)) {
        return wrong("trigger", `A trigger is at most ${MAX_TRIGGER} characters.`);
    }
    if (owner.get(trigger) !== row) {
        return wrong("trigger", `${trigger} is already in the list.`);
    }
    if (words.trim() === "") return wrong("words", "It needs words to turn into.", true);
    if (words.length > MAX_EXPANSION) {
        return wrong("words", `The words are at most ${MAX_EXPANSION} characters.`);
    }
    return null;
}

/** What keeps each row from being saved, by id. A row with nothing wrong is absent. */
export function problemsIn(rows: Row[]): Map<number, Problem> {
    const owner = owners(rows);
    const problems = new Map<number, Problem>();
    for (const row of rows) {
        const problem = problemWith(row, owner);
        if (problem) problems.set(row.id, problem);
    }
    return problems;
}

/** The table the rows amount to, in their order. */
export function tableOf(rows: Row[]): Abbreviations {
    const problems = problemsIn(rows);
    const sound = rows.filter((row) => !problems.has(row.id));
    const taken = new Set(sound.map((row) => row.trigger));
    const entries: [string, string][] = [];
    for (const row of rows) {
        if (!problems.has(row.id)) entries.push([row.trigger, row.words]);
        else if (row.kept && !taken.has(row.kept[0])) entries.push(row.kept);
    }
    return Object.fromEntries(entries);
}

/** Whether two tables say the same, in the same order. */
export function sameTable(a: Abbreviations, b: Abbreviations): boolean {
    return JSON.stringify(Object.entries(a)) === JSON.stringify(Object.entries(b));
}

// --- Editing -------------------------------------------------------------------

export function editRow(
    rows: Row[],
    id: number,
    patch: Partial<Pick<Row, "trigger" | "words">>,
): Row[] {
    return rows.map((row) => {
        if (row.id !== id) return row;
        const renamed = patch.trigger !== undefined && patch.trigger !== row.trigger;
        return { ...row, ...patch, since: renamed ? fresh(rows) : row.since };
    });
}

/**
 * Takes what a row says as the entry to go back to, once the cursor has left it.
 * A row still holding a trigger that this one has since taken gives it up.
 */
export function settleRow(rows: Row[], id: number): Row[] {
    const row = rows.find((r) => r.id === id);
    if (!row || problemsIn(rows).has(id)) return rows;
    return rows.map((r) => {
        if (r.id === id) return { ...r, kept: [r.trigger, r.words] };
        return r.kept?.[0] === row.trigger ? { ...r, kept: null } : r;
    });
}

export function addRow(rows: Row[], trigger = "", words = ""): Row[] {
    const id = fresh(rows);
    return [...rows, { id, trigger, words, since: id, kept: null }];
}

export function removeRow(rows: Row[], id: number): Row[] {
    return rows.filter((row) => row.id !== id);
}

/**
 * The entries ebb+ comes with that are not in the list. A trigger a debater
 * gave words of their own is in the list, and is theirs.
 */
export function missingDefaults(rows: Row[]): [trigger: string, words: string][] {
    const table = tableOf(rows);
    return Object.entries(DEFAULT_ABBREVIATIONS)
        .filter(
            ([trigger]) =>
                !Object.hasOwn(table, trigger) && !rows.some((row) => row.trigger === trigger),
        )
        .slice(0, Math.max(0, MAX_ABBREVIATIONS - rows.length));
}

// --- Changes from elsewhere ----------------------------------------------------

/**
 * Brings the rows up to a table that changed under them, in the config file or
 * in another window. The row being typed in and every row that is not saved
 * stay as they are, since nothing else has a copy of what is in them.
 */
export function followTable(rows: Row[], table: Abbreviations, typing: number | null): Row[] {
    if (sameTable(tableOf(rows), table)) return rows;
    const problems = problemsIn(rows);
    const owner = owners(rows);
    const stays = (row: Row) => row.id === typing || problems.has(row.id);
    const settled = new Map(rows.filter((row) => !stays(row)).map((row) => [row.trigger, row]));
    const staying = rows.filter(stays);

    const next: Row[] = [];
    const placed = new Set<Row>();
    let id = fresh(rows);
    for (const [trigger, words] of Object.entries(table)) {
        const kept: Row["kept"] = [trigger, words];
        const place = (row: Row) => {
            placed.add(row);
            next.push({ ...row, kept });
        };
        const editing = staying.find((row) => row.kept?.[0] === trigger && !placed.has(row));
        const same = settled.get(trigger);
        const typed = owner.get(trigger);
        if (editing) place(editing);
        else if (same) next.push({ ...same, words, kept });
        else if (!typed) next.push({ id: id++, trigger, words, since: 0, kept });
        else if (!placed.has(typed)) place(typed);
    }
    // What the table has no entry for goes back in where it was.
    rows.forEach((row, at) => {
        if (stays(row) && !placed.has(row)) next.splice(at, 0, { ...row, kept: null });
    });
    return next;
}
