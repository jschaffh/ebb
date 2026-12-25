/**
 * One running copy of ebb or of ebb+: its own store, replica and session, its
 * own disk, and a real grid on screen.
 *
 * Everything here goes through what the app itself calls. A round is opened the
 * way `AppRoot` opens one, joined with a code, typed in through the grid and
 * restyled by command, so what crosses the wire is what the release sends.
 */

import { act, render, waitFor } from "@testing-library/react";
import type Handsontable from "handsontable";

import type { CommandId } from "@/lib/commands/registry";
import type { CellMeta, FlowRound } from "@/lib/model/flow";
import type { FlowFs } from "@/lib/persistence/flowFs";
import { basename, dedupeFilename } from "@/lib/persistence/flowPaths";
import type { CollabPeerView } from "@/lib/store/useCollabStore";

import type { Net } from "./net";

export type AppName = "ebb" | "plus";

const FOLDER = "/flows";

/** What is on one machine: the flows both apps open, and each app's own folder. */
interface Disk {
    files: Map<string, string>;
    /** Beside the settings, by round. A second app on the machine has its own. */
    sidecars: Map<string, string>;
    fs: FlowFs;
}

/** A disk of its own, or the machine `beside` is on, recent flows and all. */
function disk(beside?: Disk): Disk {
    const sidecars = new Map<string, string>();
    if (beside) return { files: beside.files, sidecars, fs: beside.fs };
    const files = new Map<string, string>();
    let recents: string | null = null;
    const fs: FlowFs = {
        locations: async () => ({ flowsDir: FOLDER, home: "/" }),
        pickOpenPath: async () => null,
        pickSavePath: async () => null,
        pickDirectory: async () => null,
        probeDir: async () => "ok",
        async createFlow(dir, name, text) {
            const path = `${dir}/${dedupeFilename(name, new Set(files.keys().map(basename)))}`;
            files.set(path, text);
            return path;
        },
        async readFlow(path) {
            const text = files.get(path);
            return text === undefined ? null : { text, mtimeMs: 1 };
        },
        async writeFlow(path, text) {
            files.set(path, text);
            return 1;
        },
        readSwap: async () => null,
        writeSwap: async () => {},
        clearSwap: async () => {},
        readRecents: async () => recents,
        async writeRecents(text) {
            recents = text;
        },
        reveal: async () => {},
        dragOut: async () => {},
        listFlows: async () => ({
            flows: [],
            overCount: false,
            overDepth: false,
            unreadFolders: 0,
            missing: false,
        }),
    };
    return { files, sidecars, fs };
}

let copies = 0;

/** The modules one app is made of, each the only copy that app has. */
async function load(app: AppName) {
    const copy = `@${app}-${++copies}`;
    const from = (path: string) => import(/* @vite-ignore */ `${copy}/${path}`);
    // Typed as this repository's own, whichever tree they came from.
    const at = {
        link: (await from("lib/collab/peerLinkTauri")) as typeof import("./memoryLink"),
        runtime: (await from("lib/collab/runtime")) as typeof import("@/lib/collab/runtime"),
        persist: (await from("lib/collab/persist")) as typeof import("@/lib/collab/persist"),
        replica: (await from("lib/collab/replica")) as typeof import("@/lib/collab/replica"),
        sidecar: (await from("lib/collab/sidecarFs")) as typeof import("@/lib/collab/sidecarFs"),
        machine: (await from(
            "lib/collab/machineName",
        )) as typeof import("@/lib/collab/machineName"),
        commands: (await from("lib/commands/commands")) as typeof import("@/lib/commands/commands"),
        hot: (await from("lib/grid/hotInstance")) as typeof import("@/lib/grid/hotInstance"),
        flow: (await from("lib/model/flow")) as typeof import("@/lib/model/flow"),
        file: (await from(
            "lib/persistence/flowFile",
        )) as typeof import("@/lib/persistence/flowFile"),
        fs: (await from("lib/persistence/flowFs")) as typeof import("@/lib/persistence/flowFs"),
        session: (await from(
            "lib/persistence/flowSession",
        )) as typeof import("@/lib/persistence/flowSession"),
        wire: (await from("lib/collab/peerLink")) as typeof import("@/lib/collab/peerLink"),
        ticket: (await from("lib/collab/ticket")) as typeof import("@/lib/collab/ticket"),
        files: (await from(
            "lib/commands/fileCommands",
        )) as typeof import("@/lib/commands/fileCommands"),
        store: (await from("lib/store/useFlowStore")) as typeof import("@/lib/store/useFlowStore"),
        rejoin: (await from(
            "lib/store/useRejoinDialog",
        )) as typeof import("@/lib/store/useRejoinDialog"),
        chip: (await from(
            "lib/store/useCollabStore",
        )) as typeof import("@/lib/store/useCollabStore"),
        HotGrid: (await from("components/flow/HotGrid"))
            .default as typeof import("@/components/flow/HotGrid").default,
    };
    return { at, from };
}

