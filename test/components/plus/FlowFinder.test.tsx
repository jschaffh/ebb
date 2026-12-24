import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import FlowFinder from "@/components/plus/FlowFinder";
import type { EventId } from "@/lib/format/events";
import { makeFlowRound } from "@/lib/model/flow";
import type { Scouting } from "@/lib/model/types";
import { serializeFlow } from "@/lib/persistence/flowFile";
import type { FlowListing } from "@/lib/plus/flowListing";
import { useFlowStore } from "@/lib/store/useFlowStore";

import { FLOWS_DIR, installFakeFlowFs, type FakeFlowFs } from "../../support/fakeFlowFs";

const { toast } = vi.hoisted(() => ({ toast: { error: vi.fn() } }));
vi.mock("sonner", () => ({ toast }));

let fs: FakeFlowFs;
const onOpen = vi.fn();
const onClose = vi.fn();

function put(name: string, scouting: Partial<Scouting>, event: EventId = "policy"): string {
    const round = makeFlowRound({ event });
    Object.assign(round.scouting, scouting);
    const path = `${FLOWS_DIR}/${name}.ebb`;
    fs.files.set(path, serializeFlow(round));
    return path;
}

beforeEach(() => {
    fs = installFakeFlowFs();
    onOpen.mockReset();
    onClose.mockReset();
    toast.error.mockReset();
    useFlowStore.setState({ flowsDir: null });
});

/** Three rounds, newest first: Glenbrooks, Greenhill, Berkeley. */
function putThree() {
    return {
        berkeley: put("2026/a", {
            affSchool: "Westwood",
            negSchool: "Harvard",
            tournament: "Berkeley",
            round: "3",
            judge: "Smith",
            date: "2026-02-14",
            decision: { vote: "neg", rfd: "The permutation was dropped" },
        }),
        greenhill: put("b", { tournament: "Greenhill", date: "2026-09-19" }, "policy"),
        glenbrooks: put(
            "c",
            {
                affSchool: "Lexington",
                negSchool: "Westwood",
                tournament: "Glenbrooks",
                date: "2026-11-21",
                decision: { vote: "aff" },
            },
            "parli",
        ),
    };
}

async function open() {
    render(<FlowFinder onOpen={onOpen} onClose={onClose} />);
    await waitFor(() => expect(screen.queryByTestId("flow-finder-loading")).toBeNull());
}

const input = () => screen.getByRole("combobox", { name: "Find a flow" });
const rows = () => screen.queryAllByRole("option");
/** The one row the combobox points a screen reader at, which is the lit one. */
function current(): HTMLElement {
    const lit = rows().filter((row) => row.getAttribute("aria-selected") === "true");
    expect(lit).toHaveLength(1);
    expect(input()).toHaveAttribute("aria-activedescendant", lit[0].id);
    return lit[0];
}

