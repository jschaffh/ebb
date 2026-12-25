# ebb+ changelog

What ebb+ adds to and changes in [ebb](https://github.com/shreerammodi/ebb).
What it takes from ebb is in [CHANGELOG.md](CHANGELOG.md), which is ebb's own
file and is left as ebb writes it.

This changelog uses the [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
format, and ebb+ has version numbers of its own.

## [Unreleased]

## [1.0.0] - 2026-12-24

Based on ebb 1.9.2, with the changes ebb made after it.

### Added

- **Abbreviations.** Type a trigger and a space in a cell and ebb+ writes it out:
  `t/` becomes `Turn:`, `nu/` becomes `Non-unique:`, `dta` becomes `drop the
  argument`. Ten come with ebb+. Change, add or remove any of them under Settings >
  Abbreviations, or switch the whole thing off.
    - Only a whole word counts, so `data` and `impact/t/` are left alone. Case is
      ignored, and a capital at the front carries over: `Dta` becomes `Drop the
      argument`.
    - Undo right after one brings the shorthand back, and it stays that way when you
      type on. Enter and Tab save the cell as you typed it.
    - It works in flow cells and not in the RFD. A partner in a shared round sees the
      finished words.
- **Themes that color the sheet.** Settings > Display has seven new themes: Snow,
  Paper, Cream, Sky, Mist, Slate and Dark. They color the flow sheet as well as the
  app around it, and Dark is dark throughout. The dark mode you had is now called
  Dark/White, and nothing changes unless you pick a new one. Printing and Excel stay
  black on white.
- **Make your own theme.** New theme starts from what is on screen. Pick or type
  eight colors, and the whole app shows the result as you go. Colors that are hard to
  read are named, and a readable shade is used in their place. The Aff and Neg colors
  you set yourself still win over any theme, in a lighter or darker shade where the
  exact color would be lost. Every theme is in the command palette.
- **Times New Roman is a flow font.** It uses the copy on your computer. Linux falls
  back to Liberation Serif.
- **Find a flow.** Press `/` on the start screen and type anything you remember about
  the round: a team, a tournament, a judge, a sheet title, or words from the RFD or
  the round report. When the words are somewhere the result does not show, it quotes
  that line.
    - Narrow it with `t:` for tournament, `r:` round, `aff:` or `neg:` team, `j:`
      judge, `won:` decision, and `sheet:`, `rfd:` or `report:` for what was written.
      Put quotes around a value with spaces, as in `t:"harvard westlake"`.
    - It covers your flows folder and the folders in it, and reads them only when you
      open it. Flows that are only in iCloud or OneDrive are listed by name and not
      downloaded.
- **Round report.** Round Info has a box for what was read, one line per speech, in
  the format the wiki uses, with a button to copy it. Draft from flow fills it in from
  your sheet titles, offline, with each side's first and last speech. It saves with the
  flow, reaches your partner in a shared round, and is on the Info sheet of an Excel
  export. Two people typing in it at the same moment can lose letters.
- **AI features, off by default (desktop only).** Settings > AI connects ebb+ to
  Anthropic or OpenRouter with your own key. Requests go straight from your computer
  to the provider and are billed to you, and nothing is sent until you press a button.
  The key is kept in a private file apart from your settings, and one pasted into the
  Model box is refused. Many tournaments
  restrict AI during rounds, so check the rules first.
    - **Fill in from a pairing.** Paste a Tabroom card, a schematic row, a text blast
      or a chat message into Round Info. ebb+ shows what it found next to what you
      have, marks anything that was not in your paste, unticks a team it cannot tell
      from the one you have, and changes nothing until you press Apply. Swap sides
      handles a flip. A pairing that names no sides keeps the ones you have. A name you
      typed stays when the paste only shortens it or writes it another way, and one that
      may be a nickname is marked "Check the name" and left unticked.
    - **Draft with AI (experimental)** turns your flow into a round report. It sends
      the whole flow, including anything a partner typed, and shows you the draft to
      use or cancel.
- **See who is on ebb.** The list of connected partners says who is on ebb, and that
  automatic numbers and tags do not show there.
- **Sync your speech with the speech doc.** Meta+L (Ctrl+L off Mac) keeps a speech
  on your flow and the doc CardMirror marks as the speech doc the same, both ways.
  Each page is a hat, each answer gets a heading, and your cells go under it, with
  the whole card for a line from a file. The first line of an answer opens with its
  number, in the format your flow has it: "2AC #1 [xxx] Signal, not intent". Over a
  card the number has a line of its own. Reword, move or delete a line on either side
  and the other follows. This needs a CardMirror that can sync, and nothing is sent
  until you press the key.
    - The top bar says "Synced with Speech 2NC". Press it, or the key again, to
      stop, change the speech, or bring the doc to the front. If CardMirror closes
      it says "Sync paused" and goes on when CardMirror is back.
    - A change to a card's text, highlighting or underlining stays in the doc. A
      new tag, analytic or card you write there becomes a cell, and headings and
      number lines you reword there stay reworded.
    - ebb+ asks before it adds lines the doc already has, and before it takes most of
      a speech off your flow because the doc was emptied. A line you deleted or crossed
      out on the flow stays in the doc if you wrote it there or worked on it there, and
      ebb+ says so with a button to delete it there too.
    - Cut and paste in the doc moves a line or a whole answer on the flow, and its
      cells keep their numbers and links.
    - A page is in the speech once you write on it. Right-click its name to add it or
      take it out.
    - With a flow shared in ebb+, each of you can sync a speech doc of your own. If you
      co-edit one doc in CardMirror too, one computer syncs it for both and the other
      says "Synced by" and your partner's name. Another takes over if that one quits.
      A card goes in from the computer whose file it is in, or as its tag after five
      seconds without it. A computer cut off from the flow waits, and so does one whose
      copy of the doc is missing lines your partner's computer put in it. "Sync from
      here" goes on without waiting, for when that computer is gone for good.
    - Under Settings > Editor > CardMirror, choose whether it starts by itself, what
      headings say, what goes after a number, whether that is what you wrote, the
      argument you answer or nothing, and what the neg block is called.
      "Change the text after this number", in the command palette and the right-click
      menu, sets that for one answer.
    - Headings can be your own words. Choose "My own words" and write them with
      %Speech%, %Number%, %Argument% and %Block% where those go, or make a block
      header on the flow, which goes in the doc in place of the "AT:" heading.
- **Your files beside the flow.** Meta+F (Ctrl+F off Mac) or Files in the top bar
  opens your CardMirror files in a panel next to the flow: pinned ones first, then
  the one that goes with the sheet you are on, then recent ones. Open one for its
  whole outline, each line tagged as a pocket, hat, block, card or analytic. This
  needs a CardMirror that shares its file list, with "Allow file search for other
  apps" turned on in its settings.
    - Enter puts a line on the flow at the cursor, and a block brings all its
      cards. The cursor goes on to their next argument you have not answered and
      the panel keeps the keyboard, so three answers are Enter, Down, Enter, Down,
      Enter. You can also drag any line onto the flow. Either is one undo.
    - Type to filter a file by heading, tag or cite. Meta+Up and Meta+Down jump
      between blocks, Left and Right close and open a line, and Alt+1 to Alt+4 show
      down to pockets, hats, blocks or everything.
    - A file opens where you left it, even after a restart. The first time, it
      opens on the line that shares the most words with the argument beside the
      cursor.
    - Tab goes back to the flow with the panel open, and Esc goes back to the file
      list and then closes it.
    - The flow gets the tags and cites and never the card text, and your files are
      never changed.
- **Automatic argument numbers.** Under Settings > Editor > Argument numbers,
  choose Automatic and ebb numbers your answers for you in a policy round: the
  2AC's on case as "1NC #1", and the block's on offcase as "2AC #1". A number
  is the argument the answer sits beside, counted down their column or read
  from the markers typed in it. It is drawn in front of the text, never typed,
  so it moves with the flow and prints and exports with it. Typed stays the
  default and works as it always has.
    - Alt+1 to Alt+9 set the number, and make several selected cells one
      answer. Alt+. and Alt+, move it and every answer after it up or down.
      Alt+> and Alt+< cover one more argument or one fewer. Alt+/ gives a cell
      the same number as the one above, and Alt+0 takes the number off, for an
      overview. Pressing Alt+/ or Alt+0 again undoes it. Both are in the
      right-click menu or the command palette too.
    - Alt+/ on one of their arguments makes it a subpoint of the one above it. It
      gets a small "-", and your answers beside it keep the number of the argument
      it is part of. Alt+0 leaves one of their cells out of the count.
    - Insert argument number (Meta+Enter, Ctrl+Enter off Mac) goes down to another
      line of the same answer instead, whatever it is beside. It uses the blank cell
      there if there is one, so your answers further down stay where they are.
    - "Enter stays on the same number", under Settings > Editor > Argument numbers,
      has Enter do that as well. The down arrow goes on to the next number.
    - A block sent from CardMirror is one answer, however many cells it takes,
      and so are cells under one group bar. An answer says its number once, on
      its first cell.
- **Your own block headers.** Alt+B makes a cell a block header, and pressing it
  again makes it a plain one. What you type under it with Enter, line after line, is
  part of the same answer, and so is a card you put there. They are all dragged
  together. The down arrow goes on to the next answer, and Alt+/ takes a line out from
  under the header. It is in the right-click menu too.
- **Labels for extensions.** With automatic numbers on, an argument extended
  into the 1AR on offcase or the block on case can say which one it is, as
  "Extend 2AC #3:" in place of the arrow. Both are off until you turn them on,
  and the text is yours to change.
- **Bold, italic and underline on part of a cell.** Select words in a cell and
  press Meta+B, Meta+I or Meta+U (Ctrl off Mac) to format just those words, and
  again to take it off. With the whole cell selected the key formats all of it.
  The formatting shows once you leave the cell, stays on the same letters as you
  type around them, and carries into print, Excel and the Decision view. An
  older ebb opens the file with its text intact and without the formatting.
- **Drag blocks, cards and answers around the flow.** Pick a cell up by the tag
  in its corner, or by the grip that shows when you point at one without a
  tag. A BLK tag takes the whole block, a CARD tag inside a block takes that
  card, and any of several selected cells takes them all. A bar shows where it
  will land, and Esc cancels. When there is not enough room, empty rows open
  across the whole sheet, so every other answer stays beside its argument, and
  the rows a piece leaves empty close up. Hold over a sheet's name for half a
  second to drop it on that sheet. One drag is one undo.
  Automatic numbers follow what is dragged, and so does a number you set. A line
  added to an answer is an answer of its own once it is beside another argument.
- **Match a dropped answer to its argument.** A block that runs past its argument
  puts the count behind the rows below it, so a block dropped beside "2AC #4" can
  say #2. With this on, under Settings > Editor > Argument numbers, it says #4,
  and follows that argument if it moves. Off by default. A number you set stays
  either way.
- **Blocks from CardMirror stay together.** Clicking a BLK tag selects the
  block and its cards, so Delete removes it and cut takes it. Blocks sent
  before this version have no tag and move one cell at a time.
- **Labels for arguments.** Star (Alt+S), impact (Alt+I) and dropped (Alt+D)
  put a small mark in front of a cell's text, and pressing the key again takes
  it off. Alt+X clears every label on the selection. Labels are drawn rather
  than typed, so they never have to be deleted, and they print.
- **Answer in next speech (Alt+R).** On an argument, moves to the same row of
  the other side's next speech and links the two. When the answer is on a
  different row it says what it answers, such as "re: No impact", and it keeps
  pointing at the argument as rows are added, moved or cut. Pressing Alt+R
  again while the answer is still empty takes the link off and goes back.
- **Type tags.** Cards, analytics (Alt+A), and the pockets, hats and blocks
  CardMirror sends say what they are in the top right corner of the cell. Turn
  them off under Settings > Editor > Show type tags.
- **Search by label.** In the search box, `*` lists the starred arguments and
  `!` the impacts. Words after either one narrow the list.

### Changed

- **ebb+ is an app of its own.** It has its own name, icon and settings, and installs
  beside ebb. The first launch copies your ebb settings and recent flows, but not the
  switches for shared editing and update checks. Partners save it as a new contact. It
  does not look for updates yet: new versions are on
  [its releases page](https://github.com/jschaffh/ebb/releases).
- **Undo leaves a partner's changes alone in a column you shifted.** Undoing an
  inserted or moved cell used to put the whole column back as it was, and with it
  took back anything a partner had written there since. It now takes back only what
  you did.
- **Bold pressed while typing belongs to the edit.** It goes on the cell when
  you leave it, in the same undo step as the text, and Esc drops it along with
  what was typed.
- **Move cells carries a block as one piece.** On a cell in a block, the arrow
  keys choose where it goes, in any speech and on any sheet, and Enter drops it
  the way a drag would. Cells outside a block move as they always have.
- **Undo takes back a mark.** Bold, highlight, card, group and kicked are now
  undo steps like the new labels are. Undo used to skip past them to the last
  change of text.

### Fixed

- **Flows open in ebb after Send to CardMirror.** ebb refused a flow with a cell that
  had been sent there. ebb+ writes that cell so ebb can read it, and repairs older
  flows when it opens or saves them.
- **Both lines are kept when you and your partner type while disconnected.** Two lines
  typed at the same place could become one, without a word. Both are now there when you
  connect again.
- **Moving from ebb to ebb+ keeps a shared round whole.** Opening the round in the other
  app, opening it with sharing off, or taking turns between the two on one file could
  put every line in twice the next time it was shared. If ebb+ cannot tell that two
  copies of a round are the same lines, it saves your partner's as a flow of its own and
  says so.
- **Move cells keeps the marks in a shared round.** Putting a block down took the
  highlights, cards and labels off the rest of its column, on both screens.
- **A round can be shared again by someone else.** Joining a round you already had, from
  a different host, said Joined and never connected.
- **An old recovery copy no longer replaces a newer flow.** A copy left by a save that did
  not go through could open over work done since, in ebb or on another computer. The
  newer flow opens, and what only the copy has is saved beside it.
- **Your labels survive a partner on ebb.** Stars, type tags, numbers and bold words
  stay on your flow when a partner on ebb restyles, edits, moves or undoes the cell. They
  go only if the cell is emptied. They also stay in the file when ebb edits and saves it,
  on every line ebb did not change.
- **A sheet is not doubled when a round is shared again.** Working on a shared round
  alone and then sharing it again could leave every line of a sheet in it twice. It
  happened after sending a cell to CardMirror, and when a partner on ebb had an ebb+
  label on the sheet.
- **A line is not lost when you open a cell between two partners' lines.** Two people who
  typed at the same spot, or worked apart and reconnected, had lines nothing could be put
  between, so what you typed in the new cell went over the lower one.
- **A partner can type while you move a cell.** Pressing Enter used to wipe what they had
  written in that column since you picked it up. The move now goes on around it, and a
  line you move past keeps what they changed on it.
- **Two versions of one flow no longer mix.** If you and the host each worked on your own
  copy before sharing, the host's round now opens as a flow of its own and yours stays as
  it was. With a partner on ebb, both get what they lack if one of you only flowed on. If
  a line differs, ebb+ does not share the round with them and tells you what they can do.
- **Two rounds started from one flow stay two.** Save As kept the round's identity, so two
  rounds started that way ran together when both were shared with the same partner.
- **A round can go back to ebb.** Sharing a round from ebb+ and then from ebb on the same
  computer put every line in twice. ebb+ now leaves ebb what it needs to know them by.
- **You are told when a partner on ebb is not really connected.** Someone still in the
  session you had on ebb sees "Joined" when they type your new code, and nothing crosses.
  ebb+ now says to have them press End session and type it again.
- **Two people can fill the same blank cell while disconnected.** The later line used to
  replace the other without a word. Both are kept now, one under the other.
- **Undo of a long move keeps what your partner wrote.** After moving a cell two rows or
  more, undo took back what they had written since on a line it passed.
- **Closing a shared flow leaves the round.** It used to stay connected with nowhere to put
  what your partner typed, and opening the flow again did not bring it back.
- **Unsaved work survives a file from a computer whose clock is ahead.** So does work in a
  folder ebb+ may not write to: it is kept, you are told, and each open tries again.
- **Undo in a cell stops at the text it opened with.** One Ctrl+Z too many could bring in
  words from another cell, and redo then doubled them.
- **On Windows, uninstalling ebb leaves `.ebb` files opening in ebb+.**
- **Shortcuts can be rebound to Option keys on a Mac.** Recording one saved the
  character Option types instead of the key, so the new shortcut never fired. If
  you have one saved that way, record it again.
- **Undo no longer writes over the sheet you switched to.** After a change on
  one sheet, undo or redo on another put the old text into the same cell of the
  sheet on screen and erased what was there. Undo now goes to the sheet the
  change was made on and takes it back there. In a shared round it still finds
  the right row when your partner has added or removed rows on that sheet.
- **Undoing a row delete gives your partner the row back too.** In a shared
  round they got an empty row, without its text or its marks. And if they had
  added or removed a row above it in the meantime, the marks came back on the
  wrong row on your own screen.
- **A row inserted low on a sheet no longer shifts a partner's short columns.**
  In a shared round, inserting a row below the last cell of a column moved
  that column's cells down on your partner's screen and not on yours.
- **Alt shortcuts no longer open the cell under them.** Alt+[, Alt+], Alt+H,
  Alt+L and Alt+\ each opened the selected cell for editing as well as doing
  their own job. With append mode off that editor was empty, so moving to
  another cell erased the text of the one before it.
- **A copied cell keeps its line breaks.** Pasting a cell with more than one
  line inside ebb changed how the breaks were stored, so the copy and the
  original looked alike and were not the same text.
- **A partner's changes reach both panes of split view.** Opening split view
  in a shared round stopped them from showing in the first pane, and closing it
  did not bring them back. The next edit there then saved the old text over the
  partner's. Each pane now follows its own sheet, and a partner writing on one
  does not move the cursor out of the other.
- **A partner cannot move you to the other pane.** When a partner deleted the
  sheet in the other pane of split view, or swapped the speaking order, the
  cursor jumped there even in the middle of a word. After a delete, both panes
  could also end up on the same sheet. The other pane now takes a different
  sheet and yours is left alone.
- **Jumping to the sheet in the other pane keeps the cursor with it.** The two
  panes trade sheets, and the cursor used to stay behind on the old one.
- **Switching panes keeps what was being typed.** Alt+H and Alt+L left a
  half-typed cell open in the pane being left. It is now entered in its cell,
  as it already was when clicking into the other pane.
- **Undo keeps marks in step for a partner.** In a shared round, undoing a
  delete, a cut or a paste brought a cell's marks back on your screen and not
  on your partner's.
- **A flow keeps saving after a cell is sent to CardMirror.** Sending a cell,
  or pushing a new line into a document, linked it in a way the flow file
  refused, so nothing in that flow was saved from then on, not even its
  recovery copy. If a cell's marks ever cannot be saved, the flow is now saved
  without them instead of not at all.
- **Moving a cell keeps its link to CardMirror on it.** Move cells left the link
  behind, on whichever cell took the moved one's place, and Esc out of a move
  misplaced it too. Jump to source then opened the wrong card, and with Push
  edits to CardMirror on, editing the cell that had picked up the link would
  rewrite the wrong line in the document.
