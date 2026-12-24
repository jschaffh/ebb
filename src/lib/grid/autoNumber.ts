export type AnswerNumber = { from: number; to: number } | "none" | null;

export interface NumberInput {
    /** Per row: the number of the argument that starts there, or null. */
    theirs: readonly (number | null)[];
    /** Per row: whether the answering cell has text. */
    mine: readonly boolean[];
    /** Per row: "3", "2-3", "=" (same answer as above), "-" (no number). */
    set: readonly (string | undefined)[];
}

const SPAN = /^(\d{1,3})(?:-(\d{1,3}))?$/;

/** The number each answering cell carries, top to bottom. */
export function autoNumbers({ theirs, mine, set }: NumberInput): AnswerNumber[] {
    const last = theirs.findLastIndex((n) => n !== null);
    let count = 0; // their argument beside this row, or our own count without one
    let shift = 0; // how far a number set by hand has moved everything after it
    let owed = 0; // arguments a "same answer" cell sits beside but does not answer
    let cur: { from: number; to: number } | null = null;

    return mine.map((filled, r) => {
        count = theirs[r] ?? count;
        if (!filled) return null;
        const how = set[r];
        if (how === "-") return "none";
        if (last < 0 && !(how === "=" && cur)) count += 1;
        // Below their last argument, new answers catch up on the ones skipped.
        else if (!how && owed > 0 && r > last) {
            owed -= 1;
            shift += 1;
        }
        const n = count + shift;
        const span = SPAN.exec(how ?? "");
        if (span) {
            const from = Number(span[1]);
            const to = Number(span[2] ?? span[1]);
            if (last < 0) shift = to - count;
            else if (n < from || n > to) {
                shift += from - n;
                // What it goes past was passed over on purpose.
                owed = Math.max(0, owed - Math.max(0, from - n));
            }
            cur = { from, to };
        } else if (how === "=" && cur) {
            if (n > cur.to) {
                owed += n - cur.to;
                shift += cur.to - n;
            }
        } else if (n < 1) cur = null;
        else if (!cur || n < cur.from || n > cur.to) cur = { from: n, to: n };
        return cur;
    });
}
