/**
 * Every setting ebb+ adds, as one group.
 *
 * They travel together so ebb's store and config code each carry a single
 * field for them: an update to ebb that adds a setting of its own then has
 * nothing of ours to collide with. In `config.toml` the group is `[plus]`.
 */

import { type Abbreviations, resolveAbbreviations } from "./abbreviations";
import { type AiModels, type AiProvider, resolveAiModels, resolveAiProvider } from "./ai/settings";
import { type CustomThemes, isThemeId, resolveThemes } from "./themes";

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
    ai_enabled: boolean;
    ai_provider: string;
    ai_models: AiModels;
}

const flag = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);

/** Validates a stored group, which a file or `localStorage` may hold any of. */
export function resolvePlus(raw: unknown): PlusSettings {
    const o = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
    return {
        abbreviationsEnabled: flag(o.abbreviationsEnabled, true),
        abbreviations: resolveAbbreviations(o.abbreviations),
        theme: isThemeId(o.theme) ? o.theme : null,
        themes: resolveThemes(o.themes),
        aiEnabled: flag(o.aiEnabled, false),
        aiProvider: resolveAiProvider(o.aiProvider),
        aiModels: resolveAiModels(o.aiModels),
    };
}

export function plusToFile(s: PlusSettings): PlusFileShape {
    return {
        abbreviations_enabled: s.abbreviationsEnabled,
        abbreviations: s.abbreviations,
        theme: s.theme,
        themes: s.themes,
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
