import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { applyTheme, THEME_STARTUP_SCRIPT } from "@/lib/plus/applyTheme";
import { PRESET_THEMES } from "@/lib/plus/themes";
import { THEME_CSS } from "@/lib/plus/themeTokens";

const CACHE = "ebb-plus-theme";
const SETTINGS = "ebb-display-settings";
const none = { aff: null, neg: null };
const cream = { id: "cream", theme: PRESET_THEMES.cream };
const midnight = { id: "midnight", theme: PRESET_THEMES.midnight };

const root = document.documentElement;
const styles = () => document.querySelectorAll("style#ebb-plus-theme");
const css = () => styles()[0]?.textContent ?? "";
const cached = () => JSON.parse(localStorage.getItem(CACHE) ?? "null");

function clear() {
    applyTheme(null, none);
    root.classList.remove("dark");
    localStorage.clear();
}

beforeEach(clear);
afterEach(clear);

describe("applyTheme", () => {
    it("writes one stylesheet and marks the page with the theme", () => {
        applyTheme(cream, none);
        applyTheme(midnight, none);
        expect(styles()).toHaveLength(1);
        expect(css()).toMatch(THEME_CSS);
        expect(css()).toContain("--background:#0a0a0c;");
        expect(root.getAttribute("data-ebb-theme")).toBe("midnight");
    });

    it("leaves no trace once ebb's own look is back", () => {
        applyTheme(cream, none);
        applyTheme(null, none);
        expect(styles()).toHaveLength(0);
        expect(root.hasAttribute("data-ebb-theme")).toBe(false);
        expect(cached()).toBeNull();
    });

    it("keeps what the next launch needs", () => {
        applyTheme(midnight, none);
        expect(cached()).toEqual({ id: "midnight", dark: true, css: css() });
    });

    it("draws a theme being edited without remembering it", () => {
        applyTheme(cream, none);
        applyTheme({ id: null, theme: PRESET_THEMES.slate }, none);
        expect(css()).toContain("--background:#1f2733;");
        expect(root.hasAttribute("data-ebb-theme")).toBe(true);
        expect(cached().id).toBe("cream");
    });

    it("writes the debater's side color in the theme's place, everywhere", () => {
        applyTheme(midnight, { aff: "#00864a", neg: null });
        for (const name of ["aff", "sheet-aff", "marked-aff"]) {
            expect(css()).toContain(`--${name}:#00864a;`);
        }
        expect(css()).toContain("--neg:#f0776b;");
    });
});

describe("the startup script", () => {
    const layout = readFileSync(join(process.cwd(), "src/app/layout.tsx"), "utf8");
    const ebbs = layout.match(/NO_FLASH_THEME_SCRIPT = `([\s\S]*?)`;/)![1];

    /** What the page's head runs before anything is painted. */
    function launch(settings: unknown, cache?: unknown) {
        localStorage.setItem(SETTINGS, JSON.stringify(settings));
        if (cache !== undefined) localStorage.setItem(CACHE, JSON.stringify(cache));
        new Function(ebbs + THEME_STARTUP_SCRIPT)();
    }

    /** The cache a theme leaves behind, with the page put back to a fresh one. */
    function cacheOf(applied: typeof cream) {
        applyTheme(applied, none);
        const kept = cached();
        clear();
        return kept;
    }

    it("runs in the layout, after ebb's own", () => {
        expect(layout).toMatch(/__html: NO_FLASH_THEME_SCRIPT \+ THEME_STARTUP_SCRIPT/);
    });

    it("draws the theme that was on, custom ones included", () => {
        const own = { id: "night-owl", theme: PRESET_THEMES.midnight };
        const kept = cacheOf(own);
        launch({ theme: "light", plus: { theme: "night-owl" } }, kept);
        expect(root.getAttribute("data-ebb-theme")).toBe("night-owl");
        expect(root.classList.contains("dark")).toBe(true);
        expect(css()).toBe(kept.css);
    });

    it("takes ebb's dark class off for a light theme", () => {
        launch({ theme: "dark", plus: { theme: "cream" } }, cacheOf(cream));
        expect(root.classList.contains("dark")).toBe(false);
        expect(root.getAttribute("data-ebb-theme")).toBe("cream");
    });

    it("leaves the page to ebb when no theme is on, or the cache is another's", () => {
        const kept = cacheOf(midnight);
        for (const settings of [
            { theme: "dark", plus: { theme: null } },
            { theme: "dark" },
            { theme: "dark", plus: { theme: "cream" } },
        ]) {
            launch(settings, kept);
            expect(styles()).toHaveLength(0);
            expect(root.hasAttribute("data-ebb-theme")).toBe(false);
            expect(root.classList.contains("dark")).toBe(true);
        }
    });

    it("never uses a cached stylesheet that is not one a theme writes", () => {
        const { css: good } = cacheOf(cream);
        for (const bad of [
            `${good} body{display:none}`,
            good.replace("#f1e7d0", "url(https://example.com/x)"),
            `@import "https://example.com/x.css";${good}`,
            "</style><script>alert(1)</script>",
            "",
            null,
            7,
        ]) {
            launch({ plus: { theme: "cream" } }, { id: "cream", dark: true, css: bad });
            expect(styles()).toHaveLength(0);
            expect(root.classList.contains("dark")).toBe(false);
        }
    });

    it("hands over to the app without a second stylesheet", () => {
        launch({ plus: { theme: "cream" } }, cacheOf(cream));
        applyTheme(midnight, none);
        expect(styles()).toHaveLength(1);
        expect(css()).toContain("--background:#0a0a0c;");
    });

    it("carries nothing that would end the script tag it sits in", () => {
        expect(THEME_STARTUP_SCRIPT).not.toContain("</");
    });
});
