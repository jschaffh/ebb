import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import InfoPanel from "@/components/flow/InfoPanel";
import { TooltipProvider } from "@/components/ui/tooltip";
import { makeFlowRound } from "@/lib/model/flow";
import type { AiCode } from "@/lib/plus/ai/port";
import { useFlowStore } from "@/lib/store/useFlowStore";

import { answered, PASTES } from "../../lib/plus/ai/pastes";
import { heldAnswer, offDesktop, onDesktop } from "./aiDesktop";

const scouting = () => useFlowStore.getState().round!.scouting;
const LD = PASTES[0];

const open = () =>
    render(
        <TooltipProvider>
            <InfoPanel />
        </TooltipProvider>,
    );

const paste = (text: string) =>
    fireEvent.change(screen.getByTestId("pairing-text"), { target: { value: text } });

async function fillFrom(text: string) {
    paste(text);
    await userEvent.click(screen.getByTestId("pairing-fill"));
}

beforeEach(() => {
    useFlowStore.getState().loadRound(makeFlowRound({ event: "ld" }));
    useFlowStore.getState().setInfoOpen(true);
});

afterEach(offDesktop);

describe("where the box shows", () => {
    it("is on the desktop with AI on, and nowhere else", () => {
        onDesktop();
        const { unmount } = open();
        expect(screen.getByTestId("pairing-paste")).toBeInTheDocument();
        unmount();

        useFlowStore.getState().setPlus({ aiEnabled: false });
        const off = open();
        expect(screen.queryByTestId("pairing-paste")).toBeNull();
        off.unmount();

        offDesktop();
        useFlowStore.getState().setPlus({ aiEnabled: true });
        open();
        expect(screen.queryByTestId("pairing-paste")).toBeNull();
    });
});

