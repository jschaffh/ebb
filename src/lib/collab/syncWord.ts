/**
 * What computers sharing a flow tell each other about a speech doc they are
 * also sharing, so that only one of them syncs the two.
 *
 * It names lines and sheets by id and has none of their words in it. A build
 * that does not know the message drops it.
 */

import type { ArgNumbering, NumberSettings } from "@/lib/grid/numberRules";
import { MOST_HEADING } from "@/lib/speech/numberWords";
import type { HeadingStyle, NumberLineStyle } from "@/lib/speech/speechLines";

/** How a speech is written out, which is the same whichever computer does it. */
export interface SpeechStyle {
    numbers: NumberSettings;
    headings: HeadingStyle;
    /**
     * The debater's own heading. It is beside `headings` and not one more of those, since a
     * build that does not know a value there can read nothing of the message.
     */
    headingText?: string;
    numberLine: NumberLineStyle;
    afterNumber: string;
    speechName: string;
}

/** What the debaters have decided about a doc, for whoever syncs it next. */
export interface Decided {
    /** The column it goes with. */
    speech: string;
    style: SpeechStyle;
    /** The sheets in it, and the ones taken out by hand. */
    pages: string[];
    out: string[];
    /** Lines of the doc that stay out of the flow. */
    left: string[];
    /** Headings of ebb's that were deleted in the doc. */
    gone: string[];
    /** Lines the doc had that stand for one of ebb's own, by its key. */
    names: Record<string, string>;
    /** Lines somebody has worked on in the doc. */
    worked?: string[];
    /** The stamps of the lines that are still just as ebb put them in. */
    plain?: Record<string, string>;
    /** Lines that wait for their cards, which are on another computer. */
    owed?: string[];
    /** The last lines ebb took out of the doc because their cells went. */
    tookOut?: string[];
}

/** Which computer syncs a doc. */
export interface Picked {
    /** The doc, by what it is called on every computer it is open on. */
    doc: string;
    /** The computer's EndpointId. */
    id: string;
    /** What the host calls it, for one that has never met it. */
    name?: string;
    decided?: Decided;
}

export interface SyncWord {
    /** Whether this is the computer hosting the flow, which is the one that picks. */
    host: boolean;
    /** The shared doc this computer could sync, or null for none. */
    doc: string | null;
    /** From the computer that is syncing. */
    decided?: Decided;
    /** From the host, about the doc the computer it is told to named. */
    picked?: Picked;
    /** Lines another computer named that this one's copy of the doc has not had. */
    missing?: string[];
    /** The ones the computer it is told to is missing, that this one's copy has not either. */
    lacks?: string[];
    /** Lines this one's ebb took out of the doc with their cells, which are back since. */
    tookOut?: string[];
    /** The stamps of the ones it put in that are still as it did, while another syncs. */
    plain?: Record<string, string>;
    /** Whether it knows that a cell's line can have the answer's number in front. */
    labels?: true;
}

/** More lines than a speech could have, and few enough to read at once. */
const MOST = 2_000;
const MOST_CHARS = 256;

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);
const isField = (value: unknown): value is string =>
    typeof value === "string" && value.length <= MOST_CHARS;
const isList = (value: unknown): value is string[] =>
    Array.isArray(value) && value.length <= MOST && value.every(isField);

const NUMBERING: readonly unknown[] = ["typed", "automatic"] satisfies ArgNumbering[];
const HEADINGS: readonly unknown[] = ["number", "argument", "none"] satisfies HeadingStyle[];
const NUMBER_LINES: readonly unknown[] = ["own", "argument", "none"] satisfies NumberLineStyle[];

