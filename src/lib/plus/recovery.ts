/**
 * What the cells of a round are called on this machine.
 *
 * A line in a shared round is known by the name its cell was made with, and
 * nothing in the `.ebb` file says what that was. The sidecar does. Without one
 * the cells are named again from their rows, a partner still has the first set,
 * and the next time the two connect both are merged: every line is on both
 * flows twice. So a sidecar for the round is used whenever there is one,
 * whether or not shared editing is on, and ebb's where the round was shared
 * from there.
 *
 * It is often behind the file, which goes on being written by the other app.
 * How much a difference then means depends on whose file it is. Round ids do
 * not say: Save As keeps one, so a debater who starts every round from one flow
 * has a folder of files that share it.
 *
 * - The file the sidecar was written beside has been worked on since. What it
 *   lost was deleted and what it changed was edited, and the replica is told so.
 * - Any other file is only known to have some of the same lines. Those keep
 *   their names. The rest says nothing about the round the sidecar is from:
 *   nothing of it is deleted, and its partners are not this file's.
 */

import { vectorOf } from "@/lib/collab/delta";
import { liveCells, projectDoc, seedDoc, seedSheet, sheetWidth } from "@/lib/collab/doc";
import { hashText, sheetDigest } from "@/lib/collab/hash";
import { getReplica, replicaRoundId } from "@/lib/collab/replica";
import { knownRoundPeers } from "@/lib/collab/roundPeers";
import { readSidecar, type Sidecar } from "@/lib/collab/sidecar";
import { getSidecarFs } from "@/lib/collab/sidecarFs";
import { compareStamps, createClock, ORIGIN_STAMP, type Stamp } from "@/lib/collab/stamp";
import {
    cellKey,
    type CollabCell,
    type CollabDoc,
    type CollabSheet,
    type Json,
    type Register,
} from "@/lib/collab/types";
import type { FlowRound, FlowSheet } from "@/lib/model/flow";
import { serializeFlow } from "@/lib/persistence/flowFile";
import { useFlowStore } from "@/lib/store/useFlowStore";

import { holdsAllOf } from "./docDiff";
import { readableDoc } from "./ebbCompat";
import { healSheet, type Healing } from "./healSheet";

/** A sidecar with names for the round, and what it is to the file being read. */
export interface Names {
    sidecar: Sidecar;
    /** It was written beside this very text. */
    exact: boolean;
    /** It was written beside this file, whatever has happened to it since. */
    same: boolean;
}

/**
 * Whether the file still reads like the round it was. A path can be written
 * over with another flow, and going by the path alone would then delete a round
 * line by line on a partner's screen.
 */
function goesOn(doc: CollabDoc, round: FlowRound): boolean {
    let [lines, kept] = [0, 0];
    for (const { id, data } of round.sheets) {
        const sheet = Object.hasOwn(doc.sheets, id) ? doc.sheets[id] : null;
        if (sheet) kept += count(sheet, new Set(data.flat()));
    }
    for (const sheet of Object.values(doc.sheets)) lines += count(sheet, null);
    return kept * 2 >= lines;
}

/** The lines on a sheet, or those of them that are among `these`. */
function count(sheet: CollabSheet, these: Set<string | null> | null): number {
    if (sheet.deleted !== null) return 0;
    return Object.values(sheet.cells).filter(
        ({ deleted, text }) => deleted === null && text && (!these || these.has(text)),
    ).length;
}

/**
 * This app's own sidecar or ebb's. The one that is this file's, if one is. One
 * that has everything the other has was written after it. Failing that, one of
 * them was seeded afresh and has names nobody else knows, and a round nobody
 * has been in is where that is harmless.
 */
function pick(own: Names | null, ebbs: Names | null): Names | null {
    if (!own || !ebbs) return own ?? ebbs;
    if (own.same !== ebbs.same) return own.same ? own : ebbs;
    if (holdsAllOf(own.sidecar.doc, ebbs.sidecar.doc)) return own;
    if (holdsAllOf(ebbs.sidecar.doc, own.sidecar.doc)) return ebbs;
    return own.sidecar.peers.length === 0 && ebbs.sidecar.peers.length > 0 ? ebbs : own;
}

/**
 * What this round's cells were last called, or null when neither app says.
 * `text` is the round as it would be written to `path`. `asRead` is what was
 * there, which is not the same where ebb wrote it with this app's marks in it.
 */
