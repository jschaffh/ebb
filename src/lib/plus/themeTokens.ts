/**
 * What a theme's eight colors become on screen.
 *
 * `deriveTheme` works out every color ebb's stylesheet reads, plus the ones the
 * sheet needs once it is no longer white, and `themeCss` writes them down as one
 * rule of custom properties. `src/app/plus.css` is what puts the sheet's ones to
 * use. No color here is taken on trust: whatever a theme holds, text and both
 * sides come out in a shade that reads on every surface they appear on. The side
 * colors a debater sets for every theme are held to less, and drawn exactly as
 * they are wherever they can be made out at all.
 */

import type { Side } from "@/lib/model/types";

import { hueOf, isDark, luminance, mix, quieter, readable, worstContrast } from "./color";
import type { ThemeColors } from "./themes";

/**
 * The side colors set in Settings, which beat any theme's. Null keeps the theme's.
 * They were chosen for ebb's white sheet, so a theme is where they may not show.
 */
export type SidePicks = Record<Side, string | null>;

const NO_PICKS: SidePicks = { aff: null, neg: null };

/** The highlighter. Fixed, because a highlight is yellow in every flow and every export. */
export const HIGHLIGHT = "#fde047";

/** ebb's inks for each side, by whether the surface under them is dark. */
const SIDE_INK: Record<Side, Record<"onLight" | "onDark", string>> = {
    aff: { onLight: "#1d4ed8", onDark: "#7da2ff" },
    neg: { onLight: "#c0271f", onDark: "#f0776b" },
};

/** Text on anything; and what only has to be seen, such as a rule or an outline. */
const TEXT = 4.5;
const MARK = 3;

/** How far round the color wheel two inks can be and still be the same color to a debater. */
const SAME_HUE = 10;

function sameHue(a: string, b: string): boolean {
    const [x, y] = [hueOf(a), hueOf(b)];
    const apart = Math.abs(x.hue - y.hue);
    return x.chroma > 0.05 && y.chroma > 0.05 && Math.min(apart, 360 - apart) <= SAME_HUE;
}

/**
 * A side's color as it reads on some surfaces: the theme's own where that does,
 * else the nearest shade that does. A theme whose blue or red is ebb's own hue
 * starts from the ink ebb uses on that kind of surface, which is a cleaner color
 * than its dark-mode one darkened.
 */
function sideInk(side: Side, picked: string, surfaces: readonly string[]): string {
    if (worstContrast(picked, surfaces) >= TEXT) return picked;
    const known = SIDE_INK[side][isDark(surfaces[0]) ? "onDark" : "onLight"];
    return readable(sameHue(picked, known) ? known : picked, surfaces, TEXT);
}

/**
 * Both sides on some surfaces. The debater's own color is used as it is unless
 * it would be lost on the `ground`, which is what most of it is read on, and
 * then in the nearest shade that reads on them all.
 */
function sideInks(
    colors: ThemeColors,
    own: SidePicks,
    ground: readonly string[],
    surfaces: readonly string[] = ground,
): Record<Side, string> {
    const ink = (side: Side) => {
        const pick = own[side];
        if (pick === null) return sideInk(side, colors[side], surfaces);
        return worstContrast(pick, ground) >= MARK ? pick : readable(pick, surfaces, TEXT);
    };
    return { aff: ink("aff"), neg: ink("neg") };
}

/** Black or white, whichever is easier to read on a filled patch of color. */
const inkOn = (fill: string) => (isDark(fill) ? "#ffffff" : "#17130d");

/** As much highlighter as still leaves every one of these inks readable over it. */
function wash(surface: string, inks: readonly string[]): string {
    let shade = surface;
    for (let amount = 0.05; amount <= 0.35; amount += 0.05) {
        const next = mix(surface, HIGHLIGHT, amount);
        if (inks.some((ink) => worstContrast(ink, [next]) < TEXT)) break;
        shade = next;
    }
    return shade;
}

