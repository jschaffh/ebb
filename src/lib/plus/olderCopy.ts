/**
 * A recovery copy that is older than the flow it was made for.
 *
 * ebb and ebb+ write the same files and keep their own recovery copies, so one
 * left behind here may be of a round that has been flowed on in the other app
 * since. The file is then the one to open. The copy may still hold lines the
 * file never got, as it does after a save that was refused because the file had
 * changed, so it is filed beside it and not thrown away.
 */

import type { FlowRound } from "@/lib/model/flow";
import { uid } from "@/lib/model/ids";
import { serializeFlow } from "@/lib/persistence/flowFile";
import type { FlowFs } from "@/lib/persistence/flowFs";
import { basename, dirname, stem, withEbbExt } from "@/lib/persistence/flowPaths";
import { resolveFlowsDir } from "@/lib/persistence/flowsDir";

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

/**
 * Files the copy beside the flow at `path`, as a round of its own so that the
 * two are never taken for one, and lets go of it. Answers with where it went,
 * or null when the file has everything it says. Rejects when it could not be
 * filed, and then the copy is still where it was.
 */
export async function fileOlderCopy(
    fs: FlowFs,
    path: string,
    copy: FlowRound,
    file: FlowRound,
): Promise<string | null> {
    let kept: string | null = null;
    if (saysMore(copy, file)) {
        const name = withEbbExt(`${stem(path)} (recovered)`);
        const text = serializeFlow({ ...copy, id: uid("round") });
        // Beside the flow, or with the rest of them where that folder takes no
        // more files.
        kept = await fs
            .createFlow(dirname(path), name, text)
            .catch(async () => fs.createFlow(await resolveFlowsDir(fs), name, text));
    }
    await fs.clearSwap(path).catch(() => undefined);
    return kept;
}

/** What to say about one that was filed. */
export function olderCopyMessage(path: string, kept: string): string {
    return `${basename(path)} was changed after its recovery copy was made. What only the copy has is in ${basename(kept)}.`;
}
