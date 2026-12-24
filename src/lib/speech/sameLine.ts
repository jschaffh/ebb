/**
 * Knowing a line of the doc again when CardMirror has given it another id.
 *
 * It does when a line is pasted, though it was only cut from somewhere else. And
 * it does when two computers each put a line in and their docs come together,
 * where all but one of the copies get an id of their own.
 *
 * Debaters say the same few words in many answers, so words alone never have a line
 * taken out of the doc. That takes a line with all that is under it being the same,
 * or a whole run of them put in twice in one place.
 */

import { oneLine } from "./cellLine";
import { rawText } from "./docLabels";
import type { NumberWords } from "./numberWords";
import type { DocLine } from "./readDoc";
import type { SpeechLine } from "./speechLines";
import type { Vanished } from "./syncMemory";

const saying = (kind: string, text: string, cite = "") =>
    JSON.stringify([kind === "pocket" ? "hat" : kind, oneLine(text), oneLine(cite)]);

/** How many words it takes for a line somebody wrote twice to be unlikely. */
const LONG = 3;
const isLong = (text: string) => oneLine(text).split(" ").length >= LONG;

/**
 * The new id of each vanished line that is there again under another, the likeliest
 * first. `here` says which of them ebb has put back in the doc. One of those comes
 * out for it, so there it has to be the very same line.
 */
export function pastedAs(
    unknown: readonly DocLine[],
    vanished: readonly Vanished[],
    here: ReadonlySet<string> = new Set(),
): Map<string, string> {
    const free = [...vanished];
    const found = new Map<string, string>();
    for (const line of unknown) {
        const isIt = ({ line: was, or = [], cite = line.cite, stamp, unsure }: Vanished) => {
            // A number line of ebb's is all of what it says, and a cell its own words.
            const words = was.role ? rawText(line) : line.text;
            const said = saying(line.kind, words, line.cite);
            const isIts = was.kind === line.kind && stamp === line.stamp;
            // Reworded on both sides at once, it has not been agreed on in its last words.
            const isSame =
                (isIts && !unsure) ||
                [was.text, ...or].some((words) => saying(was.kind, words, cite) === said);
            if (!isSame) return false;
            const hasCard = Boolean(line.cite);
            // A card is known by its cite and its tag, whatever is highlighted in it. A line
            // with nothing but words can have been written again.
            if (here.has(was.id)) {
                return unsure ? hasCard && isIts : hasCard || (isIts && was.role !== undefined);
            }
            return !unsure || was.role !== undefined || hasCard || isLong(line.text);
        };
        const at = free.findIndex(isIt);
        if (at === -1) continue;
        found.set(free[at].line.id, line.id);
        free.splice(at, 1);
    }
    return found;
}

/**
 * The unknown lines that say just what a heading of ebb's does, or did as ebb wrote
 * it or has `said` since, or would with another number in it. One with any other words
 * in it is a line of the debater's, however it opens, and one with only a number in it
 * can be one they have started to write.
 */
export function headingCopies(
    unknown: readonly DocLine[],
    known: readonly SpeechLine[],
    said: Readonly<Record<string, readonly string[]>>,
    reader: NumberWords,
): DocLine[] {
    const headings = new Set(
        known.flatMap(({ id, role, kind, text, made = text }) => {
            const other = reader.isOnlyNumber(made) ? [] : [reader.unnumbered(made)];
            const texts = role ? [text, made, ...other, ...(said[id] ?? [])] : [];
            return texts.map((words) => saying(kind, words));
        }),
    );
    return unknown.filter((line) => {
        const text = oneLine(rawText(line));
        return [text, reader.unnumbered(text)].some((words) =>
            headings.has(saying(line.kind, words, line.cite)),
        );
    });
}

/** A line of the doc and another that is the same one, put in by another computer. */
export interface Twin {
    mine: DocLine;
    other: DocLine;
}

/**
 * The lines that are there twice because two computers each put them in, while neither
 * could tell the other. Each did it in the same place, so the one's stand right under
 * the other's, line for line. `isMine` names the ones that this computer put in then,
 * and `says` what the flow says for a line since, which the doc may not say yet.
 */
export function putInTwice(
    doc: readonly DocLine[],
    isMine: (id: string) => boolean,
    isNew: (line: DocLine) => boolean,
    says: ReadonlyMap<string, string> = new Map(),
): Twin[] {
    const whose = doc.map((line) => (isMine(line.id) ? "mine" : isNew(line) ? "new" : null));
    const ways = (line: DocLine) => {
        const { id, kind, text } = line;
        const since = isMine(id) ? [says.get(id) ?? text] : [];
        return [rawText(line), text, ...since].map((words) => saying(kind, words));
    };
    const isSame = (one: DocLine, other: DocLine) =>
        ways(one).some((way) => ways(other).includes(way)) &&
        // One of them can have the card where the other only has its tag.
        (one.stamp === other.stamp || Boolean(one.cite) !== Boolean(other.cite));
    const twins: Twin[] = [];
    for (let at = 0; at < doc.length; at++) {
        const side = whose[at];
        if (side === null) continue;
        let most = 1;
        while (at + most < doc.length && whose[at + most] === side) most++;
        for (let count = most; count > 0; count--) {
            const over = doc.slice(at, at + count);
            const under = doc.slice(at + count, at + 2 * count);
            const isTwice =
                under.length === count &&
                under.every((line, i) => {
                    const other = whose[at + count + i];
                    return other !== null && other !== side && isSame(over[i], line);
                });
            const isSure = count > 1 || isLong(over[0].text) || over[0].cite || under[0]?.cite;
            if (!isTwice || !isSure) continue;
            over.forEach((line, i) => {
                twins.push(
                    side === "mine"
                        ? { mine: line, other: under[i] }
                        : { mine: under[i], other: line },
                );
            });
            at += 2 * count - 1;
            break;
        }
    }
    return twins;
}