export interface App {
    id: string;
    at: Awaited<ReturnType<typeof load>>["at"];
    /** Another of this copy's modules, for a test that needs just one more. */
    load<T>(path: string): Promise<T>;
    files: Map<string, string>;
    sidecars: Map<string, string>;
    disk: Disk;
    round(): FlowRound;
    /** The sheet on screen, as the file would hold it. */
    sheet(): FlowRound["sheets"][number];
    /** What the cell is marked as in the replica, which is what travels. */
    marks(row: number, col: number): CellMeta;
    /** One column of the sheet on screen, top to bottom. */
    column(col: number): (string | null)[];
    hot(): Handsontable;
    peers(): readonly CollabPeerView[];
    /** Makes a flow in this app's folder and opens it. */
    create(): Promise<string>;
    open(path: string): Promise<void>;
    /** Opens it without reaching for anyone, as with Listen for invites off. */
    openAlone(path: string): Promise<void>;
    /** Leaves the round, as closing the window does. */
    close(): Promise<void>;
    /** Closes the flow and stays, which leaves the app at its start screen. */
    toStart(): Promise<void>;
    /** Turns shared editing on or off, as the switch in Settings does. */
    sharing(on: boolean): void;
    /** Puts a code on the air, which is what hosting is. */
    share(role?: "editor" | "viewer"): Promise<string>;
    join(code: string): Promise<string>;
    type(row: number, col: number, text: string): Promise<void>;
    run(command: CommandId, row: number, col: number): Promise<void>;
    /** Presses a key with the cursor wherever it is. */
    press(key: string): Promise<void>;
    /** Saves the round to its file and answers with the text. */
    save(): Promise<string>;
    /** Saves the round as another file and goes on in that one. */
    saveAs(path: string): Promise<void>;
}