function deriveChrome(colors: ThemeColors, own: SidePicks) {
    const { background, panel, text, accent } = colors;
    const dark = isDark(background);
    // Fills and lines step off whichever of the two sits nearer the text, or
    // they would vanish against one of them.
    const near = luminance(background) > luminance(panel) === dark ? background : panel;
    const first = readable(text, [background, panel], TEXT);
    const fill = mix(near, first, dark ? 0.1 : 0.05);
    // A popover floats over a panel, and on dark a border is all that says so.
    const popover = dark ? mix(panel, first, 0.04) : panel;
    const surfaces = [background, panel, popover, fill];
    const ink = readable(first, surfaces, TEXT);
    const on = (color: string) => readable(color, surfaces, TEXT);

    const sel = readable(accent, surfaces, MARK);
    const muted = quieter(ink, surfaces);
    const sides = sideInks(colors, own, [background, panel], surfaces);
    const warn = on(dark ? "#f59e0b" : "#b45309");
    return {
        surfaces,
        background,
        ink,
        panel,
        popover,
        fill,
        muted,
        line: mix(near, ink, dark ? 0.15 : 0.12),
        input: mix(near, ink, dark ? 0.22 : 0.14),
        ...sides,
        sel,
        ring: mix(sel, dark ? "#ffffff" : panel, 0.35),
        warn,
        good: on(dark ? "#34d399" : "#047857"),
        destructive: on(dark ? "#ff6467" : "#e7000b"),
        partner: on(dark ? "#fb923c" : "#c2410c"),
        // The decision view draws a flow on the app's background.
        card: readable("#2563eb", [background], MARK),
        // A wash bright enough to notice on dark leaves no ink that reads on it, so
        // there the highlight is the sheet's own yellow, with the sheet's inks for it.
        highlight: dark ? HIGHLIGHT : wash(background, [ink, muted, warn, sides.aff, sides.neg]),
    };
}

function deriveSheet(colors: ThemeColors, own: SidePicks) {
    const { sheet, sheetText, accent } = colors;
    const dark = isDark(sheet);
    const first = readable(sheetText, [sheet], TEXT);
    const sel = readable(accent, [sheet], MARK);
    const spacer = mix(sheet, first, dark ? 0.07 : 0.05);
    const fill = mix(sheet, first, dark ? 0.1 : 0.05);
    const active = mix(sheet, sel, dark ? 0.14 : 0.1);
    const moving = mix(sheet, "#2563eb", dark ? 0.24 : 0.12);
    const surfaces = [sheet, spacer, fill, active, moving];
    const ink = readable(first, surfaces, TEXT);
    const partner = readable(dark ? "#fb923c" : "#c2410c", [sheet], MARK);
    return {
        surfaces,
        sheet,
        ink,
        spacer,
        fill,
        active,
        moving,
        line: mix(sheet, ink, dark ? 0.17 : 0.12),
        thumb: mix(sheet, ink, 0.4),
        muted: quieter(ink, surfaces),
        ...sideInks(colors, own, [sheet], surfaces),
        sel,
        warn: readable(dark ? "#f59e0b" : "#b45309", surfaces, TEXT),
        partner,
        partnerInk: inkOn(partner),
        card: readable("#2563eb", surfaces, MARK),
        linked: readable("#2f8a8a", surfaces, MARK),
        slash: readable("#6b7280", surfaces, MARK),
    };
}

/** What is drawn inside a highlighted cell, which is yellow whatever the sheet is. */
function deriveHighlight(colors: ThemeColors, own: SidePicks) {
    const { sheetText } = colors;
    return {
        surfaces: [HIGHLIGHT],
        ink: isDark(HIGHLIGHT) === isDark(sheetText) ? "#1c1917" : readable(sheetText, [HIGHLIGHT]),
        muted: "#4b5563",
        warn: "#92400e",
        ...sideInks(colors, own, [HIGHLIGHT]),
        partner: "#c2410c",
        partnerInk: "#ffffff",
        card: "#2563eb",
        linked: "#1f6b6b",
    };
}

export function deriveTheme(colors: ThemeColors, own: SidePicks = NO_PICKS) {
    return {
        chrome: deriveChrome(colors, own),
        sheet: deriveSheet(colors, own),
        marked: deriveHighlight(colors, own),
    };
}

export type ThemeTokens = ReturnType<typeof deriveTheme>;

// --- Stylesheet ------------------------------------------------------------------

/** Every custom property a theme sets, by name. The first group is ebb's own. */
function properties({ chrome, sheet, marked }: ThemeTokens): Record<string, string> {
    return {
        background: chrome.background,
        foreground: chrome.ink,
        card: chrome.panel,
        "card-foreground": chrome.ink,
        popover: chrome.popover,
        "popover-foreground": chrome.ink,
        primary: chrome.ink,
        "primary-foreground": chrome.panel,
        secondary: chrome.fill,
        "secondary-foreground": chrome.ink,
        muted: chrome.fill,
        "muted-foreground": chrome.muted,
        accent: chrome.fill,
        "accent-foreground": chrome.ink,
        destructive: chrome.destructive,
        border: chrome.line,
        input: chrome.input,
        ring: chrome.ring,
        aff: chrome.aff,
        neg: chrome.neg,
        sel: chrome.sel,
        warn: chrome.warn,
        good: chrome.good,
        partner: chrome.partner,
        scrim: "#00000066",

        "decision-card": chrome.card,
        "decision-highlight": chrome.highlight,

        "sheet-scheme": isDark(sheet.sheet) ? "dark" : "light",
        sheet: sheet.sheet,
        "sheet-ink": sheet.ink,
        "sheet-spacer": sheet.spacer,
        "sheet-fill": sheet.fill,
        "sheet-active": sheet.active,
        "sheet-moving": sheet.moving,
        "sheet-line": sheet.line,
        "sheet-thumb": sheet.thumb,
        "sheet-muted": sheet.muted,
        "sheet-aff": sheet.aff,
        "sheet-neg": sheet.neg,
        "sheet-sel": sheet.sel,
        "sheet-sel-ink": inkOn(sheet.sel),
        "sheet-warn": sheet.warn,
        "sheet-partner": sheet.partner,
        "sheet-partner-ink": sheet.partnerInk,
        "sheet-card": sheet.card,
        "sheet-linked": sheet.linked,
        "sheet-slash": sheet.slash,

        "marked-ink": marked.ink,
        "marked-muted": marked.muted,
        "marked-warn": marked.warn,
        "marked-aff": marked.aff,
        "marked-neg": marked.neg,
        "marked-partner": marked.partner,
        "marked-partner-ink": marked.partnerInk,
        "marked-card": marked.card,
        "marked-linked": marked.linked,
    };
}

