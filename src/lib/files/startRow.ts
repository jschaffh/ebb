/**
 * Where the file panel starts: which file goes with the page being flowed, and
 * which of its lines goes with the argument being answered. Both go by the
 * words the two share.
 */

import type { FileEntry, OutlineLine } from "@/lib/bridge/live";

/** Words that are in every other tag, so sharing one says nothing. */
const COMMON = new Set(
    (
        "a an and are as at be but by can do does for from has have if in into is it its " +
        "of on or our so than that the their them then there they this to was we will with you"
    ).split(" "),
);

/** The words of a text that say what it is about. A number alone does not. */
export function wordsOf(text: string): Set<string> {
    const words = text
        .toLowerCase()
        .replace(/['\u2019]/g, "")
        .split(/[^\p{L}\p{N}]+/u);
    return new Set(words.filter((word) => word && !COMMON.has(word) && !/^\d+$/.test(word)));
}

function shared(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
    let count = 0;
    for (const word of a) if (b.has(word)) count++;
    return count;
}

/** Fewer shared words than this is a coincidence and not a match. */
const LEAST_SHARED = 2;

/** The line that shares the most words with an argument, or the first line. */
export function startLine(lines: readonly OutlineLine[], argument: string): number {
    const words = wordsOf(argument);
    let start = 0;
    let most = LEAST_SHARED - 1;
    if (words.size <= most) return start;
    lines.forEach(({ text }, i) => {
        const count = shared(words, wordsOf(text));
        if (count > most) [start, most] = [i, count];
    });
    return start;
}

/** The file whose name is closest to a page's, or null when none shares a word. */
export function matchingFile(files: readonly FileEntry[], page: string): FileEntry | null {
    const words = wordsOf(page);
    let best: FileEntry | null = null;
    let most = 0;
    let extra = Infinity;
    for (const file of files) {
        const name = wordsOf(file.name);
        const count = shared(words, name);
        if (count === 0 || count < most) continue;
        if (count === most && name.size - count >= extra) continue;
        [best, most, extra] = [file, count, name.size - count];
    }
    return best;
}

/**
 * The file list and which of it to start on. Pinned files come first, then the
 * page's own, then the recent ones. `recent` has the pins and the recent files,
 * and `found` is what a search for the page's title turned up, since its file
 * can be one that has not been opened in months.
 */
export function listFiles(
    recent: readonly FileEntry[],
    found: readonly FileEntry[],
    page: string,
    left?: string,
): { files: FileEntry[]; start: number } {
    const known = new Set(recent.map(({ file }) => file));
    const match = matchingFile([...recent, ...found.filter(({ file }) => !known.has(file))], page);
    const pinned = recent.filter((file) => file.pinned);
    const rest = recent.filter((file) => !file.pinned && file.file !== match?.file);
    const own = match && !pinned.some(({ file }) => file === match.file) ? [match] : [];
    const files = [...pinned, ...own, ...rest];
    const start = files.findIndex(({ file }) => file === (match?.file ?? left));
    return { files, start: Math.max(start, 0) };
}
