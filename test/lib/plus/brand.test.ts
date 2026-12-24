import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { TICKET_PREFIX } from "@/lib/collab/ticket";
import { updatesLive } from "@/lib/plus/brand";

const root = join(__dirname, "../../..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const OVERLAY = "--config src-tauri/tauri.plus.conf.json";
const overlay = JSON.parse(read("src-tauri/tauri.plus.conf.json"));
const ebb = JSON.parse(read("src-tauri/tauri.conf.json"));

/**
 * ebb's config is left as ebb wrote it, so a build that forgets the overlay is
 * a build that installs over ebb and updates itself back into it.
 */
describe("the desktop build", () => {
    it("is made with the ebb+ overlay by every script", () => {
        const scripts = Object.entries(JSON.parse(read("package.json")).scripts as object);
        const builds = scripts.filter(([, run]) => /\btauri (build|dev)\b/.test(run as string));
        expect(builds.length).toBeGreaterThan(0);
        for (const [name, run] of builds) expect(run, name).toContain(OVERLAY);
    });

    it("is made with the ebb+ overlay by every workflow", () => {
        expect(read(".github/workflows/release-nightly.yml")).toContain(
            `npm run tauri build -- ${OVERLAY}`,
        );
        const args = read(".github/workflows/release.yml").match(/^ +args: ".*"$/gm) ?? [];
        expect(args).toHaveLength(3);
        for (const line of args) expect(line).toContain(OVERLAY);
    });

    it("is never released by one of ebb's own tags", () => {
        const release = read(".github/workflows/release.yml");
        expect(release).toMatch(/tags:\s+- "plus-v\*"/);
        expect(release).not.toMatch(/- "v\*"/);
    });

    it("is signed by a key ebb's own workflow cannot find", () => {
        // GitHub runs the workflow in the commit a tag points at. For one of
        // ebb's tags that is ebb's workflow, which asks for a key by this name.
        expect(read(".github/workflows/release.yml")).not.toMatch(
            /secrets\.TAURI_SIGNING_PRIVATE_KEY/,
        );
    });

    it("installs beside ebb and updates from its own releases", () => {
        expect(overlay.identifier).not.toBe(ebb.identifier);
        expect(overlay.mainBinaryName).toBe("ebb-plus");
        expect(overlay.plugins.updater.endpoints).toEqual([
            "https://github.com/jschaffh/ebb/releases/latest/download/latest.json",
        ]);
        // A key belonging to ebb would accept ebb's releases as updates.
        expect(overlay.plugins.updater.pubkey).not.toBe(ebb.plugins.updater.pubkey);
    });

    it("is called ebb+ everywhere, and by a package name Linux keeps apart", () => {
        const named = (os: string) => JSON.parse(read(`src-tauri/tauri.${os}.conf.json`));
        expect(named("macos").productName).toBe("ebb+");
        expect(named("windows").productName).toBe("ebb+");
        // The bundler makes a package name of the product name by dropping what
        // is not a letter, so "ebb+" would install as "ebb" and replace it.
        const linux = named("linux");
        expect(linux.productName).toBe("ebb-plus");
        for (const kind of ["deb", "rpm"]) {
            const template = linux.bundle.linux[kind].desktopTemplate;
            expect(read(`src-tauri/${template}`)).toContain("\nName=ebb+\n");
        }
        // The overlay is laid over these and would win.
        expect(overlay.productName).toBeUndefined();
    });

    it("names who makes ebb+, and where, in every installer", () => {
        const { publisher, homepage, shortDescription } = overlay.bundle;
        // Without one the Windows installers take a word of the identifier.
        expect(publisher).toBe("jschaffh");
        expect(homepage).toBe("https://github.com/jschaffh/ebb");
        expect(shortDescription).toMatch(/^ebb\+ /);
        // The .deb takes its maintainer from here and has no setting for one.
        expect(read("src-tauri/Cargo.toml")).toMatch(/^authors = \["jschaffh", "Shreeram Modi /m);
    });

    it("opens the files ebb opens, under a registration of its own", () => {
        // Windows files an association under its name, so sharing ebb's would
        // let uninstalling one app take the other's with it.
        const [ours] = overlay.bundle.fileAssociations;
        const [theirs] = ebb.bundle.fileAssociations;
        expect(ours.name).not.toBe(theirs.name);
        expect({ ...ours, name: theirs.name }).toEqual(theirs);
    });

    it("signs updates exactly when it can check for them", () => {
        expect(overlay.bundle.createUpdaterArtifacts).toBe(Boolean(overlay.plugins.updater.pubkey));
    });
});

describe("the update channel", () => {
    afterEach(() => vi.unstubAllEnvs());

    it("stays closed until there is a signing key", () => {
        vi.stubEnv("NEXT_PUBLIC_EBB_PLUS_UPDATES", "off");
        expect(updatesLive()).toBe(false);
        vi.stubEnv("NEXT_PUBLIC_EBB_PLUS_UPDATES", "on");
        expect(updatesLive()).toBe(true);
    });
});

it("writes tickets ebb can read", () => {
    expect(TICKET_PREFIX).toBe("ebb1:");
});
