/**
 * The network the two apps share: strings on a wire, between endpoints.
 *
 * It parses nothing. What a line means is for the app that receives it to say,
 * through its own copy of `parseWireMessage`, which is the thing under test.
 */

export interface RawConn {
    /** The far side's EndpointId. */
    id: string;
    send(line: string): void;
    onLine(cb: (line: string) => void): void;
    onClose(cb: () => void): void;
    close(): void;
}

/** One line, as it crossed. `read` is false when the receiver dropped it. */
export interface Crossing {
    from: string;
    to: string;
    line: string;
    read: boolean;
}

type OnPeer = (conn: RawConn) => void;

export interface Net {
    log: Crossing[];
    /** Answers at `id` until the returned call. A later listener takes over. */
    listen(id: string, onPeer: OnPeer): () => void;
    dial(from: string, to: string): RawConn;
    /** Closes every connection between two endpoints, the way bad wifi does. */
    cut(a: string, b: string): void;
    /** Closes every connection an endpoint has, the way unbinding it does. */
    leave(id: string): void;
}

interface End {
    lines: ((line: string) => void)[];
    closers: (() => void)[];
}

export function createNet(): Net {
    const listeners = new Map<string, OnPeer>();
    const open = new Set<{ ends: string[]; close(): void }>();
    const log: Crossing[] = [];

    function connect(from: string, to: string): { near: RawConn; far: RawConn } {
        const near: End = { lines: [], closers: [] };
        const far: End = { lines: [], closers: [] };
        const link = {
            ends: [from, to],
            close() {
                if (!open.delete(link)) return;
                for (const cb of [...near.closers, ...far.closers]) cb();
            },
        };
        open.add(link);
        const end = (own: End, other: End, id: string): RawConn => ({
            id,
            // Delivered later and never inside the send, as a socket does it.
            send: (line) =>
                queueMicrotask(() => {
                    if (open.has(link)) for (const cb of other.lines) cb(line);
                }),
            onLine: (cb) => own.lines.push(cb),
            onClose: (cb) => own.closers.push(cb),
            // What was handed over goes first, so a farewell is heard.
            close: () => queueMicrotask(() => link.close()),
        });
        return { near: end(near, far, to), far: end(far, near, from) };
    }

    return {
        log,
        listen(id, onPeer) {
            listeners.set(id, onPeer);
            return () => {
                if (listeners.get(id) === onPeer) listeners.delete(id);
            };
        },
        dial(from, to) {
            const onPeer = listeners.get(to);
            if (!onPeer) throw new Error(`nobody is answering at ${to}`);
            const { near, far } = connect(from, to);
            queueMicrotask(() => onPeer(far));
            return near;
        },
        cut(a, b) {
            for (const link of [...open]) {
                if (link.ends.includes(a) && link.ends.includes(b)) link.close();
            }
        },
        leave(id) {
            for (const link of [...open]) {
                // What was handed over goes first, so a farewell is heard.
                if (link.ends.includes(id)) queueMicrotask(() => link.close());
            }
        },
    };
}
