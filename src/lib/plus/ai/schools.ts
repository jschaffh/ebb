/**
 * Whether two names are one school.
 *
 * A debater, a tab room and a group chat each write a school their own way, and
 * one that is taken for another costs Round Info the names typed under it.
 */

import { wordsOf } from "./words";

const CUT_SHORT: Record<string, string> = { st: "saint", mt: "mount", ft: "fort" };
/** Colleges whose letters would fit another one that they meet. */
const COLLEGES: Record<string, string> = { ku: "kansas", uk: "kentucky", umn: "minnesota" };
/** Said or left out without it being another school. */
const HIGH_SCHOOL = ["hs", "high", "school"];
/** What makes another school of a name that is otherwise the same, as in Michigan State. */
const SETS_APART = ["state", "tech"];

function schoolWords(name: string): string[] {
    const words = wordsOf(name);
    const college = COLLEGES[words.join("")];
    if (college) return [college];
    const last = words.length - 1;
    // "St" is a saint in front of a name and a state behind one.
    return words.map((w, i) => (i < last ? (CUT_SHORT[w] ?? w) : w === "st" ? "state" : w));
}

function withoutHighSchool(words: string[]): string[] {
    const named = words.filter((word) => !HIGH_SCHOOL.includes(word));
    return named.length > 0 ? named : words;
}

/** A college without the U for University: "Mich" for "UMich", and "K" for "KU". */
function withoutU(words: string[]): string[] {
    const [first, ...rest] = words;
    if (first === "u" && rest.length > 0) return rest;
    if (/^u./.test(first)) return [first.slice(1), ...rest];
    return rest.length === 0 && /^.{1,3}u$/.test(first) ? [first.slice(0, -1)] : words;
}

const byLength = (a: string[], b: string[]) =>
    [a, b].sort((x, y) => x.join("").length - y.join("").length);

/** Whether the shorter of two names could be the longer one, cut down or in letters. */
function isShort(a: string[], b: string[]): boolean {
    const [short, long] = byLength(withoutHighSchool(a), withoutHighSchool(b));
    const brief = short.join("");
    const isPart =
        long.join("").startsWith(brief) ||
        // "Bronx Sci" for "Bronx High School of Science".
        short.every((word) => long.some((whole) => whole.startsWith(word)));
    if (!isPart) return isLettersOf(a, b);
    // One letter is the start of too much to say more than one word.
    if (brief.length === 1 && long.length > 1) return false;
    return !SETS_APART.some(
        (word) => long.includes(word) && !short.some((part) => word.startsWith(part)),
    );
}

/** Whether the shorter of two names is letters out of the longer one. */
function isLettersOf(a: string[], b: string[]): boolean {
    const [short, long] = byLength(a, b);
    const [brief, full] = [short.join(""), long.join("")];
    if (brief.length > 5 || brief[0] !== full[0]) return false;
    // "MBA" for "Montgomery Bell", and "GBN" for "Glenbrook North".
    const initials = long.map((word) => word[0]).join("");
    if (initials.length > 1 && brief.startsWith(initials)) return true;
    // Two letters are in most names of a few words somewhere.
    if (brief.length < 3 && long.length > 1) return false;
    let at = 0;
    for (const letter of full) if (letter === brief[at]) at++;
    return at === brief.length;
}

/**
 * How well two names for a school agree: 2 for the same name, 1 for one that may
 * be the other written shorter, 0 for two schools, and null where one is blank,
 * which says nothing.
 */
export type SchoolMatch = 0 | 1 | 2 | null;

export function schoolMatch(a: string, b: string): SchoolMatch {
    const [x, y] = [schoolWords(a), schoolWords(b)];
    if (x.length === 0 || y.length === 0) return null;
    if (withoutHighSchool(x).join("") === withoutHighSchool(y).join("")) return 2;
    return isShort(x, y) || isShort(withoutU(x), y) || isShort(x, withoutU(y)) ? 1 : 0;
}
