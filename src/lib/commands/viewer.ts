import { toast } from "sonner";

import { useCollabStore } from "@/lib/store/useCollabStore";

/**
 * Whether this partner is only viewing, having told them so. The host drops a
 * viewer's writes, so a change made here would look like it worked and be gone
 * on the next merge. Saying so beats losing it quietly.
 */
export function refusedToViewer(): boolean {
    if (useCollabStore.getState().selfRole !== "viewer") return false;
    toast("You are viewing this round, not editing it");
    return true;
}
