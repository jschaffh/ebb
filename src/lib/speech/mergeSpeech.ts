/**
 * What the flow and the speech doc should both have, from what each has now and
 * what they had last.
 *
 * `mergeLines` is run twice: once over the answers, for the order they are in,
 * and once over the lines in each. A line of ebb's own has two rules besides.
 * One deleted in the doc stays deleted, and one whose answer is gone from the
 * flow goes too.
 */

import { labelled, unlabelled } from "./cellLine";
import { mergeLines, type Line } from "./mergeLines";
import type { SpeechLine } from "./speechLines";

const byId = (lines: readonly SpeechLine[]) => new Map(lines.map((line) => [line.id, line]));

/** The answers and pages in the order their first lines are in. */
const answersIn = (lines: readonly SpeechLine[]): Line[] =>
    [...new Set(lines.map(({ parent }) => parent))].map((id) => ({ id, parent: "", text: "" }));

/** The answers and pages with cells that are staying in the doc, and none on the flow. */
function staying(merged: readonly SpeechLine[], flow: readonly SpeechLine[]): Set<string> {
    const onFlow = new Set(flow.flatMap(({ parent, page }) => [parent, page]));
    const cells = merged.filter(({ role }) => !role);
    return new Set(
        cells.flatMap(({ parent, page }) => [parent, page]).filter((id) => !onFlow.has(id)),
    );
}

export function mergeSpeech(
    base: readonly SpeechLine[],
    flow: readonly SpeechLine[],
    doc: readonly SpeechLine[],
): SpeechLine[] {
    const was = byId(base);
    const inDoc = byId(doc);
    const mine = flow.filter(({ id, role }) => !role || !was.has(id) || inDoc.has(id));
    let merged = mergeLines(base, mine, doc);

    // A line reworded in the doc outlives being deleted on the flow, and the
    // headings over it have to as well.
    const kept = staying(merged, flow);
    if (kept.size > 0) {
        const over = doc.filter(({ role, parent }) => role && kept.has(parent));
        merged = mergeLines(base, [...mine, ...over.map((l) => was.get(l.id) ?? l)], doc);
    }
    const onFlow = byId(flow);
    merged = merged.filter(({ id, role, parent }) => !role || onFlow.has(id) || kept.has(parent));

    const order = mergeLines(answersIn(base), answersIn(mine), answersIn(doc)).map(({ id }) => id);
    const docOrder = answersIn(doc).map(({ id }) => id);
    for (const { id } of answersIn(merged)) {
        if (order.includes(id)) continue;
        const above = docOrder.slice(0, docOrder.indexOf(id)).findLast((a) => order.includes(a));
        order.splice(above === undefined ? 0 : order.indexOf(above) + 1, 0, id);
    }

    const over = new Map([...base, ...doc, ...flow].map((line) => [line.parent, line]));
    return order.flatMap((parent) => {
        const { page, num } = over.get(parent)!;
        return merged
            .filter((line) => line.parent === parent)
            .map((line) => settled(line, onFlow.get(line.id), inDoc.get(line.id), page, num));
    });
}

/** A merged line with what each side alone knows of it. */
function settled(
    { id, parent, text: merged }: SpeechLine,
    flow: SpeechLine | undefined,
    doc: SpeechLine | undefined,
    page: string,
    num: string | undefined,
): SpeechLine {
    // Two edits can leave no words between them, and a line has to have some.
    const text = merged.trim() || doc?.text || flow!.text;
    const { num: _num, label, ...rest } = flow ?? doc!;
    const line = { ...rest, id, parent, page, text, kind: doc?.kind ?? rest.kind };
    const now =
        label && !rest.role
            ? unlabelled(label, rest.text.slice(labelled(label, "").length), text).label
            : undefined;
    return { ...line, ...(num && { num }), ...(now && { label: now }) };
}
