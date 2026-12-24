/**
 * How an answer's number is written in the speech doc, and reading one back.
 *
 * It looks as it does on the flow, in the format the debater set there. A doc can also have
 * numbers written another way: before the format was changed, or on a computer with
 * other settings. So a number is read in any way ebb writes one, and only where the line
 * is known to be ebb's or the number names the speech that is answered. "50 states fail"
 * opens with a number too.
 */

import { DEFAULT_ARG_MARKER, formatArgMarker } from "@/lib/grid/argNumber";

import { oneLine } from "./cellLine";

/** What a heading of the debater's own can have in it. */
const TOKEN = /%(speech|number|argument|block)%/gi;

export const DEFAULT_HEADING = "AT: %Speech% #%Number%---%Block%";

/** The most characters a heading's template can have. */
export const MOST_HEADING = 256;

/** An answer's number as it is written on the flow, "2AC #1:". */
export const numberMark = (format: string, speech: string, num: string): string =>
    oneLine(formatArgMarker(format, speech, num));

/** The same without what sets it off from the words after it, for a heading. */
export function numberTitle(format: string, speech: string, num: string): string {
    const mark = numberMark(format, speech, num);
    return mark.replace(/[\s.:;,-]+$/, "") || mark;
}

export interface HeadingWords {
    speech: string;
    number: string;
    argument: string;
    block: string;
}

/**
 * A heading written out from its template. What there is nothing for goes, with the
 * dashes in front of it, or the ones after it where it comes first.
 */
export function headingFrom(template: string, words: HeadingWords): string {
    const said = (token: string) => words[token.toLowerCase() as keyof HeadingWords];
    const source = template.trim() ? template : DEFAULT_HEADING;
    const kept = source
        .replace(/[\s:|/-]*%(\w+)%/g, (all, token: string) =>
            /^(speech|number|argument|block)$/i.test(token) && !said(token) ? "" : all,
        )
        .replace(TOKEN, (_, token: string) => said(token));
    return oneLine(kept.replace(/^[\s:|/-]+/, ""));
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const NUMBER = "\\d{1,3}(?:-\\d{1,3})?";
/** The first number, and nothing that only starts with one. */
const FIRST = `(${NUMBER})(?!\\d)`;

/** Stands for the number while a format is taken apart. */
const HERE = "\u0000";

/** Matches a number as it is written, with `HERE` in its place. Spacing is loose. */
function patternOf(written: string): string {
    const [head, ...rest] = written.split(HERE).map((t) => escaped(t).replace(/\s+/g, "\\s*"));
    return `${head}${FIRST}${rest.join(NUMBER)}`;
}

export interface NumberStyle {
    /** The format set for the flow. */
    format: string;
    /** What the speech being answered is called, or null where none is. */
    speech: string | null;
    /** What goes between an answer's number and its words. */
    after: string;
    /** The template of a heading, or null for one that ebb writes. */
    heading: string | null;
}

/** Ways ebb has written a number, besides the one that is set. */
const OTHER_FORMATS = [DEFAULT_ARG_MARKER, "%Speech% %Number%"];
const OTHER_AFTER = ["[xxx]"];

interface Opening {
    /** The number with what is around it, as it opens the line. */
    text: string;
    num: string;
    /** Where in that the number is. */
    at: number;
    /** Whether it says which speech it is a number of. */
    isNamed: boolean;
}

/** Reads the numbers ebb writes in the doc. */
export class NumberWords {
    private readonly patterns: { pattern: RegExp; isNamed: boolean }[];
    private readonly headings: { pattern: RegExp; isNamed: boolean }[];

    constructor(private readonly style: NumberStyle) {
        const { format, speech, heading } = style;
        const formats = speech === null ? [] : [...new Set([format, ...OTHER_FORMATS])];
        // A format that was set some time can have had anything set the number off.
        const loose = (one: string) => (one === format ? "" : "[.:;,)-]*");
        const isNamed = (template: string) => /%speech%/i.test(template || DEFAULT_ARG_MARKER);
        this.patterns = formats.map((one) => ({
            pattern: new RegExp(
                `^${patternOf(numberMark(one, speech!, HERE))}${loose(one)}(?= |$)`,
                "di",
            ),
            isNamed: isNamed(one),
        }));
        this.headings = formats.map((one) => {
            const title = patternOf(numberTitle(one, speech!, HERE));
            return {
                pattern: new RegExp(`^AT: ${title}(?=---| |$)`, "di"),
                isNamed: isNamed(one),
            };
        });
        const template = heading?.trim() ? heading : DEFAULT_HEADING;
        if (speech === null || heading === null || !/%number%/i.test(template)) return;
        let isFirst = true;
        const source = oneLine(template)
            .split(/(%(?:speech|number|argument|block)%)/i)
            .map((part) => {
                const token = /^%(\w+)%$/.exec(part)?.[1].toLowerCase();
                if (token === "speech") return escaped(speech);
                if (token === "number" && isFirst) {
                    isFirst = false;
                    return FIRST;
                }
                if (token) return token === "number" ? NUMBER : ".*?";
                // What separates a word there is nothing for goes with it.
                const between = /^[\s:|/-]*/.exec(part)![0];
                return `${between && "[\\s:|/-]*"}${escaped(part.slice(between.length))}`;
            });
        this.headings.unshift({
            pattern: new RegExp(`^${source.join("")}$`, "di"),
            isNamed: isNamed(template),
        });
    }

    private read(text: string, all = [...this.patterns, ...this.headings]): Opening | null {
        for (const { pattern, isNamed } of all) {
            const match = pattern.exec(text);
            if (match) {
                return { text: match[0], num: match[1], at: match.indices![1]![0], isNamed };
            }
        }
        return null;
    }

    /**
     * What ebb would have put where `front` is in front of a cell's words, or null where
     * that opens with no number.
     */
    plain(front: string): string | null {
        const found = this.read(front, this.patterns);
        if (!found) return null;
        const rest = front.slice(found.text.length).trim();
        if (rest === "" || OTHER_AFTER.includes(rest) || rest === this.style.after) return front;
        return [found.text, this.style.after].filter(Boolean).join(" ");
    }

    /** Whether this is a number with just what ebb puts after one, which nobody types. */
    isMarked(front: string): boolean {
        const found = this.read(front, this.patterns);
        return found !== null && front.length > found.text.length && this.plain(front) === front;
    }

    /** Whether ebb wrote this, where it is known to have written the line. */
    isSure(front: string): boolean {
        const found = this.read(front, this.patterns);
        return this.isMarked(front) || (found !== null && found.isNamed && found.text === front);
    }

    /** The same line with any number in it alike. */
    unnumbered(text: string): string {
        const found = this.read(text);
        if (!found) return text;
        return `${text.slice(0, found.at)}#${text.slice(found.at + found.num.length)}`;
    }

    /** Whether a line is only a number, which is also how a line somebody is typing starts. */
    isOnlyNumber(text: string): boolean {
        return this.read(text, this.patterns)?.text === text;
    }

    /** The number a heading or a number line says. One that is not ebb's has to name the speech. */
    numberIn(text: string, isOurs: boolean): string | null {
        const found = this.read(text);
        return found && (isOurs || found.isNamed) ? found.num : null;
    }
}
