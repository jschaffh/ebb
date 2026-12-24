/**
 * Leaving ebb the names of a shared round's cells, on a machine that has both.
 *
 * ebb reads one sidecar, its own, and with none it names a round's cells from their
 * rows. A partner still has the names they were shared under here, so a round that is
 * opened and shared from ebb next would have every line twice. So whenever the sidecar
 * of a shared round is written, ebb gets one it can read.
 *
 * What is in ebb's folder is ebb's. One it wrote itself is only replaced by one that
 * has everything it has, which is so once a round ebb shared has been opened here.
 */

import { hashText } from "@/lib/collab/hash";
import { readSidecar, serializeSidecar } from "@/lib/collab/sidecar";
import type { SidecarFs } from "@/lib/collab/sidecarFs";
import { ORIGIN_STAMP } from "@/lib/collab/stamp";
import type { CollabDoc, Json } from "@/lib/collab/types";

import { holdsAllOf } from "./docDiff";
import { mapValues } from "./ebbCompat";
import { forEbb } from "./ebbPeer";
import { MARKS_FIELD } from "./fileMarks";

/** Set once the shell has said that there is no ebb here to leave anything for. */
let isAlone = false;

/** The document as ebb would have it, had it opened the file and been told the names. */
function asEbbHolds(doc: CollabDoc, flowText: string): CollabDoc {
    const { round } = JSON.parse(flowText) as { round: { sheets: Record<string, Json>[] } };
    const marks = new Map(round.sheets.map((sheet) => [sheet.id, sheet[MARKS_FIELD]]));
    const known = forEbb(doc);
    const sheets = mapValues(known.sheets, (sheet, id) => {
        // ebb carries this field along with the sheet, and drops one its replica lacks.
        const value = marks.get(id);
        if (value === undefined) return sheet;
        const fields = { ...sheet.fields, [MARKS_FIELD]: { value, stamp: ORIGIN_STAMP } };
        return { ...sheet, fields };
    });
    return { ...known, sheets };
}

/** Writes ebb's sidecar for a round this app has shared, as of the file's `flowText`. */
export async function leaveForEbb(
    fs: SidecarFs,
    { doc, flowText }: { doc: CollabDoc; flowText: string },
): Promise<void> {
    if (isAlone || !fs.writeEbb) return;
    const now = asEbbHolds(doc, flowText);
    const its = readSidecar((await fs.readEbb?.(doc.roundId)) ?? null, doc.roundId);
    if (its && !holdsAllOf(now, its.doc)) return;
    const left = await fs.writeEbb(
        doc.roundId,
        serializeSidecar({
            roundId: doc.roundId,
            flowHash: hashText(flowText),
            // They know this app and not ebb, which is somebody new to them.
            peers: its?.peers ?? [],
            viewers: its?.viewers ?? [],
            relays: its?.relays ?? {},
            doc: now,
        }),
    );
    isAlone = !left;
}
