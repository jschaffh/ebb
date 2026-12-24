# Known issues

What is known to go wrong and has not been fixed. Take an entry out when it is.

## Speech sync

Two lines that say the same count as two, because taking one for a copy of the
other could delete something a debater wrote twice. So where ebb cannot be sure,
a line is there twice to be seen, and it is safe to delete either one.

### A line can show up twice

- **Moved and cut at once.** You move a cell on the flow, then cut its line in
  the doc within about a second and paste it. ebb puts the line back for the move,
  and the paste is there as well. Seed `5000087` of
  `test/lib/speech/syncRandom.test.ts` does this.
- **A very short line, with a computer disconnected.** You cut or move a line of
  one or two words while your computer or your partner's is cut off from the flow
  or the doc.
- **Moved and reworded at once.** A partner moves a cell while you reword it. The
  shared flow itself keeps both, with or without a speech doc.
- **A crash between a cut and its paste.** ebb or CardMirror quits after you cut
  a line and before you paste it.

### A number can end up in a cell

- **A numbered line that was copied, or cut, and reworded before ebb saw it.** With
  nothing set to go after the number, "2AC #1" at the start of a line in the doc that
  ebb has never seen can be something you typed, so it stays in the cell with the rest.
  So does what you wrote after the number of a line like that.

### Alt+B does not put everything back

- **A card, or a cell with its number taken off.** Pressing Alt+B twice on one of these
  leaves it a plain cell that is counted. Undo puts it back as it was.

### Words or a line can be lost

- **Both apps crash within seconds of each other.** ebb can keep the older wording
  of a line that was being changed.
- **A shared doc and a connection that drops.** Random runs of two computers on one
  doc, whose links drop far more often than real ones, have turned up a lost line
  about once in a few thousand sessions. Each one found has been fixed, and there
  can be more.

## Shared rounds

What can go wrong between two people in one round, with ebb or with ebb+, is under
"Known problems" in [EBB-PLUS.md](EBB-PLUS.md).
