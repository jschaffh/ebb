/**
 * The themes as command palette entries. They come from a list a debater edits,
 * so they live outside ebb's static registry, as the speeches do. ebb's own
 * light, dark and system are commands already and are not repeated here.
 */

import { allThemes, type CustomThemes } from "./themes";

export interface ThemeCommandHit {
    themeId: string;
    label: string;
}

export function themeCommands(themes: CustomThemes): ThemeCommandHit[] {
    return allThemes(themes).map(({ id, theme }) => ({
        themeId: id,
        label: `Theme: ${theme.name}`,
    }));
}
