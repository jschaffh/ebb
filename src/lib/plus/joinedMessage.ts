import type { JoinResult } from "@/lib/collab/join";
import { basename } from "@/lib/persistence/flowPaths";

/** What the corner says once a join has landed. */
export function joinedMessage({ created, earlier }: JoinResult): string {
    if (earlier) {
        return `Joined in a new flow. ${basename(earlier)} is still there, as you left it.`;
    }
    return created ? "Joined. The round is yours to keep." : "Joined.";
}
