/** Text as it compares: without case, accents or punctuation. */

export const plain = (text: string): string =>
    text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export const wordsOf = (text: string): string[] => plain(text).match(/[\p{L}\p{N}]+/gu) ?? [];

/**
 * A name's letters alone, so that "W." is "W" and "Garcia-Lopez" is "Garcia
 * Lopez". Some of the marks people type for an apostrophe count as letters.
 */
export const lettersOf = (text: string): string =>
    wordsOf(text)
        .join("")
        .replace(/\p{Lm}/gu, "");
