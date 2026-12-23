/**
 * Which speeches automatic argument numbers reach. Two in policy answer a
 * numbered list: the 2AC on case, which answers the 1NC, and the block on
 * offcase, which answers the 2AC. The speech after each can extend an argument
 * off that same list, and name it by the same number.
 */

import { getEvent, type EventId } from "@/lib/format/events";
import type { FlowSheet } from "@/lib/model/flow";

/** How argument numbers get onto the flow: typed by hand, or drawn. */
export type ArgNumbering = "typed" | "automatic";

/** The settings argument numbers are worked out from. */
export interface NumberSettings {
    argNumbering: ArgNumbering;
    /** The look of a number, as `formatArgMarker` reads it. */
    argMarker: string;
    /** Numbers the 2AC's answers on case. */
    number2acAnswers: boolean;
    /** Numbers the block's answers on offcase. */
    numberBlockAnswers: boolean;
    /** Labels the 1AR's extensions on offcase. */
    label1arExtensions: boolean;
    /** Labels the block's extensions on case. */
    labelBlockExtensions: boolean;
    /** The look of an extension label. Empty follows DEFAULT_EXTENSION_MARKER. */
    extensionMarker: string;
}

/** The number settings alone, out of a store that holds them among others. */
export function numberSettingsOf(s: NumberSettings): NumberSettings {
    return {
        argNumbering: s.argNumbering,
        argMarker: s.argMarker,
        number2acAnswers: s.number2acAnswers,
        numberBlockAnswers: s.numberBlockAnswers,
        label1arExtensions: s.label1arExtensions,
        labelBlockExtensions: s.labelBlockExtensions,
        extensionMarker: s.extensionMarker,
    };
}

export type NumberRule = "answers" | "extensions";

/** The speech whose arguments each rule numbers a speech by. */
export const NUMBERED_BY: Record<NumberRule, Record<string, string>> = {
    answers: { "2ac": "1nc", block: "2ac" },
    extensions: { block: "1nc", "1ar": "2ac" },
};

/**
 * What a speech's cells wear on this page: the number of the argument each
 * answers, the number of the argument each extends, or nothing. A page is case
 * or offcase by the speech it starts with, and one that starts with any other
 * has no numbers.
 */
export function numberRule(
    eventId: EventId,
    sheet: Pick<FlowSheet, "group" | "kind" | "startSpeechId">,
    speechId: string,
    settings: NumberSettings,
): NumberRule | null {
    if (settings.argNumbering !== "automatic" || eventId !== "policy") return null;
    if (sheet.kind === "cx") return null;
    const side = sheet.group === "neg" ? "neg" : "aff";
    const start = sheet.startSpeechId ?? getEvent(eventId)[side][0].id;
    if (start === "1ac") {
        if (speechId === "2ac" && settings.number2acAnswers) return "answers";
        if (speechId === "block" && settings.labelBlockExtensions) return "extensions";
    }
    if (start === "1nc") {
        if (speechId === "block" && settings.numberBlockAnswers) return "answers";
        if (speechId === "1ar" && settings.label1arExtensions) return "extensions";
    }
    return null;
}
