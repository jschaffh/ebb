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
  `tauri.conf.json` and holds the identifier, the version, the icons and the update
  address. `test/lib/plus/brand.test.ts` fails if a script or a
  workflow builds without it.
- **`CHANGELOG.md` is ebb's file.** What ebb+ changes goes in
  `CHANGELOG-PLUS.md`.

## Sharing with ebb

A round has to work between the two, whichever side hosts it.

- The names the two apps say to each other are ebb's and never change here:
  `PROTOCOL_MAJOR`, the connection id in `collab.rs`, the pairing salt, the
  `ebb1:` ticket prefix, and the flow file's version. Tests hold each of them.
- Anything ebb+ adds to a flow is optional, so ebb opens the file and ignores what
  it does not know. Round Info comes back whole. A mark ebb has no name for is written
  beside the sheet's `meta` and not in it, because ebb renames the cells of a sheet
  that has one in it, and a round with renamed cells doubles when it is shared. A mark
  comes back from ebb with its line, and goes if ebb changed the line.
- A line in a shared round is known by the name its cell was made with, and only the
  sidecar says what that is. Losing it doubles every line the next time the round is
  shared. So a sidecar is read on every open, sharing on or off, and ebb's own is read
  for a round that was shared from ebb. For a round shared from ebb+ one is left in ebb's
  folder, where there is an ebb. That is the only thing ever written there, and never over
  one that knows something this side does not.
- `npm run test:compat` runs the real ebb release and ebb+ in one round.

## What it adds

Each table lists the hooks in files ebb owns, and `test/lib/plus/hooks.test.ts` fails
if one goes missing from its file or from here. Everything else a feature needs is in
`src/lib/plus`, `src/components/plus`, or the Rust module named with it.

### The app itself

`src/lib/plus/brand.ts`, `src-tauri/src/brand.rs`, `src-tauri/tauri.plus.conf.json`,
the name for each system in `src-tauri/tauri.{macos,windows,linux}.conf.json`,
`src-tauri/linux/ebb-plus.desktop`, `src-tauri/nsis/plus-hooks.nsh`, and
`src-tauri/icons/plus`. Held by `test/lib/plus/brand.test.ts`, the tests in `brand.rs`,
and `windowsUninstall.test.ts`, which also fails if ebb changes what its Windows
installer sets.

| File                                                                                                     | Hook                                                                           |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `config.rs`                                                                                              | The settings folder's name; `adopt_ebb_settings` on launch                     |
| `bridge.rs`, `menu.rs`, `windows.rs`                                                                     | The name and the CardMirror id come from `brand.rs`                            |
| `lib.rs`                                                                                                 | `built_as_ebb_plus`, which stops a build made without the overlay              |
| `pairing.rs`                                                                                             | The salt is readable by the test that holds it                                 |
| `Cargo.toml`                                                                                             | `authors`, which is where the Linux package gets its maintainer                |
| `dragout.rs`                                                                                             | ebb+'s icon on a flow being dragged out                                        |
| `capabilities/default.json`                                                                              | This repository's address, which the start screen links to                     |
| `next.config.mjs`                                                                                        | The version and the update switch, read from the overlay                       |
| `useAutoUpdate.ts`                                                                                       | No check while `updatesLive()` is false                                        |
| `Logo.tsx`, `layout.tsx`, `manifest.ts`                                                                  | The plus, and the name                                                         |
| `StartScreen.tsx`                                                                                        | Both versions, this repository, and the credit                                 |
| `ConsentDialog.tsx`, `FolderAccessDialog.tsx`, `MigrationDialog.tsx`, `SettingsPanel.tsx`, `flowFile.ts` | `APP_NAME` where they said ebb                                                 |
| `commands.ts`, `live.ts`, `pushEdits.ts` in `src/lib/bridge`                                             | The same                                                                       |
| `package.json`                                                                                           | The overlay on every desktop script                                            |
| `release.yml`, `release-nightly.yml`                                                                     | The overlay, `plus-v*` tags, the signing key's name, and the `ebb-plus` binary |
| `icon.png`, `apple-icon.png`, `public/icons`, `public/logo.svg`                                          | The logo. ebb's `icon.svg` is gone                                             |

A message about a partner's copy, a ticket, or an `.ebb` file still says ebb, because
that is what they are.

### Settings