describe("filling in", () => {
    it.each(PASTES)("shows and applies $name", async ({ event, pasted, answer, fills }) => {
        useFlowStore.getState().loadRound(makeFlowRound({ event }));
        onDesktop(answer);
        open();
        await fillFrom(pasted);
        await screen.findByTestId("pairing-preview");
        const rows = Object.keys(fills);
        for (const field of rows) {
            expect(screen.getByTestId(`pairing-${field}`)).toHaveTextContent(
                fills[field].replace(/ \(.*\)$/, ""),
            );
        }
        // Nothing has changed until it is applied.
        expect(scouting().affSchool).toBeUndefined();

        await userEvent.click(screen.getByTestId("pairing-apply"));
        const { aff, neg, ...rest } = scouting();
        const name = (d: { first: string; last: string }) => `${d.first} ${d.last}`.trim();
        const now: Record<string, string | undefined> = {
            ...(rest as Record<string, string>),
            "aff.first": name(aff.first),
            "aff.second": name(aff.second),
            "neg.first": name(neg.first),
            "neg.second": name(neg.second),
        };
        for (const [field, value] of Object.entries(fills)) {
            // What the paste does not say is left out until the debater says otherwise.
            const expected = value.endsWith("(unseen)") ? undefined : value.replace(" (guess)", "");
            expect(now[field], field).toBe(expected);
        }
        expect(screen.getByTestId("pairing-text")).toHaveValue("");
    });

    it("runs from the keyboard, start to finish", async () => {
        onDesktop(LD.answer);
        open();
        paste(LD.pasted);
        await userEvent.click(screen.getByTestId("pairing-text"));
        await userEvent.keyboard("{Control>}{Enter}{/Control}");
        await waitFor(() => expect(screen.getByTestId("pairing-apply")).toHaveFocus());
        await userEvent.keyboard("{Enter}");
        expect(scouting().judge).toBe("Shreeram Modi");
        expect(screen.getByTestId("pairing-text")).toHaveFocus();
    });

    it("does not take the focus from a field the debater went on to", async () => {
        const release = heldAnswer(onDesktop(), LD.answer);
        open();
        await fillFrom(LD.pasted);
        const other = screen.getByTestId("scout-tournament");
        await userEvent.click(other);
        release();
        await screen.findByTestId("pairing-preview");
        await userEvent.keyboard("The Glenbrooks");
        expect(other).toHaveValue("The Glenbrooks");
        expect(other).toHaveFocus();
        expect(scouting().judge).toBeUndefined();
    });

    it("shows the old value beside the new one, and the paste it came from", async () => {
        onDesktop(LD.answer);
        useFlowStore.getState().setScouting({ judge: "TBA" });
        open();
        await fillFrom(LD.pasted);
        const row = await screen.findByTestId("pairing-judge");
        expect(row.querySelector("s")).toHaveTextContent("TBA");
        expect(row).toHaveTextContent("Shreeram Modi");
        expect(screen.getByTestId("pairing-source")).toHaveTextContent("AFF Lynbrook VV");
    });

    it("leaves out what is unticked", async () => {
        onDesktop(LD.answer);
        open();
        await fillFrom(LD.pasted);
        await userEvent.click(await screen.findByTestId("pairing-judge"));
        await userEvent.click(screen.getByTestId("pairing-apply"));
        expect(scouting().judge).toBeUndefined();
        expect(scouting().affSchool).toBe("Lynbrook");
    });

    it("marks what is not in the paste and leaves it to the debater", async () => {
        onDesktop(answered({ tournament: "Glenbrooks", judges: ["Dana Whitfield"] }));
        open();
        await fillFrom("Judge: Dana Whitfield");
        const row = await screen.findByTestId("pairing-tournament");
        expect(row).toHaveTextContent("Not in your paste");
        expect(row.querySelector("input")).not.toBeChecked();
        await userEvent.click(row);
        await userEvent.click(screen.getByTestId("pairing-apply"));
        expect(scouting().tournament).toBe("Glenbrooks");
    });

    it("leaves a nickname as it was typed until the debater takes the other name", async () => {
        const code = { school: "Lynbrook", code: "MN" };
        onDesktop(answered({ aff: { ...code, debaters: [{ first: "Michael", last: null }] } }));
        const mike = { ...scouting().aff, first: { first: "Mike", last: "Ng" } };
        useFlowStore.getState().setScouting({ aff: mike });
        open();
        await fillFrom("AFF Lynbrook MN\nMichael : he/him/his");
        const row = await screen.findByTestId("pairing-aff.first");
        expect(row).toHaveTextContent("Mike NgMichael NgCheck the name");
        await waitFor(() => expect(screen.getByTestId("pairing-apply")).toHaveFocus());
        await userEvent.keyboard("{Enter}");
        // Michael may be somebody else, and then it is not Mike's school either.
        expect(scouting().affSchool).toBeFalsy();
        expect(scouting().aff).toEqual(mike);

        await fillFrom("AFF Lynbrook MN\nMichael : he/him/his");
        expect(await screen.findByTestId("pairing-affSchool")).toHaveTextContent("Check the team");
        await userEvent.click(screen.getByTestId("pairing-affSchool"));
        await userEvent.click(screen.getByTestId("pairing-aff.first"));
        await userEvent.click(screen.getByTestId("pairing-apply"));
        expect(scouting().affSchool).toBe("Lynbrook");
        expect(scouting().aff.first).toEqual({ first: "Michael", last: "Ng" });
    });

    it("swaps the teams, under what the event calls the sides", async () => {
        useFlowStore.getState().loadRound(makeFlowRound({ event: "parli" }));
        onDesktop(
            answered({
                sides_known: false,
                aff: { school: "Yale", code: "AB" },
                neg: { school: "Rice", code: "CD" },
            }),
        );
        open();
        await fillFrom("Yale AB / Rice CD");
        const preview = await screen.findByTestId("pairing-preview");
        expect(preview).toHaveTextContent("does not say who is Gov and who is Opp");
        expect(screen.getByTestId("pairing-affSchool")).toHaveTextContent("Gov schoolYale");
        await userEvent.click(screen.getByTestId("pairing-swap"));
        expect(screen.getByTestId("pairing-affSchool")).toHaveTextContent("Gov schoolRice");
        await userEvent.click(screen.getByTestId("pairing-apply"));
        expect(scouting().affSchool).toBe("Rice");
        expect(scouting().neg.second.last).toBe("B");
    });

    it("keeps what was unticked across a swap, but for the teams", async () => {
        const ticked = (field: string) =>
            screen.getByTestId(`pairing-${field}`).querySelector("input")!.checked;
        const flip = PASTES.find((p) => p.sidesKnown === false && p.event === "pf")!;
        const note = "Ari Davidson (lay, hates speed)";
        useFlowStore.getState().loadRound(makeFlowRound({ event: "pf" }));
        useFlowStore.getState().setScouting({ judge: note, round: "R2, bubble" });
        onDesktop(flip.answer);
        open();
        await fillFrom(flip.pasted);
        for (const field of ["judge", "round", "affSchool"]) {
            await userEvent.click(await screen.findByTestId(`pairing-${field}`));
            expect(ticked(field)).toBe(false);
        }
        await userEvent.click(screen.getByTestId("pairing-swap"));
        expect(ticked("judge")).toBe(false);
        expect(ticked("round")).toBe(false);
        // Another school is on that row now, and nobody has turned it down.
        expect(ticked("affSchool")).toBe(true);
        await userEvent.click(screen.getByTestId("pairing-apply"));
        expect(scouting()).toMatchObject({
            judge: note,
            round: "R2, bubble",
            affSchool: "Bronx Science",
        });
    });

    it("shows a name the paste takes out, which can be left in", async () => {
        const row = async (field: string) => screen.findByTestId(`pairing-${field}`);
        useFlowStore.getState().loadRound(makeFlowRound({ event: "policy" }));
        useFlowStore.getState().setScouting({
            affSchool: "Michigan",
            aff: { first: { first: "Ana", last: "Rosen" }, second: { first: "Bo", last: "Vale" } },
        });
        const debaters = [{ first: null, last: "Lopez" }];
        onDesktop(answered({ aff: { school: "Kansas", debaters } }));
        open();
        await fillFrom("AFF Kansas Lopez");
        expect(await row("aff.first")).toHaveTextContent("Ana RosenLopez");
        expect(await row("aff.second")).toHaveTextContent("Bo ValeNo name");
        await userEvent.click(await row("aff.first"));
        await userEvent.click(screen.getByTestId("pairing-apply"));
        expect(scouting().affSchool).toBe("Kansas");
        expect(scouting().aff).toEqual({
            first: { first: "Ana", last: "Rosen" },
            second: { first: "", last: "" },
        });
    });

    describe("over two teams that are already there", () => {
        const name = (first: string, last: string) => ({ first, last });
        const wangNg = { first: name("Ana", "Wang"), second: name("Bo", "Ng") };
        const wuTan = { first: name("Cy", "Wu"), second: name("Di", "Tan") };
        const teams = () => {
            const { affSchool, aff, negSchool, neg } = scouting();
            return { affSchool, aff, negSchool, neg };
        };
        const ticked = () =>
            [...screen.getByTestId("pairing-preview").querySelectorAll("input")].map(
                (box) => box.checked,
            );

        beforeEach(() => {
            useFlowStore.getState().loadRound(makeFlowRound({ event: "pf" }));
            useFlowStore.getState().setScouting({
                affSchool: "Stuyvesant",
                aff: wangNg,
                negSchool: "Bronx Science",
                neg: wuTan,
            });
        });

        const flipped = {
            affSchool: "Bronx Science",
            aff: wuTan,
            negSchool: "Stuyvesant",
            neg: wangNg,
        };
        const read = (sides_known: boolean) =>
            answered({
                sides_known,
                aff: { school: "Bronx Science", code: "WT" },
                neg: { school: "Stuyvesant", code: "WN" },
            });

        it("moves both whole on Enter, though the paste shortens their schools", async () => {
            onDesktop(read(true));
            open();
            await fillFrom("AFF Bx Sci WT / NEG Stuy WN");
            await waitFor(() => expect(screen.getByTestId("pairing-apply")).toHaveFocus());
            expect(ticked()).toEqual(Array.from({ length: 6 }, () => true));
            await userEvent.keyboard("{Enter}");
            expect(teams()).toEqual(flipped);
        });

        it("clears the side a team left when there is nobody to put there", async () => {
            const nobody = { first: name("", ""), second: name("", "") };
            useFlowStore.getState().setScouting({ negSchool: "", neg: nobody });
            onDesktop(answered({ neg: { school: "Stuyvesant", code: "WN" } }));
            open();
            await fillFrom("You are NEG: Stuyvesant WN. Room 5");
            const row = await screen.findByTestId("pairing-affSchool");
            expect(row).toHaveTextContent("StuyvesantNo school");
            await userEvent.click(screen.getByTestId("pairing-apply"));
            expect(teams()).toEqual({ ...flipped, affSchool: "", aff: nobody });
        });

        it("leaves both as they are on Enter when it is not sure who is who", async () => {
            onDesktop(answered({ aff: { school: "Cal", code: "WN" } }));
            useFlowStore.getState().setScouting({ affSchool: "Berkeley" });
            const before = scouting();
            open();
            await fillFrom("AFF Cal WN");
            const row = await screen.findByTestId("pairing-aff.first");
            expect(row).toHaveTextContent("Ana WangWCheck the team");
            expect(ticked()).toEqual([false, false, false]);
            await userEvent.click(screen.getByTestId("pairing-apply"));
            expect(scouting()).toBe(before);
            // Nothing was taken from it, so it is there to try again.
            expect(screen.getByTestId("pairing-text")).toHaveValue("AFF Cal WN");
        });

        it("turns nobody around for a paste that names no sides, until asked", async () => {
            onDesktop(read(false));
            open();
            await fillFrom("Bronx Science WT / Stuyvesant WN");
            const preview = await screen.findByTestId("pairing-preview");
            expect(preview).toHaveTextContent("already has everything");
            await userEvent.click(screen.getByTestId("pairing-swap"));
            await userEvent.click(screen.getByTestId("pairing-apply"));
            expect(teams()).toEqual(flipped);
        });
    });

    it("cancels without changing anything, and keeps the paste", async () => {
        onDesktop(LD.answer);
        const before = scouting();
        open();
        await fillFrom(LD.pasted);
        await userEvent.click(await screen.findByTestId("pairing-cancel"));
        expect(scouting()).toBe(before);
        expect(screen.getByTestId("pairing-text")).toHaveValue(LD.pasted);
    });

    it("says so when there is nothing to change", async () => {
        onDesktop(answered({ judges: ["Dana Whitfield"] }));
        useFlowStore.getState().setScouting({ judge: "Dana Whitfield" });
        const before = scouting();
        open();
        await fillFrom("Dana Whitfield");
        expect(await screen.findByTestId("pairing-preview")).toHaveTextContent(
            "already has everything",
        );
        await userEvent.click(screen.getByTestId("pairing-apply"));
        expect(scouting()).toBe(before);
    });
});

