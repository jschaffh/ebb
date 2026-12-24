/**
 * The ids of the lines ebb puts in a doc: one for each cell, and for the lines no
 * cell has, which are a page's hat and the heading and number line over an answer.
 *
 * Each is worked out from what the line is for, so every computer on a shared
 * doc arrives at the same id without asking another. They are also of a kind
 * CardMirror never makes, version 8 where its own are 4, so ebb knows a line it
 * put there even when it stopped before writing down that it had.
 */

import { hashText } from "@/lib/collab/hash";

/** A hash of `text` in the shape of a UUID. `mark` is the first digit of its fourth part. */
function hashed(text: string, mark: "8" | "a"): string {
    // One FNV hash is 32 bits. Four over differently salted text fill the rest.
    const hex = [0, 1, 2, 3].map((n) => hashText(`${n}|${text}|${n * 7}`)).join("");
    return [
        hex.slice(0, 8),
        hex.slice(8, 12),
        `8${hex.slice(13, 16)}`,
        `${mark}${hex.slice(17, 20)}`,
        hex.slice(20),
    ].join("-");
}

/** The id of a line with no cell, and of anything else that needs one worked out. */
export const uuidFrom = (text: string): string => hashed(text, "a");

/** The id of a cell's line, from what the cell is called. */
export const cellId = (text: string): string => hashed(text, "8");

/** An id for a cell that nothing about it can be worked out from. */
export const newCellId = (): string => cellId(crypto.randomUUID());

/** What ebb made a line for, going by its id, or null for one it did not make. */
export function madeFor(id: string): "cell" | "heading" | null {
    const mark = /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-([8a])[0-9a-f]{3}-/.exec(id)?.[1];
    if (!mark) return null;
    return mark === "a" ? "heading" : "cell";
}

/** What a line with no cell is for: a page's hat, or an answer's heading or number. */
export type HeadingRole = "hat" | "head" | "num";

const KEYS: Record<HeadingRole, string> = { hat: "page", head: "head", num: "num" };

/** The key a heading's id is hashed from. `of` is the page or the answer it is over. */
export const headingKey = (role: HeadingRole, of: string): string => `${KEYS[role]}:${of}`;

/**
 * What an answer's heading or number line opens with, "AT: 2AC 3" or "2AC 3", and the
 * number in it, or null where it does not say one.
 */
export const numberIn = (text: string): RegExpExecArray | null =>
    /^(?:AT: )?\S+ (\d{1,3}(?:-\d{1,3})?)(?=---| |$)/.exec(text);

/** Whether an id is one that CardMirror takes for a line it is given. */
export const isUuid = (id: string): boolean =>
    /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
