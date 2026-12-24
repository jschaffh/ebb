/**
 * The flows folder as a list: what each file says about its round, without the
 * cells.
 *
 * The desktop shell answers this from `src-tauri/src/library.rs`, which is where
 * the shape is decided. `listingOf` derives the same answer from flow text for
 * the browser adapter and the test suite.
 */

import type { EventId } from "@/lib/format/events";
import type { Decision, Scouting } from "@/lib/model/types";
import { parseFlowFile } from "@/lib/persistence/flowFile";
import { basename, dirname, EBB_EXT } from "@/lib/persistence/flowPaths";

/** Round Info and the sheet titles. A partner's own notes are not among them. */
export interface FlowHeader {
    event?: EventId;
    createdAt: number;
    updatedAt: number;
    scouting: Omit<Scouting, "decision"> & { decision?: Omit<Decision, "peerNotes"> };
    /** Sheet titles, without the cross-ex sheet every round has. */
    sheets: string[];
}

export interface ListedFlow {
    path: string;
    /** Epoch ms, or 0 when unknown. */
    mtimeMs: number;
    /** The contents are not on this computer, so nothing read them. */
    cloudOnly: boolean;
    /** Cloud-only, and nothing at `path` to open: iCloud has to bring it back first. */
    placeholder: boolean;
    /** Null when the file was not read, or is not a flow this build can open. */
    header: FlowHeader | null;
}

export interface FlowListing {
    flows: ListedFlow[];
    /** The search stopped at its limit, so some flows are missing. */
    overCount: boolean;
    /** Some folders sit deeper than the search goes. */
    overDepth: boolean;
    /** Folders that could not be read, or are only in the cloud. */
    unreadFolders: number;
    /** There is no such folder: none was made yet, or its drive is not connected. */
    missing: boolean;
}

/** The set fields alone, so an unset one is absent the way the shell sends it. */
function present<T extends object>(fields: T): T {
    return Object.fromEntries(Object.entries(fields).filter(([, v]) => v != null)) as T;
}

function headerOf(text: string): FlowHeader | null {
    try {
        const { event, createdAt, updatedAt, scouting, sheets } = parseFlowFile(text);
        const { decision, ...info } = scouting;
        return {
            event,
            createdAt,
            updatedAt,
            scouting: present({
                ...info,
                decision: decision && present({ vote: decision.vote, rfd: decision.rfd }),
            }),
            sheets: sheets.filter((s) => s.kind !== "cx").map((s) => s.title),
        };
    } catch {
        return null;
    }
}

/** The listing of `dir`, out of files already held as text. */
export function listingOf(
    dir: string,
    files: readonly { path: string; text: string; mtimeMs: number }[],
): FlowListing {
    const inside = files.filter(({ path }) => {
        const folder = dirname(path);
        return (
            (folder === dir || folder.startsWith(`${dir}/`)) &&
            !basename(path).startsWith(".") &&
            path.toLowerCase().endsWith(EBB_EXT)
        );
    });
    return {
        flows: inside.map(({ path, text, mtimeMs }) => ({
            path,
            mtimeMs,
            cloudOnly: false,
            placeholder: false,
            header: headerOf(text),
        })),
        overCount: false,
        overDepth: false,
        unreadFolders: 0,
        missing: false,
    };
}
