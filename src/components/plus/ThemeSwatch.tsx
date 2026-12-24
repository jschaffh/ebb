"use client";

import { useMemo } from "react";

import { EBB_LOOKS, type ThemeColors } from "@/lib/plus/themes";
import { deriveTheme } from "@/lib/plus/themeTokens";
import { useFlowStore } from "@/lib/store/useFlowStore";
import { cn } from "@/lib/utils";

/**
 * A theme in miniature: the app's background, a panel down the left, and the
 * sheet with a line from each side in the colors the grid would give them.
 * Drawn from the derived tokens, so it cannot promise what the app does not do.
 */
export default function ThemeSwatch({
    colors,
    ebb = false,
    className,
}: {
    colors: ThemeColors;
    /** One of ebb's own looks, where the debater's side colors are never shaded. */
    ebb?: boolean;
    className?: string;
}) {
    const aff = useFlowStore((s) => s.affColor);
    const neg = useFlowStore((s) => s.negColor);
    const { chrome, sheet } = useMemo(() => deriveTheme(colors, { aff, neg }), [colors, aff, neg]);
    const sides = ebb ? { aff: aff ?? sheet.aff, neg: neg ?? sheet.neg } : sheet;
    return (
        <span
            aria-hidden="true"
            className={cn("flex h-12 overflow-hidden rounded-md border", className)}
            style={{ background: chrome.background, borderColor: chrome.line }}
        >
            <span
                className="flex w-1/4 flex-col gap-1 border-r p-1"
                style={{ background: chrome.panel, borderColor: chrome.line }}
            >
                <span className="h-0.5 rounded-full" style={{ background: chrome.ink }} />
                <span className="h-0.5 rounded-full" style={{ background: chrome.muted }} />
            </span>
            <span
                className="mt-1.5 flex flex-1 gap-2 border-t px-1.5 pt-1 text-[9px] leading-none font-bold"
                style={{ background: sheet.sheet, borderColor: sheet.line }}
            >
                <span style={{ color: sides.aff }}>1AC</span>
                <span style={{ color: sides.neg }}>1NC</span>
            </span>
        </span>
    );
}

/** Both of ebb's looks in one tile, for the setting that follows the computer. */
export function SystemSwatch() {
    return (
        <span className="relative block">
            <ThemeSwatch ebb colors={EBB_LOOKS.light.colors} />
            <ThemeSwatch
                ebb
                colors={EBB_LOOKS.dark.colors}
                className="absolute inset-0 [clip-path:polygon(60%_0,100%_0,100%_100%,40%_100%)]"
            />
        </span>
    );
}
