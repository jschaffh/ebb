<div align="center">

<img src="public/icons/icon-512.png" alt="The ebb+ icon" width="112" />

<br />

<img src="public/logo.svg" alt="ebb+" width="200" />

**Keyboard-first flowing for competitive debate.**

[![License: MPL 2.0](https://img.shields.io/badge/License-MPL_2.0-7c3aed.svg)](https://www.mozilla.org/MPL/2.0/)
[![Latest release](https://img.shields.io/github/v/release/jschaffh/ebb?label=Download&color=7c3aed)](https://github.com/jschaffh/ebb/releases/latest)

</div>

**ebb+** is a desktop app for flowing debate rounds. It is
[ebb](https://github.com/shreerammodi/ebb) by Shreeram Modi with more features. It
shares rounds and files with people who use ebb, installs beside it, and keeps taking
its updates. Every flow is a file on your own computer: there is no account, no server,
and it works with no internet.

## What it adds to ebb

- **Speech docs that follow the flow.** Meta+L keeps your speech on the flow and the
  speech doc in CardMirror the same, both ways: each page is a hat, each answer gets its
  heading and number, and cards bring their whole text.
- **Argument numbers that count themselves.** Answers are numbered by the argument they
  are beside. Meta+Enter adds another line to the same answer, and Alt+/ makes a subpoint.
- **Your files beside the flow.** Meta+F opens your CardMirror files in a panel, ready to
  put blocks and cards on the flow.
- **Block headers, labels and dragging.** Alt+B makes a header, and Alt+S, Alt+I and Alt+D
  mark an argument as starred, an impact or dropped. Pick up a block, a card or an answer
  by its tag and move it.
- **Shorthand.** Type `t/` and get `Turn:`. Change the list or add your own.
- **Themes for the whole sheet**, and an editor to make your own.
- **Find a flow.** Press `/` on the start screen and type anything you remember of a round.
- **Round reports**, one line per speech, in the format the wiki uses.
- **AI, only if you want it.** Off until you turn it on, with an API key of your own. It
  fills in Round Info from a pasted pairing or drafts a round report when you press the
  button, and at no other time. Many tournaments restrict AI during rounds.

[CHANGELOG-PLUS.md](CHANGELOG-PLUS.md) has every change. Meta is Command on a Mac and
Ctrl everywhere else, and Alt is Option on a Mac.

The CardMirror features need a CardMirror that has them. ebb+ says so if yours does not.

## Installing

Get the newest version from the [releases
page](https://github.com/jschaffh/ebb/releases/latest). The first launch copies your
settings and recent flows from ebb if you have it, and changes nothing there.

ebb+ is not signed with a paid certificate, so your computer asks before it opens it the
first time.

### Mac

Needs macOS 11 (Big Sur) or later, on Apple Silicon or Intel.

1. Download the file that ends in `universal.dmg`.
2. Open it and drag ebb+ to your Applications folder.
3. Open ebb+. If macOS says it cannot check it for malicious software, go to System
   Settings > Privacy & Security, scroll down, and click Open Anyway.

If macOS says ebb+ "is damaged and can't be opened", it is only quarantining the
download. Run this in Terminal and open it again:

```bash
xattr -dr com.apple.quarantine "/Applications/ebb+.app"
```

### Windows

- **Installer:** download the file that ends in `-setup.exe` and run it.
- **Portable:** download the file that ends in `-portable.exe` and run it. It installs
  nothing, and does not open `.ebb` files by a double-click.

If Windows says it protected your PC, click More info > Run anyway.

### Linux

Download the file that ends in `.AppImage`, make it executable and run it. There are
`.deb` and `.rpm` packages too.

```bash
chmod +x ebb*.AppImage && ./ebb*.AppImage
```

The `ebb-bin` package on the AUR is ebb and not ebb+.

## Using it with ebb

- **One round, both apps.** A partner on ebb can join your round and you can join theirs.
  They do not see the marks only ebb+ has, such as stars and argument numbers, and you
  keep yours.
- **One file, both apps.** Either opens the other's `.ebb` files.
- **What to look out for** is under [Known problems](docs/EBB-PLUS.md#known-problems).

## Building from source

Needs [Node.js](https://nodejs.org/) and npm. The desktop app also needs
[Rust](https://rustup.rs/) and what [Tauri](https://tauri.app/) asks for on your system.

```bash
npm install
npm run dev              # the web version, at http://localhost:3000
npm run desktop:dev      # the desktop app
npm run desktop:build    # an installer, in src-tauri/target
```

These build the app without an installer, into `src-tauri/target/release`:

```bash
npm run desktop:build:bin              # the bare program, on any system
npm run desktop:build:macos            # ebb+.app for this Mac
npm run desktop:build:macos-universal  # ebb+.app for Apple Silicon and Intel
npm run desktop:build:linux            # an AppImage
```

## Developing

```bash
npm test             # the tests
npm run test:compat  # one round shared with the real ebb
npm run lint
npm run format
npm run build        # the web version, to ./out
```

[AGENTS.md](AGENTS.md) has the rules the code keeps to, and
[docs/EBB-PLUS.md](docs/EBB-PLUS.md) maps what ebb+ adds, how it takes a release of ebb,
and how it is released.

## Credit

ebb is by [Shreeram Modi](https://smodi.net), under the [Mozilla Public License
2.0](https://www.mozilla.org/MPL/2.0/), and so is ebb+. The license covers the code and
not the name ebb. [ebb's documentation](https://ebb.smodi.net/docs) covers what the two
have in common.
