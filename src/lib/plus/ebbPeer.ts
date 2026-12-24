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
 * Nothing here writes anything new in answer to a restyle, so there is no
 * answering back and forth for two copies of ebb+ to fall into. The one thing
 * this side sends of its own accord is `withoutStrays`, which leaves nothing
 * behind to send again.
 */

import { hashText } from "@/lib/collab/hash";
import type { PeerConn, WireMessage } from "@/lib/collab/peerLink";
import { compareStamps, ORIGIN_STAMP } from "@/lib/collab/stamp";
import type { CollabCell, CollabDoc, Json } from "@/lib/collab/types";
import { formatOf } from "@/lib/grid/cellFormat";
import { rebaseRuns } from "@/lib/grid/textRuns";
import type { CellMeta } from "@/lib/model/flow";

import { mapValues, PLUS_MARKS, withSourceKey } from "./ebbCompat";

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

/** The bag split into what ebb knows and what it does not. */
function split(bag: Bag): { shared: Bag; own: Bag } {
    const own: Bag = {};
    const shared = { ...bag };
    for (const mark of PLUS_MARKS) {
        if (!Object.hasOwn(shared, mark)) continue;
        own[mark] = shared[mark];
        delete shared[mark];
    }
    return { shared, own };
}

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

/** One cell from ebb, with this side's marks kept on it. */
function keepingOwn(theirs: CollabCell, mine: CollabCell): CollabCell {
    const { shared, own } = split(mine.meta);
    if (Object.keys(own).length === 0) return theirs;
    const restyled = compareStamps(theirs.metaStamp, mine.metaStamp) > 0;
    if (compareStamps(theirs.textStamp, mine.textStamp) <= 0) {
        return restyled ? { ...theirs, meta: { ...theirs.meta, ...own } } : theirs;
    }
    const [was, now] = [mine.text ?? "", theirs.text ?? ""];
    // ebb takes its own marks off a cell it empties. It cannot take these off,
    // and left behind they would describe whatever is typed there next.
    if (now === "") {
        return restyled ? theirs : { ...theirs, meta: shared, metaStamp: theirs.textStamp };
    }
    const kept = refitted(own, was, now);
    if (restyled) return { ...theirs, meta: { ...theirs.meta, ...kept } };
    // Said at the edit's own stamp, which is news to the rest of the round. A
    // cell linked to a document is left as it is, because the link belongs to
    // whoever stamped its marks last.
    return kept === own || shared.source
        ? theirs
        : { ...theirs, meta: { ...shared, ...kept }, metaStamp: theirs.textStamp };
}

/** The document ebb sent, as this side may merge it. */
export function fromEbb(doc: CollabDoc, mine: CollabDoc): CollabDoc {
    return mapCells(doc, (cell, sheetId, key) => {
        const meta = withSourceKey(cell.meta);
        const theirs = meta === cell.meta ? cell : { ...cell, meta };
        const held = Object.hasOwn(mine.sheets, sheetId) ? mine.sheets[sheetId].cells : {};
        return Object.hasOwn(held, key) ? keepingOwn(theirs, held[key]) : theirs;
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

/** A connection to a peer on ebb, for the sync to run over. `mine` is the live replica. */
export function linkToEbb(conn: PeerConn, mine: () => CollabDoc): PeerConn {
    return {
        ...conn,
        send: (msg) => conn.send(holdsDoc(msg) ? { ...msg, doc: forEbb(msg.doc) } : msg),
        onMessage: (cb) =>
            conn.onMessage((msg) => {
                if (!holdsDoc(msg)) return cb(msg);
                cb({ ...msg, doc: fromEbb(msg.doc, mine()) });
                const strays = withoutStrays(msg.doc);
                if (strays) conn.send({ type: "delta", doc: strays });
            }),
    };
}
