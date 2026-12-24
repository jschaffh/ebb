import { describe, expect, it } from "vitest";

import {
    contrast,
    hueOf,
    isDark,
    mix,
    parseHexColor,
    quieter,
    readable,
    settledHexColor,
    worstContrast,
} from "@/lib/plus/color";

describe("theme color math", () => {
    it("measures contrast as WCAG does", () => {
        expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
        expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
        expect(contrast("#1d4ed8", "#1d4ed8")).toBe(1);
        expect(contrast("#ffffff", "#c0271f")).toBe(contrast("#c0271f", "#ffffff"));
    });

    it("mixes from one color to the other", () => {
        expect(mix("#000000", "#ffffff", 0)).toBe("#000000");
        expect(mix("#000000", "#ffffff", 1)).toBe("#ffffff");
        expect(mix("#102030", "#304050", 0.5)).toBe("#203040");
    });

    it("tells a surface that wants light ink from one that wants dark", () => {
        expect(isDark("#111113")).toBe(true);
        expect(isDark("#fdf7e8")).toBe(false);
        expect(isDark("#fde047")).toBe(false);
    });

    it("leaves an ink that already reads alone", () => {
        expect(readable("#1d4ed8", ["#ffffff", "#fdf7e8"])).toBe("#1d4ed8");
    });

    it("finds a shade that reads, on light and on dark, and keeps its hue", () => {
        for (const [ink, surface] of [
            ["#7da2ff", "#ffffff"],
            ["#1d4ed8", "#111113"],
            ["#2f9e44", "#fde047"],
            ["#ffd166", "#ffffff"],
        ]) {
            const shade = readable(ink, [surface]);
            expect(contrast(shade, surface)).toBeGreaterThanOrEqual(4.5);
            const turned = Math.abs(hueOf(shade).hue - hueOf(ink).hue);
            expect(Math.min(turned, 360 - turned)).toBeLessThan(12);
        }
    });

    it("gives the least bad ink when the surfaces want opposite ones", () => {
        const surfaces = ["#ffffff", "#000000"];
        const best = worstContrast(readable("#ff0000", surfaces), surfaces);
        expect(best).toBeGreaterThan(worstContrast("#ffffff", surfaces));
        expect(best).toBeGreaterThan(4);
    });

    it("never quiets text past what still reads", () => {
        for (const surfaces of [["#ffffff"], ["#111113"], ["#808080"]]) {
            const ink = readable("#777777", surfaces);
            expect(worstContrast(quieter(ink, surfaces), surfaces)).toBeGreaterThanOrEqual(4.5);
        }
    });

    it("reads a color however it was typed", () => {
        expect(parseHexColor("#1D4ED8")).toBe("#1d4ed8");
        expect(parseHexColor(" 1d4ed8 ")).toBe("#1d4ed8");
        expect(parseHexColor("#0fa")).toBe("#00ffaa");
        expect(parseHexColor("#12")).toBeNull();
        expect(parseHexColor("#1d4ed80")).toBeNull();
        expect(parseHexColor("blue")).toBeNull();
        expect(parseHexColor("")).toBeNull();
    });

    it.each([
        ["#0a7d3c", "#0a7d3c"],
        ["#0a7d3c0", "#0a7d3c"],
        ["0A7D3C;", "#0a7d3c"],
        [" #0a7d3cff", "#0a7d3c"],
        ["#0fa;", "#00ffaa"],
        // Each of these could still become another color.
        ["#0fa", null],
        ["#0fa1", null],
        ["#0fa1b", null],
        ["#12;", null],
        ["", null],
    ])("knows whether typing more can change %j", (text, color) => {
        expect(settledHexColor(text)).toBe(color);
    });
});
