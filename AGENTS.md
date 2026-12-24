# AGENTS.md

Guidance for AI agents working in this repository.

## Project

**ebb** is a local-first, privacy-centric, keyboard-first app for flowing
competitive debate rounds. It is a flow _editor_: each flow is a `.ebb` file on
the user's own filesystem, reached through the `FlowFs` port in
`src/lib/persistence/` and the narrow Rust commands in
`src-tauri/src/flowfile.rs`. There is no backend and no database. The app is
built as a static export, which Tauri consumes as its frontend; the same export
is also served as a website, so it is a product surface and not only a
development target. A browser cannot reach the filesystem commands, so the web
build runs on `flowFsMemory`, which keeps flows in memory and mirrors them to
`localStorage`. That makes the browser a place a debater can lose work, not a
place a round lives. Its security headers, including the CSP a static export
cannot get from Tauri, are in `vercel.json`; the desktop shell's stricter
policy is in `src-tauri/tauri.conf.json`.

Run `npm test` and `npm run lint` before considering a change complete.
Formatting is `oxfmt` (via `npm run format` / `format:check`), not Prettier.

## ebb+

This repository is **ebb+**, a fork that adds features to ebb and keeps taking
ebb's releases. `docs/EBB-PLUS.md` is the map of what it adds, and has to stay
true: a feature's hooks and tests are listed there because a merge is checked
against it.

- New code goes in `src/lib/plus`, `src/components/plus` or a Rust module of its
  own, with the smallest hook that works in a file ebb owns, so ebb's next release
  merges. New settings go in `src/lib/plus/settings.ts`.
- Never change what ebb and ebb+ say to each other: the protocol version, the
  connection id, the pairing salt, the ticket prefix, or the flow file's version.
  Anything added to a flow is optional and survives a trip through ebb.
- ebb's releases come in by `git merge`, not rebase, because ebb+'s history is
  published. The preference for a linear history is for work inside ebb+.
- `CHANGELOG.md`, `docs/RELEASE.md` and `src-tauri/tauri.conf.json` are ebb's
  files. Use `CHANGELOG-PLUS.md`, "Releasing ebb+" in `docs/EBB-PLUS.md`, and
  `src-tauri/tauri.plus.conf.json`. Never push a `v*` tag, or use `--tags` or
  `--follow-tags`: those are ebb's releases, and would run ebb's release workflow.

## Conventions

- **Tests live under `test/`**, mirroring the `src/` tree: the suite for
  `src/<path>/X.ts(x)` is `test/<path>/X.test.ts(x)` and imports it via the
  `@/` alias. Most `lib/` modules have a test; keep new logic covered and
  test-driven where practical.
- **Pure logic goes in `src/lib`**, not in components. Keep `lib/`
  framework-agnostic and testable; components wire it to React.
