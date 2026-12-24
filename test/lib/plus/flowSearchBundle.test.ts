import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

import { describe, expect, it } from "vitest";

const SRC = resolve(__dirname, "../../../src");

/** The file an import names, or null for a package. */
function locate(from: string, spec: string): string | null {
    const base = spec.startsWith("@/")
        ? join(SRC, spec.slice(2))
        : spec.startsWith(".")
          ? resolve(dirname(from), spec)
          : null;
    if (!base) return null;
    return (
        [`${base}.tsx`, `${base}.ts`, join(base, "index.tsx"), join(base, "index.ts")].find(
            existsSync,
        ) ?? null
    );
}

/** Imports that run on load, or with `lazy` the ones made later as well. */
function importsOf(source: string, lazy: boolean): string[] {
    const onLoad = [
        ...source.matchAll(/^(?:import|export)\s(?!type\s)(?:[^;]*?\sfrom\s+)?"([^"]+)"/gm),
    ];
    const later = lazy ? [...source.matchAll(/\bimport\(\s*"([^"]+)"\s*\)/g)] : [];
    return [...onLoad, ...later].map((m) => m[1]);
}

/** Every file of ours that `entries` reach, as paths below src. */
function reached(entries: string[], lazy: boolean): Set<string> {
    const seen = new Set<string>();
    const queue = entries.map((e) => join(SRC, e));
    for (let file = queue.pop(); file; file = queue.pop()) {
        const name = relative(SRC, file);
        if (seen.has(name)) continue;
        seen.add(name);
        for (const spec of importsOf(readFileSync(file, "utf8"), lazy)) {
            const next = locate(file, spec);
            if (next) queue.push(next);
        }
    }
    return seen;
}

const FINDER = "components/plus/FlowFinder.tsx";
const SEARCH = "lib/plus/flowSearch.ts";
const LISTING = "lib/plus/flowListing.ts";

describe("where the finder's code loads", () => {
    it("is on no path from the flow route, now or later", () => {
        const flow = reached(["app/layout.tsx", "app/flow/page.tsx"], true);
        // The crawl has to be seen to work for its silence to mean anything.
        expect(flow).toContain("components/flow/HotGrid.tsx");
        expect(flow).toContain("lib/persistence/flowFsMemory.ts");
        expect(flow).not.toContain(FINDER);
        expect(flow).not.toContain(SEARCH);
    });

    it("is not in what the start screen loads with, and is one import away from it", () => {
        const start = ["app/layout.tsx", "app/page.tsx"];
        const first = reached(start, false);
        expect(first).toContain("components/start/StartScreen.tsx");
        for (const file of [FINDER, SEARCH, LISTING]) expect(first).not.toContain(file);
        expect(reached(start, true)).toContain(FINDER);
    });
});
