import { setAiPort, type AiObject } from "@/lib/plus/ai/port";
import { type AiMemory, createAiMemory } from "@/lib/plus/ai/portMemory";
import { resolvePlus } from "@/lib/plus/settings";
import { useFlowStore } from "@/lib/store/useFlowStore";

const shell = window as unknown as { __TAURI_INTERNALS__?: object };

/** The desktop app with AI on and a provider that gives one answer. */
export function onDesktop(answer?: AiObject): AiMemory {
    shell.__TAURI_INTERNALS__ = {};
    const port = createAiMemory(answer);
    setAiPort(port);
    useFlowStore.setState({ plus: resolvePlus({ aiEnabled: true }) });
    return port;
}

export function offDesktop(): void {
    delete shell.__TAURI_INTERNALS__;
    setAiPort(null);
    useFlowStore.setState({ plus: resolvePlus(null) });
}

/** An answer held back until the test lets it go. */
export function heldAnswer(port: AiMemory, answer: AiObject): () => void {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
        release = resolve;
    });
    port.answer = async () => {
        await held;
        return { ok: true, value: answer };
    };
    return release;
}
