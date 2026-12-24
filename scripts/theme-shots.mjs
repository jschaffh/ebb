/**
 * Screenshots of every theme on a sheet that wears every mark ebb draws.
 *
 * Run it after taking an ebb release. A mark ebb has since added, or a surface it
 * has recolored, is white or unreadable in the dark themes here until
 * `src/app/plus.css` covers it, and looking is the only thing that finds that.
 *
 *     npm run dev
 *     node scripts/theme-shots.mjs <out dir> [url] [only these themes, by id]
 *
 * Playwright is not a dependency of the app. Install it globally, with Chromium,
 * and point NODE_PATH at `npm root -g`.
 */

import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");

const [out = "theme-shots", url = "http://localhost:3000", ...only] = process.argv.slice(2);
mkdirSync(out, { recursive: true });

const OCEAN = {
    name: "Ocean",
    colors: {
        background: "#062b36",
        panel: "#0b3a48",
        text: "#e3f4f7",
        sheet: "#ffffff",
        sheetText: "#10252b",
        aff: "#5fd0ff",
        neg: "#ff9e80",
        accent: "#ffd166",
    },
};

/** ebb's own looks are its `theme` setting; the rest are ids under `plus`. */
const EBB = { light: "light", dark: "dark" };
const THEMES = ["light", "snow", "paper", "cream", "sky", "mist", "slate", "midnight", "dark"];
/** The themes whose other screens are worth looking at: one light, one dark, one mixed. */
const IN_FULL = ["cream", "midnight", "ocean"];

/** One mark to a row, across every speech, so a gap in the CSS has a place to show. */
const source = { app: "cardmirror", token: "t", key: "k", doc: "d", docName: "1AC.docx" };
const SPEECHES = [0, 1, 2, 3, 4, 5, 6];
const ROWS = [
    ["Plain text on both sides", {}],
    ["Bold", { bold: true }],
    ["Highlighted", { highlight: true }],
    ["A card", { card: true }],
    ["Highlighted card, grouped", { highlight: true, card: true, group: true }],
    ["Grouped", { group: true }],
    ["Kicked", { kicked: true }],
    ["Highlighted and kicked", { highlight: true, kicked: true }],
    ["Extended", { extended: true }],
    ["Starred", { starred: true }],
    ["Starred and highlighted", { starred: true, highlight: true }],
    ["Dropped", { dropped: true }],
    ["Dropped and highlighted", { dropped: true, highlight: true }],
    ["An impact", { impact: true }],
    ["A block", { kind: "block" }],
    ["An analytic", { kind: "analytic" }],
    ["Linked to a document", { source, card: true }],
    ["Linked and highlighted", { source, highlight: true }],
];

function markUp(round) {
    for (const sheet of round.sheets) {
        if (sheet.kind === "cx") continue;
        sheet.data = ROWS.map(([text]) => SPEECHES.map(() => text));
        sheet.meta = Object.fromEntries(
            ROWS.flatMap(([, marks], row) =>
                SPEECHES.map((col) => [`${row},${col}`, { ...marks }]),
            ),
        );
    }
    round.scouting.decision = {
        ...round.scouting.decision,
        rfd: "# Decision\n\nI vote **neg** on the [disad](https://example.com).\n\n- It turns case\n- `1%` risk",
    };
}

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await context.newPage();
page.on("pageerror", (e) => console.error("page error:", e.message));
page.on("console", (m) => m.type() === "error" && console.error("console:", m.text()));

// The flow is made by the app and only then filled, so its file is whatever this
// version of ebb writes.
await page.goto(url);
await page.getByTestId("start-screen").waitFor();
await page.keyboard.press("n");
await page.getByTestId("new-flow-policy").click();
await page.getByTestId("new-flow-name").press("Enter");
await page.getByTestId("hot-grid").first().waitFor();
await page.waitForFunction(() => localStorage.getItem("ebb-dev-flow-files")?.includes(".ebb"));
await page.waitForTimeout(1500);
const files = await page.evaluate(() => JSON.parse(localStorage.getItem("ebb-dev-flow-files")));
const [path] = Object.keys(files);
const file = JSON.parse(files[path]);
markUp(file.round);
files[path] = JSON.stringify(file);

async function wear(theme) {
    await page.goto(url);
    await page.getByTestId("start-screen").waitFor();
    await page.evaluate(
        ([files, theme, ebb, ocean]) => {
            localStorage.setItem("ebb-dev-flow-files", JSON.stringify(files));
            const settings = JSON.parse(localStorage.getItem("ebb-display-settings") ?? "{}");
            settings.theme = ebb[theme] ?? "light";
            settings.rfdOpen = false;
            settings.plus = {
                ...settings.plus,
                theme: ebb[theme] ? null : theme,
                themes: { ocean },
            };
            localStorage.setItem("ebb-display-settings", JSON.stringify(settings));
        },
        [files, theme, EBB, OCEAN],
    );
}

const shot = async (name) => {
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(out, `${name}.png`) });
};

async function openFlow() {
    await page.goto(`${url}/flow/?path=${encodeURIComponent(path)}`);
    await page.getByTestId("hot-grid").first().waitFor();
    await page.locator("td.flow-highlight").first().waitFor();
}

const cell = (text, nth = 0) => page.locator("td", { hasText: text }).nth(nth);

for (const theme of only.length ? only : [...THEMES, "ocean"]) {
    await wear(theme);
    await openFlow();
    await cell("Bold", 1).click();
    await shot(`${theme}-flow`);
    if (!IN_FULL.includes(theme)) continue;

    await cell("Grouped", 1).click();
    await cell("Starred", 2).click({ modifiers: ["Shift"] });
    await shot(`${theme}-range`);
    await cell("Bold", 1).click({ button: "right" });
    await page.locator(".htContextMenu").first().waitFor();
    await shot(`${theme}-menu`);
    await page.keyboard.press("Escape");
    await cell("Highlighted", 0).dblclick();
    await shot(`${theme}-editing`);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+j");
    await page.locator(".cm-editor").waitFor();
    await shot(`${theme}-rfd`);
    await page.keyboard.press("Control+j");
    await page.keyboard.press("Control+Shift+p");
    await page.getByTestId("search-palette-input").fill(">theme");
    await shot(`${theme}-palette`);
    await page.keyboard.press("Escape");
    await page.getByTestId("settings-btn").click();
    await shot(`${theme}-settings`);
    await page.getByTestId("settings-close").click();
    await page.getByTestId("view-tab-decision").click();
    await page.getByTestId("decision-view").waitFor();
    await shot(`${theme}-decision`);
    await page.getByTestId("view-tab-flow").click();
    await page.emulateMedia({ media: "print" });
    await shot(`${theme}-print`);
    await page.emulateMedia({ media: "screen" });
    await page.goto(url);
    await page.getByTestId("start-screen").waitFor();
    await shot(`${theme}-start`);
}

await browser.close();
