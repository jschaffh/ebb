"use client";

import { useEffect } from "react";
import { create } from "zustand";

import { useFlowStore } from "@/lib/store/useFlowStore";
import { DEFAULT_SIDE_COLORS } from "@/lib/theme/applySideColors";

import { applyTheme } from "./applyTheme";
import { followOtherTabs } from "./followTabs";
import { type CustomTheme, findTheme, type ThemeBase } from "./themes";

/**
 * The theme being edited, which the app wears until the editor closes. Kept out
 * of the settings, so a color being dragged writes nothing to the config file
 * and reaches no other window.
 */
export const useThemePreview = create<{ preview: CustomTheme | null }>()(() => ({
    preview: null,
}));

/** The theme on screen, or null for ebb's own look. */
export function useShownTheme(): CustomTheme | null {
    const preview = useThemePreview((s) => s.preview);
    const chosen = useFlowStore((s) => findTheme(s.plus.theme, s.plus.themes));
    return preview ?? chosen;
}

/** Keeps the page wearing the shown theme, and answers which base it needs, if any. */
export function usePlusTheme(): ThemeBase | null {
    const theme = useShownTheme();
    const previewing = useThemePreview((s) => s.preview !== null);
    const id = useFlowStore((s) => s.plus.theme);
    const aff = useFlowStore((s) => s.affColor);
    const neg = useFlowStore((s) => s.negColor);

    useEffect(() => {
        applyTheme(theme && { id: previewing ? null : id, theme }, { aff, neg });
    }, [theme, previewing, id, aff, neg]);
    // Here because this is mounted once, on every page.
    useEffect(followOtherTabs, []);

    return theme?.base ?? null;
}

/** What the side color swatches show for a side the debater has not colored. */
export function useDefaultSideColors() {
    return useShownTheme()?.colors ?? DEFAULT_SIDE_COLORS;
}
