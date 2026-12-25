import type { JoinResult } from "@/lib/collab/join";
import type { PeerNews } from "@/lib/collab/session";
import { basename } from "@/lib/persistence/flowPaths";

/** What the corner says once a join has landed. */
export function joinedMessage({ created, earlier }: JoinResult): string {
    if (earlier) {
        return `Joined in a new flow. ${basename(earlier)} is still there, as you left it.`;
    }
    return created ? "Joined. The round is yours to keep." : "Joined.";
}

/** What the corner says of a partner, by what they are called here. */
export function peerNews(who: string, news: PeerNews): string {
    switch (news) {
        case "apart":
            return `${who} has another version of this flow, so it is not shared with them. Ask them to move or rename their file, then type the code again.`;
        case "stuck":
            return `${who} has this flow but is not connected. Ask them to press End session in ebb, then type the code again with the flow open.`;
        case "both":
            return `You and ${who} both wrote in one cell while you were not connected. Both lines are there, one under the other.`;
    }
}
