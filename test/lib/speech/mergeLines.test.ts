import { describe, expect, it } from "vitest";

import { changesTo, mergeLines, mergeText, type Change, type Line } from "@/lib/speech/mergeLines";

import { randomFrom } from "../../support/speechDoc";

describe("mergeText", () => {
    it("keeps both changes to different words of a line", () => {
        expect(
            mergeText("2AC 1 [xxx] No link", "2AC 2 [xxx] No link", "2AC 1 [start here] No link"),
        ).toBe("2AC 2 [start here] No link");
    });

    it("takes the document's words where both changed the same ones", () => {
        expect(mergeText("No link", "No real link", "Zero links")).toBe("Zero links");
        expect(mergeText("No link", "No turn", "No impact")).toBe("No impact");
    });

    it("takes the side that changed when only one did", () => {
        expect(mergeText("a", "b", "a")).toBe("b");
        expect(mergeText("a", "a", "b")).toBe("b");
    });
});

/** Makes the changes to a list the way an app would, one after another. */
function make(list: readonly Line[], changes: readonly Change[]): Line[] {
    const now = [...list];
    for (const change of changes) {
        if (change.do === "remove") {
            now.splice(
                now.findIndex(({ id }) => id === change.id),
                1,
            );
        } else if (change.do === "text") {
            const at = now.findIndex(({ id }) => id === change.id);
            expect(now[at].text).toBe(change.was);
            now[at] = { ...now[at], text: change.text };
        } else {
            const { line, after } = change;
            const old = now.findIndex(({ id }) => id === line.id);
            if (old >= 0) now.splice(old, 1);
            const top = now.findIndex(({ parent }) => parent === line.parent);
            const at =
                after === null
                    ? top < 0
                        ? now.length
                        : top
                    : now.findIndex(({ id }) => id === after) + 1;
            now.splice(at, 0, line);
        }
    }
    return now;
}

/** The lines under each parent, in order, which is all of the order that means anything. */
const under = (list: readonly Line[]) => {
    const parents: Record<string, string[]> = {};
    for (const { id, parent, text } of list) (parents[parent] ??= []).push(`${id}=${text}`);
    return parents;
};

describe("two lists edited at once", () => {
    it("come out the same with no line lost or doubled, in 3,000 random sessions", () => {
        for (let seed = 0; seed < 3000; seed++) {
            const random = randomFrom(seed);
            const pick = (n: number) => Math.floor(random() * n);
            let made = 0;
            const deleted = new Set<string>();
            const edit = (list: readonly Line[]): Line[] => {
                const now = [...list];
                for (let n = pick(4); n > 0; n--) {
                    const at = pick(now.length);
                    const parent = `p${pick(3)}`;
                    const what = random();
                    if (what < 0.4 || now.length === 0) {
                        now.splice(at, 0, { id: `l${made++}`, parent, text: `t${pick(9)} x y` });
                    } else if (what < 0.6) {
                        const words = now[at].text.split(" ");
                        words[pick(words.length)] = `w${pick(99)}`;
                        now[at] = { ...now[at], text: words.join(" ") };
                    } else if (what < 0.8) {
                        const [line] = now.splice(at, 1);
                        now.splice(pick(now.length + 1), 0, { ...line, parent });
                    } else deleted.add(now.splice(at, 1)[0].id);
                }
                return now;
            };
            let base: Line[] = [];
            let [flow, doc] = [base, base];
            for (let round = 0; round < 6; round++) {
                [flow, doc] = [edit(flow), edit(doc)];
                const all = new Set([...flow, ...doc].map(({ id }) => id));
                const merged = mergeLines(base, flow, doc);
                expect(new Set(merged.map(({ id }) => id)).size).toBe(merged.length);
                for (const id of all) {
                    if (!deleted.has(id)) expect(merged.some((l) => l.id === id)).toBe(true);
                }
                // Some of what was sent is refused, and the next round starts over.
                if (random() < 0.2) continue;
                doc = make(doc, changesTo(doc, merged));
                flow = make(flow, changesTo(flow, merged));
                expect(under(doc)).toEqual(under(merged));
                expect(under(flow)).toEqual(under(merged));
                base = merged;
            }
        }
    });
});
