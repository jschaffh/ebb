import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import AiSettings from "@/components/plus/AiSettings";
import { useFlowStore } from "@/lib/store/useFlowStore";

import { heldAnswer, offDesktop, onDesktop } from "./aiDesktop";

const KEY = "sk-ant-secret-0123456789";
const plus = () => useFlowStore.getState().plus;

afterEach(offDesktop);

describe("the AI page", () => {
    it("shows a switch and what it agrees to, and asks the shell nothing while off", async () => {
        const port = onDesktop();
        useFlowStore.getState().setPlus({ aiEnabled: false });
        render(<AiSettings />);
        const terms = screen.getByTestId("ai-terms");
        expect(terms).toHaveTextContent("with your own key");
        expect(terms).toHaveTextContent("Nothing is sent until you press a button");
        expect(terms).toHaveTextContent("including what a partner typed");
        expect(terms).toHaveTextContent("Many tournaments restrict AI during rounds");
        expect(screen.queryByTestId("ai-test")).toBeNull();
        expect(port.calls).toEqual([]);

        await userEvent.click(screen.getByTestId("ai-enabled-toggle"));
        expect(plus().aiEnabled).toBe(true);
        expect(await screen.findByTestId("ai-test")).toBeInTheDocument();
        // Opening the page looks for a key on this computer and goes no further.
        expect(port.calls.map((c) => c.op)).toEqual(["keys"]);
    });

    it("takes a key and never shows it again", async () => {
        const port = onDesktop();
        port.saved.clear();
        const { container } = render(<AiSettings />);
        const field = await screen.findByTestId("ai-key");
        expect(field).toHaveAttribute("type", "password");
        await userEvent.type(field, `${KEY}{Enter}`);

        expect(await screen.findByTestId("ai-key-saved")).toHaveTextContent("Key saved");
        expect(port.saved.get("anthropic")).toBe(KEY);
        expect(container.innerHTML).not.toContain(KEY);
        expect(JSON.stringify(useFlowStore.getState().plus)).not.toContain(KEY);
        expect(JSON.stringify({ ...window.localStorage })).not.toContain(KEY);

        await userEvent.click(screen.getByTestId("ai-key-replace"));
        expect(screen.getByTestId("ai-key")).toHaveValue("");
        await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
        expect(port.saved.get("anthropic")).toBe(KEY);

        await userEvent.click(screen.getByTestId("ai-key-remove"));
        expect(await screen.findByTestId("ai-key")).toBeInTheDocument();
        expect(port.saved.size).toBe(0);
    });

    it("keeps what was typed when a key is refused, and says what to do", async () => {
        const port = onDesktop();
        port.saved.clear();
        port.saveKey = async () => ({ ok: false, code: "bad-key" });
        render(<AiSettings />);
        await userEvent.type(await screen.findByTestId("ai-key"), "half a key{Enter}");
        expect(await screen.findByRole("alert")).toHaveTextContent("Copy the whole key");
        expect(screen.getByTestId("ai-key")).toHaveValue("half a key");
    });

    it("keeps a key and a model for each provider", async () => {
        const port = onDesktop();
        port.saved.clear();
        port.saved.set("openrouter", "sk-or");
        useFlowStore.getState().setPlus({ aiProvider: "openrouter" });
        render(<AiSettings />);
        expect(await screen.findByTestId("ai-key-saved")).toBeInTheDocument();
        expect(screen.getByText(/openrouter\.ai\/settings\/keys/)).toBeInTheDocument();
        const model = screen.getByTestId("ai-model");
        expect(model).toHaveValue("");
        await userEvent.type(model, "qwen/qwen-9{Enter}");
        expect(plus().aiModels).toEqual({
            anthropic: "claude-opus-5-6",
            openrouter: "qwen/qwen-9",
        });
    });

    it("offers three models, then all of the provider's when asked", async () => {
        const port = onDesktop();
        port.list = {
            ok: true,
            value: [
                { id: "claude-opus-5-6", name: "Claude Opus 5.6" },
                { id: "claude-next", name: "Claude Next" },
            ],
        };
        render(<AiSettings />);
        const model = screen.getByTestId("ai-model");
        expect(model).toHaveValue("claude-opus-5-6");
        await userEvent.click(model);
        const shown = async () =>
            (await screen.findAllByRole("option")).map((option) => option.textContent);
        expect(await shown()).toEqual([
            "Claude Opus 5.6claude-opus-5-6Default",
            "Claude Sonnet 5.6claude-sonnet-5-6Cheaper",
            "Claude Haiku 5.5claude-haiku-5-5Cheapest",
        ]);
        expect(port.calls.map((c) => c.op)).not.toContain("models");

        await userEvent.click(screen.getByRole("option", { name: /Haiku/ }));
        expect(plus().aiModels.anthropic).toBe("claude-haiku-5-5");

        await userEvent.click(screen.getByTestId("ai-models-load"));
        expect(await screen.findByRole("status")).toHaveTextContent("2 models from Anthropic");
        // The name finds one as well as the id does.
        await userEvent.clear(model);
        await userEvent.type(model, "next claude");
        expect(await shown()).toEqual(["Claude Nextclaude-next"]);
    });

    it("refuses what is not an id, and an emptied field is the default again", async () => {
        onDesktop();
        useFlowStore.getState().setPlus({
            aiModels: { anthropic: "claude-haiku-5-5", openrouter: "" },
        });
        render(<AiSettings />);
        const model = screen.getByTestId("ai-model");
        await userEvent.clear(model);
        await userEvent.type(model, "no such model");
        await userEvent.tab();
        expect(await screen.findByRole("alert")).toHaveTextContent("not a model id");
        expect(plus().aiModels.anthropic).toBe("claude-haiku-5-5");
        await userEvent.clear(model);
        await userEvent.tab();
        expect(plus().aiModels.anthropic).toBe("claude-opus-5-6");
        expect(model).toHaveValue("claude-opus-5-6");
        expect(screen.queryByRole("alert")).toBeNull();
    });

    it("does not take a key for a model, or leave it on the screen", async () => {
        const port = onDesktop({ ready: true });
        const saved: string[] = [];
        const stop = useFlowStore.subscribe((s) => saved.push(JSON.stringify(s.plus)));
        const { container } = render(<AiSettings />);
        const model = screen.getByTestId("ai-model");
        for (const start of [0, "claude-opus-5-6".length]) {
            // Over the model that is there, or after it.
            await userEvent.type(model, KEY, {
                initialSelectionStart: start,
                initialSelectionEnd: "claude-opus-5-6".length,
            });
            expect((model as HTMLInputElement).value).toContain(KEY);
            await userEvent.click(screen.getByTestId("ai-test"));
            expect(await screen.findByRole("alert")).toHaveTextContent("That is an API key");
            expect(model).toHaveValue("claude-opus-5-6");
        }
        stop();
        await waitFor(() => expect(port.calls.filter((c) => c.op === "ask")).toHaveLength(2));
        for (const text of [container.innerHTML, JSON.stringify(port.calls), ...saved]) {
            expect(text).not.toContain(KEY);
        }
    });

    it("saves the model that was picked, and not the search that found it", async () => {
        onDesktop();
        const saves: string[] = [];
        const stop = useFlowStore.subscribe((s) => saves.push(s.plus.aiModels.anthropic));
        render(<AiSettings />);
        const model = screen.getByTestId("ai-model");
        for (const picked of ["claude-opus-5-6", "claude-haiku-5-5"]) {
            await userEvent.clear(model);
            await userEvent.type(model, picked.split("-")[1]);
            await screen.findByRole("option");
            await userEvent.keyboard("{ArrowDown}{Enter}");
            expect(model).toHaveValue(picked);
            expect(plus().aiModels.anthropic).toBe(picked);
        }
        stop();
        expect(saves).not.toContain("opus");
        expect(saves).not.toContain("haiku");
    });

    it("tests the model just typed, on the first click", async () => {
        const port = onDesktop({ ready: true });
        render(<AiSettings />);
        const model = screen.getByTestId("ai-model");
        await userEvent.clear(model);
        await userEvent.type(model, "claude-opus-5-5");
        await userEvent.click(screen.getByTestId("ai-test"));
        expect(await screen.findByTestId("ai-test-ok")).toHaveTextContent(
            "It works. claude-opus-5-5 answered.",
        );
        const asked = port.calls.filter((c) => c.op === "ask").map((c) => c.model);
        expect(asked).toEqual(["claude-opus-5-5"]);
    });

    it("shows a result only beside the model it is about", async () => {
        const release = heldAnswer(onDesktop(), { ready: true });
        render(<AiSettings />);
        const choose = (id: string) =>
            act(() =>
                useFlowStore
                    .getState()
                    .setPlus({ aiModels: { ...plus().aiModels, anthropic: id } }),
            );
        await userEvent.click(screen.getByTestId("ai-test"));
        choose("claude-haiku-5-5");
        release();
        await waitFor(() => expect(screen.getByTestId("ai-test")).toBeEnabled());
        expect(screen.queryByTestId("ai-test-ok")).toBeNull();
        choose("claude-opus-5-6");
        expect(screen.getByTestId("ai-test-ok")).toHaveTextContent("claude-opus-5-6 answered");
    });

    it("tests the connection, and forgets the result when the key changes", async () => {
        const port = onDesktop({ ready: true });
        render(<AiSettings />);
        await userEvent.click(await screen.findByTestId("ai-test"));
        expect(await screen.findByTestId("ai-test-ok")).toHaveTextContent(
            "It works. claude-opus-5-6 answered.",
        );
        await userEvent.click(screen.getByTestId("ai-key-remove"));
        await waitFor(() => expect(screen.queryByTestId("ai-test-ok")).toBeNull());

        await userEvent.click(screen.getByTestId("ai-test"));
        // Already in Settings, so it does not send the debater there.
        expect(await screen.findByRole("alert")).toHaveTextContent("Add your Anthropic key.");
        expect(port.calls.filter((c) => c.op === "ask")).toHaveLength(2);
    });
});
