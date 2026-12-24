import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { useFlowStore } from "@/lib/store/useFlowStore";
import { fetchManifest } from "@/lib/update/adapter";
import { useAutoUpdate } from "@/lib/update/useAutoUpdate";

vi.mock("@/lib/update/adapter", () => ({
    isDesktop: () => true,
    fetchManifest: vi.fn(async () => null),
    getCurrentVersion: vi.fn(async () => "1.0.0"),
    downloadUpdate: vi.fn(),
    installAndRelaunch: vi.fn(),
}));

afterEach(() => vi.unstubAllEnvs());

/** Off is proven by the check that does go out when the channel is open. */
it.each([
    ["on", 2],
    ["off", 0],
])("with the update channel %s, sends %i checks", async (updates, sent) => {
    vi.mocked(fetchManifest).mockClear();
    vi.stubEnv("NEXT_PUBLIC_EBB_PLUS_UPDATES", updates);
    useFlowStore.getState().setUpdateConfig({ autoCheckEnabled: true });
    const { result } = renderHook(() => useAutoUpdate());
    // The one it makes by itself, and then the one a debater asks for.
    await act(async () => {});
    await act(() => result.current.checkNow());
    expect(fetchManifest).toHaveBeenCalledTimes(sent);
});