`src/lib/plus/settings.ts` and `src-tauri/src/plus_table.rs`. Held by
`test/lib/plus/settings.test.ts` and the tests in `plus_table.rs`.

Nothing a debater writes under `[plus]` is deleted unless they delete it in the app. An
unknown setting, and a theme or a trigger ebb+ cannot use, stays in the file. A setting
whose value it cannot use is replaced by the one in use, as ebb does with its own.

| File                  | Hook                                                                                  |
| --------------------- | ------------------------------------------------------------------------------------- |
| `useFlowStore.ts`     | One field, `plus`, and `setPlus`, which goes through `changePlus`                     |
| `configFile.ts`       | One table, `[plus]`, each way                                                         |
| `SettingsPanel.tsx`   | The Abbreviations and AI pages; Updates only when there is one                        |
| `config.rs`, `lib.rs` | `plus_table::merge`, for the rule above and to keep a list in the order it was put in |
| `Cargo.toml`          | `preserve_order` for `serde_json`, for the same reason                                |

### Sharing with ebb

`ebbCompat.ts` and `ebbPeer.ts` are what ebb is sent and what comes back.
`recovery.ts` and `healSheet.ts` keep a round's cell names, `cellNames.ts` makes new
ones that fit between any two, `docDiff.ts` and `moveOps.ts` say what a partner is
missing, `pauseMove.ts` lets a partner's change in under a move, `fileMarks.ts` puts ebb+'s marks beside
ebb's in the file, `olderCopy.ts` files a recovery copy that is behind its flow,
`sameCell.ts` keeps both lines where two people wrote in one cell apart, `twoVersions.ts`
compares the copies of a partner on ebb and this one, `ownRound.ts` makes a round of its
own of a copy, `ebbSidecar.ts` is what ebb is left, and `joinedMessage.ts` and
`OnEbbLine.tsx` are what a debater reads about it. Held by the
tests of those names, `HotGridMove.test.tsx`, `ebbSession.test.ts`, `protocol.test.ts`,
and `npm run test:compat`.

Most of these hooks repair something ebb does too: two partners who type while
disconnected lose one of the two lines, and Move cells takes the marks off a whole
column. If ebb fixes one of them, take ebb's version and drop the hook.

| File                                                                      | Hook                                                                                                                                                                                                               |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `session.ts`                                                              | A peer is synced through `linkToEbb` or `linkToPlus`; `reach` dials a host met since the session started; `asks`, `watchForSession` and `onNews`, for a partner on ebb who has another version or does not connect |
| `handshake.ts`, `peerLink.ts`                                             | ebb+ says so in `capabilities`, which ebb ignores                                                                                                                                                                  |
| `runtime.ts`, `useCollabStore.ts`                                         | Which peers are on ebb                                                                                                                                                                                             |
| `runtime.ts`                                                              | A round is recovered and not seeded; the names are saved once a peer has them; a session ends when another file with the round is opened                                                                           |
| `join.ts`                                                                 | A round whose cells would double is filed as a flow of its own                                                                                                                                                     |
| `inbox.ts`, `collabCommands.ts`                                           | What a join says, and the host it hands on                                                                                                                                                                         |
| `joined.ts`                                                               | `forgetJoinedRound`, for another file with the same round                                                                                                                                                          |
| `sidecar.ts`, `sidecarFs.ts`, `sidecarFsTauri.ts`, `sidecar.rs`, `lib.rs` | Which file a sidecar is for; `read_ebb_sidecar` and `write_ebb_sidecar`                                                                                                                                            |
| `sync.ts`                                                                 | The answer to a whole document is what that document lacks, line by line                                                                                                                                           |
| `ops.ts`                                                                  | `freshRank` is shared with `healSheet`, and ends in `ownRank`; `nameBetween` for a cell opened between two of one rank; the `moveCells` op                                                                         |
| `HotGrid.tsx`, `moveSession.ts`                                           | `moveOps` on Enter in Move cells, from `moveOrigin`; `pauseMove` around a partner's change                                                                                                                         |
| `fileCommands.ts`                                                         | Close flow ends the session, which would go on taking a partner's lines with nowhere to put them; `goBy` after Save As                                                                                             |
| `useFlowStore.ts`                                                         | An edit is always later than the round it was made on, whatever clock that came from                                                                                                                               |
| `SessionChip.tsx`                                                         | The line under a peer on ebb                                                                                                                                                                                       |
| `replica.ts`                                                              | A sheet that drifted is repaired in place by `healSheet`; the clock starts past what the round holds                                                                                                               |
| `persist.ts`                                                              | `namesFor` and `replicaFrom` when a round is opened, and whose sidecar it is when one is saved; `leaveForEbb` after a save                                                                                         |
| `flowFile.ts`                                                             | `marksApart` and `marksTogether`; a CardMirror link without a key is repaired on the way in and out                                                                                                                |
| `flowSession.ts`, `AppRoot.tsx`, `swap.rs`                                | An older recovery copy never replaces a newer file, and one is dropped before the next save makes another; `savedAs`, for the id Save As gives a copy                                                              |
| `commands.ts`, `pushEdits.ts`                                             | A link is written with an empty key, which ebb needs to be there                                                                                                                                                   |
| `sourceSearch.ts`                                                         | An empty key matches nothing                                                                                                                                                                                       |
| `ci.yml`, `package.json`, `vitest.config.ts`                              | `npm run test:compat`, its job, and its place outside the default run                                                                                                                                              |

