/**
 * The seam between ebb+ and an AI provider.
 *
 * The shell holds the keys and makes the requests, so everything here is a
 * provider by name, never an address and never a key coming back. A failure is
 * a value and one of a closed set, because each has its own fix to name.
 */

import { isDesktop } from "@/lib/update/adapter";

import type { AiProvider } from "./settings";

/** The shell's words for what went wrong, then the ones only this side says. */
const AI_CODES = [
    "off",
    "cancelled",
    "no-key",
    "bad-key",
    "no-credit",
    "rate-limited",
    "overloaded",
    "unknown-model",
    "refused",
    "cut-off",
    "bad-answer",
    "offline",
    "timeout",
    "too-large",
    "not-saved",
    "no-model",
] as const;

export type AiCode = (typeof AI_CODES)[number];

export function isAiCode(value: unknown): value is AiCode {
    return AI_CODES.some((code) => code === value);
}

export type AiAnswer<T> = { ok: true; value: T } | { ok: false; code: AiCode };

export interface AiModel {
    id: string;
    name: string;
}

/** A JSON object out of a model, in the shape its schema asked for and no more certain than that. */
export type AiObject = Record<string, unknown>;

export interface AiQuestion {
    /** What the model is told to do. The only part it is told to obey. */
    system: string;
    /** What it reads: a debater's paste, or a flow. */
    text: string;
    /**
     * A JSON schema for the answer. Every object lists its properties and
     * refuses others, and what may be missing is typed as nullable: both
     * providers ask for that much, and the shell checks no other keyword.
     */
    schema: AiObject;
}

export interface AiPort {
    /** The providers with a key saved. */
    keys(): Promise<AiAnswer<AiProvider[]>>;
    saveKey(provider: AiProvider, key: string): Promise<AiAnswer<null>>;
    removeKey(provider: AiProvider): Promise<AiAnswer<null>>;
    models(provider: AiProvider): Promise<AiAnswer<AiModel[]>>;
    /** Aborting `signal` stops the request, and the second attempt it may be waiting to make. */
    ask(
        provider: AiProvider,
        model: string,
        question: AiQuestion,
        signal?: AbortSignal,
    ): Promise<AiAnswer<AiObject>>;
}

let cached: AiPort | null = null;

/** The desktop adapter, or null in a browser, which has nowhere safe to keep a key. */
export async function getAiPort(): Promise<AiPort | null> {
    if (cached) return cached;
    if (!isDesktop()) return null;
    const { createAiPort } = await import("./portTauri");
    cached = createAiPort();
    return cached;
}

/** Test seam: swap in a fake, or reset with null. */
export function setAiPort(port: AiPort | null): void {
    cached = port;
}