describe("when it does not work", () => {
    it.each<[AiCode, string]>([
        ["refused", "declined to answer"],
        ["cut-off", "was cut off"],
        ["bad-key", "did not accept your key"],
        ["no-key", "Add your Anthropic key in Settings > AI"],
        ["offline", "Check your internet connection"],
    ])("%s is told with its fix, and the paste is kept", async (code, said) => {
        const port = onDesktop();
        port.answer = { ok: false, code };
        open();
        await fillFrom(LD.pasted);
        expect(await screen.findByRole("alert")).toHaveTextContent(said);
        expect(screen.getByTestId("pairing-text")).toHaveValue(LD.pasted);
        expect(screen.queryByTestId("pairing-preview")).toBeNull();
        expect(screen.getByTestId("pairing-fill")).toBeEnabled();
    });

    it("says when the text held no pairing", async () => {
        onDesktop(answered());
        open();
        await fillFrom("see everyone at dinner");
        expect(await screen.findByRole("alert")).toHaveTextContent("No pairing found");
    });

    it("does not send a whole schematic", async () => {
        const port = onDesktop();
        open();
        await fillFrom("Lynbrook VV\n".repeat(2000));
        expect(await screen.findByRole("alert")).toHaveTextContent("Paste one round");
        expect(port.calls).toEqual([]);
    });
});

