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
