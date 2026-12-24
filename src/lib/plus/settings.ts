/**
 * Every setting ebb+ adds, as one group.
 *
 * They travel together so ebb's store and config code each carry a single
 * field for them: an update to ebb that adds a setting of its own then has
 * nothing of ours to collide with. In `config.toml` the group is `[plus]`.
 */

import { type Abbreviations, resolveAbbreviations } from "./abbreviations";
import { type AiModels, type AiProvider, resolveAiModels, resolveAiProvider } from "./ai/settings";
import { type CustomThemes, resolveThemes } from "./themes";

/** The keys, in the two lists a debater edits by hand, that hold nothing usable. */
export type Unread = Record<"abbreviations" | "themes", readonly string[]>;

export interface PlusSettings {
    /** Whether a trigger and a space turn into words in a flow cell. */
    abbreviationsEnabled: boolean;
    abbreviations: Abbreviations;
    /**
     * The ebb+ theme in use, or null to follow ebb's own light, dark or system.
     * A theme that no longer exists behaves as null wherever it is read.
     */
    theme: string | null;
    themes: CustomThemes;
    /**
     * Entries of the file that are in neither list above, for a typo or for being
     * past the limit. The shell leaves them in the file, and would otherwise take
     * them for ones the debater deleted.
     */
    unread: Unread;
    /** Master switch for the AI features. Off by default, and off sends nothing. */
    aiEnabled: boolean;
    aiProvider: AiProvider;
    aiModels: AiModels;
}

/** The group as `config.toml` spells it. */
export interface PlusFileShape {
    abbreviations_enabled: boolean;
    abbreviations: Abbreviations;
    theme: string | null;
    themes: CustomThemes;
    /** For the shell, which writes the file. It is not a setting and not in it. */
    unread: Unread;
    ai_enabled: boolean;
    ai_provider: string;
    ai_models: AiModels;
}

const flag = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);

const leftOut = (raw: unknown, kept: object) =>
    typeof raw === "object" && raw !== null && !Array.isArray(raw)
        ? Object.keys(raw).filter((key) => !Object.hasOwn(kept, key))
        : [];

/** Validates a stored group, which a file or `localStorage` may hold any of. */
export function resolvePlus(raw: unknown): PlusSettings {
    const o = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
    const abbreviations = resolveAbbreviations(o.abbreviations);
    const themes = resolveThemes(o.themes);
    return {
        abbreviationsEnabled: flag(o.abbreviationsEnabled, true),
        abbreviations,
        // One that names no theme is kept, for the theme it was meant to name
        // may be the one with the typo.
        theme: typeof o.theme === "string" ? o.theme : null,
        themes,
        unread: {
            abbreviations: leftOut(o.abbreviations, abbreviations),
            themes: leftOut(o.themes, themes),
        },
        aiEnabled: flag(o.aiEnabled, false),
        aiProvider: resolveAiProvider(o.aiProvider),
        aiModels: resolveAiModels(o.aiModels),
    };
}

/**
 * The group after a change made in the app. A trigger the debater adds takes the
 * place of a broken one in the file, which is then theirs to delete again.
 */
export function changePlus(s: PlusSettings, patch: Partial<PlusSettings>): PlusSettings {
    const next = { ...s, ...patch };
    const still = (list: keyof Unread) =>
        next.unread[list].filter((key) => !Object.hasOwn(next[list], key));
    return { ...next, unread: { abbreviations: still("abbreviations"), themes: still("themes") } };
}

export function plusToFile(s: PlusSettings): PlusFileShape {
    return {
        abbreviations_enabled: s.abbreviationsEnabled,
        abbreviations: s.abbreviations,
        theme: s.theme,
        themes: s.themes,
        unread: s.unread,
        ai_enabled: s.aiEnabled,
        ai_provider: s.aiProvider,
        ai_models: s.aiModels,
    };
}

export function plusFromFile(raw: unknown): PlusSettings {
    const o = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
    return resolvePlus({
        abbreviationsEnabled: o.abbreviations_enabled,
        abbreviations: o.abbreviations,
        theme: o.theme,
        themes: o.themes,
        aiEnabled: o.ai_enabled,
        aiProvider: o.ai_provider,
        aiModels: o.ai_models,
    });
}
