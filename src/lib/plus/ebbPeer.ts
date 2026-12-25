/**
 * Sharing a round with someone who is on ebb.
 *
 * ebb's grid redraws a cell's marks from the ones it knows and sends back only
 * those, so a mark of ebb+'s own is erased by any restyle on the far side. It
 * cannot be left there either: ebb keeps the mark in its replica and loses it
 * from its grid, takes the two for having drifted apart once the session is
 * over, and rebuilds the sheet under new names. The next time the two connect,
 * every line of that sheet is in it twice.
 *
 * So a link to ebb carries only what ebb knows, and this side keeps its own
 * marks through whatever comes back. Both happen here, on the link, and nothing
 * above it can tell. Links between two copies of ebb+ carry everything and never
 * pass through here, which is why a mark taken off by a partner on ebb+ stays
 * off. A host on ebb+ has its marks back before it passes a change on.
 * What a host on ebb cannot carry it cannot pass on either: with one in the
 * middle, two copies of ebb+ do not see each other's own marks.
 *
 * The two find that out when they next share the round directly, and
 * `linkToPlus` puts both sets of marks on the cell before a restyle can take one
 * of them for the other's removal.
 *
 * Nothing here writes anything new in answer to a restyle, so there is no
 * answering back and forth for two copies of ebb+ to fall into. What this side
 * sends of its own accord is `withoutStrays` and the marks of a direct link's
 * first message, and each leaves nothing behind to send again.
 */

import { emptyVector } from "@/lib/collab/delta";
import { hashText } from "@/lib/collab/hash";
import type { PeerConn, WireMessage } from "@/lib/collab/peerLink";
import { compareStamps, ORIGIN_STAMP } from "@/lib/collab/stamp";
import { compareCells, type CollabCell, type CollabDoc, type Json } from "@/lib/collab/types";
import { formatOf } from "@/lib/grid/cellFormat";
import { rebaseRuns } from "@/lib/grid/textRuns";
import type { CellMeta } from "@/lib/model/flow";

import { mapValues, PLUS_MARKS, split, withSourceKey } from "./ebbCompat";
import { keptApart } from "./sameCell";
import { compareVersions, isWhole } from "./twoVersions";

/**
 * How ebb+ says what it is, in the list ebb leaves empty and reads nothing from.
 * The reply to a greeting carries it too, as a field ebb ignores.
 */
export const CAPABILITIES = ["ebb-plus"];

/** Whether a greeting, or the answer to one, came from ebb and not from ebb+. */
export function saysEbb({ capabilities }: { capabilities?: unknown }): boolean {
    return !Array.isArray(capabilities) || !capabilities.includes(CAPABILITIES[0]);
}

type Bag = Record<string, Json>;

const hasMarks = (bag: Bag) => PLUS_MARKS.some((mark) => Object.hasOwn(bag, mark));

/** Every cell of a document changed by `change`, or the same document when none was. */
function mapCells(
    doc: CollabDoc,
    change: (cell: CollabCell, sheetId: string, key: string) => CollabCell,
): CollabDoc {
    const sheets = mapValues(doc.sheets, (sheet, id) => {
        const cells = mapValues(sheet.cells, (cell, key) => change(cell, id, key));
        return cells === sheet.cells ? sheet : { ...sheet, cells };
    });
    return sheets === doc.sheets ? doc : { ...doc, sheets };
}

/** The document as ebb is given it: every mark it knows, and none it does not. */
export function forEbb(doc: CollabDoc): CollabDoc {
    return mapCells(doc, (cell) => {
        const readable = withSourceKey(cell.meta);
        const meta = hasMarks(readable) ? split(readable).shared : readable;
        if (meta === cell.meta) return cell;
        // Everything read off a file has the one origin stamp, and ebb may have
        // opened this file too and hold the marks from it. The next stamp up
        // wins over that and loses to anything a person did.
        const seeded = compareStamps(cell.metaStamp, ORIGIN_STAMP) === 0;
        return { ...cell, meta, metaStamp: seeded ? above(cell.metaStamp) : cell.metaStamp };
    });
}

const above = (stamp: CollabCell["metaStamp"]) => ({ ...stamp, counter: stamp.counter + 1 });

