/**
 * The first words two installs say to each other, spelled out.
 *
 * Written down rather than built by the code under test, because the point is
 * that they do not follow it. ebb+ is held to saying exactly this in the default
 * suite, and the release of ebb it shares rounds with is held to reading it in
 * `test/compat`.
 */

export const HOST_ID = "a".repeat(64);
export const GUEST_ID = "e".repeat(64);

export const HELLO = {
    type: "hello",
    protocol: 1,
    app: "1.0.0",
    endpointId: GUEST_ID,
    roundId: "round_sample",
    role: "editor",
    capabilities: ["ebb-plus"],
    label: "Berkeley R3",
    name: "Sam",
    relayUrl: "https://relay.example/",
    ticket: "s".repeat(24),
} as const;

export const HELLO_ACK = {
    type: "helloAck",
    ok: true,
    name: "Alex",
    role: "editor",
    capabilities: ["ebb-plus"],
} as const;

/** A ticket as ebb writes one, and what it says. */
export const TICKET =
    "ebb1:" +
    btoa(
        JSON.stringify({
            endpointId: HOST_ID,
            roundId: "round_sample",
            role: "editor",
            secret: "s".repeat(24),
            relay: true,
            relayUrl: "https://relay.example/",
        }),
    )
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
