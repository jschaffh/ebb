"use client";

import { type ComponentType, useEffect, useState } from "react";

import type { FinderProps } from "./FlowFinder";

/**
 * Opens the flow finder, which is loaded the first time it is asked for. A
 * debater types the query straight after the key, so what is typed before the
 * finder is on screen is kept and handed to it.
 *
 * Not through `next/dynamic`: that suspends, and React holds back whatever a
 * Suspense fallback gives way to for 300 ms however soon it arrives.
 */
export function useFinder(onOpen: (path: string) => void) {
    const [Finder, setFinder] = useState<ComponentType<FinderProps> | null>(null);
    const [finding, setFinding] = useState(false);
    const [typed, setTyped] = useState("");
    const waiting = finding && Finder === null;

    function find() {
        setTyped("");
        setFinding(true);
        if (Finder) return;
        import("@/components/plus/FlowFinder").then(
            // A function given to a setter is called, and a component is one.
            (loaded) => setFinder(() => loaded.default),
            () => setFinding(false),
        );
    }

    useEffect(() => {
        if (!waiting) return;
        // The keys the finder takes, as it will take them.
        function onKeyDown(e: KeyboardEvent) {
            if (e.isComposing || e.altKey || e.metaKey || e.ctrlKey) return;
            const target = e.target as HTMLElement | null;
            if (target?.closest("input, textarea, [contenteditable='true'], [role='dialog']")) {
                return;
            }
            if (e.key.length === 1) setTyped(typed + e.key);
            else if (e.key === "Backspace") setTyped(typed.slice(0, -1));
            else if (e.key === "Escape" && typed) setTyped("");
            else if (e.key === "Escape") setFinding(false);
            else if (e.key !== "Enter") return;
            e.preventDefault();
        }
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [waiting, typed]);

    return {
        /** The keyboard is the finder's, whether or not it is on screen yet. */
        finding,
        find,
        finder: finding && Finder && (
            <Finder start={typed} onOpen={onOpen} onClose={() => setFinding(false)} />
        ),
    };
}
