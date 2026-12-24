/**
 * What the flow and the speech doc should both have, from what each has now and
 * what they had last.
 *
 * `mergeLines` is run twice: once over the answers, for the order they are in,
 * and once over the lines in each. A line of ebb's own has two rules besides.
 * One deleted in the doc stays deleted, and one whose answer is gone from the
 * flow goes too.
 */

import { mergeLines, movedIds, type Line } from "./mergeLines";
import type { SpeechLine } from "./speechLines";
import { reworded } from "./wording";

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
    const sides = { numbered: numberedIn(doc), carried: flow };
    const lines = order.flatMap((parent) => {
        const { page, num } = over.get(parent)!;
        return merged
            .filter((line) => line.parent === parent)
            .map((line) =>
                settled(line, was.get(line.id), onFlow.get(line.id), inDoc.get(line.id), {
                    page,
                    num,
                    ...sides,
                }),
            );
    });
    return oneToANumber(lines, inDoc);
}

/**
 * Cells that share a number are one answer. Two can come to have the same one
 * when a line is put under a heading in the doc just as its number is answered on
 * the flow, and then the one the doc has headings for takes in the other.
 */
function oneToANumber(
    lines: readonly SpeechLine[],
    inDoc: ReadonlyMap<string, SpeechLine>,
): SpeechLine[] {
    const answers = new Map<string, string[]>();
    for (const { parent, page, num } of lines) {
        if (!num || parent === page) continue;
        const same = answers.get(`${page} ${num}`) ?? [];
        if (!same.includes(parent)) answers.set(`${page} ${num}`, [...same, parent]);
    }
    const into = new Map<string, string>();
    for (const same of answers.values()) {
        const headed = (parent: string) =>
            lines.some((l) => l.role && l.parent === parent && inDoc.has(l.id));
        const first = same.find(headed) ?? same[0];
        for (const other of same) if (other !== first) into.set(other, first);
    }
    if (into.size === 0) return [...lines];
    const joining = lines.filter(({ parent, role }) => into.has(parent) && !role);
    const rest = lines.filter(({ parent }) => !into.has(parent));
    return rest.flatMap((line, i) => {
        if (rest[i + 1]?.parent === line.parent) return [line];
        const { parent } = line;
        const more = joining.filter((l) => into.get(l.parent) === parent);
        return [line, ...more.map((l) => ({ ...l, parent }))];
    });
}

/** The answers that have their number somewhere, in front of a cell's words or by itself. */
const numberedIn = (lines: readonly SpeechLine[]): Set<string> =>
    new Set(
        lines.flatMap(({ parent, role, label }) =>
            role === "num" || (!role && label !== undefined) ? [parent] : [],
        ),
    );

/** Which answers have their number in the doc, and the lines the flow has them on. */
interface Sides {
    numbered: ReadonlySet<string>;
    carried: readonly SpeechLine[];
}

/**
 * What goes in front of a cell's words, from what ebb would put there now and what the
 * doc has. Rewording it there is kept, and so is taking it out. But one that went along
 * with all the words of its line, which were typed afresh, is put back, and so is one that
 * is on another line of the answer, as when an undo there has it back where it was.
 */
function frontOf(
    base: SpeechLine | undefined,
    flow: SpeechLine | undefined,
    doc: SpeechLine | undefined,
    { numbered }: Sides,
): string | undefined {
    if (!flow) return doc?.label;
    if (flow.made === undefined) return undefined;
    if (!doc) return flow.label;
    if (doc.label !== undefined) {
        // As it was when the two last had it alike, so what the flow has of it is newer.
        if (base?.made !== undefined && doc.label === base.label) return flow.label;
        return reworded(flow.made, doc.made ?? base?.made, doc.label);
    }
    if (base?.made === undefined || base.label === undefined) return flow.label;
    // What is in no answer has the page there, and is not a line of one with the others.
    const isElsewhere = doc.parent !== doc.page && numbered.has(doc.parent);
    return doc.text === base.text && !isElsewhere ? undefined : flow.label;
}

