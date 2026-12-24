# ebb+ changelog

What ebb+ adds to and changes in [ebb](https://github.com/shreerammodi/ebb).
What it takes from ebb is in [CHANGELOG.md](CHANGELOG.md), which is ebb's own
file and is left as ebb writes it.

This changelog uses the [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
format, and ebb+ has version numbers of its own.

## [Unreleased]

Based on ebb 1.9.2, with the changes ebb made after it.

### Added

<!-- NEW Added -->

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
      Alt+> and Alt+< cover one more argument or one fewer. Alt+/ joins the
      answer above, and Alt+0 takes the number off, for an overview. Pressing
      Alt+/ or Alt+0 again undoes it.
    - Insert argument number (Meta+Enter, Ctrl+Enter off Mac) adds a cell to
      the same answer instead, since there is no number to type.
    - A block sent from CardMirror is one answer, however many cells it takes,
      and so are cells under one group bar. An answer says its number once, on
      its first cell.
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

<!-- NEW Changed -->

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

<!-- NEW Fixed -->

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
