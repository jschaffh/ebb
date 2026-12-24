/** Turns lines into the list CardMirror would give of a doc that has them. */

import { spelled } from "@/lib/speech/docLabels";
import type { DocLine } from "@/lib/speech/readDoc";
import type { SpeechLine } from "@/lib/speech/speechLines";

export const asDoc = (lines: readonly SpeechLine[]): DocLine[] =>
    lines.map((line) => ({
        id: line.id,
        kind: line.kind,
        text: spelled(line),
        stamp: `s:${spelled(line)}`,
        source: `src:${line.id}`,
    }));

/** A line somebody types into the doc. */
export const typed = (id: string, text: string, kind: DocLine["kind"] = "analytic"): DocLine => ({
    id,
    kind,
    text,
    stamp: `s:${text}`,
    source: `src:${id}`,
});

/** mulberry32: a small seeded PRNG, so a failing run can be run again. */
export function randomFrom(seed: number): () => number {
    let a = seed | 0;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
