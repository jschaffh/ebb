/**
 * Whether this build looks for newer releases and installs them over itself.
 *
 * It is a fork with no releases of its own. The ones there are belong to the ebb it
 * was made from, so installing one would put that in its place and take away
 * everything this build adds. The shell is given no address to ask either, in
 * `tauri.conf.json`, and the webview no leave to ask it.
 */
export const UPDATES_AVAILABLE: boolean = false;
