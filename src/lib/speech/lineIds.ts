/**
 * The ids of lines no cell has: a page's hat, and the heading and number line
 * over an answer.
 *
 * Each is worked out from what the line is for, so every computer on a shared
 * doc arrives at the same id without asking another.
 */

import { hashText } from "@/lib/collab/hash";

/** A hash of `text` in the shape of a UUID, which is what a heading's id has to be. */
export function uuidFrom(text: string): string {
    // One FNV hash is 32 bits. Four over differently salted text fill the rest.
    const hex = [0, 1, 2, 3].map((n) => hashText(`${n}|${text}|${n * 7}`)).join("");
    return [
        hex.slice(0, 8),
        hex.slice(8, 12),
        `8${hex.slice(13, 16)}`,
        `a${hex.slice(17, 20)}`,
        hex.slice(20),
    ].join("-");
}

/** What a line with no cell is for: a page's hat, or an answer's heading or number. */
export type HeadingRole = "hat" | "head" | "num";

const KEYS: Record<HeadingRole, string> = { hat: "page", head: "head", num: "num" };

/** The key a heading's id is hashed from. `of` is the page or the answer it is over. */
export const headingKey = (role: HeadingRole, of: string): string => `${KEYS[role]}:${of}`;