describe("an answer nobody is waiting for", () => {
    it("is dropped when the dialog was closed", async () => {
        const release = heldAnswer(onDesktop(), LD.answer);
        const before = scouting();
        open();
        await fillFrom(LD.pasted);
        expect(screen.getByTestId("pairing-fill")).toHaveTextContent("Reading...");
        useFlowStore.getState().setInfoOpen(false);
        await waitFor(() => expect(screen.queryByTestId("info-panel")).toBeNull());
        release();
        useFlowStore.getState().setInfoOpen(true);
        expect(await screen.findByTestId("pairing-text")).toHaveValue("");
        expect(screen.queryByTestId("pairing-preview")).toBeNull();
        expect(scouting()).toBe(before);
    });

    it("is dropped when it was cancelled", async () => {
        const release = heldAnswer(onDesktop(), LD.answer);
        open();
        await fillFrom(LD.pasted);
        await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
        release();
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(screen.queryByTestId("pairing-preview")).toBeNull();
        expect(screen.getByTestId("pairing-fill")).toBeEnabled();
    });

    it("is dropped when another round is open", async () => {
        const release = heldAnswer(onDesktop(), LD.answer);
        open();
        await fillFrom(LD.pasted);
        useFlowStore.getState().loadRound(makeFlowRound({ event: "ld" }));
        useFlowStore.getState().setInfoOpen(true);
        await waitFor(() => expect(screen.getByTestId("pairing-text")).toHaveValue(""));
        release();
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(screen.queryByTestId("pairing-preview")).toBeNull();
    });
});
