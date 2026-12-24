import { describe, expect, it } from "vitest";

import { DEFAULT_AI_MODELS, resolveAiModels } from "@/lib/plus/ai/settings";

/** The Rust tests hold `is_model_id` to the same ids. */
describe("a model id", () => {
    const kept = (id: string) => resolveAiModels({ openrouter: id }).openrouter === id;

    it.each([
        "claude-opus-5-6",
        "qwen/qwen-9:free",
        "~anthropic/claude-opus-latest",
        "o3",
        "vendor/multi-task-7b",
        "x".repeat(128),
        `~${"x".repeat(127)}`,
    ])("may be %s", (id) => {
        expect(kept(id)).toBe(true);
    });

    it.each([
        "x",
        "~",
        "~/etc",
        "~~a/b",
        "a~b",
        "../../etc",
        "two words",
        "a\nb",
        "x".repeat(129),
        // A key, alone or pasted into the id that was there.
        "sk-ant-api03-Ab1_xyAA",
        "sk-or-v1-0123456789",
        "sk-test-0123456789",
        "claude-opus-5-6sk-ant-api03-Ab1_xyAA",
        "qwen/sk-or-v1-0123456789qwen-9",
    ])("may not be %j", (id) => {
        expect(resolveAiModels({ anthropic: id, openrouter: id })).toEqual(DEFAULT_AI_MODELS);
    });
});