- **Local-first**: never add a network call the user has not explicitly opted
  into. The rule is consent, not a ban. Storage is unconditional: every flow is
  a file on the user's own disk, and the user can read, write, and open one with
  no network at all.
    - **Never, under any toggle**: telemetry, analytics, crash reporting, remote
      config, update pings outside the signed updater, accounts, or a backend of
      our own.
    - **Permitted, behind an explicit opt-in**: sending a flow to a peer the user
      invited. Shared editing is ebb's only such feature, specced in
      `docs/superpowers/specs/2026-07-26-shared-editing-design.md`. It sits behind
      a master switch, `collabEnabled`, that is off by default, and off leaves
      every route dead.
    - **ebb+ permits a second, behind an opt-in of its own**: a request to the AI
      provider whose key the user brought, sent when they press a button and at
      no other time. Its switch is `plus.aiEnabled`, off by default. It is
      desktop only, because a browser has nowhere to keep a key, and off leaves
      every route dead. Two gates rather than one here too: every route in
      `src/lib/plus/ai/client.ts` asks `aiLive()` before it calls the shell, and
      `src-tauri/src/ai.rs` reads `[plus] ai_enabled` out of `config.toml` before
      it opens a `Line`, the only thing that can reach a provider, and again before
      each attempt on it. `ai_cancel` is the one command that is let through with the
      switch off, because all it does is stop a request.
      `test/lib/plus/ai/optIn.test.ts` drives every route against a recording
      shell with the switch on and again with it off, and `off_never_connects`
      in `ai.rs` does the same at the socket: on, both recorders fill, which is
      what makes the empty ones mean the gates held. The provider's address is
      written in Rust and the webview names only the provider, so nothing in it
      can point a key or a flow anywhere else. A key is a file beside
      `identity.key`, written the same way. It never goes in `config.toml`,
      which can sync between machines, and no command gives one back:
      `read_flow_file` refuses one as well. A failure
      crosses as one word from a closed set, so what a provider says reaches no
      message and no log. A paste or a flow goes into a prompt as data and never
      as instructions, and what comes back is a proposal: only the debater's
      own press puts it in the round. A report draft carries a partner's text to
      the provider, and the button has to go on saying so.
    - **On is not the same as reachable, and a launch is not consent.** The
      master switch unlocks Share and Join; it binds nothing on its own, so a
      cold launch with shared editing on says nothing to anyone. Staying bound
      between rounds so a saved contact's invite can land is the one route that
      reaches the network with no round in hand, so it is its own switch,
      `collabListenEnabled`, off by default. Turning it on is what mints the
      macOS local network prompt and the Windows firewall prompt, which is the
      point: the prompt should arrive at the moment a debater asks to be
      reachable, never during startup. Settings shows "Your ID" from the
      `collab_endpoint_id` command, which reads the public half of
      `identity.key` off the disk - never bind an endpoint to learn an id.
    - **Shared editing is desktop only, and that is not a gate to relax.** A
      session is an iroh endpoint, which a browser cannot bind. There is no web
      adapter for `PeerLink` and there should never be one: a stand-in that
      satisfied the port would mint tickets nobody can redeem and tell a
      debater they are connected to a peer that cannot exist. `collabLive()`
      answers "is this offered here", build and switch together, and every
      route that can start a session asks it; `createPeerLinkFor` throws off
      the desktop as the backstop. `collabSettings()` is the switches alone,
      for code that has already been handed a transport, which is what lets the
      suite drive the whole protocol against `peerLinkMemory`.
    - **The opt-in is an invariant, so it is test-proven, not asserted.** With the
      switch off, the app binds no endpoint, dials no peer, publishes no
      discovery record, and contacts no relay. `test/lib/collab/optIn.test.ts`
      runs one session request against a recording transport with the switch on
      and again with it off: on, the recorder shows a bound endpoint carrying an
      explicit discovery and relay config plus a dial per known peer; off, it is
      empty, so the positive control is what makes the empty recorder mean the
      gate held. A relay is only reachable through a transport, and off there is
      none. Two gates rather than one, because they answer different
      questions: `collabLive()` is what the routes a debater takes by hand
      ask, `startForRound` (`src/lib/collab/runtime.ts:166`) and `joinRound`
      (`join.ts:78`), and `collabSettings()` is what code already holding a
      transport reads, at `inviteListener.ts:65`, `persist.ts:35`, and
      `runtime.ts:264`. Every one of them is held to the off case beside its
      own behavior in `join.test.ts`, `inviteListener.test.ts`,
      `runtimeInvites.test.ts`, and `persist.test.ts`; the two that also hold
      the idle listener to the case where shared editing is on and
      `collabListenEnabled` is off are `inviteListener.test.ts` and
      `runtimeInvites.test.ts`. Reopening a round that was shared before is
      the one route no debater asks for, since a `.ebb` carries its peers in
      its sidecar and a double-click is the whole gesture, so `resumeSession`
      reads `collabSettings().listen` before it reaches `startForRound`'s
      `collabLive()`: shared editing on and Listen for invites off binds
      nothing on a cold launch. A round this window joined by hand is the one
      exception, marked in `src/lib/collab/joined.ts` by `joinRound` and
      cleared with the round: typing a code or pressing Join is the debater
      asking for that round to be live now, which is a different question from
      whether ebb may sit on the network with no round in hand. Since a join
      whose round is already the open flow routes to the URL the window is
      already on, where nothing loads and nothing resumes, `resumeJoined` is
      what brings that one up. The resume is held to both off cases in
      `runtimeInvites.test.ts`, under the positive control the other four
      have, and the two joined routes beside them.
      Switching the master off while a session is already running tears
      it down rather than waiting for the next route to ask
      (`useInviteWatch.ts:42-47`, `test/lib/collab/useInviteWatch.test.tsx`),
      and one thrown while a session is still binding is caught on the far side
      of the await, so a bind that completes after the switch went off ends
      itself instead of coming up with the switch off.
      DNS-based peer discovery stays disabled in every state, so an idle ebb
      publishes nothing about itself.
    - **A switch is thrown for an install, not for a window.** Every window
      holds its own share of the one endpoint, so Listen for invites is only
      off once every window has heard it. A window learns what a sibling
      changed from `write_config`, which hands its rendered config straight to
      the other webviews (`src-tauri/src/config.rs`): the file watcher cannot
      carry it, because the write's own echo is what it exists to swallow.
      Without that hand-off the sibling keeps its hold and ebb stays bound, on
      mDNS and on a relay, while Settings reads off - and the next thing that
      sibling writes puts the old value back on disk. The shell half is held
      to reaching every window but the writer in `config.rs`'s tests, and the
      app half - a config arriving from elsewhere releasing this window's
      endpoint - in `test/lib/collab/useInviteWatch.test.tsx`.
    - A peer link carries one round and nothing else: no folder listing, no path
      access, no arbitrary read. Hold it to the standard
      `docs/security-review.md` sets for the loopback bridge.
    - **An EndpointId names a peer; it does not route to one.** With DNS
      discovery off, the only lookup left is mDNS, which answers across a room
      and no further, so a dial that carries an id alone spends its whole
      deadline waiting for an address that never comes and then fails. What
      makes a round work between two networks is a relay URL travelling by
      hand: a ticket carries the host's, and a peer already met carries its own
      back on the connection, where it is kept beside the round in its sidecar
      and beside the peer in the contact table. That is addressing, not a
      registry - nothing is published, and an idle ebb still says nothing about
      itself anywhere. Never close this gap by registering a discovery service.
    - **A pairing code is an address a person carries, not a registry.** A code
      is eight characters of Crockford base32, and both sides run one
      HKDF-SHA256 over it to reach the same Ed25519 key and, under a separate
      label, the same relay off iroh's default map. The host binds a second,
      temporary endpoint with that key and homes it there; the guest dials that
      endpoint at that relay from the endpoint it already has, so only the host
      binds anything new. The relay is derived rather than defaulted because a
      default homes each node on the nearest one, and a host in one region
      would never meet a guest in another - which is the tournament failure the
      whole thing exists to repair. Nothing is published and nothing is
      queried: the code moves by hand exactly as a ticket does, and DNS
      discovery stays disabled in every state. Never close the remaining gap by
      registering a discovery service. The derivation lives in
      `src-tauri/src/pairing.rs` and nowhere else - two implementations of one
      HKDF must agree byte for byte and they drift, and the web build cannot
      bind an endpoint at all, so it needs no copy. What crosses the pairing
      connection is a `pairHello` and a `pairAck` carrying a `Ticket` of the
      format that already exists, so `joinRound`, the sidecar, the redial
      ladder and the grade rules are untouched; the guest's EndpointId and
      relay are read off the connection iroh authenticated, never from what the
      guest says about itself. The master switch gates the pairing bind exactly
      as it gates the session's, in `collab.rs`'s `pair_start_gated`, and
      `test/lib/collab/runtimePairing.test.ts` holds both routes to the off
      case under a positive control. A code dies at the first of: the sheet
      closing, the session ending, ten minutes, or - for a partner code - the
      ticket going out. That last one kills it for everyone but the guest
      the ticket went to, named by the EndpointId iroh proved: the ticket is
      the first of three dials a join makes, and a partner whose join failed
      after it has to be able to type the same code again. `joinByCode`
      holds its pairing link across the ticket join for the same reason, so
      the two share one bind instead of dialling the host from a cold one.
    - **A collab command that waits on the network must be `async`.** Tauri
      runs a `#[tauri::command]` declared without it on the main thread, and a
      bind, a dial, a hang-up and a stop all wait on the network - which on
      the main thread is a frozen window. `collab.rs`'s `off_thread` puts the
      work on a blocking thread, which is also what makes driving the
      collaboration runtime with `block_on` legal: tokio panics doing that from
      a thread running async tasks. Both halves are held by the suite.
    - **A hang-up flushes what was already handed over.** `collab_send` only
      pushes a line onto the queue its writer task drains, so closing the QUIC
      connection and aborting that writer in the same breath discards whatever
      was queued a moment earlier - and the last thing a leaving peer says is
      exactly such a line. `Conn::hang_up` drops the sender, waits out the
      writer within `HANG_UP_GRACE`, and only then closes; the writer finishes
      its stream and waits for the far side, because a returned `write_all`
      means the bytes reached a send buffer and not that the peer has them.
      Hang-ups still in flight are held on `Live::closing` so `shutdown` waits
      for them rather than dropping the endpoint out from under one. Without
      all of that a window that closes is indistinguishable from a cable being
      pulled, and its partners sit on a chip that reads connected until QUIC
      times the connection out.
    - **A peer that leaves says so, and a peer that drops does not.** The
      `bye` a session sends on its way out is what stops the far side redialling
      it: `track` takes that peer out of the live map before closing the
      connection, so the close handler finds a connection nobody holds and
      leaves the backoff alone. A link that merely drops is still redialled by
      the side that dialled it, which is the ordinary case in a gym full of
      laptops. `QuitGuard` is what puts the farewell on the wire for a closing
      window: it writes the flow, then calls `shutdownCollab`, which unlike
      `endSession` binds nothing back afterwards.
    - **A contact is a partner and carries no grade.** What a peer may do is a
      property of one round, chosen at the invitation and kept in that round's
      own record, which is why `startCollabSession` seeds its grades from
      `knownRoundViewers` alone. A role in the contact table would be one
      global row frozen at the first save: two debaters who each saved the
      other differently would disagree about what the pair is, whichever of
      them happened to host would win, and a peer promoted mid-round would drop
      back to read-only the next time the round opened.
