/**
 * Puts a theme on the page, and takes it off again.
 *
 * With no theme there is no style element and no attribute, so nothing in
 * `plus.css` matches and ebb's own light and dark are untouched.
 */

import { type CustomTheme } from "./themes";
import { deriveTheme, type SidePicks, THEME_CSS, themeCss } from "./themeTokens";

const STYLE_ID = "ebb-plus-theme";
const ATTRIBUTE = "data-ebb-theme";
const CACHE_KEY = "ebb-plus-theme";

/** What the startup script needs to draw a theme before any code has loaded. */
interface CachedTheme {
    id: string;
    dark: boolean;
    css: string;
}

export interface AppliedTheme {
    /** Null while a theme is being edited, which is drawn but not remembered. */
    id: string | null;
    theme: CustomTheme;
}

function remember(cached: CachedTheme | null): void {
    try {
        if (cached) localStorage.setItem(CACHE_KEY, JSON.stringify(cached));
        else localStorage.removeItem(CACHE_KEY);
    } catch {
        // Storage that is full or refused costs a flash at startup and no more.
    }
}

/**
 * Draws `applied`, or ebb's own look for null. The debater's side colors are
 * written into the theme rather than left to beat it, so they hold on every
 * surface the theme colors for itself.
 */
export function applyTheme(applied: AppliedTheme | null, sides: SidePicks): void {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    let el = document.getElementById(STYLE_ID);
    if (!applied) {
        el?.remove();
        root.removeAttribute(ATTRIBUTE);
        remember(null);
        return;
    }
    const css = themeCss(deriveTheme(applied.theme.colors, sides));
    if (!el) {
        el = document.createElement("style");
        el.id = STYLE_ID;
        document.head.appendChild(el);
    }
    if (el.textContent !== css) el.textContent = css;
    root.setAttribute(ATTRIBUTE, applied.id ?? "");
    if (applied.id !== null) {
        remember({ id: applied.id, dark: applied.theme.base === "dark", css });
    }
}

/**
 * Runs in the page's head, after ebb's own startup script, so a theme is right
 * on the first paint. It is one constant string, which is what lets a content
 * security policy name it. The cached stylesheet is used only when it belongs to
 * the theme that is on and has exactly the shape `themeCss` writes, so nothing
 * else that finds its way into storage can become a stylesheet.
 */
export const THEME_STARTUP_SCRIPT = `
(function () {
    try {
        var plus = JSON.parse(localStorage.getItem("ebb-display-settings")).plus;
        var cached = JSON.parse(localStorage.getItem("${CACHE_KEY}"));
        if (!plus.theme || cached.id !== plus.theme) return;
        if (!${THEME_CSS}.test(cached.css)) return;
        var el = document.createElement("style");
        el.id = "${STYLE_ID}";
        el.textContent = cached.css;
        document.head.appendChild(el);
        document.documentElement.setAttribute("${ATTRIBUTE}", plus.theme);
        document.documentElement.classList.toggle("dark", cached.dark === true);
    } catch (e) {}
})();
`;