/** This side's own marks, on the same letters of a text ebb has edited. */
function refitted(own: Bag, was: string, now: string): Bag {
    const { runs } = formatOf(own as CellMeta, was);
    if (runs.length === 0) return own;
    const { runs: _runs, ...rest } = own;
    const at = rebaseRuns(was, now, runs) as unknown as Json;
    return (at as Json[]).length > 0 ? { ...rest, runs: { of: hashText(now), at } } : rest;
}

/**
 * The marks that went with a text ebb emptied, by cell. ebb undoes a Delete by
 * typing the text back, and that is the only sign of it there is.
 */
export type Emptied = Map<string, { text: string; own: Bag }>;

/** One cell from ebb, with this side's marks kept on it. */
function keepingOwn(
    theirs: CollabCell,
    mine: CollabCell,
    emptied: Emptied,
    name: string,
): CollabCell {
    const { shared, own } = split(mine.meta);
    const restyled = compareStamps(theirs.metaStamp, mine.metaStamp) > 0;
    const marked = Object.keys(own).length > 0;
    if (compareStamps(theirs.textStamp, mine.textStamp) <= 0) {
        return restyled && marked ? { ...theirs, meta: { ...theirs.meta, ...own } } : theirs;
    }
    const [was, now] = [mine.text ?? "", theirs.text ?? ""];
    const before = emptied.get(name);
    emptied.delete(name);
    if (was === "" && before?.text === now) {
        // Above whatever ebb put back on it, which has none of these.
        const [meta, metaStamp] = restyled
            ? [theirs.meta, theirs.metaStamp]
            : [mine.meta, mine.metaStamp];
        return { ...theirs, meta: { ...meta, ...before.own }, metaStamp: above(metaStamp) };
    }
    if (!marked) return theirs;
    // ebb takes its own marks off a cell it empties. It cannot take these off,
    // and left behind they would describe whatever is typed there next.
    if (now === "") {
        if (was !== "") emptied.set(name, { text: was, own });
        return restyled ? theirs : { ...theirs, meta: shared, metaStamp: above(mine.metaStamp) };
    }
    const kept = refitted(own, was, now);
    if (restyled) return { ...theirs, meta: { ...theirs.meta, ...kept } };
    // Only just above what the marks were, because nobody restyled the cell: a
    // restyle made before this edit and heard after it is still the later one.
    // The cell goes to the rest of the round on the strength of its text. One
    // linked to a document is left as it is, because the link belongs to whoever
    // stamped its marks last.
    return kept === own || shared.source
        ? theirs
        : { ...theirs, meta: { ...shared, ...kept }, metaStamp: above(mine.metaStamp) };
}

/**
 * The marks of the cells a move on ebb took away, by the new cells they are for.
 *
 * ebb moves a block by deleting every cell of the column and making new ones
 * with the text and nothing else. All of that is in one message, so a new cell
 * with the text of one that went is that one, taken in order where a text is
 * there twice.
 */
function movedMarks(
    cells: Record<string, CollabCell>,
    held: Record<string, CollabCell>,
): Map<string, CollabCell> {
    const text = (cell: CollabCell) => `${cell.col}|${cell.text}`;
    const gone = new Map<string, CollabCell[]>();
    const made: [string, CollabCell][] = [];
    for (const [key, cell] of Object.entries(cells)) {
        if (!Object.hasOwn(held, key)) {
            if (cell.deleted === null && cell.text) made.push([key, cell]);
            continue;
        }
        const was = held[key];
        if (cell.deleted === null || was.deleted !== null || !was.text) continue;
        gone.set(text(was), [...(gone.get(text(was)) ?? []), was]);
    }
    if (gone.size === 0) return new Map();
    for (const same of gone.values()) same.sort(compareCells);
    const from = new Map<string, CollabCell>();
    for (const [key, cell] of made.sort(([, a], [, b]) => compareCells(a, b))) {
        const was = gone.get(text(cell))?.shift();
        if (was && Object.keys(was.meta).length > 0) from.set(key, was);
    }
    return from;
}

