/** The AI port over the shell's `ai.rs`. */

import { configFromState } from "@/lib/config/configFile";
import { useFlowStore } from "@/lib/store/useFlowStore";

import { aiLive } from "./live";
import { type AiAnswer, type AiCode, type AiPort, isAiCode } from "./port";

/** Calls one command. `fallback` is the word for a failure the shell did not name. */
async function call<T>(
    command: string,
    args: Record<string, unknown>,
    fallback: AiCode,
): Promise<AiAnswer<T>> {
    const { invoke } = await import("@tauri-apps/api/core");
    const once = async (): Promise<AiAnswer<T>> => {
        try {
            return { ok: true, value: await invoke<T>(command, args) };
        } catch (err) {
            return { ok: false, code: isAiCode(err) ? err : fallback };
        }
    };
    const answer = await once();
    if (answer.ok || answer.code !== "off" || !aiLive()) return answer;
    // The shell reads the switch from config.toml, which a change here reaches
    // a moment late. Writing it now is what lets a debater turn AI on and press
    // a button in the same breath. "off" means nothing was sent the first time.
    try {
        await invoke("write_config", { config: configFromState(useFlowStore.getState()) });
    } catch {
        return answer;
    }
    return once();
}

export function createAiPort(): AiPort {
    return {
        keys: () => call("ai_keys", {}, "not-saved"),
        saveKey: (provider, key) => call("ai_save_key", { provider, key }, "not-saved"),
        removeKey: (provider) => call("ai_remove_key", { provider }, "not-saved"),
        models: (provider) => call("ai_models", { provider }, "bad-answer"),
        ask: (provider, model, question) =>
            call("ai_ask", { provider, model, ...question }, "bad-answer"),
    };
}
