# ebb+

ebb+ is [ebb](https://github.com/shreerammodi/ebb) by Shreeram Modi with more
features. It is not a separate product: it keeps taking ebb's updates, and it
shares rounds and files with people who use ebb.

This file is what a sync with ebb is checked against. It says what ebb+ adds,
where each addition touches a file ebb owns, and which test fails if a merge
loses it.

## Staying close to ebb

- **New code goes in new files.** `src/lib/plus`, `src/components/plus` and Rust
  modules of their own. A file ebb owns gets the smallest hook that works.
- **New settings go in one group**, `src/lib/plus/settings.ts`, which is `[plus]`
  in `config.toml`. ebb's store and config code carry one field for all of them.
- **ebb's config stays ebb's.** `src-tauri/tauri.plus.conf.json` is laid over
  `tauri.conf.json` and holds the name, the identifier, the version, the icons
  and the update address. `test/lib/plus/brand.test.ts` fails if a script or a
  workflow builds without it.
- **`CHANGELOG.md` is ebb's file.** What ebb+ changes goes in
  `CHANGELOG-PLUS.md`.

## Sharing with ebb

A round has to work between the two, whichever side hosts it.

- The names the two apps say to each other are ebb's and never change here:
  `PROTOCOL_MAJOR`, the connection id in `collab.rs`, the pairing salt, the
  `ebb1:` ticket prefix, and the flow file's version. Tests hold each of them.
- Anything ebb+ adds to a flow is optional, so ebb opens the file, ignores what it
  does not know, and saves it back.
- `npm run test:compat` runs the real ebb release and ebb+ in one round.

<!-- FEATURES -->

## Taking an ebb release

`.github/workflows/upstream-check.yml` looks every Monday for a release that has
not been merged, and opens an issue with what is in it and which files changed on
both sides. `node scripts/upstream-check.mjs` gives the same report by hand.

It needs two things GitHub turns off in a fork. Turn on **Actions** in the
repository's Actions tab, and **Issues** under Settings > General. With Issues
off, the run fails instead, and GitHub emails about that.

Then, on a branch of its own:

```bash
git fetch --no-tags https://github.com/shreerammodi/ebb refs/tags/v1.10.0
git merge --no-ff FETCH_HEAD
```

A merge and not a rebase: ebb+'s history is published, and rewriting it would
break every branch and install made from it. `--no-tags` matters, because ebb's
`v*` tags have no business in this repository.

1. **Settle the conflicts.** Take ebb's side of the line and put the hook back.
   The tables above say what each hook is for.
2. **When ebb ships something ebb+ already has**, ebb+'s stays unless you decide
   otherwise. Say so under Skipped, below.
3. **Move the pin** in `test/compat/ebb.json` to the new release.
4. **Run everything:**
    ```bash
    npm ci && npm test && npm run test:compat && npm run lint && npm run build
    ```
    ```bash
    cargo test --manifest-path src-tauri/Cargo.toml
    ```
5. **Look at the themes.** A decoration ebb adds to the sheet has one fixed color,
   which may not show on a dark one.
6. Note the release under Unreleased in `CHANGELOG-PLUS.md`: "Based on ebb 1.10.0."

### Skipped

Changes in ebb that ebb+ leaves out, and why. Nothing so far.

## Releasing ebb+

ebb+ has version numbers of its own, in `src-tauri/tauri.plus.conf.json`, and tags
of its own, `plus-v1.0.0`. ebb's version stays in `package.json`, and the start
screen shows both.

**Once, before the first release**, make the key that signs updates:

```bash
npm run tauri signer generate -- -w ~/.tauri/ebb-plus.key
```

1. Put the public key it prints in `plugins.updater.pubkey` in
   `src-tauri/tauri.plus.conf.json`, and set `bundle.createUpdaterArtifacts` to
   `true` beside it.
2. In the repository's Settings > Secrets and variables > Actions, add
   `TAURI_SIGNING_PRIVATE_KEY` (the contents of the key file) and
   `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
3. Keep the key file somewhere safe. Without it, no installed copy can ever be
   updated again.

The Updates page in Settings opens on its own once the public key is there.

**For each release**, set the version in `src-tauri/tauri.plus.conf.json`, date the
section in `CHANGELOG-PLUS.md`, commit, and push the tag:

```bash
git tag -s plus-v1.0.0 -m plus-v1.0.0 && git push origin plus-v1.0.0
```

`release.yml` builds every platform into a draft and publishes it once all of them
finish. Installed copies of ebb+ take their updates from there and nowhere else.

## Installing it beside ebb

The two have their own identifiers, settings and CardMirror entries, so both can be
installed. They share `Documents/ebb`, where the flows are.

- The first launch copies ebb's settings and recent flows. It does not copy the
  switches for shared editing, or the key that identifies an install to partners:
  ebb+ is a new contact, and is asked about the network on its own account.
- In CardMirror, run **Choose Flow App for ebb Commands** and pick ebb+, once.
- Both open `.ebb` files. Which one a double-click opens is the system's setting.

## Credit

ebb is by Shreeram Modi, under the Mozilla Public License 2.0, and so is ebb+. The
license covers the code and not the name ebb.