A mark ebb does not know (a star, a type tag, a set number, bold on part of a cell)
is never sent to a peer on ebb, and ebb+ puts its own back when that peer restyles
the cell. When ebb takes one of these up, change its entry in `KNOWN_TO` in
`ebbCompat.ts`. The compat suite fails once the pin moves to such a release.

What follows from that:

- In a shared round, an ebb user's file does not hold those marks. The text, the marks
  ebb has and the round report are all there.
- Two people on ebb+ in a round **hosted by someone on ebb** do not see each other's
  ebb+ marks, because everything between them passes through ebb. Host from ebb+.

#### Known problems

What is left where ebb itself would have to change. ebb+ says so in the corner of the
screen when one of them happens.

- **A different version of the file, on ebb.** You and a partner on ebb have the same
  `.ebb` and a line of it was changed or moved on one side before anyone shared it. Where
  one side only flowed on, both get what they lack. Otherwise nothing says which row is
  which, so ebb+ does not share the round with them and names what to do: they move or
  rename their copy, then type the code again.
- **From ebb to ebb+ in the middle of a round.** ebb stays in the session it had for a
  round, and to a partner ebb+ is somebody new. They press End session and type the code
  again.
- **A round shared from ebb+ and then from ebb, with sharing off when ebb opened it.** ebb
  only reads what ebb+ left for it while its shared editing is on. Turned on later, it
  names the cells afresh, and the round doubles for the partner.
- **A copy made in Finder or Explorer.** Two files that are the same to the letter are one
  round to ebb+. One that was changed since gets a round of its own when it is shared, as
  one made with Save As always does.

### Abbreviations

`abbreviations.ts`, `expandTyped.ts`, `abbreviationRows.ts`, `cellUndo.ts`,
`AbbreviationSettings.tsx`. Held by the tests of those names and
`HotGridAbbreviations.test.tsx`.

| File            | Hook                                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------------------------- |
| `HotGrid.tsx`   | `expandTyped` on a space, where the editor is open in `beforeKeyDown`; `beginUndo` when a cell's editor opens |
| `nativeEdit.ts` | `undoIsSpent` before undo or redo, so neither goes past the text the cell opened with                         |

### Round report

`roundReport.ts`, `reportRow.ts`, `RoundReport.tsx`, and `useHeldCaret.ts` with
`carriedOffset.ts`, which keep the cursor in place when a partner edits the report.
Held by the tests of those names and `infoSheet.test.ts`.

The report is one value in a shared round, so two people typing in it at the same
moment can lose letters. The later one is kept.

| File                      | Hook                                                        |
| ------------------------- | ----------------------------------------------------------- |
| `types.ts`, `flowFile.ts` | `scouting.report`, optional text                            |
| `InfoPanel.tsx`           | `<RoundReport />` at the end, `<PairingPaste />` at the top |
| `infoSheet.ts`            | One row on the Info worksheet                               |

### Flow search

`src-tauri/src/library.rs`, `flowListing.ts`, `flowSearch.ts`, `FlowFinder.tsx`,
`useFinder.tsx`. Held by the tests of those names, `findFromStart.test.tsx`, and
`flowSearchBundle.test.ts`, which keeps the flow screen from loading any of it.

