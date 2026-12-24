/**
 * The round report: what was read, one line to a speech, in the shape a wiki
 * disclosure takes.
 *
 * A draft comes from the sheets alone. Each side's opening and closing speech
 * gets a line naming the sheets with text in that speech's column, so it is
 * only as good as the sheet titles.
 */

import { getEvent, type SpeechDef } from "@/lib/format/events";
import { columnsForFlowSheet, orderOf } from "@/lib/grid/flowColumns";
import { sortedSheets, type FlowRound, type FlowSheet } from "@/lib/model/flow";

/** What the aff case goes by once the opening speech has said which one it is. */
const CASE = "Case";

/**
 * The ordering in front of a title, as in "1. Taiwan", "2) Cap K" or "1.1. T".
 * A sheet nobody has named is an ordering and nothing more. The digit check is
 * what leaves "1.5 degrees" whole.
 */
const ORDERING = /^(?:\d+[.)]+)+(?!\d)\s*/;

/** A sheet's title without its ordering; empty when nobody has named it. */
export function reportTitle(title: string): string {
    return title.trim().replace(ORDERING, "");
}

/** The speeches a report has a line for, in the order the round speaks them. */
export function reportSpeeches(round: FlowRound): SpeechDef[] {
    const { aff, neg } = getEvent(round.event);
    const ids = new Set(
        [aff[0], neg[0], aff[aff.length - 1], neg[neg.length - 1]].map((s) => s.id),
    );
    return orderOf(round).filter((speech) => ids.has(speech.id));
}

/** The speeches a report has a line for, in a sentence: "1AC, 1NC, 2NR or 2AR". */
export function reportSpeechList(round: FlowRound): string {
    const names = reportSpeeches(round).map((speech) => speech.short);
    return `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;
}

/** One line of a report. */
export function reportLine(speech: SpeechDef, names: Iterable<string>): string {
    return `${speech.short} - ${[...names].join(", ")}`;
}

/** An example report under the event's own speech names. */
export function reportPlaceholder(round: FlowRound): string {
    const { aff, neg } = getEvent(round.event);
    const examples: Record<string, string[]> = {
        [aff[0].id]: ["Taiwan"],
        [neg[0].id]: ["Conditions CP", "Deterrence DA", "T Small Arms"],
        [neg[neg.length - 1].id]: ["Deterrence DA"],
        [aff[aff.length - 1].id]: ["Condo"],
    };
    return reportSpeeches(round)
        .map((speech) => reportLine(speech, examples[speech.id]))
        .join("\n");
}

/** One sheet, reduced to what a report asks of it. */
interface ReportSheet {
    id: string;
    title: string;
    /** The speeches with text on this sheet. */
    spoken: Set<string>;
    isCase: boolean;
}

/**
 * Reads a sheet for the report.
 *
 * An aff sheet holds the case unless a later aff speech is the first to write
 * on it. That one is a position the aff opened then, such as condo, so it goes
 * by its title. A neg speech coming first is a debater who left the case blank
 * and flowed the answers to it.
 */
function readSheet(round: FlowRound, sheet: FlowSheet): ReportSheet {
    const opening = getEvent(round.event).aff[0].id;
    const columns = columnsForFlowSheet(round, sheet);
    const spoken = columns.filter((_, col) => sheet.data.some((row) => row[col]?.trim()));
    const first = spoken[0];
    return {
        id: sheet.id,
        title: reportTitle(sheet.title),
        spoken: new Set(spoken.map((speech) => speech.id)),
        isCase:
            sheet.group === "aff" &&
            columns.some((speech) => speech.id === opening) &&
            (first?.id === opening || first?.side === "neg"),
    };
}

export type ReportDraft =
    /** `unnamed` counts the sheets a line leaves out for having no title. */
    | { ok: true; text: string; unnamed: number }
    /**
     * `blank`: none of the report's speeches has text on any sheet.
     * `unnamed`: some do, and not one of those sheets has a title.
     */
    | { ok: false; reason: "blank" | "unnamed" };

/**
 * Drafts the report from the flow.
 *
 * Every speech keeps its line even with nothing on it. A debater prepping their
 * own last speech rarely flows it, and the bare label is what asks for it.
 */
export function draftReport(round: FlowRound): ReportDraft {
    const opening = getEvent(round.event).aff[0].id;
    // Cross-examination is not a speech, and its columns are periods.
    const sheets = sortedSheets(round)
        .filter((sheet) => sheet.kind !== "cx")
        .map((sheet) => readSheet(round, sheet));

    const unnamed = new Set<string>();
    let named = false;
    const lines = reportSpeeches(round).map((speech) => {
        // A set, so a case spread over several sheets is one "Case".
        const names = new Set<string>();
        for (const sheet of sheets) {
            if (!sheet.spoken.has(speech.id)) continue;
            // The opening speech is where the case gets its name.
            const name = sheet.isCase && speech.id !== opening ? CASE : sheet.title;
            if (name) names.add(name);
            else unnamed.add(sheet.id);
        }
        named ||= names.size > 0;
        return reportLine(speech, names);
    });

    if (!named) return { ok: false, reason: unnamed.size > 0 ? "unnamed" : "blank" };
    return { ok: true, text: lines.join("\n"), unnamed: unnamed.size };
}
