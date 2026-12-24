import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

import { expect, it } from "vitest";

const root = join(__dirname, "../../..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

/**
 * Lines ebb+ needs in files ebb owns, where losing the line would leave
 * everything else passing: a stylesheet nobody imports, a command nobody
 * registers, a name that quietly goes back to ebb's.
 *
 * Settling a merge by taking ebb's side of a file is how one goes missing.
 */
const HOOKS: Record<string, string[]> = {
    ".github/workflows/ci.yml": ["npm run test:compat"],
    ".github/workflows/release-nightly.yml": [
        "require('./src-tauri/tauri.plus.conf.json').version",
        "ebb-plus.exe",
    ],
    ".github/workflows/release.yml": [
        "require('./src-tauri/tauri.plus.conf.json').version",
        "ebb-plus.exe",
        "secrets.EBB_PLUS_SIGNING_PRIVATE_KEY",
        "CHANGELOG-PLUS.md",
    ],
    "next.config.mjs": ["NEXT_PUBLIC_EBB_PLUS_VERSION", "NEXT_PUBLIC_EBB_PLUS_UPDATES"],
    "package.json": ['"test:compat"'],
    "src-tauri/Cargo.toml": ["preserve_order", "anthropic"],
    "src-tauri/capabilities/default.json": ["https://github.com/jschaffh/ebb*"],
    "src-tauri/src/bridge.rs": ["brand::SLUG", "IDENTITY_FILE", "SESSION_FILE"],
    "src-tauri/src/collab.rs": ["pub(crate) fn write_identity"],
    "src-tauri/src/config.rs": ["brand::SLUG", "brand::adopt_ebb_settings(", "plus_order::keep("],
    "src-tauri/src/dragout.rs": ["icons/plus/"],
    "src-tauri/src/lib.rs": [
        "brand::built_as_ebb_plus(",
        "library::list_flows,",
        "ai::",
        "mod plus_order;",
    ],
    "src-tauri/src/menu.rs": ["brand::NAME"],
    "src-tauri/src/windows.rs": ["brand::NAME"],
    "src/app/layout.tsx": ['import "./plus.css";', "THEME_STARTUP_SCRIPT", "APP_NAME"],
    "src/app/manifest.ts": ["APP_NAME"],
    "src/components/brand/Logo.tsx": ["APP_NAME"],
    "src/components/collab/ConsentDialog.tsx": ["APP_NAME"],
    "src/components/collab/SessionChip.tsx": ["<OnEbbLine"],
    "src/components/flow/HotGrid.tsx": ["expandTyped("],
    "src/components/flow/InfoPanel.tsx": ["<PairingPaste />", "<RoundReport />"],
    "src/components/palette/SearchPalette.tsx": ["plus.themes"],
    "src/components/settings/SettingsPanel.tsx": [
        "<AbbreviationSettings />",
        "<AiSettings />",
        "<ThemeSettings />",
        "updatesLive()",
        "useDefaultSideColors()",
    ],
    "src/components/start/FolderAccessDialog.tsx": ["APP_NAME"],
    "src/components/start/MigrationDialog.tsx": ["APP_NAME"],
    "src/components/start/StartScreen.tsx": [
        "FlowFinder",
        "PLUS_VERSION",
        "EBB_VERSION",
        "REPO_URL",
    ],
    "src/lib/bridge/commands.ts": ['key: ""', "APP_NAME"],
    "src/lib/bridge/live.ts": ["APP_NAME"],
    "src/lib/bridge/pushEdits.ts": ['key: ""', "APP_NAME"],
    "src/lib/bridge/sourceSearch.ts": ["!key ||"],
    "src/lib/collab/handshake.ts": ["CAPABILITIES"],
    "src/lib/collab/persist.ts": ["readableDoc("],
    "src/lib/collab/replica.ts": ["healSheet"],
    "src/lib/collab/runtime.ts": ["onEbb"],
    "src/lib/collab/session.ts": ["linkToEbb("],
    "src/lib/commands/registry.ts": ["Theme: Dark/White"],
    "src/lib/config/configFile.ts": ["plusToFile(", "plusFromFile("],
    "src/lib/export/infoSheet.ts": ["addReportRow("],
    "src/lib/fonts/registry.ts": ['"times"'],
    "src/lib/model/types.ts": ["report?: string"],
    "src/lib/persistence/flowFile.ts": ['"report"', "readableByEbb("],
    "src/lib/persistence/flowFs.ts": ["listFlows("],
    "src/lib/persistence/flowFsMemory.ts": ["listFlows"],
    "src/lib/persistence/flowFsTauri.ts": ["list_flows"],
    "src/lib/search/commandSearch.ts": ["themes"],
    "src/lib/store/useFlowStore.ts": ["resolvePlus(", "setPlus"],
    "src/lib/theme/useThemeSync.ts": ["usePlusTheme"],
    "src/lib/update/useAutoUpdate.ts": ["updatesLive()"],
    "vitest.config.ts": ["test/compat"],
};

it.each(Object.entries(HOOKS))("%s still carries what ebb+ put in it", (file, lines) => {
    expect(existsSync(join(root, file)), `${file} has moved`).toBe(true);
    const text = read(file);
    for (const line of lines) expect(text, `${file} lost ${line}`).toContain(line);
});

it("lists every one of them in docs/EBB-PLUS.md", () => {
    const guide = read("docs/EBB-PLUS.md");
    const missing = Object.keys(HOOKS).filter((file) => !guide.includes(basename(file)));
    expect(missing).toEqual([]);
});
