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
    "src-tauri/Cargo.toml": ["preserve_order", "anthropic", '"jschaffh"'],
    "src-tauri/capabilities/default.json": ["https://github.com/jschaffh/ebb*"],
    "src-tauri/src/bridge.rs": ["brand::SLUG", "IDENTITY_FILE", "SESSION_FILE"],
    "src-tauri/src/collab.rs": ["pub(crate) fn write_identity"],
    "src-tauri/src/config.rs": ["brand::SLUG", "brand::adopt_ebb_settings(", "plus_table::merge("],
    "src-tauri/src/dragout.rs": ["icons/plus/"],
    "src-tauri/src/flowfile.rs": ["is_private_file("],
    "src-tauri/src/lib.rs": [
        "brand::built_as_ebb_plus(",
        "library::list_flows,",
        "ai::ai_ask,",
        "ai::ai_cancel,",
        "sidecar::read_ebb_sidecar,",
        "sidecar::write_ebb_sidecar,",
        "mod plus_table;",
    ],
    "src-tauri/src/menu.rs": ["brand::NAME"],
    "src-tauri/src/sidecar.rs": ["fn read_ebb_sidecar(", "fn write_ebb_sidecar("],
    "src-tauri/src/swap.rs": ["retry_while(windows_lock, || fs::remove_file("],
    "src-tauri/src/windows.rs": ["brand::NAME"],
    "src/app/layout.tsx": ['import "./plus.css";', "THEME_STARTUP_SCRIPT", "APP_NAME"],
    "src/app/manifest.ts": ["APP_NAME"],
    "src/components/QuitGuard.tsx": ["flushSpeechSync("],
    "src/components/brand/Logo.tsx": ["APP_NAME"],
    "src/components/collab/ConsentDialog.tsx": ["APP_NAME"],
    "src/components/collab/SessionChip.tsx": ["<OnEbbLine"],
    "src/components/flow/AppRoot.tsx": [
        "olderCopyMessage(",
        "opened.text",
        "speechFlowOpened(",
        "speechFlowClosed",
    ],
    "src/components/flow/HotGrid.tsx": [
        "expandTyped(",
        "moveOps(",
        "beginUndo(",
        "pauseMove(",
        "amendSteps(",
    ],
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
        "useFinder(",
        "PLUS_VERSION",
        "EBB_VERSION",
        "REPO_URL",
    ],
    "src/lib/bridge/commands.ts": ['key: ""', "APP_NAME", "isSynced("],
    "src/lib/bridge/live.ts": ["APP_NAME"],
    "src/lib/bridge/pushEdits.ts": ['key: ""', "APP_NAME", "isSynced("],
    "src/lib/bridge/sourceSearch.ts": ["!key ||"],
    "src/lib/collab/handshake.ts": ["CAPABILITIES"],
    "src/lib/collab/inbox.ts": ["joinedMessage(", "joined.hostEndpointId"],
    "src/lib/collab/join.ts": ["wouldDouble(", "joinFlow("],
    "src/lib/collab/joined.ts": ["forgetJoinedRound"],
    "src/lib/collab/peerLink.ts": ["syncWordFrom("],
    "src/lib/collab/ops.ts": [
        "export function freshRank(",
        "ownRank(",
        "nameBetween(",
        "return withSheet(doc, op.sheetId, moveCells(",
        "insertInTie(",
    ],
    "src/lib/collab/persist.ts": ["namesFor(", "replicaFrom(", "leaveForEbb("],
    "src/lib/collab/replica.ts": ["healSheet", "clockPast(", "export function recordOps("],
    "src/lib/collab/runtime.ts": [
        "onEbb",
        "recoverReplica(",
        "recordNewPeers(",
        ".reach(",
        "sharing.partners(",
        "writtenBy(",
        "roundToShare(",
        "peerNews(",
    ],
    "src/lib/collab/session.ts": [
        "linkToEbb",
        "linkToPlus",
        "reach(",
        "onSync",
        "sendSync(",
        "watchForSession(",
    ],
    "src/lib/collab/sidecar.ts": ["readSidecar(", "file?: string"],
    "src/lib/collab/sidecarFs.ts": ["readEbb", "writeEbb"],
    "src/lib/collab/sidecarFsTauri.ts": ["read_ebb_sidecar", "write_ebb_sidecar"],
    "src/lib/collab/sync.ts": ["beyond("],
    "src/lib/commands/collabCommands.ts": ["joinedMessage(", "joined.hostEndpointId"],
    "src/lib/commands/fileCommands.ts": ["await endSession();", "goBy("],
    "src/lib/commands/registry.ts": ["Theme: Dark/White"],
    "src/lib/config/configFile.ts": ["plusToFile(", "plusFromFile("],
    "src/lib/export/infoSheet.ts": ["addReportRow("],
    "src/lib/fonts/registry.ts": ['"times"'],
    "src/lib/grid/moveSession.ts": ["moveOrigin(", "moved: {"],
    "src/lib/keymap/nativeEdit.ts": ["undoIsSpent("],
    "src/lib/model/types.ts": ["report?: string"],
    "src/lib/persistence/flowFile.ts": [
        '"report"',
        "readableByEbb(",
        "marksApart(",
        "marksTogether(",
    ],
    "src/lib/persistence/flowFs.ts": ["listFlows("],
    "src/lib/persistence/flowFsMemory.ts": ["listFlows"],
    "src/lib/persistence/flowFsTauri.ts": ["list_flows"],
    "src/lib/persistence/flowSession.ts": ["fileOlderCopies(", "savedAs("],
    "src/lib/search/commandSearch.ts": ["themes"],
    "src/lib/store/useFlowStore.ts": ["resolvePlus(", "changePlus(", "Math.max(now, next)"],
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
