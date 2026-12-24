/** A fake CardMirror behind the shell command, for what asks through the real port. */

import type { DocChange } from "@/lib/bridge/liveDoc";

import type { FakeCardMirror } from "./fakeCardMirror";

const WIRE: Record<string, string> = { "no-doc": "no-speech-doc" };

/** Answers `invoke` the way the shell does, from the fake. */
export function shellOver(fake: FakeCardMirror) {
    return async (command: string, args?: Record<string, unknown>): Promise<unknown> => {
        if (command !== "cardmirror_live") return { ok: true };
        const { route, body } = args as { route: string; body: Record<string, unknown> };
        if (route === "hello") {
            const hello = await fake.hello();
            if (hello.ok) return { ok: true, live: 1, features: ["sync"], run: hello.run };
            if (hello.problem === "closed") throw "not-running";
            return { ok: false, error: "no-route" };
        }
        if (route === "watch") {
            const watched = await fake.watch(
                (body.rev as number | undefined) ?? null,
                body.wait as number,
            );
            if (!watched.ok) {
                if (watched.problem === "closed") throw "not-running";
                return { ok: false, error: "no-speech-doc" };
            }
            const { rev, doc } = watched;
            return doc ? { ok: true, rev, doc, lines: watched.lines } : { ok: true, rev };
        }
        const applied = await fake.apply(
            body.doc as string,
            body.call as string,
            body.changes as DocChange[],
            body.undo as boolean,
        );
        if (applied.ok) return applied;
        if (applied.refused === null) throw "timeout";
        const { refused, at } = applied;
        return { ok: false, error: WIRE[refused] ?? refused, at };
    };
}
