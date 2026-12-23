/** File outlines for the suites that read them, written the way they look. */

import type { OutlineLine } from "@/lib/bridge/live";

const LEVEL: Record<OutlineLine["kind"], number> = {
    pocket: 1,
    hat: 2,
    block: 3,
    tag: 4,
    analytic: 4,
};

/** Lines from "kind: text | cite", one to a line. Each gets a ref of its own. */
export function outlineOf(text: string, name = "f"): OutlineLine[] {
    return text
        .trim()
        .split("\n")
        .map((line, i) => {
            const [, kind, words, cite] = /^\s*(\w+):\s*([^|]*?)\s*(?:\|\s*(.*))?$/.exec(line)!;
            const known = kind as OutlineLine["kind"];
            const ref = `cmref1.${name}-${i}`;
            return { ref, level: LEVEL[known], kind: known, text: words, ...(cite && { cite }) };
        });
}

/** A file as long as the longest anyone cuts: `count` headings, three cards to a block. */
export function longOutline(count: number): OutlineLine[] {
    return Array.from({ length: count }, (_, i) => {
        const at = i % 20;
        const kind = i === 0 ? "pocket" : at === 1 ? "hat" : at % 4 === 2 ? "block" : "tag";
        return {
            ref: `cmref1.long-${i}`,
            level: LEVEL[kind],
            kind,
            text: `Line ${i} about deterrence and resolve`,
            ...(kind === "tag" && { cite: `Smith ${i % 30}` }),
        };
    });
}
