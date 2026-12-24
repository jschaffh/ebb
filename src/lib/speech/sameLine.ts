/**
 * Knowing a line of the doc again when CardMirror has given it another id.
 *
 * It does when a line is pasted, though it was only cut from somewhere else. And
 * it does when two computers each put a line in and their docs come together,
 * where all but one of the copies get an id of their own. In both, what the line
 * says is what is left to know it by.
 */

import { oneLine } from "./cellLine";
import { madeFor, numberIn } from "./lineIds";
import type { DocLine } from "./readDoc";
import type { SpeechLine } from "./speechLines";
import type { Vanished } from "./syncMemory";
import { reworks } from "./wording";

const saying = (kind: string, text: string, cite = "") =>
    JSON.stringify([kind === "pocket" ? "hat" : kind, oneLine(text), oneLine(cite)]);

const sayingOf = ({ kind, text, cite }: DocLine) => saying(kind, text, cite);

/** The new id of each vanished line that is there again under another, the likeliest first. */
export function pastedAs(
    unknown: readonly DocLine[],
    vanished: readonly Vanished[],
): Map<string, string> {
    const free = [...vanished];
    const found = new Map<string, string>();
    const match = (fits: (gone: Vanished) => boolean, line: DocLine): boolean => {
        const at = free.findIndex(fits);
        if (at === -1) return false;
        found.set(free[at].line.id, line.id);
        free.splice(at, 1);
        return true;
    };
    const rest = unknown.filter((line) => {
        const said = sayingOf(line);
        const cited = line.cite;
        return !match(
            ({ line: { kind, text }, or = text, cite = cited }) =>
                [text, or].some((words) => saying(kind, words, cite) === said),
            line,
        );
    });
    // A heading can have been reworded right before, and is one of ebb's all the same.
    for (const line of rest) {
        const said = oneLine(line.text);
        const opening = numberIn(said)?.[0];
        if (opening === undefined) continue;
        match(
            ({ line: v }) =>
                v.role !== undefined &&
                v.kind === line.kind &&
                numberIn(v.text)?.[0] === opening &&
                reworks(said, v.text),
            line,
        );
    }
    return found;
}

/**
 * The unknown lines that say just what a heading of ebb's does, or did as ebb wrote
 * it, or would with another number in it. `after` is what goes after an answer's
 * number, which nobody else writes there.
 */
export function headingCopies(
    unknown: readonly DocLine[],
    known: readonly SpeechLine[],
    after: string,
): DocLine[] {
    /** A line with its number out, and as much of that as comes before what is answered. */
    const parts = (text: string) => {
        const [opening, num] = numberIn(text) ?? ["", ""];
        const start = `${opening.slice(0, opening.length - num.length)}#`;
        const rest = text.slice(opening.length);
        const isMarked = opening !== "" && after !== "" && `${rest} `.startsWith(` ${after} `);
        return [opening && start + rest, isMarked ? `${start} ${after}` : ""].filter(Boolean);
    };
    const headings = new Set(
        known.flatMap(({ role, kind, text, made = text }) =>
            role ? [text, made, ...parts(made)].map((words) => saying(kind, words)) : [],
        ),
    );
    /** As when a heading had a word of it changed and was copied right after. */
    const isNearly = (one: string, other: string) => {
        const [a, b] = [one.split(" "), other.split(" ")];
        return a.length === b.length && a.filter((word, i) => word !== b[i]).length <= 1;
    };
    const isReworded = ({ kind, text, cite }: DocLine) => {
        const said = oneLine(text);
        const opening = numberIn(said)?.[0];
        return (
            opening !== undefined &&
            !cite &&
            known.some(
                ({ role, kind: its, made }) =>
                    role && its === kind && made?.startsWith(`${opening} `) && isNearly(said, made),
            )
        );
    };
    return unknown.filter(
        (line) =>
            [line.text, ...parts(oneLine(line.text))].some((words) =>
                headings.has(saying(line.kind, words, line.cite)),
            ) || isReworded(line),
    );
}

/** A line that is in the doc twice, by the copy that has an id ebb knows and the other. */
export interface Twin {
    known: DocLine;
    other: DocLine;
    /** Whether the two say it in other words, as when one was reworded in the meantime. */
    isReworded: boolean;
}

/** How many words it takes for a line somebody wrote twice to be unlikely. */
const LONG = 3;

export interface TwinsOf {
    doc: readonly DocLine[];
    unknown: readonly DocLine[];
    known: ReadonlyMap<string, SpeechLine>;
    /** The lines this computer is known to have put in. */
    put: ReadonlySet<string>;
    /** What else a line has said, since each computer can have put in what it had. */
    said(id: string): readonly string[];
    /** The cite a line has on the flow. */
    citeOf(id: string): string;
    /** The lines already seen to be a copy, by their ids, and what of. */
    copyOf: ReadonlyMap<string, string>;
}

/**
 * The lines that are in one answer of the doc twice, where one could have been put
 * in by ebb. Two docs that were apart can have an answer in two places, so a card
 * is known anywhere, by its cite, when what ebb has there is only its tag.
 */
export function twinsIn(of: TwinsOf): Twin[] {
    const { doc, unknown, known, put, said, citeOf, copyOf } = of;
    const isSame = (one: DocLine, other: DocLine) =>
        [one.text, ...said(one.id)].some(
            (text) => saying(one.kind, text) === saying(other.kind, other.text),
        );
    const news = new Set(unknown.map(({ id }) => id));
    const cells: { line: DocLine; answer: string; isLikely: boolean }[] = [];
    const others: { line: DocLine; answer: string }[] = [];
    let answer = "";
    for (const line of doc) {
        const was = known.get(line.id);
        if (was) {
            answer = was.parent;
            const isLikely =
                madeFor(line.id) !== null ||
                was.ref !== undefined ||
                put.has(line.id) ||
                oneLine(line.text).split(" ").length >= LONG;
            if (!was.role) cells.push({ line, answer, isLikely });
        } else if (news.has(line.id)) others.push({ line, answer });
    }
    return others.flatMap(({ line, answer: at }): Twin[] => {
        const isItsCard = ({ line: one }: (typeof cells)[number]) =>
            Boolean(line.cite && !one.cite && citeOf(one.id) === oneLine(line.cite)) &&
            isSame(one, line);
        const i = [
            cells.findIndex(({ line: { id } }) => id === copyOf.get(line.id)),
            cells.findIndex((one) => one.isLikely && one.answer === at && isSame(one.line, line)),
            cells.findIndex(isItsCard),
        ].find((found) => found !== -1);
        if (i !== undefined) {
            return [{ known: cells.splice(i, 1)[0].line, other: line, isReworded: false }];
        }
        // A card from a file, put in as its tag by one computer and whole by another.
        const j = cells.findIndex(
            ({ line: one, answer: its }) =>
                its === at &&
                Boolean(known.get(one.id)?.ref && line.cite && !one.cite) &&
                reworks(oneLine(line.text), oneLine(one.text)),
        );
        if (j === -1) return [];
        return [{ known: cells.splice(j, 1)[0].line, other: line, isReworded: true }];
    });
}
