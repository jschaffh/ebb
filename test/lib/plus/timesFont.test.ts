import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { configFromState, toAppConfig } from "@/lib/config/configFile";
import { fontCssVar, FONTS } from "@/lib/fonts/registry";
import { useFlowStore } from "@/lib/store/useFlowStore";

describe("Times New Roman as a flow font", () => {
    it("is in the list as a serif", () => {
        expect(FONTS.find((f) => f.id === "times")).toMatchObject({
            label: "Times New Roman",
            category: "serif",
        });
    });

    it("goes out to the config file by name and comes back", () => {
        const file = configFromState({ ...useFlowStore.getState(), flowFont: "times" });
        expect(file.flow_font).toBe("Times New Roman");
        expect(toAppConfig(JSON.parse(JSON.stringify(file))).flowFont).toBe("times");
        expect(toAppConfig({ flow_font: "times new roman" }).flowFont).toBe("times");
    });

    it("names the computer's own copy, with stand-ins of the same widths", () => {
        const css = readFileSync(join(process.cwd(), "src/app/plus.css"), "utf8");
        expect(fontCssVar("times")).toBe("var(--font-times)");
        expect(css).toContain(
            '--font-times: "Times New Roman", Times, "Liberation Serif", Tinos, serif;',
        );
    });
});