/** Starts an app on a machine of its own, or on the one `beside` is on. */
export async function start(app: AppName, id: string, net: Net, beside?: App): Promise<App> {
    // The desktop app, which is the only place a round can be shared. Its shell
    // answers two commands: CardMirror taking the text it was sent, and who this
    // install is.
    const answers: Record<string, unknown> = {
        cardmirror_insert: { ok: true, inserted: true, docTitle: "1AR", sources: ["cm1"] },
        collab_endpoint_id: id,
    };
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
        invoke: (command: string) =>
            command in answers
                ? Promise.resolve(answers[command])
                : Promise.reject(new Error("no shell")),
    };
    const { at, from } = await load(app);
    // Asked once per run and kept, so each copy has its own answer and not that
    // of whichever started last.
    await at.machine.myEndpointId();
    const own = disk(beside?.disk);
    const { files, sidecars, fs } = own;
    at.link.plugIn(net, id);
    // Someone who types a code for a round they have means to be in it.
    at.rejoin.useRejoinDialog.subscribe(({ open, answer }) => open && answer(true));
    at.fs.setFlowFs(fs);
    at.sidecar.setSidecarFs({
        read: async (round) => sidecars.get(round) ?? null,
        write: async (round, text) => void sidecars.set(round, text),
        readEbb: async (round) => beside?.sidecars.get(round) ?? null,
        writeEbb: async (round, text) => {
            beside?.sidecars.set(round, text);
            return beside !== undefined;
        },
    });
    at.store.useFlowStore.setState({
        collabEnabled: true,
        collabRelayEnabled: true,
        collabListenEnabled: true,
        contacts: {},
    });

    let shown: ReturnType<typeof render> | null = null;
    const store = () => at.store.useFlowStore.getState();
    const round = () => store().round!;
    const sheet = () => round().sheets.find((s) => s.id === store().activeSheetId)!;
    const hot = () => at.hot.getActiveHot()!;

    const me: App = {
        id,
        at,
        load: from,
        files,
        sidecars,
        disk: own,
        round,
        sheet,
        hot,
        column: (col) => sheet().data.map((row) => row[col] ?? null),
        peers: () => at.chip.useCollabStore.getState().peers,
        marks(row, col) {
            const held = at.replica.getReplica()!.sheets[sheet().id];
            const cells = Object.values(held.cells)
                .filter((c) => c.col === col && c.deleted === null)
                .sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0));
            return (cells[row]?.meta ?? {}) as CellMeta;
        },
        async create() {
            const path = await at.session.createFlowFile(at.flow.makeFlowRound({}), fs);
            await me.open(path);
            return path;
        },
        async open(path) {
            shown?.unmount();
            // The last save of the flow being left is started and not waited for.
            const { docPath: from } = store();
            if (from && from !== path) void at.session.saveFlowNow(from, round());
            const opened = await at.session.readFlowAt(path);
            const r = opened!.round;
            act(() => store().loadRound(r, { docPath: path }));
            await at.session.noteOpened(path, fs);
            await at.persist.recoverReplica(r, at.file.serializeFlow(r), opened!.text);
            await act(async () => void (await at.runtime.resumeSession(r)));
            shown = render(<at.HotGrid sheetId={store().activeSheetId!} pane={1} />);
            await waitFor(() => {
                if (!at.hot.getActiveHot()) throw new Error("no grid yet");
            });
        },
        async openAlone(path) {
            at.store.useFlowStore.setState({ collabListenEnabled: false });
            await me.open(path);
            at.store.useFlowStore.setState({ collabListenEnabled: true });
        },
        async close() {
            await me.save();
            await at.runtime.shutdownCollab();
            shown?.unmount();
            shown = null;
            act(() => store().closeRound());
        },
        async toStart() {
            await act(() => at.files.closeOpenFlow());
            shown?.unmount();
            shown = null;
        },
        sharing: (on) => at.store.useFlowStore.setState({ collabEnabled: on }),
        async share(role = "editor") {
            return (await at.runtime.startPairing(round(), role))!.code;
        },
        async join(code) {
            const { path, hostEndpointId } = (await at.runtime.joinByCode(code))!;
            // A round that is open already has nowhere to go, so this is what
            // connects it.
            const opened = store().docPath === path;
            await act(() => at.runtime.resumeJoined(path, hostEndpointId));
            if (!opened) await me.open(path);
            return path;
        },
        async type(row, col, text) {
            await act(async () => hot().setDataAtCell(row, col, text));
        },
        async run(command, row, col) {
            await act(async () => {
                hot().selectCell(row, col);
                at.commands.executeCommand(command);
            });
        },
        async press(key) {
            const down = { key, bubbles: true, cancelable: true };
            await act(async () => {
                hot().rootElement.dispatchEvent(new KeyboardEvent("keydown", down));
            });
        },
        async save() {
            const path = store().docPath!;
            if (!(await at.session.saveFlowNow(path, round()))) throw new Error("not saved");
            return files.get(path)!;
        },
        async saveAs(path) {
            const { pickSavePath } = fs;
            fs.pickSavePath = async () => path;
            await act(() => at.files.saveOpenFlowAs());
            fs.pickSavePath = pickSavePath;
        },
    };
    return me;
}

/** Lets time pass, for timers and for React. */
export async function pause(ms: number): Promise<void> {
    await act(() => new Promise<void>((done) => setTimeout(done, ms)));
}

/** Waits for something the two sides reach in their own time, such as a redial. */
export async function until(ready: () => boolean): Promise<void> {
    const late = Date.now() + 15_000;
    while (!ready()) {
        if (Date.now() > late) throw new Error(`still waiting for ${ready}`);
        await pause(20);
    }
}

/**
 * Until neither side has more to say. An edit goes out a moment after it is made,
 * and what it sets off on the far side a moment after that, so this waits for a
 * stretch longer than that moment in which nothing crossed.
 */
export async function settle(net: Net): Promise<void> {
    for (let said = -1; said !== net.log.length;) {
        said = net.log.length;
        await pause(120);
    }
}

/** Ends every app a test started, whether or not the test got to the end. */
export async function seated(run: (seat: typeof start) => Promise<void>): Promise<void> {
    const apps: App[] = [];
    try {
        await run(async (...given) => {
            const app = await start(...given);
            apps.push(app);
            return app;
        });
    } finally {
        for (const app of apps.reverse())
            if (app.at.store.useFlowStore.getState().round) await app.close();
    }
}

/** Until each of them has somebody in the round. */
export const connected = (...apps: App[]) =>
    until(() => apps.every((app) => app.peers().length > 0));
