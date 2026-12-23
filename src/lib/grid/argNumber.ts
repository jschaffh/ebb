/**
 * Argument numbering: the "2AC #1", "2AC #2" markers a debater writes at the
 * head of each answer so the next speech can line up against them.
 *
 * A marker is written from a template holding two tokens, `%Speech%` for a
 * speech's label and `%Number%` for the count. A typed marker names the
 * column's own speech, and a drawn one the speech being answered or extended.
 * The tokens match in any case. The template is written exactly as given,
 * separator and spacing included, except that one with no `%Number%` gets the
 * count on the end, so every marker carries a number to continue from.
 */

export const DEFAULT_ARG_MARKER = "%Speech% #%Number% ";

/** What an extended argument wears when it is labelled by its number. */
export const DEFAULT_EXTENSION_MARKER = "Extend %Speech% #%Number%:";

const TOKEN = /%(speech|number)%/gi;

/** The template a setting holds, or the default when it is left empty. */
function templateOf(template: string, fallback = DEFAULT_ARG_MARKER): string {
    const t = template.trim() ? template : fallback;
    return /%number%/i.test(t) ? t : `${t}%Number%`;
}

/** The marker text for argument `n` of `speech`. An answer to several is a span, "2-3". */
export function formatArgMarker(
    template: string,
    speech: string,
    n: number | string,
    fallback = DEFAULT_ARG_MARKER,
): string {
    return templateOf(template, fallback).replace(TOKEN, (_, token: string) =>
        token.toLowerCase() === "speech" ? speech : String(n),
    );
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Matches a marker at the start of a cell's text, capturing its number. */
function markerPattern(template: string, speech: string): RegExp {
    const parts = templateOf(template).split(TOKEN);
    // split with a capturing group alternates literal text and token names.
    const source = parts
        .map((part, i) => {
            if (i % 2 === 0) return escapeRegExp(part);
            return part.toLowerCase() === "speech" ? escapeRegExp(speech) : "(\\d+)";
        })
        .join("");
    // Spacing in the template is loose, so a hand-typed "2AC#3" still counts.
    return new RegExp(`^\\s*${source.replace(/\s+/g, "\\s*")}`, "i");
}

/**
 * How many leading characters of `text` are a marker, or 0 when it does not
 * open with one. This is what a second press replaces, so renumbering a cell
 * never stacks a new marker on the old.
 */
export function argMarkerLength(text: string, template: string, speech: string): number {
    return markerPattern(template, speech).exec(text)?.[0].length ?? 0;
}

/**
 * The number the next marker carries: one past the nearest marker above
 * `row` in `cells`, or 1 when nothing above holds one. The nearest wins
 * rather than the highest, so a debater who restarts the count partway down
 * a column continues from the restart.
 */
export function nextArgNumber(
    cells: readonly unknown[],
    row: number,
    template: string,
    speech: string,
): number {
    const pattern = markerPattern(template, speech);
    for (let r = Math.min(row, cells.length) - 1; r >= 0; r--) {
        const text = cells[r];
        if (typeof text !== "string") continue;
        const match = pattern.exec(text);
        if (match) return Number(match[1]) + 1;
    }
    return 1;
}

/** The marker a cell opens with: the number it gives, and how much of the text it is. */
export interface TypedMarker {
    number: number;
    length: number;
}

/**
 * Reads the marker of `speech` off the head of a cell, in the template or in
 * the default one: a template chosen for how a drawn number looks should not
 * stop a plain "2AC #3" from being read. A template that is a number and
 * nothing else is not read at all, because "50 states" would be a marker by
 * it, and neither is a number that goes on, such as the 1 of "1.5 degrees".
 * The patterns are built once, so a reader is what a whole column is read with.
 */
export function markerReader(
    template: string,
    speech: string,
): (text: string) => TypedMarker | null {
    const bare = /^\s*%number%\s*$/i.test(templateOf(template));
    const patterns = [...(bare ? [] : [template]), DEFAULT_ARG_MARKER].map((t) => {
        const { source, flags } = markerPattern(t, speech);
        return new RegExp(`${source}(?!\\d)`, flags);
    });
    return (text) => {
        if (!text) return null;
        for (const pattern of patterns) {
            const match = pattern.exec(text);
            if (match) return { number: Number(match[1]), length: match[0].length };
        }
        return null;
    };
}

/**
 * The text without the marker it opens with, or the punctuation after it. A
 * cell that says nothing else keeps its marker, so it is never left blank.
 */
export function withoutArgMarker(text: string, template: string, speech: string): string {
    const marker = markerReader(template, speech)(text);
    if (!marker) return text;
    return text.slice(marker.length).replace(/^[\s.:)]+/, "") || text;
}
