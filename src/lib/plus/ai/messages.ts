/** What to tell the debater when a request fails: what happened, then what fixes it. */

import { APP_NAME } from "@/lib/plus/brand";

import type { AiCode } from "./port";
import { PROVIDERS } from "./providers";
import type { AiProvider } from "./settings";

const MESSAGES: Record<AiCode, (provider: string, creditAt: string) => string> = {
    off: () => "AI is off. Turn it on in Settings > AI.",
    cancelled: () => "The request was cancelled. Try again when you want it.",
    "no-key": (name) => `Add your ${name} key in Settings > AI.`,
    "bad-key": (name) => `${name} did not accept your key. Replace it in Settings > AI.`,
    "no-credit": (name, creditAt) =>
        `Your ${name} account is out of credit or at its spending limit. Fix that at ${creditAt}.`,
    "rate-limited": (name) => `${name} is limiting your requests. Wait a minute and try again.`,
    overloaded: (name) => `${name} is busy. Try again in a minute.`,
    "unknown-model": (name) =>
        `${name} can't use this model with your key. Pick another in Settings > AI, or check what the key may use.`,
    "no-model": () => "Pick a model in Settings > AI.",
    refused: () =>
        "The model declined to answer. Try again, or pick another model in Settings > AI.",
    "cut-off": () => "The answer was cut off. Try again, or pick another model in Settings > AI.",
    "bad-answer": () =>
        "The model's answer could not be read. Try again, or pick another model in Settings > AI.",
    offline: (name) => `Can't reach ${name}. Check your internet connection and try again.`,
    timeout: (name) => `${name} took too long to answer. Try again.`,
    "too-large": () => "That is too much text to send. Try again with less.",
    "not-saved": () =>
        `The key file could not be changed. Check that ${APP_NAME} can write to its settings folder.`,
};

const PLACE = " in Settings > AI";

/** `inSettings` leaves out where to go, for a debater who is already there. */
export function aiMessage(code: AiCode, provider: AiProvider, inSettings = false): string {
    const { name, creditAt } = PROVIDERS[provider];
    const message = MESSAGES[code](name, creditAt);
    return inSettings ? message.replace(PLACE, "") : message;
}