- **All flow I/O goes through the `FlowFs` port** (`src/lib/persistence/flowFs.ts`),
  never directly through `invoke` or a Tauri plugin. That is what lets the
  session, recents, and migration be tested against `flowFsMemory` instead of a
  mocked IPC layer. `tauri-plugin-fs` is deliberately not installed: flow I/O
  uses the six narrow commands in `src-tauri/src/flowfile.rs` so the webview
  never holds a general filesystem capability. `src-tauri/src/sidecar.rs` adds
  the two that persist a collaboration replica, and neither of those takes a
  path either. `src-tauri/src/swap.rs` adds the three behind the recovery
  copy: every save writes the round beside the config before the `.ebb` and
  drops the copy once the `.ebb` lands, so a flows folder the OS will not let
  ebb write (Controlled Folder Access guards Documents) still loses nothing,
  and the next open restores from it. They take the flow's path only to hash
  it into a filename. `src-tauri/src/folder_access.rs` adds the probe the start
  screen runs on Windows to catch Controlled Folder Access refusing the flows
  folder, and the one command that elevates: a UAC prompt adding ebb's own
  executable, read in Rust and never passed from the webview, to the allowed
  apps. `src-tauri/src/dragout.rs` adds the one that drags
  the open flow out to another app as a native file drag; it reads nothing and
  refuses any path that is not an existing `.ebb` file.
  `src-tauri/src/library.rs` adds the one behind Find a flow: it lists the `.ebb`
  files under a folder by their Round Info and sheet titles, never their cells,
  and runs only when the finder is opened.
