/**
 * Where a remote change reaches the live grid.
 *
 * The registry exists for the same reason `hotInstance` does: the collab
 * runtime must not import a React component, and the grid must not import the
 * session. Each mounted `HotGrid` registers a handler of its own, and the
 * runtime calls every one of them when a peer's change lands.
 *
 * Nothing here decides anything. The decision is `planRemoteApply`; this is
 * only the wire between it and the grids that have to obey it.
 */

import type { CollabDoc } from "@/lib/collab/types";

/** Applies a merged document to the grid, honouring the apply rules. */
export type RemoteApplyHandler = (before: CollabDoc, after: CollabDoc) => void;

const handlers = new Set<RemoteApplyHandler>();

/**
 * A mounted grid asks to hear a partner's changes. Both panes of a split
 * register, so handlers are a set and the returned unsubscribe drops only the
 * caller's own.
 */
export function onRemoteApply(handler: RemoteApplyHandler): () => void {
    handlers.add(handler);
    return () => {
        handlers.delete(handler);
    };
}

/**
 * Hands a change to every mounted grid; each one applies what concerns the
 * sheet it shows. A no-op with no grid mounted, which is ordinary: the replica
 * is already correct and the grid reloads from it on open.
 */
export function applyRemote(before: CollabDoc, after: CollabDoc): void {
    for (const handler of handlers) handler(before, after);
}
