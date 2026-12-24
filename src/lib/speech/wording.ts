/**
 * Keeping the words a debater has given one of ebb's own lines in the doc.
 *
 * Such a line can change in two places at once: an answer given another number
 * answers another argument too. `mergeText` sees one stretch from the first to
 * the last, and anything reworded inside it would hold up both. So each change
 * is made by itself.
 */

import { mergeText } from "./mergeLines";

/** The most words a line can have for its changes to be told apart. */
const MOST_WORDS = 400;

/** The texts between `was` and `made`, one changed stretch at a time. */
function steps(was: string, made: string): string[] {
    const [a, b] = [was.split(" "), made.split(" ")];
    if (a.length > MOST_WORDS || b.length > MOST_WORDS) return [made];
    // How many words the two share from each pair of places on.
    const shared = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
    for (let i = a.length - 1; i >= 0; i--) {
        for (let j = b.length - 1; j >= 0; j--) {
            shared[i][j] =
                a[i] === b[j]
                    ? shared[i + 1][j + 1] + 1
                    : Math.max(shared[i + 1][j], shared[i][j + 1]);
        }
    }
    const texts: string[] = [];
    let [i, j] = [0, 0];
    while (i < a.length || j < b.length) {
        if (i < a.length && j < b.length && a[i] === b[j]) {
            i++;
            j++;
            continue;
        }
        while (i < a.length || j < b.length) {
            if (i < a.length && j < b.length && a[i] === b[j]) break;
            if (j === b.length || (i < a.length && shared[i + 1][j] >= shared[i][j + 1])) i++;
            else j++;
        }
        texts.push([...b.slice(0, j), ...a.slice(i)].join(" "));
    }
    return texts;
}

/**
 * What a line should say now that ebb would write `made`, where it last wrote
 * `was` and the doc has it as `text`. Undefined where that leaves no words.
 */
export function reworded(
    made: string,
    was: string | undefined,
    text: string | undefined,
): string | undefined {
    if (was === undefined || was === text) return made;
    let [before, now] = [was, text ?? ""];
    for (const next of steps(was, made)) {
        now = mergeText(before, next, now);
        before = next;
    }
    return now.trim() || undefined;
}

/** Whether one text is likely the other with words added, or some of them changed. */
export function reworks(a: string, b: string): boolean {
    const words = (text: string) => new Set(text.toLowerCase().split(/[\s,.;:!?]+/));
    const [one, other] = [words(a), words(b)];
    const shared = [...one].filter((word) => other.has(word)).length;
    const fewest = Math.min(one.size, other.size);
    // "No link" and "No impact" have half their words in common and are two arguments.
    return shared === fewest || shared * 2 > fewest;
}
