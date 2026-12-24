/** What a debater needs to know about each provider. */

import type { AiProvider } from "./settings";

export interface ProviderInfo {
    name: string;
    /** How to make a key, as a sentence. */
    keySteps: string;
    /** Where credit is added. */
    creditAt: string;
    /** What the key looks like, for the empty field. */
    keyHint: string;
    /** The models to offer before the provider's own list is asked for. */
    suggested: { id: string; name: string; note: string }[];
}

export const PROVIDERS: Record<AiProvider, ProviderInfo> = {
    anthropic: {
        name: "Anthropic",
        // A key for the whole organization is turned away unless each request
        // names a workspace.
        keySteps: "Make one at platform.claude.com/keys/api-keys, with one workspace as its scope.",
        creditAt: "platform.claude.com",
        keyHint: "sk-ant-...",
        suggested: [
            { id: "claude-opus-5-6", name: "Claude Opus 5.6", note: "Default" },
            { id: "claude-sonnet-5-6", name: "Claude Sonnet 5.6", note: "Cheaper" },
            { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", note: "Cheapest" },
        ],
    },
    openrouter: {
        name: "OpenRouter",
        keySteps: "Make one at openrouter.ai/settings/keys.",
        creditAt: "openrouter.ai/settings/credits",
        keyHint: "sk-or-...",
        suggested: [],
    },
};