function numbersFrom(value: unknown): NumberSettings | null {
    if (!isRecord(value)) return null;
    const { argNumbering, argMarker, extensionMarker } = value;
    const { number2acAnswers, numberBlockAnswers, label1arExtensions, labelBlockExtensions } =
        value;
    const switches = [
        number2acAnswers,
        numberBlockAnswers,
        label1arExtensions,
        labelBlockExtensions,
    ];
    if (!NUMBERING.includes(argNumbering) || !isField(argMarker) || !isField(extensionMarker)) {
        return null;
    }
    if (switches.some((on) => typeof on !== "boolean")) return null;
    return {
        argNumbering,
        argMarker,
        extensionMarker,
        number2acAnswers,
        numberBlockAnswers,
        label1arExtensions,
        labelBlockExtensions,
    } as NumberSettings;
}

/** Stamps by the ids of their lines, none for nothing, or null when they cannot be read. */
function stampsFrom(value: unknown): Record<string, string> | null {
    if (value === undefined) return {};
    const stamps = isRecord(value) ? Object.entries(value) : [];
    const isRead = stamps.every(([id, stamp]) => isField(id) && isField(stamp));
    if (!isRecord(value) || stamps.length > MOST || !isRead) return null;
    return Object.fromEntries(stamps) as Record<string, string>;
}

function decidedFrom(value: unknown): Decided | null {
    if (!isRecord(value) || !isRecord(value.style) || !isRecord(value.names)) return null;
    const { speech, pages, out, left, gone } = value;
    const { headings, headingText, numberLine, afterNumber, speechName } = value.style;
    const numbers = numbersFrom(value.style.numbers);
    // Rebuilt rather than kept, so a key that is a prototype's own is only a key.
    const names = Object.entries(value.names);
    if (!isField(speech) || !numbers || !HEADINGS.includes(headings)) return null;
    if (!isField(afterNumber) || !isField(speechName)) return null;
    if (!isList(pages) || !isList(out) || !isList(left) || !isList(gone)) return null;
    if (names.length > MOST || !names.every(([key, id]) => isField(key) && isField(id))) {
        return null;
    }
    const { worked = [], owed = [], tookOut = [] } = value;
    const plain = stampsFrom(value.plain);
    if (!isList(worked) || !isList(owed) || !isList(tookOut) || !plain) return null;
    return {
        speech,
        style: {
            numbers,
            headings: headings as HeadingStyle,
            ...(typeof headingText === "string" &&
                headingText.length <= MOST_HEADING && { headingText }),
            // A build that says nothing of it puts the argument there.
            numberLine: NUMBER_LINES.includes(numberLine)
                ? (numberLine as NumberLineStyle)
                : "argument",
            afterNumber,
            speechName,
        },
        pages,
        out,
        left,
        gone,
        names: Object.fromEntries(names) as Record<string, string>,
        ...(worked.length > 0 && { worked }),
        ...(Object.keys(plain).length > 0 && { plain }),
        ...(owed.length > 0 && { owed }),
        ...(tookOut.length > 0 && { tookOut }),
    };
}

/** The word a message carries, or null when any of it cannot be read. */
export function syncWordFrom(value: unknown): SyncWord | null {
    if (!isRecord(value)) return null;
    const { host, doc } = value;
    if (typeof host !== "boolean" || !(doc === null || isField(doc))) return null;
    const word: SyncWord = { host, doc };
    if (value.decided !== undefined) {
        const decided = decidedFrom(value.decided);
        if (!decided) return null;
        word.decided = decided;
    }
    if (value.picked !== undefined) {
        if (!isRecord(value.picked)) return null;
        const { doc: about, id, name } = value.picked;
        if (!isField(about) || !isField(id) || !(name === undefined || isField(name))) return null;
        word.picked = { doc: about, id, ...(name && { name }) };
        if (value.picked.decided !== undefined) {
            const decided = decidedFrom(value.picked.decided);
            if (!decided) return null;
            word.picked.decided = decided;
        }
    }
    for (const key of ["missing", "lacks", "tookOut"] as const) {
        const ids = value[key];
        if (ids === undefined) continue;
        if (!isList(ids)) return null;
        word[key] = ids;
    }
    const plain = stampsFrom(value.plain);
    if (!plain) return null;
    if (Object.keys(plain).length > 0) word.plain = plain;
    if (value.labels === true) word.labels = true;
    return word;
}
