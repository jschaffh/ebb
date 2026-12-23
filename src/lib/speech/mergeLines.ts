/** One line that both apps have. `parent` is the answer it belongs to. */
export interface Line {
    id: string;
    parent: string;
    text: string;
}

/** Joins two edits of one line. If they overlap, the document's wins. */
export function mergeText(base: string, flow: string, doc: string): string {
    if (flow === base || flow === doc) return doc;
    if (doc === base) return flow;
    const b = base.split(/(\s+)/);
    const change = (text: string) => {
        const t = text.split(/(\s+)/);
        const most = Math.min(b.length, t.length);
        let from = 0;
        while (from < most && b[from] === t[from]) from++;
        let end = 0;
        while (end < most - from && b[b.length - 1 - end] === t[t.length - 1 - end]) end++;
        return { from, to: b.length - end, put: t.slice(from, t.length - end) };
    };
    const f = change(flow);
    const d = change(doc);
    const [first, second] = f.from < d.from ? [f, d] : [d, f];
    if (first.to > second.from || first.from === second.from) return doc;
    return [
        ...b.slice(0, first.from),
        ...first.put,
        ...b.slice(first.to, second.from),
        ...second.put,
        ...b.slice(second.to),
    ].join("");
}

/** The ids in `now` that were moved since `base`. */
export function movedIds(base: readonly Line[], now: readonly Line[]): Set<string> {
    const at = new Map(base.map((l, i) => [l.id, { i, parent: l.parent }]));
    const moved = new Set<string>();
    const runs = new Map<string, { id: string; i: number }[]>();
    for (const l of now) {
        const was = at.get(l.id);
        if (!was) continue;
        if (was.parent !== l.parent) moved.add(l.id);
        else runs.set(l.parent, [...(runs.get(l.parent) ?? []), { id: l.id, i: was.i }]);
    }
    // Under each parent, the longest run still in its old order did not move.
    for (const run of runs.values()) {
        const best = run.map(() => 1);
        const prev = run.map(() => -1);
        let last = 0;
        run.forEach((x, n) => {
            for (let m = 0; m < n; m++) {
                if (run[m].i < x.i && best[m] + 1 > best[n]) [best[n], prev[n]] = [best[m] + 1, m];
            }
            if (best[n] > best[last]) last = n;
        });
        const kept = new Set<number>();
        for (let n = last; n >= 0; n = prev[n]) kept.add(n);
        run.forEach((x, n) => kept.has(n) || moved.add(x.id));
    }
    return moved;
}

/**
 * What both apps should end up with. `base` is what they agreed on last time.
 * Only the order of lines under the same parent means anything.
 */
export function mergeLines<T extends Line>(
    base: readonly Line[],
    flow: readonly T[],
    doc: readonly T[],
): T[] {
    const was = new Map(base.map((l) => [l.id, l]));
    const onFlow = new Map(flow.map((l) => [l.id, l]));
    const inDoc = new Map(doc.map((l) => [l.id, l]));
    const docMoved = movedIds(base, doc);
    const flowMoved = movedIds(base, flow);

    // Start from the document. Leave out what the flow deleted, unless the
    // document reworded it since.
    const out = doc.filter(
        (l) => onFlow.has(l.id) || !was.has(l.id) || l.text !== was.get(l.id)!.text,
    );
    const place = (line: T, n: number) => {
        const old = out.findIndex((l) => l.id === line.id);
        if (old >= 0) out.splice(old, 1);
        for (let m = n - 1; m >= 0; m--) {
            if (flow[m].parent !== line.parent) continue;
            const at = out.findIndex((l) => l.id === flow[m].id && l.parent === line.parent);
            if (at >= 0) return void out.splice(at + 1, 0, line);
        }
        const top = out.findIndex((l) => l.parent === line.parent);
        out.splice(top < 0 ? out.length : top, 0, line);
    };
    flow.forEach((l, n) => {
        const before = was.get(l.id);
        const there = inDoc.get(l.id);
        const text = there ? mergeText(before?.text ?? l.text, l.text, there.text) : l.text;
        if (!there) {
            // New on the flow, or deleted in the document but reworded here.
            if (!before || before.text !== l.text) place({ ...l, text }, n);
        } else if (flowMoved.has(l.id) && !docMoved.has(l.id)) {
            place({ ...l, text }, n);
        } else {
            const at = out.findIndex((o) => o.id === l.id);
            out[at] = { ...out[at], text };
        }
    });
    return out;
}

export type Change<T extends Line = Line> =
    | { do: "remove"; id: string }
    | { do: "text"; id: string; was: string; text: string }
    | { do: "move" | "insert"; line: T; after: string | null };

/** The changes that turn `from` into `to`, in the order to make them. */
export function changesTo<T extends Line>(from: readonly Line[], to: readonly T[]): Change<T>[] {
    const had = new Map(from.map((l) => [l.id, l]));
    const keep = new Set(to.map((l) => l.id));
    const moved = movedIds(from, to);
    const out: Change<T>[] = [];
    for (const l of from) if (!keep.has(l.id)) out.push({ do: "remove", id: l.id });
    const above = new Map<string, string>();
    for (const line of to) {
        const old = had.get(line.id);
        const after = above.get(line.parent) ?? null;
        if (old && old.text !== line.text)
            out.push({ do: "text", id: line.id, was: old.text, text: line.text });
        if (!old || moved.has(line.id)) out.push({ do: old ? "move" : "insert", line, after });
        above.set(line.parent, line.id);
    }
    return out;
}
