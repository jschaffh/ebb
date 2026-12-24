/** The AI port over the shell's `ai.rs`. */

import { configFromState } from "@/lib/config/configFile";
import { useFlowStore } from "@/lib/store/useFlowStore";

import { aiLive } from "./live";
import { type AiAnswer, type AiCode, type AiObject, type AiPort, isAiCode } from "./port";

/** Calls one command. `fallback` is the word for a failure the shell did not name. */
async function call<T>(
    command: string,
    args: Record<string, unknown>,
    fallback: AiCode,
    signal?: AbortSignal,
): Promise<AiAnswer<T>> {
    const { invoke } = await import("@tauri-apps/api/core");
    const once = async (): Promise<AiAnswer<T>> => {
        if (signal?.aborted) return { ok: false, code: "cancelled" };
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
    // a button in the same breath. "off" means the shell sent nothing once it
    // had read the switch.
    try {
        await invoke("write_config", { config: configFromState(useFlowStore.getState()) });
    } catch {
        return answer;
    }
    return once();
}

/** Asks, and tells the shell to stop if `signal` is aborted before it answers. */
async function ask(
    args: Record<string, unknown>,
    signal: AbortSignal | undefined,
): Promise<AiAnswer<AiObject>> {
    const { invoke } = await import("@tauri-apps/api/core");
    const id = crypto.randomUUID();
    // The answer is not waited for by then, so there is nobody to tell of a failure.
    const stop = () => void invoke("ai_cancel", { id }).catch(() => {});
    signal?.addEventListener("abort", stop, { once: true });
    try {
        return await call("ai_ask", { id, ...args }, "bad-answer", signal);
    } finally {
        signal?.removeEventListener("abort", stop);
    }
}

export function createAiPort(): AiPort {
    return {
        keys: () => call("ai_keys", {}, "not-saved"),
        saveKey: (provider, key) => call("ai_save_key", { provider, key }, "not-saved"),
        removeKey: (provider) => call("ai_remove_key", { provider }, "not-saved"),
        models: (provider) => call("ai_models", { provider }, "bad-answer"),
        ask: (provider, model, question, signal) => ask({ provider, model, ...question }, signal),
    };
}
