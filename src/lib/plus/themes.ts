/**
 * Themes that color the flow sheet as well as the app around it.
 *
 * ebb's own light and dark are not listed here: with no ebb+ theme chosen,
 * nothing below applies and the app looks exactly as ebb does.
 */

import { isDark, parseHexColor } from "./color";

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
    /** Which of ebb's two looks the native controls take. Always the background's own. */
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

// --- Presets -------------------------------------------------------------------

/** The one place a theme's base is decided, so a file cannot disagree with its colors. */
export function baseOf(colors: ThemeColors): ThemeBase {
    return isDark(colors.background) ? "dark" : "light";
}

function preset(name: string, seeds: string): CustomTheme {
    const values = seeds.split(" ");
    const colors = Object.fromEntries(
        THEME_COLOR_KEYS.map((key, i) => [key, values[i]]),
    ) as unknown as ThemeColors;
    return { name, base: baseOf(colors), colors };
}

/**
 * The themes ebb+ ships, in the order they are offered. Seeds run background,
 * panel, text, sheet, sheet text, aff, neg, accent. The dark one is `midnight`
 * because `dark` is already ebb's name for its own dark mode.
 */
export const PRESET_THEMES: CustomThemes = {
    snow: preset("Snow", "#f3f8fd #ffffff #0f1720 #fbfdff #0f1720 #1d4ed8 #c0271f #7c3aed"),
    paper: preset("Paper", "#efede6 #f8f6f1 #1c1a17 #faf9f5 #1c1a17 #1d4ed8 #b3241c #7c3aed"),
    cream: preset("Cream", "#f1e7d0 #faf3e1 #2a2115 #fdf7e8 #2a2115 #1d47c4 #ad231b #6d32d6"),
    sky: preset("Sky", "#dcebf9 #eff6fd #0e1b2b #f5faff #0e1b2b #1a45c2 #b3241c #6d32d6"),
    mist: preset("Mist", "#e2e7e9 #f0f3f4 #1a2023 #f5f7f8 #1a2023 #1d47c4 #b3241c #6d32d6"),
    slate: preset("Slate", "#1f2733 #29323f #e4e9f0 #252e3a #e4e9f0 #93b4ff #ff9c91 #b9a3ff"),
    midnight: preset("Dark", "#0a0a0c #151517 #e8e8eb #111113 #e8e8eb #7da2ff #f0776b #a78bfa"),
};

/** ebb's own two looks as seeds, for drawing them in the picker and starting a theme from them. */
export const EBB_LOOKS: Record<ThemeBase, CustomTheme> = {
    light: preset("Light", "#f6f6f8 #ffffff #09090b #ffffff #09090b #1d4ed8 #c0271f #7c3aed"),
    dark: preset("Dark/White", "#09090b #151518 #e7e7ea #ffffff #09090b #7da2ff #f0776b #a78bfa"),
};

/** The names the picker already gives to something that is not a theme of the debater's. */
const TAKEN_NAMES = [
    "System",
    ...Object.values(EBB_LOOKS).map((t) => t.name),
    ...Object.values(PRESET_THEMES).map((t) => t.name),
];

/**
 * The theme an id names, or null when there is none. A theme of the debater's
 * wins over a preset with the same id: new ones never clash, so that is a theme
 * they wrote into the file by hand, or one older than the preset.
 */
export function findTheme(id: string | null, themes: CustomThemes): CustomTheme | null {
    if (id === null) return null;
    if (Object.hasOwn(themes, id)) return themes[id];
    return Object.hasOwn(PRESET_THEMES, id) ? PRESET_THEMES[id] : null;
}

/** Every theme there is to choose, presets first. */
export function allThemes(themes: CustomThemes): { id: string; theme: CustomTheme }[] {
    const own = Object.entries(themes);
    const presets = Object.entries(PRESET_THEMES).filter(([id]) => !Object.hasOwn(themes, id));
    return [...presets, ...own].map(([id, theme]) => ({ id, theme }));
}

// --- Validation ----------------------------------------------------------------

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
        const color = typeof value === "string" ? parseHexColor(value) : null;
        if (color === null) return null;
        colors[key] = color;
    }
    return { name, base: baseOf(colors), colors };
}

/**
 * The themes in a hand-editable file that hold together. One with a color
 * missing or misspelled is left out whole, because the values are written into
 * a stylesheet and a guess would be a theme nobody made. It stays in the file
 * (`unread` in `settings.ts`).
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

// --- Naming --------------------------------------------------------------------

/**
 * The id a new theme is stored under. It is never one already in use, a
 * preset's, or a word ebb uses for its own modes, so a new theme can neither
 * replace another nor be picked up by a setting that meant something else.
 */
export function newThemeId(name: string, taken: readonly (string | null)[]): string {
    const slug = name
        .normalize("NFKD")
        .replace(/\p{M}/gu, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim()
        .replace(/ /g, "-")
        .slice(0, MAX_THEME_NAME)
        .replace(/-$/, "");
    // An object lists keys that are whole numbers first, so an id that is one
    // would jump the order the debater made their themes in.
    const stem = /^\d*$/.test(slug) ? `theme${slug && "-"}${slug}` : slug;
    const used = new Set([...taken, ...Object.keys(PRESET_THEMES), "light", "dark", "system"]);
    let id = stem;
    for (let n = 2; used.has(id); n++) id = `${stem}-${n}`;
    return id;
}

/** Whether a name would read as a theme that is already there. `self` may keep its own. */
export function isNameTaken(name: string, themes: CustomThemes, self: string | null): boolean {
    const wanted = name.trim().toLowerCase();
    const own = Object.entries(themes).filter(([id]) => id !== self);
    return [...TAKEN_NAMES, ...own.map(([, t]) => t.name)].some((n) => n.toLowerCase() === wanted);
}

/** `stem`, or with the first number after it that no theme is called yet. */
export function freeName(stem: string, themes: CustomThemes): string {
    const short = stem.slice(0, MAX_THEME_NAME - 4).trim();
    let name = short;
    for (let n = 2; isNameTaken(name, themes, null); n++) name = `${short} ${n}`;
    return name;
}

// --- Changing the list -----------------------------------------------------------

/** The part of the settings the theme list lives in. */
export interface ThemeChoice {
    theme: string | null;
    themes: CustomThemes;
}

/**
 * Stores a theme and turns it on. `id` is null for one that is new, which is
 * also kept off the ids in the file whose themes could not be read.
 */
export function withTheme(
    { theme, themes, unread }: ThemeChoice & { unread: { themes: readonly string[] } },
    id: string | null,
    { name, colors }: Pick<CustomTheme, "name" | "colors">,
): ThemeChoice {
    const under = id ?? newThemeId(name, [theme, ...Object.keys(themes), ...unread.themes]);
    const entry = { name: name.trim(), base: baseOf(colors), colors };
    return { theme: under, themes: { ...themes, [under]: entry } };
}

/** Takes a theme out, and goes back to ebb's own look if it was the one on. */
export function withoutTheme({ theme, themes }: ThemeChoice, id: string): ThemeChoice {
    const { [id]: _gone, ...rest } = themes;
    return { theme: theme === id ? null : theme, themes: rest };
}
