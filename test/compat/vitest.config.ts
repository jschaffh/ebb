/**
 * The mixed-version suite: ebb as released and ebb+ as it is here, in one
 * process and one round. `npm run test:compat` runs it.
 *
 * A test names a copy of an app in the import itself: `@ebb-1/lib/...` is
 * ebb's module and `@plus-2/lib/...` is this repository's. Both trees spell
 * their own imports `@/`, so every module of a copy carries that name in its
 * query, and what it imports is looked up in the same tree and named the same.
 * Two copies therefore share nothing, which is what two machines share.
 */

import { join } from "node:path";

import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vitest/config";

import { ebbSource, ROOT } from "./ebbSource";

const TREES: Record<string, string> = { ebb: ebbSource(), plus: join(ROOT, "src") };
/** Stands in for the iroh adapter on both sides, once for each. */
const LINK = join(ROOT, "test/compat/memoryLink.ts");

function copies(): Plugin {
    return {
        name: "ebb-compat",
        enforce: "pre",
        async resolveId(source, importer) {
            const [, named, path] = /^@((?:ebb|plus)-\d+)?\/(.+)$/.exec(source) ?? [];
            const copy = named ?? /\?copy=(.+)$/.exec(importer ?? "")?.[1];
            if (!copy && !path) return null;
            if (copy && source.endsWith("/peerLinkTauri")) return `${LINK}?copy=${copy}`;
            // A test's own `@/` is this repository's, outside of any copy.
            const tree = TREES[copy?.split("-")[0] ?? "plus"];
            const found = await this.resolve(path ? join(tree, path) : source, importer, {
                skipSelf: true,
            });
            return copy && found?.id.startsWith(tree) ? `${found.id}?copy=${copy}` : found;
        },
    };
}

export default defineConfig({
    root: ROOT,
    plugins: [copies(), react()],
    test: {
        environment: "jsdom",
        globals: true,
        setupFiles: ["./vitest.setup.ts"],
        include: ["test/compat/**/*.test.{ts,tsx}"],
        // ebb's source sits under node_modules, which Vitest otherwise hands to
        // Node as it is.
        server: { deps: { inline: [/ebb-compat/] } },
        // One round runs through many tests, so nothing may unmount between them.
        env: { RTL_SKIP_AUTO_CLEANUP: "true" },
        // Real grids, real autosave and real timers, twice over.
        testTimeout: 60_000,
        hookTimeout: 60_000,
    },
});
