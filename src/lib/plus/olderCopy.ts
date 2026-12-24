/**
 * A recovery copy that is older than the flow it was made for.
 *
 * ebb and ebb+ write the same files and keep their own recovery copies, so one
 * left behind here may be of a round that has been flowed on in the other app
 * since. The file is then the one to open. The copy may still hold lines the
 * file never got, as it does after a save that was refused because the file had
 * changed, so it is filed beside it and not thrown away.
 *
 * Where nothing may be filed, which is what Controlled Folder Access does to
 * Documents, it waits under a name of its own among the recovery copies. Left
 * under the flow's, the next save would go over it.
 */

import type { FlowRound } from "@/lib/model/flow";
import { uid } from "@/lib/model/ids";
import { parseFlowFile, serializeFlow } from "@/lib/persistence/flowFile";
import type { FlowFs } from "@/lib/persistence/flowFs";
import { basename, dirname, stem, withEbbExt } from "@/lib/persistence/flowPaths";
import { resolveFlowsDir } from "@/lib/persistence/flowsDir";

import { APP_NAME } from "./brand";

/** Everything somebody wrote in a round, by where it was written. */
function writing({ sheets, scouting }: FlowRound): Map<string, string[]> {
    const said = new Map<string, string[]>();
    const add = (where: string, text: unknown) => {
        if (typeof text !== "string" || text.trim() === "") return;
        said.set(where, [...(said.get(where) ?? []), text.trim()]);
    };
    for (const { id, data } of sheets) {
        for (const row of data) row.forEach((text, col) => add(`${id}|${col}`, text));
    }
    add("rfd", scouting.decision?.rfd);
    add("report", scouting.report);
    return said;
}

/** Whether the copy says something the file does not. A line added to is not one. */
export function saysMore(copy: FlowRound, file: FlowRound): boolean {
    const kept = writing(file);
    return [...writing(copy)].some(([where, lines]) => {
        const left = [...(kept.get(where) ?? [])];
        const take = (same: (text: string) => boolean) => {
            const at = left.findIndex(same);
            if (at >= 0) left.splice(at, 1);
            return at >= 0;
        };
        const changed = lines.filter((line) => !take((text) => text === line));
        return changed.some((line) => !take((text) => text.includes(line)));
    });
}

/** What became of the copies of a flow that were older than its file. */
export interface OlderCopies {
    /** Where one was filed, when it had more to say. */
    older?: string;
    /** One had more to say and could not be filed. */
    waiting?: true;
}

/** Each takes the other app writing the flow while this one may not. */
const MAX_WAITING = 20;
const slot = (path: string, n: number) => `${path} (older ${n})`;

/** The copies of earlier opens that could not be filed then. */
async function waitingCopies(fs: FlowFs, path: string): Promise<string[]> {
    const held: string[] = [];
    while (held.length < MAX_WAITING) {
        const text = await fs.readSwap(slot(path, held.length + 1)).catch(() => null);
        if (text === null) break;
        held.push(text);
    }
    return held;
}

/**
 * Files what is left of the flow at `path` besides its file: `copy`, if its
 * recovery copy is older than that, and any that had to wait before. Each is
 * filed as a round of its own, so that the two are never taken for one, and one
 * the file has everything of is let go.
 */
export async function fileOlderCopies(
    fs: FlowFs,
    path: string,
    copy: string | null,
    file: FlowRound,
): Promise<OlderCopies> {
    const out: OlderCopies = {};
    const held = await waitingCopies(fs, path);
    // From the last, so that no slot is left empty under one still in use.
    for (const [i, text] of [...held.entries()].reverse()) {
        await one(slot(path, i + 1), text).catch(() => (out.waiting = true));
    }
    if (copy !== null) {
        await one(path, copy).catch(async () => {
            out.waiting = true;
            await fs.writeSwap(slot(path, held.length + 1), copy);
            await fs.clearSwap(path);
        });
    }
    return out;

    async function one(where: string, text: string): Promise<void> {
        const round = readable(text);
        if (round && saysMore(round, file)) {
            const name = withEbbExt(`${stem(path)} (recovered)`);
            const own = serializeFlow({ ...round, id: uid("round") });
            // Beside the flow, or with the rest of them where that folder takes no
            // more files.
            out.older = await fs
                .createFlow(dirname(path), name, own)
                .catch(async () => fs.createFlow(await resolveFlowsDir(fs), name, own));
        }
        await fs.clearSwap(where).catch(() => undefined);
    }
}

function readable(text: string): FlowRound | null {
    try {
        return parseFlowFile(text);
    } catch {
        return null;
    }
}

/** What to say about them, or null when nothing has to be. */
export function olderCopyMessage(path: string, { older, waiting }: OlderCopies): string | null {
    const changed = `${basename(path)} was changed after its recovery copy was made.`;
    if (waiting) {
        return `${changed} The copy has lines this flow does not, and could not be saved as a flow of its own. ${APP_NAME} is keeping it, and tries again each time you open this one.`;
    }
    return older ? `${changed} What only the copy has is in ${basename(older)}.` : null;
}
