/**
 * Search over the flows folder, by what Round Info and the sheet titles say.
 *
 * A query is free words plus fields named by a prefix: `berkeley j:smith cap`.
 * Every part has to hold. The folder is prepared once into lowercase text when
 * the finder opens, so a keystroke compares strings and builds nothing.
 */

import { sideLabels } from "@/lib/format/events";
import type { Side } from "@/lib/model/types";
import { basename, dirname } from "@/lib/persistence/flowPaths";
import { rank } from "@/lib/search/match";
import { buildSummary, recentLabel } from "@/lib/start/summary";

import type { FlowHeader, ListedFlow } from "./flowListing";

// --- Prepared flows ----------------------------------------------------------

type Field = "tournament" | "round" | "aff" | "neg" | "judge" | "sheet" | "rfd" | "report";

/** Text a row does not show, and the name a snippet of it goes under. */
interface HiddenText {
    source: string;
    text: string;
}

export interface SearchableFlow {
    path: string;
    /** The matchup, or the file name when the round has not been scouted. */
    label: string;
    tournament: string;
    round: string;
    judge: string;
    /** The day the round was held, or was made when Round Info has no date. */
    date: string;
    /** The winner in the event's own words, or null while undecided. */
    winner: { side: Side; label: string } | null;
    /** Where it is below the flows folder, as "2026/finals/"; "" at the top. */
    folder: string;
    cloudOnly: boolean;
    /** Its path leads nowhere until iCloud has downloaded it. */
    placeholder: boolean;
    /** Nothing was read, so its row can only be a name. */
    unread: boolean;
    /** Lowercase text per field a prefix can name. */
    fields: Record<Field, string>;
    /** Who, where and when: what a debater names a round by. */
    names: string;
    /** `names`, and behind them the sheet titles and where the file is. */
    front: string;
    /** The writing: RFD and report. */
    prose: string;
    /** What the row shows, which needs no snippet to explain it. */
    shown: string;
    hidden: Record<"sheet" | "debaters" | "rfd" | "report" | "file", HiddenText>;
}

/** One line, one space between words. A lone space is left out of the match,
 *  since an RFD is hundreds of them and each would be replaced by itself. */
const flat = (text: string) => text.replace(/\s{2,}|[^\S ]/g, " ").trim();
const lower = (...parts: (string | undefined)[]) => flat(parts.join(" ")).toLowerCase();

