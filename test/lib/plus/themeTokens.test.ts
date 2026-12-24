/**
 * What the themes promise: every ink reads on everything it is drawn on. It is
 * measured from the stylesheet a theme writes, which is what the screen gets.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { contrast, hueOf, mix } from "@/lib/plus/color";
import { EBB_LOOKS, PRESET_THEMES, type ThemeColors } from "@/lib/plus/themes";
import {
    deriveTheme,
    HIGHLIGHT,
    type SidePicks,
    THEME_CSS,
    themeCss,
    themeWarnings,
} from "@/lib/plus/themeTokens";
import { applySideColors } from "@/lib/theme/applySideColors";

const css = (file: string) => readFileSync(join(process.cwd(), "src/app", file), "utf8");

function properties(colors: ThemeColors, picks?: SidePicks): Record<string, string> {
    const text = themeCss(deriveTheme(colors, picks));
    return Object.fromEntries([...text.matchAll(/--([a-z-]+):([^;]+);/g)].map((m) => [m[1], m[2]]));
}

/** A theme somebody might make: a white sheet inside a dark app, and colors from nowhere. */
const OCEAN: ThemeColors = {
    background: "#062b36",
    panel: "#0b3a48",
    text: "#e3f4f7",
    sheet: "#ffffff",
    sheetText: "#10252b",
    aff: "#5fd0ff",
    neg: "#ff9e80",
    accent: "#ffd166",
};
/** One nobody should: every ink is the surface it sits on. */
const FOG = Object.fromEntries(
    Object.keys(OCEAN).map((key) => [key, "#8a8a8a"]),
) as unknown as ThemeColors;

const CASES: [string, ThemeColors][] = [
    ...[...Object.entries(PRESET_THEMES), ...Object.entries(EBB_LOOKS)].map(
        ([id, t]): [string, ThemeColors] => [id, t.colors],
    ),
    ["a white sheet in a dark app", OCEAN],
    [
        "a dark sheet in a light app",
        { ...PRESET_THEMES.cream.colors, sheet: "#1b1b1f", sheetText: "#eeeeee" },
    ],
    ["every color the same gray", FOG],
];

describe.each(CASES)("contrast: %s", (_name, colors) => {
    const p = properties(colors);
    const reads = (inks: string[], surfaces: string[], min = 4.5) => {
        for (const ink of inks) {
            for (const surface of surfaces) {
                const ratio = contrast(p[ink], p[surface] ?? surface);
                expect(ratio, `${ink} on ${surface}`).toBeGreaterThanOrEqual(min);
            }
        }
    };

    it("reads on the app: background, panels, popovers and every fill", () => {
        reads(
            ["foreground", "muted-foreground", "aff", "neg", "warn", "good", "destructive"],
            ["background", "card", "popover", "muted", "secondary", "accent"],
        );
        reads(["card-foreground"], ["card"]);
        reads(["popover-foreground"], ["popover"]);
        reads(["secondary-foreground"], ["secondary"]);
        reads(["accent-foreground"], ["accent"]);
        reads(["primary-foreground"], ["primary"]);
        reads(["sel"], ["background", "card", "popover"], 3);
    });

    it("reads on the sheet: plain, spacer, header, selected column and moving cells", () => {
        reads(
            ["sheet-ink", "sheet-aff", "sheet-neg", "sheet-muted", "sheet-warn"],
            ["sheet", "sheet-spacer", "sheet-fill", "sheet-active", "sheet-moving"],
        );
        reads(["sheet-partner-ink"], ["sheet-partner"]);
        reads(["sheet-sel-ink"], ["sheet-sel"]);
        reads(
            ["sheet-sel", "sheet-card", "sheet-linked", "sheet-slash", "sheet-partner"],
            ["sheet"],
            3,
        );
    });

    it("reads inside a highlighted cell, on the sheet and in the decision view", () => {
        const marked = ["marked-ink", "marked-aff", "marked-neg", "marked-muted", "marked-warn"];
        reads(marked, [HIGHLIGHT]);
        reads(["marked-card", "marked-linked", "marked-partner"], [HIGHLIGHT], 3);
        if (p["decision-highlight"] === HIGHLIGHT) return;
        reads(["foreground", "aff", "neg", "muted-foreground", "warn"], ["decision-highlight"]);
    });
});

