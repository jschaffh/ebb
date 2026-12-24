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
        "x".repeat(128),
        `~${"x".repeat(127)}`,
    ])("may be %s", (id) => {
        expect(kept(id)).toBe(true);
    });

    it.each(["x", "~", "~/etc", "~~a/b", "a~b", "../../etc", "two words", "a\nb", "x".repeat(129)])(
        "may not be %j",
        (id) => {
            expect(resolveAiModels({ anthropic: id, openrouter: id })).toEqual(DEFAULT_AI_MODELS);
        },
    );
});