/** A cell ebb made in a move, with the marks of the one it stands for. */
function moved(cell: CollabCell, was: CollabCell): CollabCell {
    // ebb said nothing about marks unless there are some, and then those stand.
    const said = Object.keys(cell.meta).length > 0;
    const meta = said ? { ...cell.meta, ...split(was.meta).own } : was.meta;
    // A link to a document is good on the machine that stamped it.
    const { actor } = meta.source ? was.metaStamp : cell.metaStamp;
    return { ...cell, meta, metaStamp: { ...above(cell.metaStamp), actor } };
}

/** The document ebb sent, as this side may merge it. */
export function fromEbb(doc: CollabDoc, mine: CollabDoc, emptied: Emptied = new Map()): CollabDoc {
    const held = (id: string) => (Object.hasOwn(mine.sheets, id) ? mine.sheets[id].cells : {});
    const moves = new Map(
        Object.entries(doc.sheets).map(([id, { cells }]) => [id, movedMarks(cells, held(id))]),
    );
    return mapCells(doc, (cell, sheetId, key) => {
        const meta = withSourceKey(cell.meta);
        const theirs = meta === cell.meta ? cell : { ...cell, meta };
        const known = held(sheetId);
        if (Object.hasOwn(known, key)) {
            return keepingOwn(theirs, known[key], emptied, `${sheetId}|${key}`);
        }
        const was = moves.get(sheetId)?.get(key);
        return was ? moved(theirs, was) : theirs;
    });
}

/**
 * The cells ebb still has marks of ebb+'s on, without them, or null when there
 * are none. It gets them by opening a file ebb+ saved.
 */
export function withoutStrays(doc: CollabDoc): CollabDoc | null {
    const sheets: CollabDoc["sheets"] = {};
    for (const [id, sheet] of Object.entries(doc.sheets)) {
        const cells = Object.entries(sheet.cells)
            .filter(([, cell]) => hasMarks(cell.meta))
            .map(([key, cell]): [string, CollabCell] => [
                key,
                { ...cell, meta: split(cell.meta).shared, metaStamp: above(cell.metaStamp) },
            ]);
        if (cells.length === 0) continue;
        sheets[id] = { id, fields: {}, deleted: null, cells: Object.fromEntries(cells) };
    }
    return Object.keys(sheets).length > 0 ? { roundId: doc.roundId, round: {}, sheets } : null;
}

const holdsDoc = (msg: WireMessage) => msg.type === "state" || msg.type === "delta";

/** What a link to a partner can come to that a debater has to be told. */
export type LinkNews =
    /** They have another version of the file, so nothing is shared with them. */
    | "apart"
    /** Both wrote in one cell while apart, and both lines were kept. */
    | "both";

/** What a link goes by, besides the connection. */
export interface LinkDeps {
    /** The live replica. */
    mine: () => CollabDoc;
    /** This side, as the writer of what it says of its own accord. */
    me: string;
    tell: (news: LinkNews) => void;
    schedule: (fn: () => void, ms: number) => () => void;
}

/** What the two wrote in one cell while apart, as this side says it now. */
const keptNow = (theirs: CollabDoc, { mine, me }: LinkDeps) =>
    keptApart(theirs, mine(), { ms: Date.now(), counter: 0, actor: me });

/** How long someone on ebb has to say what is in their copy before they get this one. */
const ASK_MS = 3_000;

/**
 * A connection to a peer on ebb, for the sync to run over. `asks` is whether they have
 * the round already, and so are asked for all of it before they are sent this side's.
 */
