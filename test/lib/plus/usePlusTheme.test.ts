import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { executeCommand } from "@/lib/commands/commands";
import { configFromState, toAppConfig } from "@/lib/config/configFile";
import { PRESET_THEMES } from "@/lib/plus/themes";
import { useDefaultSideColors, useThemePreview } from "@/lib/plus/usePlusTheme";
import { useFlowStore } from "@/lib/store/useFlowStore";
import { DEFAULT_SIDE_COLORS } from "@/lib/theme/applySideColors";
import { useThemeSync } from "@/lib/theme/useThemeSync";

const root = document.documentElement;
const isDark = () => root.classList.contains("dark");
const wearing = () => root.getAttribute("data-ebb-theme");
const css = () => document.getElementById("ebb-plus-theme")?.textContent ?? "";
const store = () => useFlowStore.getState();
const own = { name: "Night Owl", base: "dark" as const, colors: PRESET_THEMES.midnight.colors };

let unmount: () => void;

beforeEach(() => {
    localStorage.clear();
    act(() => {
        useThemePreview.setState({ preview: null });
        useFlowStore.setState({ affColor: null, negColor: null });
        store().setTheme("light");
        store().setPlus({ theme: null, themes: {} });
    });
    ({ unmount } = renderHook(() => useThemeSync()));
});

afterEach(() => {
    act(() => store().setTheme("light"));
    unmount();
});

describe("the page follows the chosen theme", () => {
    it("wears ebb's dark class for a dark theme and drops it for a light one", () => {
        act(() => store().setPlus({ theme: "midnight" }));
        expect([wearing(), isDark()]).toEqual(["midnight", true]);
        act(() => store().setPlus({ theme: "cream" }));
        expect([wearing(), isDark()]).toEqual(["cream", false]);
    });

    it("hears a theme chosen in another window or written into the file", () => {
        const file = JSON.parse(JSON.stringify(configFromState(store())));
        file.plus.theme = "night-owl";
        file.plus.themes = { "night-owl": own };
        act(() => store().applyExternalConfig(toAppConfig(file)));
        expect([wearing(), isDark()]).toEqual(["night-owl", true]);
    });

    it("is ebb's own look when the theme it names is gone", () => {
        act(() => store().setPlus({ theme: "night-owl", themes: { "night-owl": own } }));
        expect(isDark()).toBe(true);
        act(() => store().setPlus({ themes: {} }));
        expect([wearing(), isDark(), css()]).toEqual([null, false, ""]);
    });

    it("redraws when a side color is picked or put back", () => {
        act(() => store().setPlus({ theme: "cream" }));
        act(() => store().setSideColor("aff", "#007a3d"));
        expect(css()).toContain("--sheet-aff:#007a3d;");
        act(() => store().setSideColor("aff", null));
        expect(css()).toContain(`--sheet-aff:${PRESET_THEMES.cream.colors.aff};`);
    });

    it("wears a theme being edited and goes back when the editor lets go", () => {
        act(() => store().setPlus({ theme: "cream" }));
        act(() => useThemePreview.setState({ preview: own }));
        expect(isDark()).toBe(true);
        expect(store().plus.theme).toBe("cream");
        act(() => useThemePreview.setState({ preview: null }));
        expect([wearing(), isDark()]).toEqual(["cream", false]);
    });
});

describe("leaving an ebb+ theme", () => {
    it.each(["light", "dark", "system"] as const)("theme.%s turns it off", (mode) => {
        act(() => store().setPlus({ theme: "cream" }));
        act(() => executeCommand(`theme.${mode}`));
        expect(store().theme).toBe(mode);
        expect(store().plus.theme).toBeNull();
        expect(wearing()).toBeNull();
        expect(JSON.parse(localStorage.getItem("ebb-display-settings")!).plus.theme).toBeNull();
    });

    it("keeps the debater's own themes", () => {
        act(() => store().setPlus({ theme: "night-owl", themes: { "night-owl": own } }));
        act(() => executeCommand("theme.dark"));
        expect(store().plus.themes).toEqual({ "night-owl": own });
    });
});

describe("another browser tab", () => {
    /** The settings as a tab that last changed one of its own would store them. */
    function fromAnotherTab(change: Record<string, unknown>, ebbs: Record<string, unknown> = {}) {
        const stored = JSON.parse(localStorage.getItem("ebb-display-settings")!);
        const newValue = JSON.stringify({
            ...stored,
            ...ebbs,
            plus: { ...stored.plus, ...change },
        });
        localStorage.setItem("ebb-display-settings", newValue);
        act(() => {
            window.dispatchEvent(
                new StorageEvent("storage", { key: "ebb-display-settings", newValue }),
            );
        });
    }
    const all = () => JSON.parse(localStorage.getItem("ebb-display-settings")!);
    const stored = () => all().plus;

    it("does not lose a theme or a trigger to a setting changed in this one", () => {
        fromAnotherTab({
            theme: "night-owl",
            themes: { "night-owl": own },
            abbreviations: { "x/": "Extra" },
        });
        expect(wearing()).toBe("night-owl");
        act(() => store().setSidebarPosition("top"));
        expect(stored()).toMatchObject({
            theme: "night-owl",
            themes: { "night-owl": own },
            abbreviations: { "x/": "Extra" },
        });
        // Nor to one in this tab that is in the same group.
        act(() => store().setPlus({ abbreviationsEnabled: false }));
        expect(stored().themes).toEqual({ "night-owl": own });
    });

    it("goes to Dark/White with it, and leaves the choice standing", () => {
        act(() => store().setPlus({ theme: "midnight" }));
        fromAnotherTab({ theme: null }, { theme: "dark" });
        expect([wearing(), isDark()]).toEqual([null, true]);
        act(() => store().setSideColor("aff", "#007a3d"));
        expect([all().theme, all().plus.theme]).toEqual(["dark", null]);
    });

    it("keeps a side color picked in it when a theme is picked in this one", () => {
        fromAnotherTab({}, { affColor: "#00aa55" });
        act(() => store().setTheme("dark"));
        expect(all()).toMatchObject({ affColor: "#00aa55", negColor: null });
        // One put back to the theme's own there is not brought back from here.
        fromAnotherTab({}, { affColor: null, negColor: "not a color" });
        expect([store().affColor, store().negColor]).toEqual([null, null]);
    });

    it("ignores storage that holds no ebb+ settings", () => {
        act(() => store().setPlus({ theme: "cream" }));
        for (const [key, newValue] of [
            ["ebb-display-settings", null],
            ["ebb-display-settings", "{ truncated"],
            ["ebb-display-settings", '{"theme":"dark"}'],
            ["something-else", '{"plus":{"theme":"slate"}}'],
        ]) {
            act(() => {
                window.dispatchEvent(new StorageEvent("storage", { key, newValue }));
            });
        }
        expect([store().theme, store().plus.theme]).toEqual(["light", "cream"]);
    });
});

describe("the side color swatches", () => {
    it("start from the theme on screen, or ebb's own colors", () => {
        const { result } = renderHook(() => useDefaultSideColors());
        expect(result.current).toBe(DEFAULT_SIDE_COLORS);
        act(() => store().setPlus({ theme: "slate" }));
        expect(result.current).toMatchObject({ aff: "#93b4ff", neg: "#ff9c91" });
    });
});