/** The day `ts` falls on here, or "" for a stamp no calendar holds. */
function dayOf(ts: number): string {
    const at = new Date(ts);
    if (!ts || Number.isNaN(at.getTime())) return "";
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** "2026-02-14" as "Feb 14, 2026", or "" when it names no month. */
function showDay(day: string): string {
    const [year, month, date] = day.split("-").map(Number);
    const name = MONTHS[month - 1];
    return name ? `${name} ${date}, ${year}` : "";
}

/** The number in "3", "R3", "Rd. 3" or "Round 3", which are one round. */
function roundNumber(round: string): string | null {
    return /^(?:r|rd|rnd|round)?[\s.#]*(\d+)$/i.exec(round.trim())?.[1] ?? null;
}

function folderBelow(dir: string, path: string): string {
    const top = dir.replace(/[/\\]+$/, "");
    const folder = dirname(path);
    if (!folder.startsWith(top)) return "";
    // For reading and searching, never for opening, so one separator does.
    const below = folder.slice(top.length).replace(/\\/g, "/").replace(/^\/+/, "");
    return below && `${below}/`;
}

function winnerOf(header: FlowHeader | null): SearchableFlow["winner"] {
    const side = header?.scouting.decision?.vote;
    return side ? { side, label: sideLabels(header.event)[side].label } : null;
}

function prepare(dir: string, listed: ListedFlow, day: string) {
    const { path, cloudOnly, placeholder, header } = listed;
    const sc = header?.scouting;
    const summary = header && buildSummary({ id: "", ...header });
    const people = (side: Side) =>
        [sc?.[side].first, sc?.[side].second]
            .map((d) => flat(`${d?.first ?? ""} ${d?.last ?? ""}`))
            .filter(Boolean)
            .join(", ");

    const number = roundNumber(sc?.round ?? "");
    const round = number ? `Round ${number}` : flat(sc?.round ?? "");
    const flow = {
        path,
        label: recentLabel(summary, path),
        tournament: flat(sc?.tournament ?? ""),
        round: flat(sc?.flight ? `${round} Flight ${sc.flight}` : round),
        judge: flat(sc?.judge ?? ""),
        date: showDay(day),
        winner: winnerOf(header),
        folder: folderBelow(dir, path),
        cloudOnly,
        placeholder,
        unread: header === null,
    };

    const outcome = flow.winner ? `${flow.winner.label} won` : header ? "undecided" : "";
    const shown = lower(
        flow.label,
        flow.tournament,
        flow.round,
        flow.judge,
        flow.date,
        outcome,
        flow.folder,
    );
    const debaters = [people("aff"), people("neg")].filter(Boolean).join(", ");
    const file = basename(path);
    const sheets = (header?.sheets ?? []).map(flat).filter(Boolean).join(", ");
    const report = flat(sc?.report ?? "");
    const rfd = flat(sc?.decision?.rfd ?? "");

    const names = lower(
        flow.label,
        summary?.affTeam,
        summary?.negTeam,
        sc?.affSchool,
        sc?.negSchool,
        debaters,
        flow.tournament,
        flow.round,
        number ? `R${number}` : "",
        flow.judge,
        flow.date,
        sc?.date,
        outcome,
    );
    return {
        ...flow,
        fields: {
            tournament: lower(flow.tournament),
            // Without the flight, whose number is not a round's.
            round: lower(sc?.round, round, number ? `R${number}` : ""),
            aff: lower(summary?.affTeam, sc?.affSchool, people("aff")),
            neg: lower(summary?.negTeam, sc?.negSchool, people("neg")),
            judge: lower(flow.judge),
            sheet: sheets.toLowerCase(),
            rfd: rfd.toLowerCase(),
            report: report.toLowerCase(),
        },
        names,
        front: `${names} ${lower(sheets, flow.folder + file)}`,
        prose: `${rfd} ${report}`.toLowerCase(),
        shown,
        hidden: {
            sheet: { source: "Sheets", text: sheets },
            debaters: { source: "Debaters", text: debaters },
            rfd: { source: "RFD", text: rfd },
            report: { source: "Report", text: report },
            file: { source: "File", text: file },
        },
    } satisfies SearchableFlow;
}

/** The listing of `dir`, ready to search, newest round first. */
export function prepareFlows(dir: string, flows: readonly ListedFlow[]): SearchableFlow[] {
    return flows
        .map((flow) => {
            const made = flow.header?.createdAt || flow.mtimeMs;
            const held = flow.header?.scouting.date ?? "";
            return { flow, made, day: DAY.test(held) ? held : dayOf(made) };
        })
        .sort((a, b) => (a.day === b.day ? b.made - a.made : a.day < b.day ? 1 : -1))
        .map(({ flow, day }) => prepare(dir, flow, day));
}

// --- Queries -----------------------------------------------------------------

export type DecisionFilter = "any" | Side | "undecided";

export interface Query {
    /** Words and quoted phrases that may land in any field. */
    free: string[];
    fielded: { field: Field; text: string }[];
    /** From `won:`. "unknown" is a value that names no decision. */
    won: Side | "undecided" | "unknown" | null;
}

const PREFIXES: Record<string, Field | "won"> = {
    t: "tournament",
    tournament: "tournament",
    r: "round",
    round: "round",
    aff: "aff",
    gov: "aff",
    neg: "neg",
    opp: "neg",
    j: "judge",
    judge: "judge",
    won: "won",
    sheet: "sheet",
    rfd: "rfd",
    report: "report",
};

const NAMES = Object.keys(PREFIXES).join("|");

/**
 * A prefix and its value, a quoted phrase, or a word. An open quote runs to the
 * end, since that is what one looks like while it is being typed, and a prefix
 * followed by a space takes the next word unless that word is a prefix itself.
 */
const TERM = new RegExp(
    `(${NAMES}):\\s*(?!(?:${NAMES}):)(?:"([^"]*)"?|([^\\s"]*))|"([^"]*)"?|\\S+`,
    "gi",
);

const DECISIONS: [string, Side | "undecided"][] = [
    ["affirmative", "aff"],
    ["government", "aff"],
    ["negative", "neg"],
    ["opposition", "neg"],
    ["none", "undecided"],
    ["undecided", "undecided"],
];

export function parseQuery(text: string): Query {
    const query: Query = { free: [], fielded: [], won: null };
    for (const [whole, prefix, quoted, bare, phrase] of text.matchAll(TERM)) {
        if (prefix === undefined) {
            const word = flat(phrase ?? whole).toLowerCase();
            if (word) query.free.push(word);
            continue;
        }
        const field = PREFIXES[prefix.toLowerCase()];
        const value = flat(quoted ?? bare ?? "").toLowerCase();
        // A prefix with nothing after it is one still being typed.
        if (!value) continue;
        if (field === "won") {
            // Any start of a word counts: "aff" and "gov" are how these are
            // written, and "won:n" is one of them half typed.
            query.won = DECISIONS.find(([name]) => name.startsWith(value))?.[1] ?? "unknown";
        } else {
            query.fielded.push({ field, text: value });
        }
    }
    return query;
}

// --- Matching ----------------------------------------------------------------

/** A number names a whole round, so `r:1` is Round 1 and never Round 12. */
function holdsRound(round: string, wanted: string): boolean {
    for (let i = round.indexOf(wanted); i >= 0; i = round.indexOf(wanted, i + 1)) {
        const before = /^\d/.test(wanted) && /\d/.test(round[i - 1] ?? "");
        const after = /\d$/.test(wanted) && /\d/.test(round[i + wanted.length] ?? "");
        if (!before && !after) return true;
    }
    return false;
}

function decided(flow: SearchableFlow, wanted: DecisionFilter | "unknown"): boolean {
    if (wanted === "any") return true;
    // An unread flow's decision is not known, which is not the same as open.
    if (wanted === "undecided") return !flow.unread && flow.winner === null;
    return flow.winner?.side === wanted;
}

/**
 * The flows `query` finds, best first and newest first within that. `flows` is
 * in newest-first order already, and both sorts are stable.
 *
 * A round named by its teams, tournament or judge comes above one where the
 * words reach into a sheet title or a file name, and both come above one where
 * they are only in the RFD or the report.
 */
export function searchFlows(
    flows: readonly SearchableFlow[],
    query: Query,
    decision: DecisionFilter = "any",
): SearchableFlow[] {
    const phrases = query.free.filter((term) => term.includes(" "));
    const kept = flows.filter(
        (flow) =>
            decided(flow, decision) &&
            decided(flow, query.won ?? "any") &&
            query.fielded.every(({ field, text }) =>
                field === "round"
                    ? holdsRound(flow.fields.round, text)
                    : flow.fields[field].includes(text),
            ) &&
            phrases.every((text) => flow.front.includes(text) || flow.prose.includes(text)),
    );
    const words = query.free.join(" ");
    const newestFirst = () => 0;
    // The space in front keeps every name one word start among others. Without
    // it the team that happens to be listed first would outrank a newer round
    // that names the same school second.
    const named = rank(
        kept,
        words,
        (f) => ` ${f.names}`,
        (f) => f.front,
        newestFirst,
    );
    if (named.length === kept.length) return named;
    const found = new Set(named);
    const written = rank(
        kept.filter((f) => !found.has(f)),
        words,
        () => "",
        (f) => `${f.front} ${f.prose}`,
        newestFirst,
    );
    return [...named, ...written];
}

// --- Snippets ----------------------------------------------------------------

export interface Snippet {
    /** Where the words are: "RFD", "Report", "Sheets", "Debaters" or "File". */
    source: string;
    before: string;
    hit: string;
    after: string;
}

const LEAD = 24;
const TRAIL = 72;

function cut({ source, text }: HiddenText, term: string): Snippet | null {
    // Matched on the text itself rather than its lowercase copy, whose offsets
    // drift where a letter changes length.
    const found = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").exec(text);
    if (!found) return null;
    const end = found.index + found[0].length;
    let start = Math.max(0, found.index - LEAD);
    if (start > 0) {
        const word = text.indexOf(" ", start);
        start = word >= 0 && word < found.index ? word + 1 : found.index;
    }
    const after = text.slice(end, end + TRAIL);
    return {
        source,
        before: (start > 0 ? "..." : "") + text.slice(start, found.index),
        hit: found[0],
        after: end + TRAIL < text.length ? `${after}...` : after,
    };
}

/**
 * The text that explains why `flow` was found, when the row itself does not:
 * a hit in the RFD, the report, a sheet title, a debater's name or the file
 * name. Null when everything the query names is already on screen.
 */
export function snippetFor(flow: SearchableFlow, query: Query): Snippet | null {
    const { sheet, debaters, rfd, report, file } = flow.hidden;
    for (const { field, text } of query.fielded) {
        if (field === "sheet" || field === "rfd" || field === "report") {
            return cut(flow.hidden[field], text);
        }
        if ((field === "aff" || field === "neg") && !flow.shown.includes(text)) {
            const at = cut(debaters, text);
            if (at) return at;
        }
    }
    for (const term of query.free) {
        if (flow.shown.includes(term)) continue;
        for (const place of [sheet, debaters, rfd, report, file]) {
            const at = cut(place, term);
            if (at) return at;
        }
    }
    return null;
}