export async function namesFor(
    round: FlowRound,
    text: string,
    path: string | null,
    asRead = text,
): Promise<Names | null> {
    const read = async (stored: Promise<string | null> | undefined) => {
        try {
            const sidecar = readSidecar((await stored) ?? null, round.id);
            if (!sidecar) return null;
            const doc = readableDoc(sidecar.doc);
            const exact = sidecar.flowHash === hashText(text);
            const here = path !== null && sidecar.file === path;
            const same =
                exact || sidecar.flowHash === hashText(asRead) || (here && goesOn(doc, round));
            return { sidecar: { ...sidecar, doc }, exact, same };
        } catch {
            // A folder that cannot be read, or a file that holds something else,
            // is not a reason to refuse the round.
            return null;
        }
    };
    const fs = await getSidecarFs().catch(() => null);
    return pick(...(await Promise.all([read(fs?.read(round.id)), read(fs?.readEbb?.(round.id))])));
}

/** Everything written under a name other than a cell's, as the file has it. */
function follow(
    held: Record<string, Register>,
    file: Record<string, Register>,
    over: (was?: Stamp) => Stamp,
    mayClear: (path: string) => boolean,
): Record<string, Register> {
    const out = { ...held };
    const set = (path: string, value: Json) => {
        if (JSON.stringify(held[path]?.value) === JSON.stringify(value)) return;
        out[path] = { value, stamp: over(held[path]?.stamp) };
    };
    for (const [path, { value }] of Object.entries(file)) set(path, value);
    for (const path of Object.keys(held)) {
        if (!Object.hasOwn(file, path) && mayClear(path)) set(path, null);
    }
    return out;
}

/** A partner's note is theirs to change, on this machine as well. */
const isOwnInfo = (path: string) =>
    path.startsWith("scouting.") && !path.startsWith("scouting.decision.peerNotes.");
const isStart = (path: string) => path === "startSpeechId";

function stampsOf(sheet: CollabSheet): Stamp[] {
    return Object.values(vectorOf({ roundId: "", round: {}, sheets: { [sheet.id]: sheet } }));
}

/**
 * The document with what the round says, under the names it already has. `same`
 * is whether the two are one flow, and what is missing was taken out.
 */
function bringTo(doc: CollabDoc, round: FlowRound, actor: string, same: boolean): CollabDoc {
    // As of when the file was last changed and not of now, so that something a
    // partner wrote in between is still the later of the two.
    const at = Math.min(round.updatedAt, Date.now());
    const clock = createClock(actor, () => at);
    const ctx: Healing = { actor, clock, later: ({ ms }) => !same || ms > at };
    const over = (was: Stamp = ORIGIN_STAMP) => {
        if (ctx.later!(was)) return ORIGIN_STAMP;
        clock.observe(was);
        return clock.tick();
    };
    const file = seedDoc(round);
    const shown = new Map(projectDoc(doc, round).sheets.map((sheet) => [sheet.id, sheet]));
    const drifted = (sheet: FlowSheet) => {
        const { data, meta } = shown.get(sheet.id)!;
        return sheetDigest(data, meta) !== sheetDigest(sheet.data, sheet.meta);
    };

    const sheets = { ...doc.sheets };
    for (const sheet of round.sheets) {
        if (!shown.has(sheet.id)) {
            sheets[sheet.id] = seedSheet(sheet, clock.tick());
            continue;
        }
        const healed = drifted(sheet) ? healSheet(doc, sheet, ctx)! : doc;
        const held = healed.sheets[sheet.id];
        const fields = follow(held.fields, file.sheets[sheet.id].fields, over, isStart);
        sheets[sheet.id] = { ...held, fields };
    }
    const inFile = new Set(round.sheets.map(({ id }) => id));
    for (const [id, sheet] of Object.entries(doc.sheets)) {
        if (inFile.has(id) || sheet.deleted !== null) continue;
        // A sheet someone has been in since is forgotten and not deleted. It
        // comes back with the partner who has it, and a delete would not.
        if (stampsOf(sheet).some((stamp) => ctx.later!(stamp))) delete sheets[id];
        else sheets[id] = { ...sheet, deleted: clock.tick() };
    }
    return {
        roundId: doc.roundId,
        round: follow(doc.round, file.round, over, isOwnInfo),
        sheets,
    };
}

