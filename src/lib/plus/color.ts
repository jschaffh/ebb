/**
 * The color math a theme is derived with. Every function takes and returns
 * `#rrggbb`, so what a test measures is exactly what reaches the screen.
 */

type Triple = [number, number, number];

const channels = (hex: string): Triple => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
];

const toHex = (rgb: Triple): string =>
    `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

/** The color a debater typed: with or without the hash, and the short form too. */
export function parseHexColor(text: string): string | null {
    const digits = text.trim().replace(/^#/, "").toLowerCase();
    if (/^[0-9a-f]{6}$/.test(digits)) return `#${digits}`;
    if (/^[0-9a-f]{3}$/.test(digits)) return `#${digits.replace(/./g, "$&$&")}`;
    return null;
}

/**
 * The color at the front of what a debater is typing, once typing more cannot
 * change it. Three digits may be the start of six, so they are only settled by
 * something after them that is not a digit.
 */
export function settledHexColor(text: string): string | null {
    const settled = /^\s*#?([0-9a-f]{6}|[0-9a-f]{3}(?![0-9a-f]|$))/i.exec(text);
    return settled && parseHexColor(settled[1]);
}

/** `amount` of the way from one color to the other. */
export function mix(from: string, to: string, amount: number): string {
    const b = channels(to);
    return toHex(channels(from).map((v, i) => v + (b[i] - v) * amount) as Triple);
}

// --- Contrast ----------------------------------------------------------------

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const fromLinear = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

const linear = (hex: string): Triple => channels(hex).map((v) => toLinear(v / 255)) as Triple;

/** WCAG relative luminance, 0 for black to 1 for white. */
export function luminance(hex: string): number {
    const [r, g, b] = linear(hex);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: string, b: string): number {
    const [x, y] = [luminance(a), luminance(b)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** The contrast of an ink on whichever surface it reads worst on. */
export function worstContrast(ink: string, surfaces: readonly string[]): number {
    return Math.min(...surfaces.map((s) => contrast(ink, s)));
}

/** Whether a surface takes light ink better than dark. */
export function isDark(hex: string): boolean {
    return contrast(hex, "#ffffff") > contrast(hex, "#000000");
}

// --- Finding a shade that reads ------------------------------------------------

/** OKLab, so a color darkened or lightened keeps the hue a debater picked. */
function toOklab(hex: string): Triple {
    const [r, g, b] = linear(hex);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
        0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
}

function fromOklab([L, a, b]: Triple): Triple {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
}

/** The hue at a new lightness, with only as much of its color as a screen can show. */
function atLightness([, a, b]: Triple, L: number): string {
    for (let keep = 1; keep > 0; keep -= 0.05) {
        const rgb = fromOklab([L, a * keep, b * keep]);
        if (rgb.every((v) => v >= -0.0005 && v <= 1.0005)) {
            return toHex(rgb.map((v) => 255 * fromLinear(Math.min(1, Math.max(0, v)))) as Triple);
        }
    }
    return L > 0.5 ? "#ffffff" : "#000000";
}

/** Hue in degrees and how much of it there is, for telling a blue from a green. */
export function hueOf(hex: string): { hue: number; chroma: number } {
    const [, a, b] = toOklab(hex);
    return { hue: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360, chroma: Math.hypot(a, b) };
}

const STEP = 0.01;

/**
 * The nearest shade of `ink` that reads on every surface given, which is `ink`
 * itself when it already does. Surfaces that need opposite inks have no answer,
 * and get the shade that reads least badly.
 */
export function readable(ink: string, surfaces: readonly string[], min = 4.5): string {
    if (worstContrast(ink, surfaces) >= min) return ink;
    const lab = toOklab(ink);
    let best = ink;
    for (let shift = STEP; shift <= 1; shift += STEP) {
        for (const L of [lab[0] - shift, lab[0] + shift]) {
            if (L < 0 || L > 1) continue;
            const shade = atLightness(lab, L);
            const ratio = worstContrast(shade, surfaces);
            if (ratio >= min) return shade;
            if (ratio > worstContrast(best, surfaces)) best = shade;
        }
    }
    for (const end of ["#000000", "#ffffff"]) {
        if (worstContrast(end, surfaces) > worstContrast(best, surfaces)) best = end;
    }
    return best;
}

/** Text a step quieter than `ink`, no quieter than still reads on every surface. */
export function quieter(ink: string, surfaces: readonly string[], most = 0.42): string {
    for (let amount = most; amount > 0; amount -= 0.02) {
        const shade = mix(ink, surfaces[0], amount);
        if (worstContrast(shade, surfaces) >= 4.5) return shade;
    }
    return ink;
}