export function linkToEbb(conn: PeerConn, deps: LinkDeps, asks = false): PeerConn {
    const { mine, tell, schedule } = deps;
    const emptied: Emptied = new Map();
    /** This side's copy, for as long as it waits for theirs. */
    let waiting: { msg: WireMessage; stop: () => void } | null = null;
    let isCompared = false;

    const sendState = (msg: WireMessage) => {
        conn.send(holdsDoc(msg) ? { ...msg, doc: forEbb(msg.doc) } : msg);
        // ebb answers the whole document with what is later than anything in
        // it, person by person, and lines typed with no session up are
        // nobody's: the later of two people's hides the other's. Asked by
        // someone who has seen only the file, it sends every line it has.
        conn.send({ type: "vector", seen: emptyVector() });
    };
    const letGo = () => {
        const held = waiting;
        waiting = null;
        held?.stop();
        if (held) sendState(held.msg);
    };

    return {
        ...conn,
        send(msg) {
            if (msg.type !== "state") {
                conn.send(holdsDoc(msg) ? { ...msg, doc: forEbb(msg.doc) } : msg);
            } else if (asks && !isCompared) {
                waiting = { msg, stop: schedule(letGo, ASK_MS) };
                conn.send({ type: "vector", seen: {} });
            } else sendState(msg);
        },
        onMessage: (cb) =>
            conn.onMessage((msg) => {
                if (!holdsDoc(msg)) return cb(msg);
                const isAll = msg.type === "state" || (waiting !== null && isWhole(msg.doc));
                const { isApart, fills } =
                    isAll && !isCompared
                        ? compareVersions(mine(), msg.doc)
                        : { isApart: false, fills: null };
                if (isApart) {
                    waiting?.stop();
                    waiting = null;
                    return tell("apart");
                }
                isCompared ||= isAll;
                const doc = fromEbb(msg.doc, mine(), emptied);
                const both = isAll ? keptNow(doc, deps) : null;
                cb({ ...msg, doc });
                letGo();
                for (const more of [fills, both]) {
                    if (!more) continue;
                    // Heard here as if they had sent it, and sent to them.
                    cb({ type: "delta", doc: more });
                    conn.send({ type: "delta", doc: forEbb(more) });
                }
                if (both) tell("both");
                const strays = withoutStrays(msg.doc);
                if (strays) conn.send({ type: "delta", doc: strays });
            }),
    };
}

/**
 * The cells of `theirs` that carry other marks than this side's at one and the
 * same stamp, with both sets on them, or null when there are none.
 *
 * Only a host on ebb leaves two copies of ebb+ like that, by passing on the
 * restyle and not the marks. A mark taken off is stamped by whoever took it
 * off, so one that is missing here was never seen. What a file seeded is left
 * alone: every cell of it has the one stamp, and says nothing.
 */
export function bothMarks(theirs: CollabDoc, mine: CollabDoc): CollabDoc | null {
    const sheets: CollabDoc["sheets"] = {};
    for (const [id, sheet] of Object.entries(theirs.sheets)) {
        const held = Object.hasOwn(mine.sheets, id) ? mine.sheets[id].cells : {};
        const cells: Record<string, CollabCell> = {};
        for (const [key, cell] of Object.entries(sheet.cells)) {
            const ours = Object.hasOwn(held, key) ? held[key] : null;
            if (!ours || compareStamps(ours.metaStamp, cell.metaStamp) !== 0) continue;
            if (compareStamps(ours.metaStamp, ORIGIN_STAMP) === 0) continue;
            const [a, b] = [split(ours.meta).own, split(cell.meta).own];
            const both: Bag = { ...a };
            for (const [mark, value] of Object.entries(b)) {
                // Either would do, as long as both sides settle on the same one.
                const wins = JSON.stringify(value) > (JSON.stringify(both[mark]) ?? "");
                if (wins) both[mark] = value;
            }
            if (JSON.stringify(a) === JSON.stringify(b)) continue;
            cells[key] = {
                ...cell,
                meta: { ...cell.meta, ...both },
                metaStamp: above(cell.metaStamp),
            };
        }
        if (Object.keys(cells).length > 0) sheets[id] = { id, fields: {}, deleted: null, cells };
    }
    return Object.keys(sheets).length > 0 ? { roundId: theirs.roundId, round: {}, sheets } : null;
}

/** A connection to a peer on ebb+, for the sync to run over. */
export function linkToPlus(conn: PeerConn, deps: LinkDeps): PeerConn {
    return {
        ...conn,
        onMessage: (cb) =>
            conn.onMessage((msg) => {
                if (msg.type !== "state") return cb(msg);
                const marks = bothMarks(msg.doc, deps.mine());
                const lines = keptNow(msg.doc, deps);
                cb(msg);
                for (const more of [marks, lines]) {
                    if (!more) continue;
                    // Heard here as if they had sent it, and sent to them.
                    cb({ type: "delta", doc: more });
                    conn.send({ type: "delta", doc: more });
                }
                if (lines) deps.tell("both");
            }),
    };
}
