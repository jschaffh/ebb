/**
 * A round written out as text, for the suites that ask what of it goes in a
 * speech doc.
 *
 * Each page is a table with one line per row and a bar between speeches. Marks
 * go in braces after a cell's text: `{card}`, `{block=b1}`, `{id=a}`. A slash is
 * a line break inside the cell, which is where a cite goes.
 */

import type { NumberSettings } from "@/lib/grid/numberRules";
import { makeFlowRound, makeFlowSheet, type CellMeta, type FlowRound } from "@/lib/model/flow";
import { spelled } from "@/lib/speech/docLabels";
import type { SpeechLine, SpeechSettings } from "@/lib/speech/speechLines";

export const DRAWN: NumberSettings = {
    argNumbering: "automatic",
    argMarker: "",
    number2acAnswers: true,
    numberBlockAnswers: true,
    label1arExtensions: false,
    labelBlockExtensions: false,
    extensionMarker: "",
};
export const TYPED: NumberSettings = { ...DRAWN, argNumbering: "typed" };

const KINDS = ["pocket", "hat", "block", "analytic"];

function cellOf(source: string): { text: string | null; meta: CellMeta } {
    const meta: CellMeta = {};
    const text = source.replace(/\{([^}]*)\}/g, (_, mark: string) => {
        const [key, value] = mark.split("=");
        if (key === "ref") {
            meta.source = { app: "cardmirror", token: "", key: "", ref: value };
        } else if (KINDS.includes(key) && value === undefined) {
            meta.kind = key as CellMeta["kind"];
        } else Object.assign(meta, { [key]: value ?? true });
        return "";
    });
    return { text: text.trim().replace(/ ?\/ ?/g, "\n") || null, meta };
}

export interface PageSource {
    title: string;
    /** The side whose first speech it starts with: "aff" for case. */
    group: "aff" | "neg";
    rows: string;
}

/** A policy round with these pages, whose sheet ids are their titles. */
export function roundOf(...pages: PageSource[]): FlowRound {
    const round = makeFlowRound();
    round.sheets = [
        round.sheets[0],
        ...pages.map(({ title, group, rows }, order) => {
            const sheet = { ...makeFlowSheet({ title, group, order }), id: title };
            sheet.data = rows
                .trim()
                .split("\n")
                .map((row, r) =>
                    row.split("|").map((source, c) => {
                        const { text, meta } = cellOf(source);
                        if (Object.keys(meta).length > 0) sheet.meta[`${r},${c}`] = meta;
                        return text;
                    }),
                );
            return sheet;
        }),
    ];
    return round;
}

export function settingsFor(
    round: FlowRound,
    changes: Partial<SpeechSettings> = {},
): SpeechSettings {
    return {
        pages: new Set(round.sheets.filter(({ kind }) => kind !== "cx").map(({ id }) => id)),
        numbers: DRAWN,
        headings: "number",
        afterNumber: "[xxx]",
        numberLine: "argument",
        speechName: "2NC",
        ...changes,
    };
}

/** The lines as a doc would show them: what each is, and what it says. */
export const shown = (lines: readonly SpeechLine[]): string[] =>
    lines.map((line) => `${line.kind}: ${spelled(line)}${line.ref ? ` <${line.ref}>` : ""}`);