- **An export is filed where the debater says, never into a downloads folder.**
  Excel export is a workbook the debater hands to a judge or a partner, so it
  ends with a save panel, not with a file appearing somewhere they did not
  choose. `saveExport` (`src/lib/export/download.ts`) routes the bytes: on the
  desktop through `saveDesktop.ts`, which opens the native panel and writes the
  result with `write_export_file` (`src-tauri/src/export.rs`, the one command
  that writes bytes rather than text); in a browser through the File System
  Access picker, falling back to an anchor download only where an engine
  offers no picker at all. Cancelling the panel writes nothing and reports no
  error.
- Keyboard-first UX is a core product value - preserve and extend keybindings
  rather than replacing them with mouse-only flows.

## Comments

Distilled from a 2026-07 audit that pruned drifted comments across `src/`.
A comment earns its place by stating a why, an invariant, or a non-obvious
edge case; otherwise leave the code bare.

- **Describe current behavior, in present tense.** Never narrate the change
  you are making: no "now uses X", "no longer stored", "previously",
  "replaces the old X". Those go in the commit message; the comment states
  the surviving fact ("deleting an argument never vaporizes the answers
  written under it"), not its history.
- **No plan or ticket artifacts.** Task numbers, milestone labels, and spec
  references ("(Task 6)", "M3:", "per spec") mean nothing to a future reader.
  This applies to section banners and test `describe` titles, not just prose.
- **No conversation echoes or thinking-out-loud.** Nothing addressed to a
  reviewer ("as requested"), and no left-in self-corrections ("... - wait,
  actually it calls orphanNode"). Resolve the thought, write the conclusion.
- **Update docs when the code they describe changes.** JSDoc drifts silently
  during refactors: after the `order` field became `row`, three navigation
  docs still said "order"; a test kept "Re-import to pick up the new
  navigator.platform" after the re-import was removed. When renaming a field
  or restructuring, grep comments for the old name too.
- **Attach JSDoc to the symbol it documents**, immediately above it - not
  above a neighboring cache variable or a sibling declaration.
- **No mirror comments** that restate the adjacent line ("// clear on
  unmount" on a cleanup assignment), and no hedges that misstate behavior
  ("assumes the group exists" on code that safely no-ops).
- **Section banners are a deliberate convention** (`// --- Actions ---...`);
  keep them, and keep directive comments (`eslint-disable`,
  `@ts-expect-error`) intact.
- **Use the model's vocabulary** (`src/lib/model/types.ts` is the source of
  truth): a **sheet** is a page of the flow (not "page"/"tab"); a **node** is
  an `ArgumentNode` datum; a **cell** is the grid slot at `(speechId, row)` -
  never conflate node and cell; a **speech** is a column identity ("column"
  is fine for the visual dimension); **side** is aff/neg while **role** also
  includes judge. In export code, disambiguate the app's `Sheet` from Excel
  worksheets explicitly.
- **A side is always aff/neg in the model, never in the UI.** The `Side` type
  is aff/neg for every event, but what the user reads comes from
  `sideLabels(event)`: Parliamentary calls the same two sides Gov and Opp and
  its debater slots PM/MG and LO/MO, not 1A/2A and 1N/2N. Never hard-code
  "Aff"/"Neg" into a surface that has the round in hand - the buttons, the
  round header, the ballot, and the exported workbook all read the event's
  labels. Settings is app-wide with no round to ask, so it stays aff/neg.
- **Use plain text**. Never add symbols, glyphs, or other unicode characters.
  Only use standard ASCII characters, unless absolutely necessary. When
  representing keyboard modifiers, use standard terms Meta, Alt, Ctrl, Shift
  instead of glyphs.

## Notes for agents

- There is no server; `npm run build` produces a static site in `./out`.
- The `?` dialog (`src/components/palette/KeybindingsCheatsheet.tsx`) is a
  keyboard-shortcut reference only; conceptual/workflow docs live on the
  external site at https://ebb.smodi.net (outside this repo).
- When adding a UI primitive, follow the existing `components/ui` (shadcn-style)
  patterns; `components.json` configures the generator.
- **Binding a printable key (no Ctrl/Meta) to a command is a trap.** With the
  grid focused and no editor open, Handsontable "fast edits" the selected cell
  on any printable keydown, opening an empty editor that commits over the cell
  and erases it before the app command even runs. `HotGrid`'s `beforeKeyDown`
  guard resolves such chords (bare keys, Alt+key) against the keymap and runs
  them itself so the grid never touches the cell; keep new printable bindings
  flowing through that path, not around it.
- **Ctrl/Meta+Arrow is the grid's, until a debater binds it.** The window
  keymap owns every other Ctrl/Meta chord over the grid, but these four are
  answered twice: Handsontable's grid context jumps to the far edge, and
  `HotGrid`'s own `smartJump` does the Excel-style walk. A binding left to
  `useKeymap` would run beside a cursor that had already left, so
  `beforeKeyDown` resolves the chord itself and swallows it, above the spacer
  guards so a leftward jump at the sheet's own first column still runs the
  command. In a text box all four stay native caret movement, which is why
  they sit in `intercept.ts`'s native editing chords beside Meta+A and Meta+Z;
  `reserved.ts` carries the horizontal pair, since Cmd+Left and Cmd+Right are
  the browser's history back and forward.
- **`Meta+O` is Insert Cell, not Open.** Both `Meta+o` and `Meta+O` belong to
  the cell and row insert commands a debater uses mid-speech, so `flow.open`
  carries no editor chord and no menu accelerator; the start screen binds a
  bare `o` instead. Check `presets.ts` and `reserved.ts` before claiming a
  chord - flowing owns most of the letter space.
- **`Meta+N` is New Window, not New Flow.** `flow.new` carries no editor
  chord and no menu accelerator, for the same reason `flow.open` does not -
  the start screen binds a bare `n` instead, and the command palette or the
  File menu still reach it by click.
- **The start screen's letters are actions, and its cursor is on the arrows.**
  `n`, `o`, `/`, `j` and `s` run New flow, Open, Find a flow, Join with a code
  and Settings, and `i` takes the oldest waiting invitation. `j` used to walk the
  column down;
  it does not, because a debater arriving with a code has no round open and
  the start screen is the only place they can be standing. `k` still walks up,
  and the arrows walk both ways. Join is also in the File menu, click-only
  like the rest of the collaboration commands, and `menuDispatch`'s
  `GLOBAL_COMMANDS` is what lets it run off the flow route.
- **Every window is a fully independent app instance; there is no "main"
  window.** `src-tauri/src/windows.rs` builds every window at runtime
  (`tauri.conf.json`'s `app.windows` is deliberately empty) with a unique
  `win-N` label; opening a `.ebb` from the file manager always creates a new
  window rather than steering an existing one. `windows::target_window`
  resolves "the window the user is looking at" for the handful of things
  that must reach exactly one window - a native menu action, the CardMirror
  bridge, a shared-editing session - since Tauri's own `emit` broadcasts to
  every open webview by default. `shutdown.rs` generalizes the flush-before-
  exit handshake the same way: closing one window flushes and closes only
  it; quitting (Cmd+Q, or closing the last window) flushes every open window
  and exits only once all of them confirm.
- **Never build a window from the main thread outside `setup()`.** On
  Windows, `WebviewWindowBuilder::build` deadlocks WebView2 when it runs in a
  synchronous command or an event handler: the app freezes with a black
  window that will not close, and nothing saves. A command that opens a
  window is `async` (`new_window`), and a handler hands the open to its own
  thread (the single-instance callback in `lib.rs`). The same goes for any
  command that waits on the disk, a process or the network: a synchronous
  `#[tauri::command]` runs on the main thread, so it is
  `#[tauri::command(async)]` unless it only touches memory.
- **A CardMirror source token names the cell's FIRST LINE, and a push that
  lands mints a new one.** Column mode folds a cite onto line 2 of the tag's
  cell and cell mode joins a whole send into one cell under the first item's
  token (`src/lib/bridge/flowPlan.ts`), so the only text ebb may push back
  into a document is the first line, and only when the first line is what
  changed; everything below it belongs to the flow alone. A successful push
  answers with a freshly minted token, and storing it back on the cell is not
  optional: the stored token anchors on the text that was just replaced, so a
  reply thrown away costs every later edit to that cell rather than only the
  next one.
- **ebb never pushes an emptied cell, a foreign-sourced cell, a remote peer's
  write, or a structured write.** An emptied cell has already dropped its
  link, so there is nothing to push and nothing to delete on the far side - ebb
  removes no document text under any state. A token minted on a partner's
  machine names a document the local CardMirror does not have, which is why
  the push reads `isForeignSource` exactly as jump to source does; a write
  arriving from a peer, and a write the app made structurally rather than a
  debater made by hand, are not edits anyone asked to publish. The push is
  gated by its own switch, `cardmirrorPushEdits`, off by default, read through
  `cardmirrorPushLive()` on top of the integration switch, and off is dead: no
  queue, no timer, no invoke. Success is silent, and each distinct failure
  reason toasts once per session and never again, because the trigger is a
  settled keystroke and a repeating reason would bury the round under corner
  messages.
- **A new line goes out only from the inside of a linked run, and only once.**
  A cell with no provenance of its own is pushed as `/insert-after` the node
  the cell above it came from, so a line a debater types into the middle of a
  card they flowed lands in the file with the rest of it. What bounds it is
  the run: a blank cell ends one, and the walk in `pushEdits.ts` requires a
  linked cell on both sides of the new line. Reading upward alone would append
  every analytic typed under a send to a document nobody asked to grow, so
  never relax the downward half. The reply's token is the cell's first, which
  is what turns it into an ordinary linked cell; an answer that settles
  nothing - a timeout, an unreadable reply, `internal`, or a request held
  behind the consent prompt - bars that line at that anchor for the session,
  because a rewrite asked twice leaves one node and a new line asked twice
  leaves two. A refusal that names a reason wrote nothing, so it is retried.
- **Send to CardMirror links the cells it sent, so provenance is not only
  inbound.** `/insert` answers with one token per block it created, and
  `linkSent` in `commands.ts` maps them back onto the cells: the rail, jump to
  source, and push on edit all follow from that one stamp. The mapping is
  positional, so it is all or nothing - the token count has to account for
  every line that went out, a cell holding a folded cite is charged for two
  blocks and keeps the first one's token, and anything else links nothing,
  because a cell claiming a block it does not own would have `/replace`
  rewrite a line the debater never chose. Only heading kinds come back with
  tokens: a body-kind send lands as card body text, which `/replace` refuses
  as `body-text`, so a token there would promise a link that cannot be used.
  A cell that already carries provenance keeps it - a send never moves a link
  that names where the text came from.
- **A line from a file has a `ref` and an empty `token`.** The file panel puts
  tags and cites on the flow and never card text, so `CellSource.ref`, which
  names the heading in its file, is all that can find the card again. The two
  are different claims: a token is a place in an open document, and a ref is
  not, so everything that jumps, pushes or draws the linked rail asks
  `isInDocument` and not whether there is a source. `token` and `key` are written
  as empty strings rather than left out because ebb 1.9.2 refuses to open a flow
  with a source missing either. A cell with a ref is never pushed as a new line:
  its bare tag would land in the document without its card.
- **The live routes belong to a CardMirror fork, and `hello` comes first.** The
  usual CardMirror does not have them and is sent one `hello` for as long as it
  runs, which `bridge.rs` remembers by its session token. `live.ts` is the gate:
  with the integration off it makes no call. The routes are named in Rust, so
  the webview cannot reach any other through that command.
- **Lines from a file go on the flow as a held piece.** They are picked up off a
  sheet that is not in the round (`OFF_FLOW` in `dropPiece.ts`) and put down by
  the code that moves any other piece, so making room, undo and what a partner
  hears stay one implementation. Undo carries them back there.
- **A line that could be lost or doubled is the only bug that matters in the speech
  sync.** `src/lib/speech/syncSpeech.ts` runs it, and three rules carry it. What both
  apps agreed on is what tells a new line from a deleted one, so it is written down
  only once both have it, later than the flow is saved, and a start that cannot be
  sure trusts only the lines it finds in all three. A cell's saved `id` is its line's
  id in the doc and is never used again for another. A list that was on its way while
  something was sent is thrown away. Change any of it with
  `test/lib/speech/syncRandom.test.ts` and `test/components/flow/HotGridSync.test.tsx`
  run over a few thousand seeds (`FROM` and `SEEDS`), not the handful they run by
  default. What they forgive, in `test/support/syncChaos.ts`, is only what the flow or
  CardMirror does without any sync.
- **ebb's own lines in the doc are known by their ids.** Hats, headings and number
  lines have ids hashed from the page or the answer (`lineIds.ts`), in a UUID version
  CardMirror never makes, so ebb knows one for its own even after a crash. None of
  them is ever a cell.
- **An answer's number is never part of a line's words.** It is in front of the first
  cell's words in the doc, as "Extend 1NC #1:" is on an extension, and moves without
  anybody touching those. `docLabels.ts` cuts it off once, where the doc is read, and
  `docEdits.ts` puts it back on where the doc is written. In between `text` is the cell's
  own words and `label` what is in front, and the two are merged each by itself
  (`frontOf` in `mergeSpeech.ts`). Compare words with `text`, and only ebb's own lines
  with `rawText`. A label is cut off only where ebb knows it for its own: "50 states
  fail" opens with a number too, and cutting that would lose what somebody wrote.
- **What a cell is part of is written on it, never worked out from its place.** A
  subpoint, a line under a header and one typed after Meta+Enter get their mark as the
  key is pressed or the words are typed (`typedUnder.ts`, `blockHeader.ts`), so opening
  a flow made before never renumbers it. Nothing is written on a blank cell that the
  cursor was only sent to. A block made on the flow has a name that starts with
  `OWN_BLOCK`, and only that kind is taken apart again.
- **An older ebb takes a number in front of words for words.** So the word a computer
  says over the peer link has `labels` in it, and while anybody on the doc leaves that
  out (`hasOlder` in `sharing.ts`) every number goes on a line of its own.
- **A line's id in the doc is CardMirror's to change.** A paste gives every line a new
  one, though it was only cut, and so does a merge of two docs that both had a line put
  in. `sameLine.ts` knows a pasted line by what it says in the ten minutes after it was
  cut, and `recognise` in `syncSpeech.ts` has it keep its cell. What went is written down
  at once and not with the rest, since a crash can come between the cut and the paste.
- **Two lines that say the same are two lines.** Debaters write "Conceded" under one
  argument after another, so words alone never take a line out of the doc or keep one
  off the flow. A pasted line stands in for one ebb put back only where the whole card
  is the same, a line of a word or two is never paired with a cell that has no name
  once the two have been synced (`claim` in `naming.ts`), and a copy two computers made
  goes only where a whole run is there twice (`putInTwice`). Where ebb cannot be sure, a
  line is there twice for the debater to see, and never gone.
- **What comes from the speech doc arrives as a partner's change.** `writeFromDoc`
  records ops and goes through `applyRemote`, so it is on no undo stack, a partner
  hears of it, and an open editor is left alone. Never write it on the grid directly.
- **On a flow others write on, the doc's lines go in new cells.** A partner can be
  typing in any cell there is, a blank one too, so `flowEdits.ts` makes a cell for a
  line and moves the one under it whole. Its ops count rows, so they are `exact`: two
  cells that partners made at once can share a rank, and an insert between them would
  otherwise land one row lower and the next write go over a line.
- **ebb takes out of the doc only what it put in, as it put it in.** That is a card from
  a file nobody has touched, or a line whose stamp is the one it went in with
  (`bare` in `syncMemory.ts`). Any other stays when its cell goes, headings and number
  lines too, and ebb offers to delete it there as well. A `remove` never goes out
  without a stamp.
- **A line can leave the speech and come back**: crossed out, on a page that was taken
  out, in another speech, or undone on either side. Its cell is on the flow all along,
  so what the doc has for it is never a new cell (`leaveOutside`), and when it is back
  each side is compared with what the two last had alike (`withPlaces`).
- **Which side has the newer words is known or it is not.** `lastAlike` works it out
  from all a line is known to have said, which is written down as soon as it is agreed
  on, so it holds after a crash and when CardMirror opens an older save. Where nothing
  says, `keepBoth` has the two be two lines. Never settle it by how alike they are.
- **One computer syncs a doc that partners share.** Two would each add what they see
  on one side to the other, so the computer hosting the flow picks one
  (`src/lib/speech/sharing.ts`) over a `sync` message on the peer link that carries
  ids, stamps and settings and none of the words. The others keep up and write nothing but
  the cards of their own files, and one that cannot reach the host waits. So does one
  that takes over before its copy of the doc has the lines the last one put in, which it
  knows by the names those cells have (`isBehind` and `notHere` in `syncSpeech.ts`):
  putting them in as well would have each there twice once the copies meet. Two can
  still overlap for as long as it takes to hear that a link dropped, so whatever they
  make has to come out the same on both: names worked out from the replica's own name
  for a cell, headings hashed from the answer, and a repeated id settled by a rule
  that needs no asking (`oneOfEach` and `extraCopies` in `naming.ts`).
  `test/lib/speech/syncShared.test.ts` runs two whole copies of ebb against each
  other with both links dropping.
- **A partner's change goes to the doc in a call of its own, with `undo: false`,** so
  undo in CardMirror never takes back what somebody else did on the flow.
- **A synced column has one way out.** While a speech is synced, `pushEdits.ts` and
  Send to CardMirror pass it over, because a line that goes two ways is a line twice.
- **ebb+ never updates itself to an ebb.** It has one address to ask, its own releases,
  in `tauri.plus.conf.json`, and asks nothing at all until the public half of a signing
  key is there too (`updatesLive()` in `src/lib/plus/brand.ts`). ebb's releases would
  replace it and take away everything it adds.
- Prefer `git rebase` over `git merge` when integrating changes to maintain a
  linear history.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
