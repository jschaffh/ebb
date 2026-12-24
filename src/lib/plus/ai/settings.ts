/** Which service answers, which model, and nothing else: a key never lives here. */

export type AiProvider = "anthropic" | "openrouter";

export const AI_PROVIDERS: readonly AiProvider[] = ["anthropic", "openrouter"];

/** Model ids by provider. OpenRouter has no default, as its catalog is the user's to pick from. */
export type AiModels = Record<AiProvider, string>;

export const DEFAULT_AI_MODELS: AiModels = { anthropic: "claude-opus-5-6", openrouter: "" };

export function resolveAiProvider(value: unknown): AiProvider {
    return value === "openrouter" ? "openrouter" : "anthropic";
}

/**
 * The letters of a model id on either service, the same ones the shell takes.
 * OpenRouter puts a "~" in front of one that stands for the latest of a family.
 */
const MODEL_ID = /^(?=.{2,128}$)~?[A-Za-z0-9][A-Za-z0-9._:/-]*$/;

/** A model id as either service writes one, or the default for a value that is not. */
export function resolveAiModels(raw: unknown): AiModels {
    const o = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
    const pick = (provider: AiProvider) => {
        const id = o[provider];
        return typeof id === "string" && MODEL_ID.test(id) ? id : DEFAULT_AI_MODELS[provider];
    };
    return { anthropic: pick("anthropic"), openrouter: pick("openrouter") };
}
