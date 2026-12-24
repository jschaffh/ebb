import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Decided, SyncWord } from "@/lib/collab/syncWord";
import { Sharing, type Turn } from "@/lib/speech/sharing";
import { hostFlow, joinFlow } from "@/lib/speech/syncMemory";

/**
 * Several computers on one flow, which here are one page with one memory. So each
 * has a flow id of its own for remembering who hosts it, and that is all it is for.
 */
class Room {
    readonly all = new Map<string, Sharing>();
    /** What was said, by who to. */
    readonly said: [from: string, to: string, word: SyncWord][] = [];

    join(id: string, { guest = false } = {}): Sharing {
        const one = new Sharing();
        this.all.set(id, one);
        (guest ? joinFlow : hostFlow)(`flow-${id}`);
        one.about(`flow-${id}`, () => true);
        one.connected({
            me: id,
            roundId: `flow-${id}`,
            send: (to, word) => {
                this.said.push([id, to, word]);
                this.all.get(to)?.heard(id, structuredClone(word));
            },
        });
        return one;
    }

    /** Connects the first to each of the others, who are not connected to each other. */
    link(hub: string, ...spokes: string[]): void {
        const partner = (id: string, editor = true) => ({ id, name: `${id}'s name`, editor });
        this.all.get(hub)!.partners(spokes.map((id) => partner(id)));
        for (const id of spokes) this.all.get(id)!.partners([partner(hub)]);
        for (const id of spokes) {
            this.all.get(hub)!.met(id);
            this.all.get(id)!.met(hub);
        }
    }

    turns(doc = "room"): Record<string, string> {
        const say = (turn: Turn) => (turn.is === "theirs" ? `by ${turn.by}` : turn.is);
        return Object.fromEntries([...this.all].map(([id, one]) => [id, say(one.turn(doc))]));
    }
}

let room: Room;
beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
    room = new Room();
});
afterEach(() => void vi.useRealTimers());

const DECIDED: Decided = {
    speech: "block",
    style: {
        numbers: {
            argNumbering: "automatic",
            argMarker: "",
            extensionMarker: "",
            number2acAnswers: true,
            numberBlockAnswers: true,
            label1arExtensions: false,
            labelBlockExtensions: false,
        },
        headings: "number",
        numberLine: "own",
        afterNumber: "[xxx]",
        speechName: "2NC",
    },
    pages: ["p1"],
    out: [],
    left: ["l1"],
    gone: [],
    names: {},
};

describe("with nobody to share the work with", () => {
    it("is this computer's, whatever else is true", () => {
        const alone = new Sharing();
        expect(alone.turn("room")).toEqual({ is: "mine", shared: false });
        alone.about("flow", () => false);
        expect(alone.turn("room")).toEqual({ is: "mine", shared: false });
    });

    it("is this computer's when each has a doc of its own", () => {
        const a = room.join("a");
        const b = room.join("b", { guest: true });
        room.link("a", "b");
        a.ask(null);
        b.ask(null);
        expect(a.turn(undefined)).toEqual({ is: "mine", shared: false });
        expect(b.turn(undefined)).toEqual({ is: "mine", shared: false });
    });
});