describe("theme derivation", () => {
    it.each(Object.entries(PRESET_THEMES))("draws %s in the colors it was given", (_id, theme) => {
        const { colors } = theme;
        const p = properties(colors);
        expect(p).toMatchObject({
            background: colors.background,
            card: colors.panel,
            foreground: colors.text,
            aff: colors.aff,
            neg: colors.neg,
            sel: colors.accent,
            sheet: colors.sheet,
            "sheet-ink": colors.sheetText,
            "sheet-aff": colors.aff,
            "sheet-neg": colors.neg,
            "sheet-sel": colors.accent,
        });
        expect(themeWarnings(colors)).toEqual([]);
    });

    it.each(Object.entries(PRESET_THEMES))("still reads in %s with a range selected", (_id, t) => {
        const p = properties(t.colors);
        // The grid lays 14% of the selection color over the cell and its text.
        const over = (color: string) => mix(color, p["sheet-sel"], 0.14);
        for (const ink of ["sheet-ink", "sheet-aff", "sheet-neg", "sheet-muted"]) {
            expect(contrast(over(p[ink]), over(p.sheet)), ink).toBeGreaterThanOrEqual(4.5);
        }
    });

    it("gives a side one shade for the app and another for a sheet that needs it", () => {
        const p = properties(OCEAN);
        expect(p.aff).toBe(OCEAN.aff);
        expect(p["sheet-aff"]).not.toBe(OCEAN.aff);
        expect(contrast(OCEAN.aff, OCEAN.sheet)).toBeLessThan(4.5);
    });

    it("goes back to ebb's paper blue inside a highlight on a dark sheet", () => {
        for (const id of ["slate", "midnight"]) {
            const p = properties(PRESET_THEMES[id].colors);
            expect(p["marked-aff"]).toBe("#1d4ed8");
            expect(p["marked-ink"]).toBe("#1c1917");
        }
    });

    it("draws the debater's own side color exactly wherever it can be made out", () => {
        const { midnight, snow } = PRESET_THEMES;
        const green = properties(midnight.colors, { aff: "#00FF00", neg: null });
        expect([green.aff, green["sheet-aff"]]).toEqual(["#00ff00", "#00ff00"]);
        expect(green.neg).toBe(midnight.colors.neg);
        // Under 4.5 on the sheet, and still the color they asked for.
        const orange = properties(snow.colors, { aff: null, neg: "#ea580c" });
        expect(contrast("#ea580c", snow.colors.sheet)).toBeLessThan(4.5);
        expect([orange.neg, orange["sheet-neg"]]).toEqual(["#ea580c", "#ea580c"]);
    });

    it("says which native controls the sheet takes, apart from the app's", () => {
        expect(properties(OCEAN)["sheet-scheme"]).toBe("light");
        expect(properties(PRESET_THEMES.midnight.colors)["sheet-scheme"]).toBe("dark");
    });
});

/** Side colors that read on ebb's white sheet and are lost on a dark one, and the reverse. */
const PICKS: SidePicks[] = [
    { aff: "#1e3a5f", neg: "#7a1f1f" },
    { aff: "#000080", neg: "#000000" },
    { aff: "#ffe08a", neg: "#ffd0d0" },
];

describe.each(PICKS)("the debater's own $aff and $neg", (picks) => {
    it.each(Object.entries(PRESET_THEMES))("can be read in %s, in their own hue", (_id, theme) => {
        const p = properties(theme.colors, picks);
        const drawn: [group: string, ground: string[], tints: string[]][] = [
            ["", ["background", "card"], ["popover", "muted"]],
            ["sheet-", ["sheet"], ["sheet-spacer", "sheet-fill", "sheet-active", "sheet-moving"]],
            ["marked-", [HIGHLIGHT], []],
        ];
        for (const [group, ground, tints] of drawn) {
            for (const side of ["aff", "neg"] as const) {
                const ink = p[group + side];
                const worst = (on: string[]) =>
                    Math.min(...on.map((s) => contrast(ink, p[s] ?? s)));
                if (ink === picks[side]) {
                    expect(worst(ground), group + side).toBeGreaterThanOrEqual(3);
                } else {
                    expect(contrast(picks[side]!, p[ground[0]] ?? ground[0])).toBeLessThan(3.5);
                    expect(worst([...ground, ...tints]), group + side).toBeGreaterThanOrEqual(4.5);
                }
                const [asked, got] = [hueOf(picks[side]!), hueOf(ink)];
                if (asked.chroma < 0.02 || got.chroma < 0.02) continue;
                expect(Math.abs(asked.hue - got.hue), `${group}${side} hue`).toBeLessThan(4);
            }
        }
    });
});

describe("the theme stylesheet", () => {
    it.each(CASES)("is one screen-only rule of names and colors: %s", (_name, colors) => {
        expect(themeCss(deriveTheme(colors, { aff: "#ABCDEF", neg: null }))).toMatch(THEME_CSS);
    });

    it("sets every color token ebb's stylesheet does", () => {
        const [, root] = css("globals.css").match(/^:root \{([\s\S]*?)^\}/m)!;
        const tokens = [...root.matchAll(/^\s*--([\w-]+):/gm)].map((m) => m[1]);
        expect(tokens).toContain("background");
        const set = Object.keys(properties(PRESET_THEMES.cream.colors));
        expect(tokens.filter((t) => t !== "radius" && !set.includes(t))).toEqual([]);
    });

    it("sets every property plus.css reads", () => {
        const known = new Set([
            ...Object.keys(properties(PRESET_THEMES.cream.colors)),
            ...[...css("plus.css").matchAll(/^\s*--([\w-]+):/gm)].map((m) => m[1]),
        ]);
        const read = [...css("plus.css").matchAll(/var\(--([\w-]+)\)/g)].map((m) => m[1]);
        expect(read.length).toBeGreaterThan(50);
        expect(read.filter((name) => !known.has(name))).toEqual([]);
    });
});

