/**
 * Shorthand that turns into words as a debater types.
 *
 * A trigger is one word with no space in it, because a space is what expands
 * it. The table is written to `config.toml` by hand as readily as by Settings,
 * so everything here takes it as untrusted.
 */

/** Trigger to what it becomes, in the order the debater added them. */
export type Abbreviations = Record<string, string>;

export const MAX_ABBREVIATIONS = 500;
export const MAX_TRIGGER = 32;
export const MAX_EXPANSION = 500;

/** What a new install starts with. */
export const DEFAULT_ABBREVIATIONS: Abbreviations = {
    "t/": "Turn:",
    "nu/": "Non-unique:",
    "nl/": "No link:",
    "ni/": "No impact:",
    "ext/": "Extend",
    "cx/": "Cross-apply",
    "perm/": "Perm: do both -",
    "cond/": "Conditionality",
    dtd: "drop the debater",
    dta: "drop the argument",
};

/**
 * The table without anything the grid could not use. Absent is a file from
 * before the feature and reads as the starting list; present and empty is a
 * debater who removed every entry, and stays empty.
 */
export function resolveAbbreviations(raw: unknown): Abbreviations {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
        return { ...DEFAULT_ABBREVIATIONS };
    }
    const kept = Object.entries(raw)
        .filter(
            (entry): entry is [string, string] =>
                isTrigger(entry[0]) &&
                typeof entry[1] === "string" &&
                entry[1].trim() !== "" &&
                entry[1].length <= MAX_EXPANSION,
        )
        .slice(0, MAX_ABBREVIATIONS);
    // `fromEntries` defines each key, where assigning would let one named
    // `__proto__` set the prototype instead.
    return Object.fromEntries(kept);
}

/** Whether `text` can be typed as one word and so can be a trigger. */
export function isTrigger(text: string): boolean {
    return text.length > 0 && text.length <= MAX_TRIGGER && !/\s/.test(text);
}

/** What a trigger is written over with, and where in the text it stands. */
export interface Expansion {
    from: number;
    to: number;
    words: string;
}

/** Brackets and curly quotes that can only open, so a word may follow them. */
const OPENERS = "([{\u2018\u201c\u00ab";

/**
 * What the word ending at the caret becomes, or null when it is no trigger.
 *
 * The trigger has to be the whole word, so `data` keeps its `dta`-shaped
 * letters and the slash in `impact/t/` starts nothing. A word also begins after
 * an opening bracket or quote, and the longest one in the table wins, which is
 * what lets a trigger hold a bracket of its own.
 */
export function expansionAt(text: string, caret: number, table: Abbreviations): Expansion | null {
    let found: Expansion | null = null;
    for (let from = caret - 1; from >= 0 && caret - from <= MAX_TRIGGER; from--) {
        if (/\s/.test(text[from])) break;
        if (!startsWord(text, from)) continue;
        const typed = text.slice(from, caret);
        const words = wordsFor(typed, table);
        if (words === null) continue;
        // Words already spelled as they come out leave the box, and undo, alone.
        found = words === typed ? null : { from, to: caret, words };
    }
    return found;
}

/** Whether a word can begin at `at`: the start, or after a space or an opener. */
function startsWord(text: string, at: number): boolean {
    if (at === 0) return true;
    const before = text[at - 1];
    if (/\s/.test(before) || OPENERS.includes(before)) return true;
    // A straight quote opens only where a word could begin. After a letter it
    // closes one, or is the apostrophe in "don't".
    return (before === '"' || before === "'") && startsWord(text, at - 1);
}

/**
 * What `typed` stands for. An entry spelled in the same case is the one meant
 * when two differ only by case. A capital typed at the front carries over to
 * words that begin with a small letter.
 */
function wordsFor(typed: string, table: Abbreviations): string | null {
    // The table is keyed by what a debater types, and `constructor` is a word.
    let key: string | undefined = Object.hasOwn(table, typed) ? typed : undefined;
    if (key === undefined) {
        const folded = typed.toLowerCase();
        key = Object.keys(table).find((trigger) => trigger.toLowerCase() === folded);
    }
    if (key === undefined) return null;
    // The space that asked for the words lands after them.
    const words = table[key].trimEnd();
    if (words === "") return null;
    return startsCapital(typed) ? capitalized(words) : words;
}

const firstLetter = (text: string) => String.fromCodePoint(text.codePointAt(0)!);

function startsCapital(text: string): boolean {
    const first = firstLetter(text);
    return first !== first.toLowerCase();
}

function capitalized(text: string): string {
    const first = firstLetter(text);
    return first.toUpperCase() + text.slice(first.length);
}
