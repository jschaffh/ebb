/**
 * Keeps the ebb+ settings of one browser tab in step with the others.
 *
 * A tab writes every setting it holds whenever one changes, so a tab that had
 * not heard of a theme or a trigger made in another would write it out of
 * storage. The desktop app tells its windows itself (`config.rs`).
 */

import { useFlowStore } from "@/lib/store/useFlowStore";
import { isDesktop } from "@/lib/update/adapter";

import { resolvePlus } from "./settings";

/** Listens until the function it returns is called. */
export function followOtherTabs(): () => void {
    if (isDesktop()) return () => {};
    function onStorage({ key, newValue }: StorageEvent) {
        if (key !== "ebb-display-settings" || !newValue) return;
        try {
            const { plus } = JSON.parse(newValue);
            // Not `setPlus`, which would write it back for the other tab to hear.
            if (plus) useFlowStore.setState({ plus: resolvePlus(plus) });
        } catch {
            // Not something ebb+ wrote, so there is nothing to take from it.
        }
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
}
