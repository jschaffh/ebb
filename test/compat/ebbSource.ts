/**
 * ebb's own source, at the commit `ebb.json` pins, laid out where a test can
 * import it.
 *
 * It comes out of git and not off the npm registry, because that is the only
 * place ebb is published, and it lands under `node_modules` so nothing lints,
 * formats or commits it. A folder is named after its commit and is only moved
 * into place once it is whole, so moving the pin needs no cleaning up.
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../..", import.meta.url));

const UPSTREAM = "https://github.com/shreerammodi/ebb";

const { release, commit } = JSON.parse(
    readFileSync(join(ROOT, "test/compat/ebb.json"), "utf8"),
) as { release: string; commit: string };

type Env = Record<string, string>;

function git(args: string[], env: Env = {}): void {
    execFileSync("git", args, {
        cwd: ROOT,
        env: { ...process.env, ...env },
        encoding: "utf8",
        stdio: ["ignore", "ignore", "pipe"],
    });
}

function inThisClone(): boolean {
    try {
        git(["cat-file", "-e", `${commit}^{commit}`]);
        return true;
    } catch {
        return false;
    }
}

/**
 * Fetches the one commit into a repository of its own. Fetched into this one it
 * would be marked as having no history, and the merge that later brings that
 * same release in would believe it.
 */
function fetchInto(repo: string): Env {
    // A work tree as well, which a bare repository has none of and which
    // `read-tree` will not run without.
    const env = { GIT_DIR: repo, GIT_WORK_TREE: ROOT };
    try {
        git(["init", "--quiet", "--bare", repo]);
        git(["fetch", "--quiet", "--no-tags", "--depth=1", UPSTREAM, commit], env);
        return env;
    } catch (err) {
        const said = String((err as { stderr?: string }).stderr ?? err).trim();
        throw new Error(
            `The mixed-version test needs ebb ${release} (${commit}), which is not in this clone ` +
                `and could not be fetched from ${UPSTREAM}. Run it once with a network connection, ` +
                `or fix the commit in test/compat/ebb.json.\n${said}`,
            { cause: err },
        );
    }
}

/** The folder standing in for ebb's `src`, written on the first run. */
export function ebbSource(): string {
    const home = join(ROOT, "node_modules/.cache/ebb-compat", commit);
    if (existsSync(home)) return join(home, "src");
    mkdirSync(dirname(home), { recursive: true });
    const making = mkdtempSync(`${home}-`);
    try {
        const repo = join(making, "repo.git");
        const from = inThisClone() ? {} : fetchInto(repo);
        // An index of its own, so the checkout reads nothing from this
        // repository's and writes nothing to it.
        const env = { ...from, GIT_INDEX_FILE: join(making, "index") };
        git(["read-tree", "--prefix=src/", `${commit}:src`], env);
        git(["checkout-index", "--all", `--prefix=${making}/`], env);
        rmSync(repo, { recursive: true, force: true });
        renameSync(making, home);
    } catch (err) {
        rmSync(making, { recursive: true, force: true });
        // Another run may have got there first, and what it made is the same.
        if (!existsSync(home)) throw err;
    }
    return join(home, "src");
}
