# Files Panel

A Claude Code mod that adds a card-style **Files** pane beside the chat: what Claude is reading or editing right now, the files it touched this session, and a colored file tree of the project.

## What it shows

- **Status card**, colored by what is happening, with an animated pixel Clawd:

  | Status | Card | Clawd |
  |---|---|---|
  | IDLE | grey | asleep, Zs drifting up |
  | RIGHT NOW, reading | purple | reading a book on a sofa, pages turning |
  | RIGHT NOW, editing | orange | writing a letter at a desk |
  | DONE | green | hopping with a chequered finish flag |

  It also shows the git branch and how many files are not committed, a legend (Read, Edited, Not committed, Done), and a ↻ refresh button in its top-right corner.
- **Find a file** search box, with a **Show sizes / Show dates** toggle beside it that keeps its size while the search box fills the pane's width.
- **Claude touched**: the files read, edited, created or committed this session; click one to open it.
- **Right-click** a file or folder in either list for a menu: **Open**, or **Open file location** (Explorer with the item selected). Click anywhere else, or press Esc, to close it.
- **All files**: the project tree with file-type badges, folders that expand, and a dot on files Claude touched or that git sees as changed.

The animations stop when the system asks for reduced motion. The pane follows the app's theme.

## Use

Run `/files-info` to open the pane.

## Requirements

- Claude Code desktop app (the pane and its pictures are drawn there).
- Opening a file from the pane uses `cmd /c start` and its location PowerShell and Explorer, so those parts work on Windows only.
- Git status needs `git` on the PATH; outside a git folder the card says so.

## Install

```
/plugin install files-panel --marketplace dhiepraaa/files-panel
```

Then run `/reload-plugins`.

## Develop

```
claude plugin validate .
claude plugin test .
```

## License

MIT