describe("two computers on one doc", () => {
    it.each([
        ["a", "b"],
        ["b", "a"],
    ])("leave it to whoever turned it on first: %s", (first, second) => {
        room.join("a");
        room.join("b", { guest: true });
        room.link("a", "b");
        room.all.get(first)!.ask("room");
        room.all.get(second)!.ask("room");
        expect(room.turns()).toEqual({ [first]: "mine", [second]: `by ${first}'s name` });
    });

    it("hand it on when the one that has it stops, and not back when it starts again", () => {
        const a = room.join("a");
        const b = room.join("b", { guest: true });
        room.link("a", "b");
        a.ask("room");
        b.ask("room");
        a.ask(null);
        expect(b.turn("room").is).toBe("mine");
        a.ask("room");
        expect(room.turns()).toEqual({ a: "by b's name", b: "mine" });
    });

    it("never have it at once while the guest waits to hear", () => {
        const b = room.join("b", { guest: true });
        room.join("a");
        room.link("a", "b");
        // Said, and not heard back yet.
        room.all.get("a")!.heard = () => {};
        b.ask("room");
        expect(b.turn("room").is).toBe("waiting");
    });

    it("hand on what was decided along with it", () => {
        const a = room.join("a");
        const b = room.join("b", { guest: true });
        room.link("a", "b");
        a.ask("room", DECIDED);
        b.ask("room");
        expect(b.turn("room")).toMatchObject({ is: "theirs", decided: DECIDED });
        // And only the one that is syncing has a say in it.
        b.ask("room", { ...DECIDED, pages: [] });
        expect(b.turn("room")).toMatchObject({ is: "theirs", decided: DECIDED });
    });

    it("each sync their own when they are on two docs", () => {
        const a = room.join("a");
        const b = room.join("b", { guest: true });
        room.link("a", "b");
        a.ask("2nc");
        b.ask("1nr");
        expect(a.turn("2nc").is).toBe("mine");
        expect(b.turn("1nr").is).toBe("mine");
    });
});

describe("somebody who cannot change the flow", () => {
    it("is never picked, though they asked first", () => {
        const a = room.join("a");
        const b = room.join("b", { guest: true });
        room.link("a", "b");
        a.partners([{ id: "b", name: "b's name", editor: false }]);
        b.ask("room");
        expect(b.turn("room").is).toBe("waiting");
        a.ask("room");
        expect(room.turns()).toEqual({ a: "mine", b: "by a's name" });
    });
});

describe("a link that drops", () => {
    it("has the guest wait and the host go on", () => {
        const a = room.join("a");
        const b = room.join("b", { guest: true });
        room.link("a", "b");
        b.ask("room");
        a.ask("room");
        expect(room.turns()).toEqual({ a: "by b's name", b: "mine" });
        a.partners([]);
        b.partners([]);
        expect(room.turns()).toEqual({ a: "mine", b: "lost" });
        room.link("a", "b");
        expect(room.turns()).toEqual({ a: "mine", b: "by a's name" });
    });

    it("lets the guest go on when told to, and the two still agree when it is back", () => {
        const a = room.join("a");
        const b = room.join("b", { guest: true });
        room.link("a", "b");
        a.ask("room");
        b.ask("room");
        a.partners([]);
        b.partners([]);
        b.takeOver();
        expect(b.turn("room").is).toBe("mine");
        room.link("a", "b");
        expect(Object.values(room.turns()).toSorted()).toEqual(["by a's name", "mine"]);
    });

    it("has a flow that was shared before wait for its host after a restart", () => {
        const b = new Sharing();
        joinFlow("flow-b");
        b.about("flow-b", () => true);
        b.ask("room");
        expect(b.turn("room").is).toBe("lost");
        hostFlow("flow-b");
        expect(b.turn("room").is).toBe("mine");
    });
});

describe("three computers", () => {
    it("have the host say who it is by a name the others may not know", () => {
        const [a, b, c] = [
            room.join("a"),
            room.join("b", { guest: true }),
            room.join("c", { guest: true }),
        ];
        room.link("a", "b", "c");
        c.ask("room");
        b.ask("room");
        a.ask("room");
        expect(room.turns()).toEqual({ a: "by c's name", b: "by c's name", c: "mine" });
        c.ask(null);
        expect(room.turns()).toEqual({ a: "by b's name", b: "mine", c: "waiting" });
    });
});

