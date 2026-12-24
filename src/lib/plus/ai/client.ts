/**
 * Every route an AI feature takes out of the app.
 *
 * Each asks `aiLive()` first and stops there when it says no, so with the
 * switch off, or in a browser, the shell is never called at all.
 */

import { useFlowStore } from "@/lib/store/useFlowStore";

import { aiLive } from "./live";
import {
    type AiAnswer,
    type AiModel,
    type AiObject,
    type AiPort,
    type AiQuestion,
    getAiPort,
} from "./port";
import type { AiProvider } from "./settings";

async function through<T>(send: (port: AiPort) => Promise<AiAnswer<T>>): Promise<AiAnswer<T>> {
    const port = aiLive() ? await getAiPort() : null;
    return port ? send(port) : { ok: false, code: "off" };
}

/** The providers with a key saved on this computer. */
export const savedKeys = (): Promise<AiAnswer<AiProvider[]>> => through((port) => port.keys());

export const saveKey = (provider: AiProvider, key: string): Promise<AiAnswer<null>> =>
    through((port) => port.saveKey(provider, key));

export const removeKey = (provider: AiProvider): Promise<AiAnswer<null>> =>
    through((port) => port.removeKey(provider));

export const listModels = (provider: AiProvider): Promise<AiAnswer<AiModel[]>> =>
    through((port) => port.models(provider));

/** Asks the provider and model chosen in Settings, until `signal` is aborted. */
export function askAi(question: AiQuestion, signal?: AbortSignal): Promise<AiAnswer<AiObject>> {
    return through(async (port) => {
        const { aiProvider, aiModels } = useFlowStore.getState().plus;
        const model = aiModels[aiProvider];
        return model
            ? port.ask(aiProvider, model, question, signal)
            : { ok: false, code: "no-model" };
    });
}

/**
 * Asks for one word, which takes the key, the model, the account's credit and
 * the network all at once, and costs a fraction of a cent.
 */
export function testAi(): Promise<AiAnswer<AiObject>> {
    return askAi({
        system: "This checks that a connection works. Set ready to true.",
        text: "Ready?",
        schema: {
            type: "object",
            properties: { ready: { type: "boolean" } },
            required: ["ready"],
            additionalProperties: false,
        },
    });
}
