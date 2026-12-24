/**
 * What ebb+ is called and which versions it is.
 *
 * The protocol, the pairing salt and the ticket prefix are not named here and
 * keep saying `ebb`, because that is what lets a round be shared with it.
 */

/** The name a debater reads. */
export const APP_NAME = "ebb+";

export const REPO_URL = "https://github.com/jschaffh/ebb";

/** This app's own version, from `src-tauri/tauri.plus.conf.json`. */
export const PLUS_VERSION = process.env.NEXT_PUBLIC_EBB_PLUS_VERSION ?? "";

/** The ebb release this build was made from, which `package.json` carries. */
export const EBB_VERSION = process.env.NEXT_PUBLIC_EBB_VERSION ?? "";

/**
 * Whether there is a signed release channel to check. It opens on its own once
 * the overlay config holds the public half of a signing key; until then a check
 * could only fail, so nothing offers one and nothing runs one.
 */
export function updatesLive(): boolean {
    return process.env.NEXT_PUBLIC_EBB_PLUS_UPDATES !== "off";
}
