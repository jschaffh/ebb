/**
 * The number each cell of a speech goes under in its speech doc, whether the
 * flow draws numbers or the debater types them.
 *
 * Which speeches have any is the rule the flow draws numbers by: the 2AC on
 * case, by the 1NC's arguments, and the block on offcase, by the 2AC's.
 */

import { getEvent } from "@/lib/format/events";
import {
    answerColumn,
    argumentStarts,
    argumentsBeside,
    spanText,
    type SheetCells,
} from "@/lib/grid/answerNumbers";
import { markerReader, withoutArgMarker } from "@/lib/grid/argNumber";
import { columnsForFlowSheet } from "@/lib/grid/flowColumns";
import { NUMBERED_BY, numberRule, type NumberSettings } from "@/lib/grid/numberRules";
import type { CellMeta, FlowRound, FlowSheet } from "@/lib/model/flow";

import { oneLine } from "./cellLine";
import { numberMark, numberTitle } from "./numberWords";

export interface SpeechNumbers {
    /** What the speech being answered is called. */
    speech: string;
    /**
     * An answer's number as it looks on the flow, "2AC #1:". One that is typed there can
     * name the speech it is in, as the `cell` that says it does.
     */
    mark(num: string, cell?: string): string;
    /** The same in a heading, with nothing setting it off from what comes after. */
    title(num: string): string;
    /** The column its arguments are in. */
    from: number;
    /** Per row, the number of the argument that starts there. */
    theirs: (number | null)[];
    /** Per row, "3" or "2-3", or "" where the cell has no number. */
    of: string[];
    /** Per row, the cell a number set by hand is read from: the first of its block. */
    kept: number[];
    /**
     * How much of a cell's text is a number typed at the start of it, which is
     * none where the number is set some other way, or where it is all there is.
     */
    headOf(text: string, marks: CellMeta): number;
    /** What the arguments with this number say, or the one a cell is linked to. */
    argument(num: string, linked?: string): string;
}

/** The column a speech has on a sheet, or null where it has none. */
export function columnOf(round: FlowRound, sheet: FlowSheet, speechId: string): number | null {
    if (sheet.kind === "cx") return null;
    const at = columnsForFlowSheet(round, sheet).findIndex(({ id }) => id === speechId);
    return at === -1 ? null : at;
}

/**
 * What the speeches an answer's number can name are called in this round: the one that is
 * answered, and the one it is in. None where a speech answers none by number.
 */
export function namesInNumbers(round: FlowRound, speechId: string): string[] {
    const from = NUMBERED_BY.answers[speechId];
    const columns = round.sheets.flatMap((sheet) => columnsForFlowSheet(round, sheet));
    const names = [from, speechId].flatMap(
        (speech) => columns.find(({ id }) => id === speech)?.short ?? [],
    );
    return from ? names : [];
}

/** Whether a speech's answers are numbered on a sheet. */
function isNumbered(
    round: FlowRound,
    sheet: FlowSheet,
    speechId: string,
    settings: NumberSettings,
): boolean {
    // Typing numbers has no switches, so every speech the rule can reach has them.
    const rule: NumberSettings =
        settings.argNumbering === "automatic"
            ? settings
            : {
                  ...settings,
                  argNumbering: "automatic",
                  number2acAnswers: true,
                  numberBlockAnswers: true,
              };
    return numberRule(getEvent(round.event).id, sheet, speechId, rule) === "answers";
}

export function numbersIn(
    round: FlowRound,
    sheet: FlowSheet,
    speechId: string,
    settings: NumberSettings,
    cells: SheetCells,
): SpeechNumbers | null {
    if (!isNumbered(round, sheet, speechId, settings)) return null;
    const columns = columnsForFlowSheet(round, sheet);
    const col = columns.findIndex(({ id }) => id === speechId);
    const from = columns.findIndex(({ id }) => id === NUMBERED_BY.answers[speechId]);
    if (col === -1 || from === -1) return null;
    const speech = columns[from].short;
    const { argMarker } = settings;
    const theirMarker = markerReader(argMarker, speech);
    const ownMarker = markerReader(argMarker, columns[col].short);
    const typed = settings.argNumbering !== "automatic";
    // Typed, an answer can say its number as the argument's or as its own.
    const markerIn = (text: string) => theirMarker(text) ?? (typed ? ownMarker(text) : null);
    const theirs = argumentStarts(cells, from, theirMarker);

    let of: string[];
    let kept = Array.from({ length: cells.rows }, (_, row) => row);
    if (typed) {
        let current = "";
        of = Array.from({ length: cells.rows }, (_, row) => {
            const text = cells.text(row, col);
            if (!text.trim()) return "";
            // A cell with no number of its own joins the answer above it. But a header is
            // over what is under it.
            const { kind, block } = cells.marks(row, col);
            const under = row + 1 < cells.rows ? cells.marks(row + 1, col).block : undefined;
            const isOver = kind === "block" && block !== undefined && block === under;
            const marker = markerIn(text) ?? (isOver ? markerIn(cells.text(row + 1, col)) : null);
            if (marker) current = `${marker.number}`;
            return current;
        });
    } else {
        const answers = answerColumn(round, sheet, cells, settings);
        of = (answers?.numbers ?? []).map((n) => (n && n !== "none" ? spanText(n) : ""));
        kept = answers?.heads ?? kept;
    }

    const beside = argumentsBeside(theirs);
    const words = (row: number) =>
        oneLine(withoutArgMarker(cells.text(row, from).split("\n")[0], argMarker, speech));
    const said = (n: number): string => {
        const start = theirs.indexOf(n);
        return start === -1 ? "" : words(start);
    };
    return {
        speech,
        mark(num, cell = "") {
            const isOwn = typed && !theirMarker(cell) && ownMarker(cell) !== null;
            return numberMark(argMarker, isOwn ? columns[col].short : speech, num);
        },
        title: (num) => numberTitle(argMarker, speech, num),
        from,
        theirs,
        of,
        kept,
        headOf(text, { num }) {
            const marker = typed || !num ? markerIn(text) : null;
            const rest = marker && text.slice(marker.length).replace(/^[\s.:)]+/, "");
            return rest ? text.length - rest.length : 0;
        },
        argument(num, linked) {
            const [low, high = low] = num.split("-").map(Number);
            if (linked && low === high) {
                const row = beside.findIndex(
                    (n, r) => n === low && cells.marks(r, from).id === linked,
                );
                if (row !== -1 && words(row)) return words(row);
            }
            const all = Array.from({ length: Math.max(high - low + 1, 0) }, (_, i) =>
                said(low + i),
            );
            return all.filter((text) => text !== "").join(" / ");
        },
    };
}
