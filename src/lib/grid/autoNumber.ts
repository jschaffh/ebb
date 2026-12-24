export type AnswerNumber = { from: number; to: number } | "none" | null;

export interface NumberInput {
    /** Per row: the number of the argument that starts there, or null. */
    theirs: readonly (number | null)[];
    /** Per row: whether the answering cell has text. */
    mine: readonly boolean[];
    /** Per row: "3", "2-3", "=" (same answer as above), "-" (no number). */
    set: readonly (string | undefined)[];
    /**
     * Per row: whether a "same answer" cell has gone in where there was room, so the
     * answers below are still beside their own arguments.
     */
    still?: readonly boolean[];
}

/** Whether a cell is marked as more of the answer or the argument above it. */
export const isJoined = (num: string | undefined): boolean => num === "=" || num === "~";

const SPAN = /^(\d{1,3})(?:-(\d{1,3}))?$/;

/** The number each answering cell carries, top to bottom. */
export function autoNumbers({ theirs, mine, set, still }: NumberInput): AnswerNumber[] {
    const last = theirs.findLastIndex((n) => n !== null);
    let count = 0; // their argument beside this row, or our own count without one
    let shift = 0; // how far a number set by hand has moved everything after it
    let owed = 0; // arguments a "same answer" cell sits beside but does not answer
    let reached = 0; // how far down that answer has gone on where there was room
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
            else if (n < from || n > to) shift += from - n;
            cur = { from, to };
            reached = 0;
        } else if (how === "=" && cur) {
            const past = n - Math.max(cur.to, reached);
            if (still?.[r]) reached = Math.max(reached, n);
            else if (past > 0) {
                owed += past;
                shift -= past;
            }
        } else if (n < 1) cur = null;
        else if (!cur || n < cur.from || n > cur.to) {
            cur = { from: n, to: n };
            reached = 0;
        }
        return cur;
    });
}
