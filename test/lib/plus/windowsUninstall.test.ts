/**
 * What the Windows installers leave of `.ebb` when ebb or ebb+ is uninstalled. The
 * hooks are run from the file itself, over a registry of plain objects, between
 * the bundler's own two steps as its `FileAssociation.nsh` has them.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { beforeEach, describe, expect, it } from "vitest";

const root = join(__dirname, "../../../src-tauri");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const hooksOf = (config: string): string =>
    read(JSON.parse(read(config)).bundle.windows.nsis.installerHooks);
const EBB = { name: "ebb flow", hooks: hooksOf("tauri.conf.json") };
const PLUS = { name: "ebb+ flow", hooks: hooksOf("tauri.plus.conf.json") };
type App = typeof EBB;

const CLASSES = "Software\\Classes\\";
let registry: Record<string, Record<string, string>>;

const get = (key: string, name: string) => registry[key]?.[name] ?? "";
const set = (key: string, name: string, value: string) => {
    registry[key] = { ...registry[key], [name]: value };
};

function macro({ hooks }: App, name: string): string[] {
    const body = new RegExp(`!macro ${name}\\n([\\s\\S]*?)!macroend`).exec(hooks)?.[1] ?? "";
    return body
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
}

/** Runs one hook. A line it does not know is a failure and not a line skipped. */
function run(app: App, name: string) {
    const vars: Record<string, string> = {};
    const open: boolean[] = [];
    for (const line of macro(app, name)) {
        const [op, ...args] = [...line.matchAll(/"([^"]*)"|\S+/g)].map((m) => m[1] ?? m[0]);
        const holds = () => (args[1] === "==") === (vars[args[0]] === args[2]);
        if (op === "${If}") open.push(holds());
        else if (op === "${OrIf}") open.push(open.pop()! || holds());
        else if (op === "${EndIf}") open.pop();
        else if (open.includes(false)) continue;
        else if (op === "ReadRegStr") vars[args[0]] = get(args[2], args[3]);
        else if (op === "WriteRegStr") set(args[1], args[2], args[3]);
        else if (op === "DeleteRegValue") delete registry[args[1]]?.[args[2]];
        else throw new Error(`${name}: ${line}`);
    }
}

function install(app: App) {
    const dot = `${CLASSES}.ebb`;
    set(dot, `${app.name}_backup`, get(dot, ""));
    set(dot, "", app.name);
    set(CLASSES + app.name, "", "ebb debate flow");
    run(app, "NSIS_HOOK_POSTINSTALL");
}

function uninstall(app: App) {
    run(app, "NSIS_HOOK_PREUNINSTALL");
    const dot = `${CLASSES}.ebb`;
    set(dot, "", get(dot, `${app.name}_backup`));
    delete registry[CLASSES + app.name];
    run(app, "NSIS_HOOK_POSTUNINSTALL");
}

/** The app a double-click opens, and the two values that say a flow is text. */
const ebbFiles = () =>
    ["", "PerceivedType", "Content Type"].map((name) => get(`${CLASSES}.ebb`, name));
const EBBS = ["ebb flow", "text", "application/json"];

beforeEach(() => {
    registry = {};
});

describe("uninstalling ebb+ on Windows", () => {
    it.each<[string, App[]]>([
        ["installed after ebb", [EBB, PLUS]],
        ["installed after ebb and updated", [EBB, PLUS, PLUS]],
        ["installed before ebb", [PLUS, EBB]],
        ["installed before ebb and updated after it", [PLUS, EBB, PLUS, PLUS]],
    ])("gives flows back to ebb, %s", (_name, installs) => {
        installs.forEach(install);
        uninstall(PLUS);
        expect(ebbFiles()).toEqual(EBBS);
    });

    it("takes its own values with it when ebb is not there", () => {
        install(PLUS);
        expect(ebbFiles()).toEqual(["ebb+ flow", "text", "application/json"]);
        uninstall(PLUS);
        expect(ebbFiles()).toEqual(["", "", ""]);
    });

    it("leaves another app that had them before", () => {
        set(`${CLASSES}.ebb`, "", "Editor.File");
        install(EBB);
        set(`${CLASSES}.ebb`, "", "Editor.File");
        install(PLUS);
        uninstall(PLUS);
        expect(ebbFiles()[0]).toBe("Editor.File");
    });

    it("sets on install what ebb's installer sets", () => {
        const ebbs = macro(EBB, "NSIS_HOOK_POSTINSTALL");
        expect(macro(PLUS, "NSIS_HOOK_POSTINSTALL").slice(0, ebbs.length)).toEqual(ebbs);
    });
});

describe("uninstalling ebb on Windows", () => {
    it.each<[string, App[]]>([
        ["ebb+ came after it", [EBB, PLUS]],
        ["it was updated before ebb+ came", [EBB, EBB, PLUS]],
        ["ebb+ was updated", [EBB, PLUS, PLUS]],
        ["it was updated once since", [EBB, PLUS, EBB]],
        ["ebb+ was there first", [PLUS, EBB]],
    ])("leaves flows opening in ebb+ when %s", (_name, installs) => {
        installs.forEach(install);
        uninstall(EBB);
        expect(ebbFiles()[0]).toBe("ebb+ flow");
    });

    it("is not sent to an ebb+ that has gone", () => {
        [EBB, PLUS].forEach(install);
        uninstall(PLUS);
        uninstall(EBB);
        expect(ebbFiles()).toEqual(["", "", ""]);
    });

    it("gives back another app that had them before ebb", () => {
        set(`${CLASSES}.ebb`, "", "Editor.File");
        [EBB, PLUS].forEach(install);
        uninstall(PLUS);
        uninstall(EBB);
        expect(ebbFiles()[0]).toBe("Editor.File");
    });
});
