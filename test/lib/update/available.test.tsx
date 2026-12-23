/** That this build, which is a fork, never asks for the ebb it was made from. */

import { readFileSync } from "node:fs";

import { check } from "@tauri-apps/plugin-updater";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useFlowStore } from "@/lib/store/useFlowStore";
import { downloadUpdate, fetchManifest, installAndRelaunch } from "@/lib/update/adapter";
import { useAutoUpdate } from "@/lib/update/useAutoUpdate";

vi.mock("@tauri-apps/plugin-updater", () => ({ check: vi.fn() }));
vi.mock("@tauri-apps/plugin-process", () => ({ relaunch: vi.fn() }));

const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8"));

beforeEach(() => {
    vi.useFakeTimers();
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    useFlowStore.getState().setUpdateConfig({ autoCheckEnabled: true });
});
afterEach(() => {
    vi.useRealTimers();
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

describe("updates in a fork", () => {
    it("are never looked for, by itself or when asked", async () => {
        const { result } = renderHook(() => useAutoUpdate());
        await act(() => vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000));
        await act(() => result.current.checkNow());
        expect(vi.getTimerCount()).toBe(0);
        expect(result.current.state).toEqual({ status: "idle" });
        expect(await fetchManifest()).toBeNull();
        expect(await downloadUpdate()).toBeNull();
        expect(check).not.toHaveBeenCalled();
    });

    it("are not installed, wherever one came from", async () => {
        const install = vi.fn();
        await installAndRelaunch({ version: "9.9.9", install });
        expect(install).not.toHaveBeenCalled();
    });

    it("have nowhere to come from in the shell", () => {
        const { plugins } = readJson("src-tauri/tauri.conf.json");
        expect(plugins.updater.endpoints).toEqual([]);
        const { permissions } = readJson("src-tauri/capabilities/default.json");
        expect(JSON.stringify(permissions)).not.toContain("updater:");
    });
});