/**
 * The replica those names make of the round. `typed` is whether it has been
 * typed in since it was read, and so is no longer what the sidecar was written
 * beside. Null where the sidecar holds something no document does.
 */
export function replicaFrom(
    { sidecar, exact, same }: Names,
    round: FlowRound,
    actor: string,
    typed = false,
): CollabDoc | null {
    if (exact && !typed) return sidecar.doc;
    try {
        return bringTo(sidecar.doc, round, actor, same);
    } catch {
        return null;
    }
}

/** A round as this machine has it. */
export interface Copy {
    doc: CollabDoc;
    /** Somebody else has been in it. Until then its cells are only alike by chance. */
    shared: boolean;
}

/** The replica a flow on this disk has, or would open with. */
export async function replicaOnDisk(round: FlowRound, path: string): Promise<Copy> {
    const known = knownRoundPeers(round.id).length > 0;
    if (useFlowStore.getState().docPath === path && replicaRoundId() === round.id) {
        return { doc: getReplica()!, shared: known };
    }
    const names = await namesFor(round, serializeFlow(round), path);
    return {
        doc: (names && replicaFrom(names, round, "")) ?? seedDoc(round),
        shared: known || (names !== null && names.same && names.sidecar.peers.length > 0),
    };
}

/** The lines of one column that only this copy has a cell for. */
function alone(sheet: CollabSheet, other: CollabSheet, col: number): CollabCell[] {
    return liveCells(sheet, col).filter(
        ({ text, rank, actor }) =>
            (text ?? "").trim() !== "" && !Object.hasOwn(other.cells, cellKey(col, rank, actor)),
    );
}

/** This many of the same lines, and most of what is new, is not two people agreeing. */
const TOO_MANY = 3;

const isRead = (cell: CollabCell) => compareStamps(cell.textStamp, ORIGIN_STAMP) === 0;

/**
 * Whether one name is on two different lines. It is when each copy read its names
 * off its own rows and one of the two had been flowed on: neither is then the
 * later, so each side would keep what it has and never hear of the other's.
 *
 * In a copy nobody else has been in, the same goes for two people's typing. They
 * wrote on one blank row of one file, and the later of them would stand on both
 * flows with nothing said.
 */
function isTwoLines(mine: CollabCell, theirs: CollabCell, shared: boolean): boolean {
    const [ours, rest] = [mine.text ?? "", theirs.text ?? ""];
    if (ours.trim() === rest.trim() || mine.deleted !== null || theirs.deleted !== null) {
        return false;
    }
    if (isRead(mine) && isRead(theirs)) return true;
    const bothTyped = !isRead(mine) && !isRead(theirs);
    return !shared && (bothTyped || (ours.trim() !== "" && rest.trim() !== ""));
}

/**
 * Whether merging the two would leave neither side with the host's round: lines
 * would be in twice, because one copy has lost the names the other still uses, or
 * would be missing, because both use one name for different things.
 *
 * The same line under two names is not enough to say so. Two people flowing one
 * speech with no connection write "no link" each, and both are kept. A name
 * read off a row is: those are only ever made where the real one was missing.
 * So is most of what each side has to add being the same.
 */
export function wouldDouble({ doc: mine, shared }: Copy, theirs: CollabDoc): boolean {
    let twice = 0;
    let added = [0, 0];
    for (const [id, sheet] of Object.entries(mine.sheets)) {
        const other = Object.hasOwn(theirs.sheets, id) ? theirs.sheets[id] : null;
        if (!other || sheet.deleted !== null || other.deleted !== null) continue;
        for (const [key, cell] of Object.entries(sheet.cells)) {
            const same = Object.hasOwn(other.cells, key) ? other.cells[key] : null;
            if (same && isTwoLines(cell, same, shared)) return true;
        }
        const width = Math.max(sheetWidth(sheet), sheetWidth(other));
        for (let col = 0; col < width; col++) {
            const ours = alone(sheet, other, col);
            const rest = alone(other, sheet, col);
            added = [added[0] + ours.length, added[1] + rest.length];
            for (const cell of ours) {
                const same = rest.findIndex(({ text }) => text!.trim() === cell.text!.trim());
                if (same < 0) continue;
                if (isRead(cell) || isRead(rest[same])) return true;
                rest.splice(same, 1);
                twice += 1;
            }
        }
    }
    return twice >= TOO_MANY && twice * 2 >= Math.min(...added);
}