/**
 * The theme as one rule. Screen only, so a printed flow takes ebb's own colors.
 * The shape is fixed on purpose: `THEME_CSS` is what the startup script holds a
 * cached copy to before it uses it.
 */
export function themeCss(tokens: ThemeTokens): string {
    const body = Object.entries(properties(tokens))
        .map(([name, value]) => `--${name}:${value.toLowerCase()};`)
        .join("");
    return `@media screen{:root[data-ebb-theme]{${body}}}`;
}

/** Exactly what `themeCss` writes: names, colors and nothing else. */
export const THEME_CSS =
    /^@media screen\{:root\[data-ebb-theme\]\{(--[a-z-]+:(#[0-9a-f]{6,8}|light|dark);)+\}\}$/;

// --- Warnings --------------------------------------------------------------------

export interface ThemeWarning {
    color: keyof ThemeColors;
    text: string;
    /** Something to know about the field, with nothing in it to put right. */
    note?: true;
}

interface Surface {
    color: string;
    name: string;
}

/** Surfaces by name, and which way a shade has to go to read on them. */
function describe(surfaces: Surface[]): { where: string; shade: string } {
    const names = surfaces.map((s) => s.name).join(", ");
    const ways = new Set(surfaces.map((s) => (isDark(s.color) ? "lighter" : "darker")));
    return {
        where: names.replace(/, ([^,]+)$/, " and $1"),
        shade: ways.size === 1 ? [...ways][0] : "different",
    };
}

/**
 * The pairs a debater picked that are hard to read, in words. Each says what is
 * done about it, because the app never draws the unreadable pair itself. A side
 * with a color of its own in Settings is told of that instead, since the theme's
 * is not on screen at all.
 */
export function themeWarnings(colors: ThemeColors, own: SidePicks = NO_PICKS): ThemeWarning[] {
    const background = { color: colors.background, name: "the background" };
    const panel = { color: colors.panel, name: "the panels" };
    const sheet = { color: colors.sheet, name: "the sheet" };
    // Text and sides are one color across both, so a pair that needs opposite
    // inks is the thing to say, and each ink's own trouble with it is not.
    const split = isDark(background.color) !== isDark(panel.color);
    const around = split ? [] : [background, panel];

    const warnings: ThemeWarning[] = split
        ? [
              {
                  color: "panel",
                  text: "No text reads on both the background and the panels. Make both light or both dark.",
              },
          ]
        : [];
    const drawn = deriveTheme(colors, own);
    const checks: { key: keyof ThemeColors; label: string; on: Surface[] }[] = [
        { key: "text", label: "Text", on: around },
        { key: "sheetText", label: "Sheet text", on: [sheet] },
        { key: "aff", label: "Aff", on: [...around, sheet] },
        { key: "neg", label: "Neg", on: [...around, sheet] },
        { key: "accent", label: "Selection", on: [...around, sheet] },
    ];
    for (const { key, label, on } of checks) {
        if ((key === "aff" || key === "neg") && own[key] !== null) {
            const shaded = on.filter(
                (s) => (s === sheet ? drawn.sheet : drawn.chrome)[key] !== own[key],
            );
            const { where, shade } = describe(shaded);
            const instead = `Your own ${label} color, from Side colors, is used instead of this one.`;
            const but = ` A ${shade} shade of it is used on ${where}, so it can be read there.`;
            warnings.push({
                color: key,
                text: shaded.length ? instead + but : instead,
                note: true,
            });
            continue;
        }
        const seen = key === "accent";
        const hard = on.filter((s) => worstContrast(colors[key], [s.color]) < (seen ? MARK : TEXT));
        if (hard.length === 0) continue;
        const { where, shade } = describe(hard);
        warnings.push({
            color: key,
            text: `${label} is hard to ${seen ? "see" : "read"} on ${where}. A ${shade} shade is used there.`,
        });
    }
    return warnings;
}