describe("a partner whose ebb is older", () => {
    it("is waited for a while and then left out", () => {
        const b = room.join("b", { guest: true });
        const heard = vi.fn();
        b.onChange(heard);
        // Connected, and it drops what it does not know.
        b.partners([{ id: "old", name: "old", editor: true }]);
        b.ask("room");
        expect(b.turn("room").is).toBe("waiting");
        heard.mockClear();
        vi.advanceTimersByTime(10_000);
        expect(heard).toHaveBeenCalled();
        expect(b.turn("room").is).toBe("mine");
    });

    it("is known by what it does not say about numbers, once it is on the doc", () => {
        const [host, guest] = [room.join("host"), room.join("guest", { guest: true })];
        room.link("host", "guest");
        host.ask("room");
        guest.ask("room");
        expect(host.hasOlder()).toBe(false);
        host.heard("guest", { host: false, doc: "room" });
        expect(host.hasOlder()).toBe(true);
        host.heard("guest", { host: false, doc: null });
        expect(host.hasOlder()).toBe(false);
    });

    it("costs no timer while nothing is being synced", () => {
        const b = room.join("b", { guest: true });
        b.partners([{ id: "old", name: "old", editor: true }]);
        expect(vi.getTimerCount()).toBe(0);
        b.ask("room");
        expect(vi.getTimerCount()).toBe(1);
        b.ask(null);
        expect(vi.getTimerCount()).toBe(0);
    });
});

describe("what is said", () => {
    it("is said once, and again to somebody who connects anew", () => {
        const a = room.join("a");
        room.join("b", { guest: true });
        room.link("a", "b");
        a.ask("room");
        const count = room.said.length;
        a.ask("room");
        a.partners([{ id: "b", name: "b's name", editor: true }]);
        expect(room.said).toHaveLength(count);
        a.met("b");
        expect(room.said.slice(count).map(([from, to]) => [from, to])).toContainEqual(["a", "b"]);
    });
});

describe("a line that has not reached the doc here", () => {
    const pair = () => {
        const a = room.join("a");
        const b = room.join("b", { guest: true });
        room.link("a", "b");
        a.ask("room");
        b.ask("room");
        return { a, b };
    };

    it("is nowhere once everybody in the doc has said they do not have it either", () => {
        const { a, b } = pair();
        const held = new Set(["one"]);
        b.answerWith((id) => held.has(id));
        a.askAfter(["one", "two"]);
        expect(a.isNowhere("one")).toBe(false);
        expect(a.isNowhere("two")).toBe(true);
        // It is still to come from somebody who got it in the meantime.
        held.add("two");
        b.ask("room", DECIDED);
        expect(a.isNowhere("two")).toBe(false);
    });

    it("is still to come while nobody can say, or nobody has the doc", () => {
        const { a, b } = pair();
        b.answerWith(() => false);
        b.ask(null);
        a.askAfter(["one"]);
        expect(a.isNowhere("one")).toBe(false);
        b.ask("room");
        expect(a.isNowhere("one")).toBe(true);
        a.partners([]);
        expect(a.isNowhere("one")).toBe(false);
    });

    it("has a partner be there from when they last came", () => {
        const { a, b } = pair();
        const at = Date.now();
        expect(a.hereSince("b")).toBe(at);
        vi.advanceTimersByTime(3_000);
        b.ask(null);
        expect(a.hereSince("b")).toBe(0);
        b.ask("room");
        expect(a.hereSince("b")).toBe(at + 3_000);
        expect(a.hereSince("nobody")).toBe(0);
    });
});

describe("what ebb did to the doc from another computer", () => {
    it("is known while that one can say so, and has the doc open", () => {
        const a = room.join("a");
        const b = room.join("b", { guest: true });
        room.link("a", "b");
        a.ask("room");
        b.ask("room");
        b.sayTookOut(["one"]);
        b.sayPlain({ two: "as it went in" });
        expect(a.wasTakenOut("one")).toBe(true);
        expect(a.wasTakenOut("two")).toBe(false);
        expect(a.isPlain("two", "as it went in")).toBe(true);
        // Somebody has worked on it since.
        expect(a.isPlain("two", "highlighted")).toBe(false);
        b.ask(null);
        expect(a.wasTakenOut("one")).toBe(false);
    });
});
