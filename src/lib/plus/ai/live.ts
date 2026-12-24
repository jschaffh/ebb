/**
 * The one gate every AI feature passes through: the desktop app, and the switch.
 *
 * The shell asks the same question again before it connects to anything. This
 * one is what keeps the buttons off the screen and the shell from being asked.
 */

import { useFlowStore } from "@/lib/store/useFlowStore";
import { isDesktop, useIsDesktop } from "@/lib/update/adapter";

export function aiLive(): boolean {
    return isDesktop() && useFlowStore.getState().plus.aiEnabled;
}

/** `aiLive()` for render. */
export function useAiLive(): boolean {
    const on = useFlowStore((s) => s.plus.aiEnabled);
    return useIsDesktop() && on;
}
