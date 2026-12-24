import { describe, expect, it } from "vitest";

import {
    allThemes,
    baseOf,
    type CustomThemes,
    EBB_LOOKS,
    findTheme,
    freeName,
    isNameTaken,
    isThemeId,
    MAX_THEME_NAME,
    newThemeId,
    PRESET_THEMES,
    resolveThemes,
    withoutTheme,
    withTheme,
} from "@/lib/plus/themes";

const { colors } = PRESET_THEMES.cream;
const mine: CustomThemes = { mine: { name: "Mine", base: "light", colors } };
/** The settings as `withTheme` takes them, with nothing in the file it could not read. */
const having = (theme: string | null, themes: CustomThemes) => ({
    theme,
    themes,
    unread: { themes: [] as string[] },
});

describe("theme presets", () => {
    it("ships seven, each whole and in order", () => {
        expect(Object.entries(PRESET_THEMES).map(([id, t]) => [id, t.name])).toEqual([
            ["snow", "Snow"],
            ["paper", "Paper"],
            ["cream", "Cream"],
            ["sky", "Sky"],
            ["mist", "Mist"],
            ["slate", "Slate"],
            ["midnight", "Dark"],
        ]);
        expect(resolveThemes(PRESET_THEMES)).toEqual(PRESET_THEMES);
    });

    it("puts Slate and Dark on ebb's dark side and the rest on its light one", () => {
        const dark = Object.entries(PRESET_THEMES).filter(([, t]) => t.base === "dark");
        expect(dark.map(([id]) => id)).toEqual(["slate", "midnight"]);
        expect(EBB_LOOKS.light.base).toBe("light");
        expect(EBB_LOOKS.dark.base).toBe("dark");
    });

    it("takes the base from the background, whatever a file says", () => {
        const themes = resolveThemes({ odd: { name: "Odd", base: "dark", colors } });
        expect(themes.odd.base).toBe("light");
        expect(baseOf({ ...colors, background: "#101010" })).toBe("dark");
    });

    it("takes a color as short as the editor does, and no shorter", () => {
        const read = (sheet: unknown) =>
            resolveThemes({ odd: { name: "Odd", colors: { ...colors, sheet } } }).odd?.colors.sheet;
        expect(["#fff", "FDF7E8", " #Fdf7e8 "].map(read)).toEqual([
            "#ffffff",
            "#fdf7e8",
            "#fdf7e8",
        ]);
        expect(["#fdf7e", "white", 0xffffff, null].map(read)).toEqual(Array(4).fill(undefined));
    });
});

describe("looking a theme up", () => {
    it("finds presets and the debater's own, and nothing for the rest", () => {
        expect(findTheme("cream", mine)).toBe(PRESET_THEMES.cream);
        expect(findTheme("mine", mine)).toBe(mine.mine);
        expect(findTheme("gone", mine)).toBeNull();
        expect(findTheme(null, mine)).toBeNull();
        expect(findTheme("constructor", mine)).toBeNull();
    });

    it("lets a theme already in the file keep an id a preset has since taken", () => {
        const themes = { cream: { ...mine.mine, name: "My cream" } };
        expect(findTheme("cream", themes)?.name).toBe("My cream");
        const listed = allThemes(themes).filter(({ id }) => id === "cream");
        expect(listed.map(({ theme }) => theme.name)).toEqual(["My cream"]);
    });
});

describe("naming a new theme", () => {
    it("makes an id out of the name", () => {
        expect(newThemeId("Night Owl!", [])).toBe("night-owl");
        expect(newThemeId("  Crème brûlée ", [])).toBe("creme-brulee");
    });

    it.each(["Night Owl", "Crème", "日本", "2024", "-- --", "x".repeat(200)])(
        "always makes one the settings accept, from %s",
        (name) => {
            const first = newThemeId(name, []);
            expect(isThemeId(first)).toBe(true);
            expect(isThemeId(newThemeId(name, [first]))).toBe(true);
        },
    );

    it("never takes an id in use, a preset's, or a word ebb has a mode for", () => {
        expect(newThemeId("Cream", [])).toBe("cream-2");
        expect(newThemeId("Dark", [])).toBe("dark-2");
        expect(newThemeId("System", [])).toBe("system-2");
        expect(newThemeId("Mine", ["mine", "mine-2"])).toBe("mine-3");
    });

    it("does not let a number for a name jump the list", () => {
        const { themes } = withTheme(having(null, mine), null, { name: "2024", colors });
        expect(Object.keys(themes)).toEqual(["mine", "theme-2024"]);
    });

    it("says when a name is taken, by a preset, by ebb, or by another theme", () => {
        expect(isNameTaken(" cream ", mine, null)).toBe(true);
        expect(isNameTaken("dark/white", mine, null)).toBe(true);
        expect(isNameTaken("MINE", mine, null)).toBe(true);
        expect(isNameTaken("Mine", mine, "mine")).toBe(false);
        expect(isNameTaken("Yours", mine, null)).toBe(false);
    });

    it("finds a free name within the length allowed", () => {
        expect(freeName("Mine", mine)).toBe("Mine 2");
        expect(freeName("Yours", mine)).toBe("Yours");
        expect(freeName("y".repeat(90), mine).length).toBeLessThanOrEqual(MAX_THEME_NAME);
    });
});

describe("changing the list", () => {
    it("stores a new theme under a new id and turns it on", () => {
        const next = withTheme(having(null, mine), null, { name: " Mine ", colors });
        expect(next.theme).toBe("mine-2");
        expect(next.themes["mine-2"]).toEqual({ name: "Mine", base: "light", colors });
        expect(next.themes.mine).toBe(mine.mine);
    });

    it("does not hand a new theme the id a setting still points at", () => {
        const next = withTheme(having("ghost", {}), null, { name: "Ghost", colors });
        expect(next.theme).toBe("ghost-2");
    });

    it("does not write over a theme in the file that it could not read", () => {
        const file = { theme: null, themes: {}, unread: { themes: ["ocean"] } };
        const next = withTheme(file, null, { name: "Ocean", colors });
        expect(Object.keys(next.themes)).toEqual(["ocean-2"]);
    });

    it("keeps an edited theme's id and place, and works its base out again", () => {
        const two = withTheme(having(null, mine), null, { name: "Two", colors }).themes;
        const next = withTheme(having("two", two), "mine", {
            name: "Renamed",
            colors: { ...colors, background: "#101010" },
        });
        expect(Object.keys(next.themes)).toEqual(["mine", "two"]);
        expect(next.themes.mine).toMatchObject({ name: "Renamed", base: "dark" });
    });

    it("goes back to ebb's look only when the deleted theme was the one on", () => {
        expect(withoutTheme({ theme: "mine", themes: mine }, "mine")).toEqual({
            theme: null,
            themes: {},
        });
        expect(withoutTheme({ theme: "cream", themes: mine }, "mine").theme).toBe("cream");
    });
});
