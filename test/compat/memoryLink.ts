/**
 * The iroh adapter's stand-in, loaded once by each app in place of its own
 * `peerLinkTauri`.
 *
 * Everything above it is the app as it ships, and the parser it reads every
 * line with is that app's own, so a message ebb would refuse is refused here.
 */

import {
    parseWireMessage,
    type PeerConn,
    type PeerLink,
    type PeerLinkConfig,
    type WireMessage,
} from "@/lib/collab/peerLink";

import type { Net, RawConn } from "./net";

let net: Net;
let me: string;
/** The links out on the one endpoint, which goes when the last of them does. */
let holds = 0;

/** Says who this app is, before it opens its first link. */
export function plugIn(network: Net, endpointId: string): void {
    net = network;
    me = endpointId;
}

const pairId = (code: string) => `code-${code}`;

function wrap(conn: RawConn): PeerConn {
    const hearing: ((msg: WireMessage) => void)[] = [];
    conn.onLine((line) => {
        const msg = parseWireMessage(JSON.parse(line));
        net.log.push({ from: conn.id, to: me, line, read: msg !== null });
        if (msg) for (const cb of hearing) cb(msg);
    });
    return {
        id: conn.id,
        connectionType: () => "direct",
        relayUrl: () => null,
        send: (msg) => conn.send(JSON.stringify(msg)),
        onMessage: (cb) => void hearing.push(cb),
        onClose: (cb) => conn.onClose(cb),
        close: () => conn.close(),
    };
}

export async function createPeerLink(_config: PeerLinkConfig): Promise<PeerLink> {
    let hangUp = () => {};
    let offAir = () => {};
    let stopped = false;
    holds += 1;
    return {
        endpointId: async () => me,
        relayUrl: async () => `https://relay.invalid/${me.slice(0, 8)}`,
        async listen(onPeer) {
            hangUp = net.listen(me, (conn) => onPeer(wrap(conn)));
        },
        dial: async (target) => wrap(net.dial(me, target)),
        newCode: async () => Math.random().toString(36).slice(2, 10).toUpperCase(),
        async pairHost(code, onPeer) {
            offAir = net.listen(pairId(code), (conn) => onPeer(wrap(conn)));
            return pairId(code);
        },
        pairDial: async (code) => wrap(net.dial(me, pairId(code))),
        pairStop: async () => offAir(),
        async stop() {
            offAir();
            hangUp();
            if (stopped) return;
            stopped = true;
            holds -= 1;
            if (holds === 0) net.leave(me);
        },
    };
}
