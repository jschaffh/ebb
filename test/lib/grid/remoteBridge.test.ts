import { afterEach, describe, expect, it, vi } from "vitest";

import type { CollabDoc } from "@/lib/collab/types";
import { applyRemote, onRemoteApply } from "@/lib/grid/remoteBridge";

const before = { roundId: "before" } as CollabDoc;
const after = { roundId: "after" } as CollabDoc;

const drops: (() => void)[] = [];

/** Registers a handler the suite takes back off however the test ends. */
function listen(cb: Parameters<typeof onRemoteApply>[0]) {
    const drop = onRemoteApply(cb);
    drops.push(drop);
    return drop;
}

afterEach(() => {
    for (const drop of drops.splice(0)) drop();
});

describe("a partner's change on its way to the grid", () => {
    it("reaches every mounted pane", () => {
        const one = vi.fn();
        const two = vi.fn();
        listen(one);
        listen(two);

        applyRemote(before, after);

        expect(one).toHaveBeenCalledExactlyOnceWith(before, after);
        expect(two).toHaveBeenCalledExactlyOnceWith(before, after);
    });

    it("goes on reaching the pane that stayed when the other closes", () => {
        const stayed = vi.fn();
        const closed = vi.fn();
        listen(stayed);
        const drop = listen(closed);

        drop();
        applyRemote(before, after);

        expect(stayed).toHaveBeenCalledTimes(1);
        expect(closed).not.toHaveBeenCalled();
    });

    it("is a no-op with no grid mounted", () => {
        expect(() => applyRemote(before, after)).not.toThrow();
    });
});
