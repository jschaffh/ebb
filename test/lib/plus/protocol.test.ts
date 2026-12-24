/**
 * The words ebb+ and ebb have to agree on, written out.
 *
 * A round is only shared if both sides mean the same by them, and ebb is not
 * here to ask, so each is a literal and not a constant of this repository's.
 * `test/compat` holds the same samples against ebb itself. The connection id and
 * the pairing salt are the shell's, and `src-tauri/src/brand.rs` holds those.
 *
 * A change here is a change ebb has to have made first.
 */

import { describe, expect, it } from "vitest";

import { helloFrom } from "@/lib/collab/handshake";
import { parseWireMessage, PROTOCOL_MAJOR } from "@/lib/collab/peerLink";
import { encodeTicket, parseTicket, TICKET_PREFIX } from "@/lib/collab/ticket";
import { FLOW_FILE_VERSION } from "@/lib/persistence/flowFile";
import { APP_NAME } from "@/lib/plus/brand";

import { GUEST_ID, HELLO, HELLO_ACK, HOST_ID, TICKET } from "../../support/wireSamples";

describe("what ebb+ and ebb agree on", () => {
    it("is one protocol, one ticket prefix and one file version", () => {
        expect(PROTOCOL_MAJOR).toBe(1);
        expect(TICKET_PREFIX).toBe("ebb1:");
        expect(FLOW_FILE_VERSION).toBe(3);
        // Renaming the app is not a reason for any of them to follow.
        expect(TICKET_PREFIX).not.toContain(APP_NAME);
    });

    it("is a greeting with these fields and no others", () => {
        const { ticket, label, name, relayUrl } = HELLO;
        const said = helloFrom({
            endpointId: GUEST_ID,
            roundId: "round_sample",
            role: "editor",
            appVersion: "1.0.0",
            ticket,
            label,
            name,
            relayUrl,
        });
        expect(said).toEqual(HELLO);
        expect(parseWireMessage(JSON.parse(JSON.stringify(said)))).toEqual(HELLO);
    });

    it("is an answer that still reads with or without what ebb+ adds to it", () => {
        expect(parseWireMessage({ ...HELLO_ACK })).toEqual(HELLO_ACK);
        const { capabilities: _said, ...plain } = HELLO_ACK;
        expect(parseWireMessage(plain)).toEqual(plain);
    });

    it("is a ticket either can redeem", () => {
        const ticket = parseTicket(TICKET)!;
        expect(ticket).toMatchObject({ endpointId: HOST_ID, roundId: "round_sample" });
        expect(encodeTicket(ticket).startsWith("ebb1:")).toBe(true);
        expect(parseTicket(encodeTicket(ticket))).toEqual(ticket);
    });
});