/**
 * What somebody wrote after an answer's number, where that goes and nothing else of the
 * answer has it: the cell is part of another by now, or has no number any more. It is
 * their words, so it stays in front of the cell's.
 */
function leftBehind(
    base: SpeechLine | undefined,
    flow: SpeechLine | undefined,
    doc: SpeechLine | undefined,
    { carried }: Sides,
): string {
    const added = doc?.added;
    if (!flow || flow.made !== undefined || !added) return "";
    const answer = (base ?? doc!).parent;
    const isThere = carried.some(
        ({ parent, role, label, text }) =>
            parent === answer && (role ? text : (label ?? "")).endsWith(added),
    );
    return isThere ? "" : `${added} `;
}

/** A merged line with what each side alone knows of it. */
function settled(
    { id, parent, text: merged }: SpeechLine,
    base: SpeechLine | undefined,
    flow: SpeechLine | undefined,
    doc: SpeechLine | undefined,
    { page, num, ...sides }: { page: string; num: string | undefined } & Sides,
): SpeechLine {
    // Two edits can leave no words between them, and a line has to have some.
    const own = merged.trim() || doc?.text || flow!.text;
    const text = `${leftBehind(base, flow, doc, sides)}${own}`;
    const { num: _num, label: _label, added: _added, ...rest } = flow ?? doc!;
    const line = { ...rest, id, parent, page, text, kind: doc?.kind ?? rest.kind };
    const label = rest.role ? undefined : frontOf(base, flow, doc, sides);
    return { ...line, ...(num && { num }), ...(label && { label }) };
}

/**
 * What both have by now, for when only some of what differs has been settled. A
 * line the two have alike is agreed on, and one they do not is left as it was
 * last agreed on, so that whoever settles it later can tell who changed it.
 */
export function agreedOn(
    base: readonly SpeechLine[],
    flow: readonly SpeechLine[],
    doc: readonly SpeechLine[],
): SpeechLine[] {
    const was = byId(base);
    const onFlow = byId(flow);
    const inDoc = byId(doc);
    const alike = doc.filter(({ id, parent, text }) => {
        const mine = onFlow.get(id);
        return mine?.parent === parent && mine.text === text;
    });
    const same = new Set(alike.map(({ id }) => id));
    const moved = movedIds(
        flow.filter(({ id }) => same.has(id)),
        alike,
    );
    const agreed: SpeechLine[] = alike
        .filter(({ id }) => !moved.has(id) || !was.has(id))
        .map(({ id, kind }) => {
            const { runs: _runs, label, made, ...line } = onFlow.get(id)!;
            // What the doc does for formatting is not in its list of lines.
            const runs = was.get(id)?.runs;
            // What is in front is as the doc has it, which can be behind what the flow wants.
            const there = inDoc.get(id)!;
            const last = there.made ?? was.get(id)?.made;
            const front = line.role
                ? { made }
                : { label: there.label, made: there.label === label ? made : last };
            return {
                ...line,
                kind,
                ...(runs && { runs }),
                ...(front.made !== undefined && { made: front.made }),
                ...("label" in front && front.label !== undefined && { label: front.label }),
            };
        });
    const settledIds = new Set(agreed.map(({ id }) => id));
    base.forEach((line, i) => {
        if (settledIds.has(line.id) || !(onFlow.has(line.id) || inDoc.has(line.id))) return;
        const beside = ({ parent }: SpeechLine) => parent === line.parent;
        const above = base.slice(0, i).findLast((l) => beside(l) && settledIds.has(l.id));
        const top = agreed.findIndex(beside);
        const at = above
            ? agreed.findIndex(({ id }) => id === above.id) + 1
            : top === -1
              ? agreed.length
              : top;
        // One that is somewhere else on each side can still say the same on both.
        const said = onFlow.get(line.id)?.text;
        const isSame = said !== undefined && said === inDoc.get(line.id)?.text;
        agreed.splice(at, 0, isSame ? { ...line, text: said } : line);
        settledIds.add(line.id);
    });
    return agreed;
}
