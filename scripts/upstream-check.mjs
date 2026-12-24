// Says whether ebb has a release ebb+ has not taken, and what taking it means.
//
//   node scripts/upstream-check.mjs [report.md]
//
// Writes the report to the file, or to stdout without one, and prints
// `release=<tag>` for a workflow to read when there is something to take. It
// fetches ebb and changes nothing: the merge is a person's to make.

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const EBB = "https://github.com/shreerammodi/ebb";

/**
 * What two installs have to agree on to share a round or open each other's
 * flows. A change to one splits ebb+ from everybody on the new ebb until it is
 * merged, so it is the one kind of release that cannot wait.
 */
const SHARED = [
    {
        name: "shared editing protocol",
        file: "src/lib/collab/peerLink.ts",
        find: /PROTOCOL_MAJOR = (\d+)/,
    },
    { name: "connection id", file: "src-tauri/src/collab.rs", find: /ALPN: &\[u8\] = b"([^"]+)"/ },
    { name: "pairing code", file: "src-tauri/src/pairing.rs", find: /SALT: &\[u8\] = b"([^"]+)"/ },
    { name: "invite ticket", file: "src/lib/collab/ticket.ts", find: /TICKET_PREFIX = "([^"]+)"/ },
    {
        name: "flow file",
        file: "src/lib/persistence/flowFile.ts",
        find: /FLOW_FILE_VERSION = (\d+)/,
    },
];

/** The newest `vX.Y.Z` among tag names, or null. Prereleases are not releases. */
export function newestRelease(tags) {
    const parts = (tag) => /^v(\d+)\.(\d+)\.(\d+)$/.exec(tag)?.slice(1).map(Number);
    return (
        tags
            .filter(parts)
            .sort((a, b) => {
                const [x, y] = [parts(a), parts(b)];
                return y[0] - x[0] || y[1] - x[1] || y[2] - x[2];
            })
            .at(0) ?? null
    );
}

/** The shared names whose value differs between two readings of their files. */
export function protocolChanges(readOurs, readTheirs) {
    return SHARED.flatMap(({ name, file, find }) => {
        const [ours, theirs] = [readOurs, readTheirs].map((read) => find.exec(read(file))?.[1]);
        return ours === theirs
            ? []
            : [{ name, file, ours: ours ?? "gone", theirs: theirs ?? "gone" }];
    });
}

/** The files `git merge-tree --write-tree --name-only` could not settle. */
export function conflictedFiles(output) {
    const [, ...rest] = output.split("\n");
    const end = rest.indexOf("");
    return [...new Set(end === -1 ? rest.filter(Boolean) : rest.slice(0, end))];
}

/** The report as Markdown. Commit subjects are ebb's text, so they are fenced. */
export function report({ tag, commits, conflicts, changes }) {
    const lines = [`ebb ${tag} is out and ebb+ does not have it yet.`, ""];
    if (changes.length > 0) {
        lines.push(
            "**Take this one soon.** It changes what ebb and ebb+ have to agree on, so ebb+ cannot share rounds or flows with someone on the new ebb until it is merged:",
            "",
            ...changes.map((c) => `- ${c.name}: \`${c.ours}\` to \`${c.theirs}\` (${c.file})`),
            "",
        );
    }
    lines.push(
        conflicts.length === 0
            ? "It merges without a conflict."
            : conflicts.length === 1
              ? "1 file changed on both sides and needs a decision:"
              : `${conflicts.length} files changed on both sides and need a decision:`,
        "",
        ...conflicts.map((file) => `- \`${file}\``),
        ...(conflicts.length > 0 ? [""] : []),
        `What is in it (${commits.length} commit${commits.length === 1 ? "" : "s"}):`,
        "",
        "```",
        ...commits.map((subject) => subject.replaceAll("```", "'''")),
        "```",
        "",
        'To take it, follow "Taking an ebb release" in `docs/EBB-PLUS.md`, or ask Claude to sync ebb+ with this release.',
    );
    return lines.join("\n") + "\n";
}

// --- Running it ----------------------------------------------------------------

function git(...args) {
    return execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

/**
 * Reads files as they are in one commit. A file that is not there reads as
 * empty, so a release that moves one is reported as changing it and does not
 * stop the report.
 */
export function fileAt(rev) {
    return (file) =>
        git("ls-tree", "--name-only", rev, "--", file) ? git("show", `${rev}:${file}`) : "";
}

/** Runs git where a non-zero exit is an answer rather than a failure. */
function ask(...args) {
    try {
        return { yes: true, out: git(...args) };
    } catch (e) {
        if (e.status !== 1) throw e;
        return { yes: false, out: String(e.stdout) };
    }
}

function main(target) {
    const tags = git("ls-remote", "--tags", "--refs", EBB)
        .split("\n")
        .map((line) => line.split("refs/tags/")[1])
        .filter(Boolean);
    const tag = newestRelease(tags);
    if (!tag) throw new Error("ebb lists no releases");

    // Into FETCH_HEAD and no ref of ours, so ebb's tags are never here to push.
    git("fetch", "--no-tags", "--quiet", EBB, `refs/tags/${tag}`);
    const theirs = git("rev-parse", "FETCH_HEAD^{commit}").trim();
    if (ask("merge-base", "--is-ancestor", theirs, "HEAD").yes) {
        console.log(`ebb+ already has ebb ${tag}.`);
        return;
    }

    const text = report({
        tag,
        commits: git("log", "--no-merges", "--format=%s", `HEAD..${theirs}`).trim().split("\n"),
        conflicts: conflictedFiles(
            ask("merge-tree", "--write-tree", "--name-only", "HEAD", theirs).out,
        ),
        changes: protocolChanges(fileAt("HEAD"), fileAt(theirs)),
    });
    if (target) writeFileSync(target, text);
    else process.stdout.write(text);
    console.log(`release=${tag}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main(process.argv[2]);
