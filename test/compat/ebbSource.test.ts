/**
 * Getting ebb's source where the clone has one commit, which is every run on
 * GitHub. A full clone has ebb's commit in it and never takes this path, so
 * here one that has not is made, and its fetch is pointed back at this one.
 */

import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { expect, it } from "vitest";

/** Where Vitest runs. The module's own answer needs a file URL, which jsdom has none of. */
const ROOT = process.cwd();
const { commit } = JSON.parse(readFileSync(join(ROOT, "test/compat/ebb.json"), "utf8"));
const here = pathToFileURL(ROOT).href;

function holdsCommit(): boolean {
    try {
        execFileSync("git", ["cat-file", "-e", `${commit}^{commit}`], { cwd: ROOT });
        return true;
    } catch {
        return false;
    }
}

// Where it is not held, the suite beside this one has just fetched it for real.
it.skipIf(!holdsCommit())("comes out of a clone that never had it", () => {
    const clone = mkdtempSync(join(tmpdir(), "ebb-compat-"));
    try {
        execFileSync("git", ["clone", "--quiet", "--depth=1", here, clone]);
        cpSync(join(ROOT, "test/compat"), join(clone, "test/compat"), { recursive: true });
        const ask = `import("./test/compat/ebbSource.ts").then((m) => console.log(m.ebbSource()))`;
        const src = execFileSync("node", ["--no-warnings", "-e", ask], {
            cwd: clone,
            encoding: "utf8",
            env: {
                ...process.env,
                GIT_CONFIG_COUNT: "2",
                GIT_CONFIG_KEY_0: `url.${here}.insteadOf`,
                GIT_CONFIG_VALUE_0: "https://github.com/shreerammodi/ebb",
                GIT_CONFIG_KEY_1: "uploadpack.allowAnySHA1InWant",
                GIT_CONFIG_VALUE_1: "true",
            },
        }).trim();
        expect(src).toContain(commit);
        expect(existsSync(join(src, "lib/collab/session.ts"))).toBe(true);
        const left = execFileSync("git", ["status", "--porcelain", "src"], { cwd: clone });
        expect(left.toString()).toBe("");
    } finally {
        rmSync(clone, { recursive: true, force: true });
    }
});