describe("plus.css", () => {
    const rules = css("plus.css").replace(/\/\*[\s\S]*?\*\//g, "");

    it("does nothing to an app with no ebb+ theme on", () => {
        const selectors = [...rules.matchAll(/([^{};]+)\{/g)]
            .map((m) => m[1].trim())
            .filter((s) => s && !s.startsWith("@") && s !== ":root");
        expect(selectors.length).toBeGreaterThan(20);
        for (const list of selectors) {
            for (const selector of list.split(",")) {
                expect(selector.trim()).toMatch(/^html(\.dark)?\[data-ebb-theme\]/);
            }
        }
    });

    it("draws the theme's side inks wherever ebb pins the debater's raw ones", () => {
        applySideColors({ aff: "#1e3a5f", neg: null });
        const pinned = document.getElementById("ebb-side-colors")!.textContent!.split("{")[0];
        applySideColors({ aff: null, neg: null });
        // The theme's own rule is on :root, and outranks ebb's there.
        const inside = pinned.split(",").map((s) => s.trim());
        expect(inside).toEqual([":root", ".dark", ".handsontable"]);
        const [, body] = rules.match(/html\[data-ebb-theme\] \.handsontable \{([^}]*)\}/)!;
        expect(body).toContain("--aff: var(--sheet-aff);");
        expect(body).toContain("--neg: var(--sheet-neg);");
    });

    // Type tags are white on a fill of their own, so they read on any sheet.
    const SELF_COLORED = /^flow-kind(-|$)/;

    it("covers every mark ebb gives a fixed color, so a new one is noticed", () => {
        const screen = css("globals.css")
            .replace(/\/\*[\s\S]*?\*\//g, "")
            .replace(/^@media print \{[\s\S]*?^\}/m, "");
        const marks = new Set<string>();
        for (const [, selector, body] of screen.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
            if (!/#[0-9a-f]{3,8}\b|rgba?\(|oklch\(/i.test(body)) continue;
            for (const [, name] of selector.matchAll(/\.((?:flow|cell|ebb|hd)-[\w-]+)/g)) {
                marks.add(name);
            }
        }
        expect(marks).toContain("flow-card");
        const missing = [...marks].filter((m) => !SELF_COLORED.test(m) && !rules.includes(`.${m}`));
        expect(missing).toEqual([]);
    });
});

describe("theme warnings", () => {
    const cream = PRESET_THEMES.cream.colors;
    const said = (change: Partial<ThemeColors>) =>
        themeWarnings({ ...cream, ...change }).map((w) => w.text);

    it("names the ink and every surface it is lost on", () => {
        expect(said({ aff: "#ffe08a" })).toEqual([
            "Aff is hard to read on the background, the panels and the sheet. A darker shade is used there.",
        ]);
        expect(said({ sheetText: "#d8cfae" })).toEqual([
            "Sheet text is hard to read on the sheet. A darker shade is used there.",
        ]);
        expect(said({ sheet: "#111111", sheetText: "#eeeeee" })).toEqual([
            "Aff is hard to read on the sheet. A lighter shade is used there.",
            "Neg is hard to read on the sheet. A lighter shade is used there.",
            "Selection is hard to see on the sheet. A lighter shade is used there.",
        ]);
    });

    it("speaks of the debater's own side color, which is the one on screen", () => {
        const { colors } = PRESET_THEMES.midnight;
        const own = { aff: "#1e3a5f", neg: "#f0776b" };
        expect(themeWarnings({ ...colors, neg: "#111111" }, own).map((w) => w.text)).toEqual([
            "Your own Aff color, from Side colors, is used instead of this one. A lighter shade of it is used on the background, the panels and the sheet, so it can be read there.",
            "Your own Neg color, from Side colors, is used instead of this one.",
        ]);
        expect(themeWarnings(OCEAN, { aff: "#1e3a5f", neg: null })[0].text).toBe(
            "Your own Aff color, from Side colors, is used instead of this one. A lighter shade of it is used on the background and the panels, so it can be read there.",
        );
    });

    it("says it once when no text could read on both the background and the panels", () => {
        expect(said({ panel: "#202020" })).toEqual([
            "No text reads on both the background and the panels. Make both light or both dark.",
        ]);
    });
});
