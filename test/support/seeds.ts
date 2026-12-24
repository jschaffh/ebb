/** Random tests, one seed at a time, in a run as long as it is asked to be. */

import { expect, vi } from "vitest";

/**
 * Has every seed worked through. A long run says which of all its seeds fail, and a
 * short one stops at the first with all there is to know about it. The seeds in `known`
 * have each found something once, and are worked through as well unless `FROM` is set.
 */
export async function everySeed(
    from: number,
    count: number,
    work: (seed: number) => Promise<void>,
    known: readonly number[] = [],
): Promise<void> {
    const failed: string[] = [];
    const seeds = Array.from({ length: count }, (_, i) => from + i);
    for (const seed of process.env.FROM ? seeds : [...seeds, ...known]) {
        try {
            await work(seed);
        } catch (error) {
            if (count < 100) throw error;
            failed.push(`seed ${seed}: ${String(error).split("\n")[0]}`);
            vi.clearAllTimers();
        }
    }
    expect(failed).toEqual([]);
}
