"use client";

import { type ComponentType, useEffect, useState } from "react";

import { Kbd } from "@/components/ui/kbd";
import { APP_NAME } from "@/lib/plus/brand";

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
    const [failed, setFailed] = useState(false);
    const [typed, setTyped] = useState("");
    const waiting = finding && Finder === null;

    function find() {
        setTyped("");
        setFailed(false);
        setFinding(true);
        if (Finder) return;
        import("@/components/plus/FlowFinder").then(
            // A function given to a setter is called, and a component is one.
            (loaded) => setFinder(() => loaded.default),
            () => setFailed(true),
        );
    }
    const leave = () => setFinding(false);

    useEffect(() => {
        if (!waiting) return;
        // The keys the finder takes, as it will take them. They stay taken when
        // it could not be loaded, since a debater halfway through a name would
        // otherwise run the start screen's commands with the rest of it.
        function onKeyDown(e: KeyboardEvent) {
            if (e.isComposing || e.altKey || e.metaKey || e.ctrlKey) return;
            const target = e.target as HTMLElement | null;
            if (target?.closest("input, textarea, [contenteditable='true'], [role='dialog']")) {
                return;
            }
            if (e.key.length === 1) setTyped(typed + e.key);
            else if (e.key === "Backspace") setTyped(typed.slice(0, -1));
            else if (e.key === "Escape" && typed && !failed) setTyped("");
            else if (e.key === "Escape") leave();
            else if (e.key !== "Enter") return;
            e.preventDefault();
        }
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [waiting, failed, typed]);

    useEffect(() => {
        if (!waiting) return;
        // The start screen is still there to be used while this loads, and the
        // finder would take the keyboard from whatever a debater went on to.
        function onClick(e: Event) {
            if ((e.target as Element).closest("button, a")) leave();
        }
        function onFocus(e: Event) {
            if (!(e.target as Element).closest("main")) leave();
        }
        // Capturing, so the click that asked for the finder is already past.
        window.addEventListener("click", onClick, true);
        window.addEventListener("focusin", onFocus);
        return () => {
            window.removeEventListener("click", onClick, true);
            window.removeEventListener("focusin", onFocus);
        };
    }, [waiting]);

    return {
        /** The keyboard is the finder's, whether or not it is on screen yet. */
        finding,
        find,
        finder:
            finding &&
            (Finder ? (
                <Finder start={typed} onOpen={onOpen} onClose={leave} />
            ) : (
                failed && <NotLoaded onClose={leave} />
            )),
    };
}

/** A website can lose the finder's file: no network, or a release since the page was opened. */
function NotLoaded({ onClose }: { onClose: () => void }) {
    return (
        <section
            aria-label="Find a flow"
            data-testid="flow-finder-failed"
            className="flex w-full max-w-[34rem] items-start gap-3 font-mono text-sm"
        >
            <p role="alert" className="min-w-0 flex-1">
                Find a flow could not be loaded. Check your connection and try again. If that does
                not help, reload {APP_NAME}.
            </p>
            <button
                type="button"
                // As in the finder: the key it names does this from anywhere.
                tabIndex={-1}
                onClick={onClose}
                aria-label="Back to the start screen"
                data-testid="flow-finder-back"
            >
                <Kbd>Esc</Kbd>
            </button>
        </section>
    );
}