describe("FlowFinder", () => {
    it("takes the caret and lists the folder, newest first", async () => {
        putThree();
        await open();
        expect(input()).toHaveFocus();
        expect(fs.listed).toEqual([FLOWS_DIR]);
        expect(rows().map((row) => row.textContent)).toEqual([
            expect.stringContaining("Lexington vs Westwood"),
            expect.stringContaining("Greenhill"),
            expect.stringContaining("Westwood vs Harvard"),
        ]);
        expect(screen.getByRole("status")).toHaveTextContent("3 flows");
    });

    it("says who won in the event's own words, and where the file is", async () => {
        putThree();
        await open();
        expect(rows()[0]).toHaveTextContent("Gov won");
        expect(rows()[1]).toHaveTextContent("Undecided");
        expect(rows()[2]).toHaveTextContent("Neg won");
        expect(rows()[2]).toHaveTextContent("Berkeley Round 3, Smith");
        expect(rows()[2]).toHaveTextContent("Feb 14, 2026");
        expect(rows()[2]).toHaveTextContent("2026/");
    });

    it("searches the folder chosen in Settings", async () => {
        useFlowStore.setState({ flowsDir: "/Volumes/usb/rounds" });
        await open();
        expect(fs.listed).toEqual(["/Volumes/usb/rounds"]);
    });

    it("narrows as it is typed, and shows the line that matched", async () => {
        putThree();
        await open();
        await userEvent.keyboard("permutation");
        expect(rows()).toHaveLength(1);
        expect(rows()[0]).toHaveTextContent("RFD: The permutation was dropped");
        expect(screen.getByRole("status")).toHaveTextContent("1 of 3");
        // Reading the folder is once an opening, not once a keystroke.
        expect(fs.listed).toHaveLength(1);
    });

    it("moves with the arrows, round both ends, and opens with Enter", async () => {
        const { glenbrooks, greenhill, berkeley } = putThree();
        await open();
        expect(current()).toBe(rows()[0]);
        await userEvent.keyboard("{Enter}");
        await userEvent.keyboard("{ArrowDown}{Enter}");
        await userEvent.keyboard("{ArrowUp}{ArrowUp}{Enter}");
        await userEvent.keyboard("{ArrowDown}{Enter}");
        expect(onOpen.mock.calls.flat()).toEqual([glenbrooks, greenhill, berkeley, glenbrooks]);
    });

    it("starts again at the best match whenever the query changes", async () => {
        putThree();
        await open();
        await userEvent.keyboard("{ArrowDown}{ArrowDown}w");
        expect(current()).toBe(rows()[0]);
    });

    it("opens a row that is clicked, without taking the caret", async () => {
        const { berkeley } = putThree();
        await open();
        await userEvent.click(rows()[2]);
        expect(onOpen).toHaveBeenCalledExactlyOnceWith(berkeley);
        expect(input()).toHaveFocus();
    });

    it("clears the query on the first Escape and leaves on the second", async () => {
        putThree();
        await open();
        await userEvent.keyboard("berkeley{Escape}");
        expect(input()).toHaveValue("");
        expect(rows()).toHaveLength(3);
        expect(onClose).not.toHaveBeenCalled();
        await userEvent.keyboard("{Escape}");
        expect(onClose).toHaveBeenCalledOnce();
    });

    it("goes back from its button", async () => {
        await open();
        await userEvent.click(screen.getByRole("button", { name: "Back to the start screen" }));
        expect(onClose).toHaveBeenCalledOnce();
    });

    it("filters by decision from the keyboard, with the list still under the arrows", async () => {
        const { berkeley } = putThree();
        await open();
        await userEvent.tab();
        const radio = (name: string) => screen.getByRole("radio", { name });
        expect(radio("Any")).toHaveFocus();

        await userEvent.keyboard("{ArrowRight}");
        expect(radio("Aff")).toBeChecked();
        expect(rows()).toHaveLength(1);
        await userEvent.keyboard("{ArrowRight}");
        expect(radio("Neg")).toHaveFocus();
        await userEvent.keyboard("{ArrowDown}{Enter}");
        expect(onOpen).toHaveBeenCalledExactlyOnceWith(berkeley);

        await userEvent.keyboard("{ArrowLeft}{ArrowLeft}{ArrowLeft}");
        expect(radio("Undecided")).toBeChecked();
        expect(rows()).toHaveLength(1);
        expect(rows()[0]).toHaveTextContent("Greenhill");
    });

    it("leaves the caret in the query when a decision is clicked", async () => {
        putThree();
        await open();
        await userEvent.keyboard("westwood");
        await userEvent.click(screen.getByRole("radio", { name: "Neg" }));
        expect(input()).toHaveFocus();
        expect(rows()).toHaveLength(1);
        expect(screen.getByRole("status")).toHaveTextContent("1 of 3");
    });

    it("types into the query from wherever the focus went", async () => {
        putThree();
        await open();
        screen.getByRole("radio", { name: "Any" }).focus();
        await userEvent.keyboard("green");
        expect(input()).toHaveValue("green");
        act(() => input().blur());
        await userEvent.keyboard("hill");
        expect(input()).toHaveValue("greenhill");
    });

    it("leaves a dialog opened over it its own keys", async () => {
        putThree();
        await open();
        const dialog = document.createElement("div");
        dialog.setAttribute("role", "dialog");
        dialog.innerHTML = "<button>Save</button>";
        document.body.append(dialog);
        const button = dialog.querySelector("button")!;
        for (const key of ["Escape", "Enter", "ArrowDown", "x"]) fireEvent.keyDown(button, { key });
        dialog.remove();
        expect(onClose).not.toHaveBeenCalled();
        expect(onOpen).not.toHaveBeenCalled();
        expect(current()).toBe(rows()[0]);
    });

    it("leaves every key to what is drawn over it", async () => {
        putThree();
        await open();
        const over = document.createElement("div");
        // The list of a dropdown in Settings, which is not inside its dialog,
        // and a button on a toast.
        over.innerHTML =
            "<div role='listbox'><div role='option'>Times</div></div><button>Join</button>";
        document.body.append(over);
        const join = vi.fn();
        const button = over.querySelector("button")!;
        button.addEventListener("click", join);
        for (const key of ["ArrowDown", "Enter", "Escape", "x"]) {
            fireEvent.keyDown(over.querySelector("[role='option']")!, { key });
        }
        act(() => button.focus());
        await userEvent.keyboard("{Enter}");
        over.remove();
        expect(join).toHaveBeenCalledOnce();
        expect(onOpen).not.toHaveBeenCalled();
        expect(onClose).not.toHaveBeenCalled();
        expect(current()).toBe(rows()[0]);
    });

    it("does not take Enter from an input method still composing", async () => {
        putThree();
        await open();
        fireEvent.keyDown(input(), { key: "Enter", isComposing: true });
        expect(onOpen).not.toHaveBeenCalled();
    });

    it("says a flow is only in the cloud, or is not a flow, and still opens it", async () => {
        const away = put("Finals", { tournament: "Berkeley", judge: "Smith" });
        fs.cloudOnly.add(away);
        fs.files.set(`${FLOWS_DIR}/broken.ebb`, "{ truncated");
        await open();
        const row = (name: string) => rows().find((r) => r.textContent?.startsWith(name));
        expect(row("Finals")).toHaveTextContent("Only in the cloud");
        expect(row("Finals")).not.toHaveTextContent("Undecided");
        expect(row("broken")).toHaveTextContent("Could not be read as a flow");
        await userEvent.keyboard("finals{Enter}");
        expect(onOpen).toHaveBeenCalledExactlyOnceWith(away);
    });

    it("does not open a flow iCloud keeps under another name, and says what to do", async () => {
        fs.placeholders.add(put("Round 1", { tournament: "Berkeley" }));
        await open();
        expect(rows()[0]).toHaveTextContent("Only in the cloud");
        await userEvent.keyboard("{Enter}");
        await userEvent.click(rows()[0]);
        expect(onOpen).not.toHaveBeenCalled();
        expect(toast.error.mock.calls).toEqual(
            Array(2).fill(["Round 1.ebb is only in iCloud. Download it in Finder first."]),
        );
        expect(input()).toHaveFocus();
    });

    it("draws fifty rows of a long list and says how many there are", async () => {
        for (let n = 0; n < 53; n++) put(`r${n}`, { tournament: "Berkeley" });
        await open();
        expect(rows()).toHaveLength(50);
        expect(screen.getByRole("status")).toHaveTextContent("First 50 of 53");
        expect(screen.getByText(/^3 more\./)).toBeInTheDocument();
        await userEvent.keyboard("r5");
        expect(screen.getByRole("status")).toHaveTextContent("4 of 53");
        expect(screen.queryByText(/more\./)).toBeNull();
    });

    it("tells an empty folder from a search that found nothing", async () => {
        await open();
        expect(screen.getByText("No flows in ~/Documents/ebb yet.")).toBeInTheDocument();
        await userEvent.keyboard("{Enter}{ArrowDown}x{Enter}");
        expect(onOpen).not.toHaveBeenCalled();
        expect(screen.getByText("No flows in ~/Documents/ebb yet.")).toBeInTheDocument();
    });

    it("does not call a folder the debater chose empty when it is not there", async () => {
        const usb = "/Volumes/usb/rounds";
        fs.missingDirs.add(usb).add(FLOWS_DIR);
        useFlowStore.setState({ flowsDir: usb });
        const { unmount } = render(<FlowFinder onOpen={onOpen} onClose={onClose} />);
        expect(
            await screen.findByText(`${usb} was not found. Is the drive connected?`),
        ).toBeInTheDocument();
        expect(screen.queryByText(/yet\./)).toBeNull();
        unmount();

        // The default one is not made until a first flow is saved in it.
        useFlowStore.setState({ flowsDir: null });
        await open();
        expect(screen.getByText("No flows in ~/Documents/ebb yet.")).toBeInTheDocument();
    });

    it("says when nothing matches", async () => {
        putThree();
        await open();
        await userEvent.keyboard("zebra");
        expect(rows()).toHaveLength(0);
        expect(input()).not.toHaveAttribute("aria-activedescendant");
        expect(screen.getByText("No flows match.")).toBeInTheDocument();
    });

    it("gives the reason when the folder could not be read", async () => {
        fs.failLists = `Could not read ${FLOWS_DIR}: Operation not permitted`;
        await open();
        expect(screen.getByText(fs.failLists)).toBeInTheDocument();
        await userEvent.keyboard("{Escape}");
        expect(onClose).toHaveBeenCalledOnce();
    });

    it("says what a listing left out", async () => {
        const listing: FlowListing = {
            flows: [],
            overCount: true,
            overDepth: true,
            unreadFolders: 2,
            missing: false,
        };
        fs.listFlows = () => Promise.resolve(listing);
        await open();
        expect(screen.getByText(/some flows are missing/)).toBeInTheDocument();
        expect(screen.getByText(/nested too deep/)).toBeInTheDocument();
        expect(screen.getByText(/2 folders were not searched/)).toBeInTheDocument();
    });

    it("keeps what was typed while the folder was still being read", async () => {
        const { berkeley } = putThree();
        const list = fs.listFlows;
        let release = () => {};
        const held = new Promise<void>((resolve) => (release = resolve));
        fs.listFlows = (dir) => held.then(() => list(dir));

        render(<FlowFinder onOpen={onOpen} onClose={onClose} />);
        await userEvent.keyboard("berkeley{Enter}");
        expect(screen.getByTestId("flow-finder-loading")).toBeInTheDocument();
        expect(onOpen).not.toHaveBeenCalled();
        release();
        await waitFor(() => expect(rows()).toHaveLength(1));
        await userEvent.keyboard("{Enter}");
        expect(onOpen).toHaveBeenCalledExactlyOnceWith(berkeley);
    });
});
