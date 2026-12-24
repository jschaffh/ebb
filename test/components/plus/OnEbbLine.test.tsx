import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import SessionChip from "@/components/collab/SessionChip";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { useSidebarPopup } from "@/lib/store/useSidebarPopup";

vi.mock("@/lib/collab/runtime", () => ({ disconnectPeer: vi.fn(), endSession: vi.fn() }));

beforeEach(() => {
    useCollabStore.getState().reset();
    useSidebarPopup.setState({ open: null });
});

it("says under a partner on ebb, and under nobody else, what they do not see", async () => {
    const peer = { role: "editor", connectionType: "direct" } as const;
    useCollabStore.setState({
        status: "connected",
        peers: [
            { ...peer, endpointId: "a", name: "Alex", onEbb: true },
            { ...peer, endpointId: "b", name: "Rin", onEbb: false },
        ],
    });
    render(<SessionChip />);
    // The chip itself says who is here, and leaves this to the list.
    expect(screen.queryByTestId("collab-peer-on-ebb")).toBeNull();
    await userEvent.click(screen.getByTestId("collab-chip"));

    const [alex, rin] = screen.getAllByTestId("collab-peer-row");
    expect(within(alex).getByTestId("collab-peer-on-ebb")).toHaveTextContent(
        "On ebb. Automatic numbers and tags do not show there.",
    );
    expect(within(rin).queryByTestId("collab-peer-on-ebb")).toBeNull();
});