| File                                             | Hook                                                                                                                                                                   |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `StartScreen.tsx`                                | The row and the `/` key, through `useFinder`, which loads the finder and keeps what is typed meanwhile; a key pressed in something drawn over the screen is left alone |
| `flowFs.ts`, `flowFsTauri.ts`, `flowFsMemory.ts` | `listFlows`                                                                                                                                                            |
| `lib.rs`                                         | `list_flows`                                                                                                                                                           |

### Themes and Times

`themes.ts`, `themeTokens.ts`, `color.ts`, `applyTheme.ts`, `usePlusTheme.ts`,
`themeCommands.ts`, `followTabs.ts`, the three `Theme*.tsx` components, and
`src/app/plus.css`. Held by the tests of those names and `timesFont.test.ts`.

The Aff and Neg colors a debater sets win over any theme. They are drawn as they are
wherever they have 3:1 against the sheet, and in a readable shade of the same hue below
that. ebb's own looks draw them raw, as ebb does.

| File                                    | Hook                                                                |
| --------------------------------------- | ------------------------------------------------------------------- |
| `layout.tsx`                            | `plus.css`, and a startup script so a theme is there at first paint |
| `useThemeSync.ts`                       | An ebb+ theme decides light or dark while it is on                  |
| `useFlowStore.ts`                       | Choosing one of ebb's looks turns an ebb+ theme off                 |
| `SettingsPanel.tsx`                     | `<ThemeSettings />` in place of ebb's Theme row                     |
| `commandSearch.ts`, `SearchPalette.tsx` | Every theme by name                                                 |
| `registry.ts` (commands)                | ebb's dark is labelled Dark/White                                   |
| `registry.ts` (fonts)                   | Times New Roman                                                     |

`docs/DESIGN.md` says never to theme the sheet. That is ebb's rule, and holds here for
ebb's own looks: with Light, Dark/White or System chosen, nothing in `plus.css`
applies. ebb+'s themes color the sheet on purpose.

### AI

`src-tauri/src/ai.rs`, `src/lib/plus/ai`, `AiSettings.tsx`, `PairingPaste.tsx`,
`AiReportDraft.tsx`, `useAiRequest.ts`. Held by the tests under `test/lib/plus/ai`,
above all `optIn.test.ts`, and by the tests in `ai.rs`.

| File          | Hook                                                                      |
| ------------- | ------------------------------------------------------------------------- |
| `collab.rs`   | `write_identity` is shared, so a key file is as private as `identity.key` |
| `lib.rs`      | Six commands                                                              |
| `flowfile.rs` | `read_flow_file` refuses a key file, through `is_private_file` in `ai.rs` |
| `Cargo.toml`  | The Anthropic SDK, and the Rust version it needs                          |

### The speech doc

`src/lib/speech`, `src/components/flow/SpeechSync*.tsx`, `SpeechSyncSettings.tsx`,
`speechCommands.ts`, `liveDoc.ts` and `syncWord.ts`. Held by the tests under
`test/lib/speech` and `HotGridSync.test.tsx`. `AGENTS.md` has the rules it keeps to.

It tells a partner which computer syncs with a `sync` message on the peer link. ebb drops
a message it does not know, and a partner who does not answer in ten seconds is taken for
one who cannot sync.

| File                                        | Hook                                                                   |
| ------------------------------------------- | ---------------------------------------------------------------------- |
| `AppRoot.tsx`                               | A sync starts once the flow's replica is ready, and ends with the flow |
| `QuitGuard.tsx`                             | What is waiting for the doc is sent before a window closes             |
| `peerLink.ts`, `session.ts`, `runtime.ts`   | The `sync` message, who is connected, and whose change is being made   |
| `join.ts`                                   | `joinFlow`, since the computer that hosts the flow picks who syncs     |
| `ops.ts`, `replica.ts`                      | `exact` inserts, and `recordOps` for several at once                   |
| `HotGrid.tsx`, `undoHome.ts`, `metaUndo.ts` | Undo keeps what somebody else has done to a cell since                 |
| `pushEdits.ts`, `commands.ts` in `bridge`   | A synced column goes to CardMirror one way and not two                 |
| `bridge.rs`                                 | The `watch` and `apply` routes, and which run of CardMirror answered   |

### Before this file

Automatic argument numbers, labels, type tags, dragging, bold on part of a cell and
the CardMirror file panel were built into ebb's own files, so those are where a sync is
most likely to conflict: `HotGrid.tsx`, `commands.ts`, `registry.ts`, `globals.css` and
`src/lib/grid`. `CHANGELOG-PLUS.md` says what each does.

