/**
 * Themes that color the flow sheet as well as the app around it.
 *
 * ebb's own light and dark are not listed here: with no ebb+ theme chosen,
 * nothing below applies and the app looks exactly as ebb does.
 */

export type ThemeBase = "light" | "dark";

/** The colors a debater picks. Everything else on screen is derived from them. */
export interface ThemeColors {
    /** Behind everything. */
    background: string;
    /** Headers, sidebar, dialogs. */
    panel: string;
    text: string;
    sheet: string;
    sheetText: string;
    aff: string;
    neg: string;
    /** Selection and focus. */
    accent: string;
}

export interface CustomTheme {
    name: string;
    base: ThemeBase;
    colors: ThemeColors;
}

/** Theme id to theme. */
export type CustomThemes = Record<string, CustomTheme>;

export const MAX_THEMES = 50;
export const MAX_THEME_NAME = 40;

export const THEME_COLOR_KEYS: readonly (keyof ThemeColors)[] = [
    "background",
    "panel",
    "text",
    "sheet",
    "sheetText",
    "aff",
    "neg",
    "accent",
];

const HEX = /^#[0-9a-f]{6}$/i;

/** Ids are TOML table names and CSS-safe, so they are held to one plain shape. */
export function isThemeId(value: unknown): value is string {
    return typeof value === "string" && /^[a-z0-9][a-z0-9-]{0,47}$/.test(value);
}

function resolveTheme(raw: unknown): CustomTheme | null {
    if (typeof raw !== "object" || raw === null) return null;
    const o = raw as Record<string, unknown>;
    const name = typeof o.name === "string" ? o.name.trim().slice(0, MAX_THEME_NAME) : "";
    if (!name) return null;
    const from = typeof o.colors === "object" && o.colors !== null ? o.colors : {};
    const colors = {} as ThemeColors;
    for (const key of THEME_COLOR_KEYS) {
        const value = (from as Record<string, unknown>)[key];
        if (typeof value !== "string" || !HEX.test(value)) return null;
        colors[key] = value.toLowerCase();
    }
    return { name, base: o.base === "dark" ? "dark" : "light", colors };
}

/**
 * The themes in a hand-editable file that hold together. One with a color
 * missing or misspelled is left out whole, because the values are written into
 * a stylesheet and a guess would be a theme nobody made.
 */
export function resolveThemes(raw: unknown): CustomThemes {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
    const kept: [string, CustomTheme][] = [];
    for (const [id, value] of Object.entries(raw)) {
        const theme = isThemeId(id) ? resolveTheme(value) : null;
        if (theme) kept.push([id, theme]);
        if (kept.length === MAX_THEMES) break;
    }
    return Object.fromEntries(kept);
}
