/** A random speech on a random flow, and ops made to one with no grid on screen. */

import { projectDoc, seedDoc } from "@/lib/collab/doc";
import { applyOp, type CollabOp } from "@/lib/collab/ops";
import { createClock } from "@/lib/collab/stamp";
import type { CollabDoc } from "@/lib/collab/types";
import type { CellMeta, FlowRound } from "@/lib/model/flow";

import { roundOf } from "./speechRound";

export function replicaWith(round: FlowRound, ops: readonly CollabOp[]): CollabDoc {
    let doc = seedDoc(round);
    const context = { actor: "me", clock: createClock("me") };
    for (const op of ops) doc = applyOp(doc, op, context);
    return doc;
}

export const withOps = (round: FlowRound, ops: readonly CollabOp[]): FlowRound =>
    projectDoc(replicaWith(round, ops), round);

/** The words cells are made of. A break between two is as likely as a space. */
const WORDS = ["link", "turn", "no", "impact", "perm", "solves", "case", "Smith", "2AC"];

export interface Dice {
    chance(odds: number): boolean;
    upTo(n: number): number;
    pick<T>(list: readonly T[]): T;
}

export function diceFrom(random: () => number): Dice {
    const upTo = (n: number) => Math.floor(random() * n);
    return {
        chance: (odds) => random() < odds,
        upTo,
        pick: (list) => list[upTo(list.length)],
    };
}

export const phrase = ({ upTo, pick }: Dice) =>
    Array.from({ length: 1 + upTo(4) }, () => pick(WORDS)).join(" ");

/**
 * Two offcase pages and a case page with a speech in the block, in every shape a
 * debater can leave one: blocks, bars, gaps, numbers set by hand and links.
 */
export function randomRound(dice: Dice, typed = false): FlowRound {
    const { chance, upTo, pick } = dice;
    let made = 0;
    const page = (title: string, group: "aff" | "neg") => {
        const lead = group === "aff" ? 1 : 0;
        const rows = 2 + upTo(8);
        const round = roundOf({ title, group, rows: "x" });
        const [, sheet] = round.sheets;
        sheet.data = Array.from({ length: rows }, () => Array.from({ length: 5 }, () => null));
        sheet.meta = {};
        const put = (row: number, col: number, text: string, meta: CellMeta = {}) => {
            sheet.data[row][lead + col] = text;
            if (Object.keys(meta).length > 0) sheet.meta[`${row},${lead + col}`] = meta;
        };
        let n = 0;
        let block: string | undefined;
        for (let row = 0; row < rows; row++) {
            if (chance(0.6)) {
                const said = typed || chance(0.1) ? `2AC #${++n} ` : "";
                put(row, 1, said + phrase(dice), chance(0.1) ? { group: true } : {});
            }
            if (chance(0.3)) put(row, 3, phrase(dice));
            if (chance(0.25)) continue;
            const marks: CellMeta = { id: `00000000-0000-4000-8000-${title}${made++}` };
            let text = phrase(dice);
            if (chance(0.2)) {
                Object.assign(marks, { kind: "block", bold: true });
                marks.block = block = `${title}-${row}`;
            } else if (block && chance(0.7)) {
                Object.assign(marks, { card: true, block });
                text += `\n${pick(["Smith 24", "Jones 23"])}`;
            } else {
                block = undefined;
                if (chance(0.2)) marks.card = true;
                if (chance(0.1)) marks.kicked = true;
                if (chance(0.1)) text += `\n${phrase(dice)}`;
            }
            if (typed && chance(0.3)) text = `2AC #${1 + upTo(4)} ${text}`;
            if (!typed && chance(0.2)) marks.num = pick(["=", "-", "1", "2", "2-3"]);
            put(row, 2, text, marks);
        }
        return sheet;
    };
    const round = roundOf();
    round.sheets.push(
        { ...page("a", "neg"), order: 0 },
        { ...page("b", "neg"), order: 1 },
        { ...page("c", "aff"), order: 2 },
    );
    return round;
}