## Taking an ebb release

`.github/workflows/upstream-check.yml` looks every Monday for a release that has
not been merged, and opens an issue with what is in it and which files changed on
both sides. `node scripts/upstream-check.mjs` gives the same report by hand.

It needs two things GitHub turns off in a fork. Turn on **Actions** in the
repository's Actions tab, and **Issues** under Settings > General. With Issues
off, the run fails instead, and GitHub emails about that. It runs from `main`, so it
starts once ebb+ is merged there. GitHub also turns a scheduled check off after 60
days without a push, and emails a warning first: if the Actions tab shows it as
disabled, press Enable.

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
3. **Move the pin** in `test/compat/ebb.json` to the new release, at the commit its
   tag points at (`git rev-parse FETCH_HEAD^{commit}`, before the merge).
4. **Run everything:**
    ```bash
    npm ci && npm test && npm run test:compat && npm run lint && npm run build
    ```
    ```bash
    cargo test --manifest-path src-tauri/Cargo.toml
    ```
5. **Look at the themes.** A decoration ebb adds to the sheet has one fixed color,
   which may not show on a dark one. With `npm run dev` running,
   `node scripts/theme-shots.mjs` takes a picture of each. It needs Playwright, which
   is not one of the app's dependencies.
6. Note the release under Unreleased in `CHANGELOG-PLUS.md`: "Based on ebb 1.10.0."

### Skipped

Changes in ebb that ebb+ leaves out, and why. Nothing so far.

## Releasing ebb+

ebb+ has version numbers of its own, in `src-tauri/tauri.plus.conf.json`, and tags
of its own, `plus-v1.0.0`. ebb's version stays in `package.json`, and the start
screen shows both.

Without a signing key a release is one people download, and no copy of the app looks for
a newer one. 1.0.0 went out that way.

**Once, to have copies update themselves from the next release on**, make the key that
signs updates:

```bash
npm run tauri signer generate -- -w ~/.tauri/ebb-plus.key
```

1. Put the public key it prints in `plugins.updater.pubkey` in
   `src-tauri/tauri.plus.conf.json`, and set `bundle.createUpdaterArtifacts` to
   `true` beside it.
2. In the repository's Settings > Secrets and variables > Actions, add
   `EBB_PLUS_SIGNING_PRIVATE_KEY` (the contents of the key file) and
   `EBB_PLUS_SIGNING_PRIVATE_KEY_PASSWORD`. Use these names and not ebb's: ebb's own
   release workflow looks for those, and would sign ebb as an update to ebb+.
3. Keep the key file somewhere safe. Without it, no installed copy can ever be
   updated again.

The Updates page in Settings opens on its own once the public key is there.

**For each release**, set the version in `src-tauri/tauri.plus.conf.json`, date the
section in `CHANGELOG-PLUS.md`, commit, and push the tag:

```bash
git tag -s plus-v1.0.0 -m plus-v1.0.0 && git push origin plus-v1.0.0
```

`release.yml` builds every platform into a draft and publishes it once all of them
finish. With a key in place, installed copies of ebb+ take their updates from there and
nowhere else.

`docs/RELEASE.md` is ebb's, and following it does not release ebb+. **Never push a
`v*` tag here**, which `git push --tags` and `--follow-tags` would do if ebb's tags are
in the clone: GitHub would run ebb's release workflow in this repository.

## Installing it beside ebb

The two have their own identifiers, settings and CardMirror entries, so both can be
installed. They share `Documents/ebb`, where the flows are.

- The first launch copies ebb's settings and recent flows. It does not copy the
  switches for shared editing or automatic update checks, or the key that identifies
  an install to partners: ebb+ is a new contact, and is asked about the network on its
  own account.
- In CardMirror, run **Choose Flow App for ebb Commands** and pick ebb+, once.
- Both open `.ebb` files. Which one a double-click opens is the system's setting.
- On Windows, uninstalling either app leaves `.ebb` files opening in the other. The
  exception is an ebb installed or updated twice since ebb+ last was: uninstalling that
  one can leave them with no app, and installing ebb+ again puts that right.

## Credit

ebb is by Shreeram Modi, under the Mozilla Public License 2.0, and so is ebb+. The
license covers the code and not the name ebb.
