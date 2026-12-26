import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Act, ActKind, Git, GitRead, Live, Menu } from '../types'

const PANE = 'files'

const rootA = atom({ plugin: 'files-panel', key: 'root' } as const, '')
const expandedA = atom({ plugin: 'files-panel', key: 'expanded' } as const, [], { shape: 'exp-1' })
const queryA = atom({ plugin: 'files-panel', key: 'query' } as const, '')
const sizesA = atom({ plugin: 'files-panel', key: 'showSizes' } as const, false)
const actsA = atom({ plugin: 'files-panel', key: 'acts' } as const, {}, { shape: 'acts-1' })
// The calls on files that are running, oldest first: several can run at once.
const liveA = atom({ plugin: 'files-panel', key: 'live' } as const, [], { shape: 'live-1' })
const turnA = atom({ plugin: 'files-panel', key: 'turnAt' } as const, 0)
const gitA = atom({ plugin: 'files-panel', key: 'git' } as const, { seq: 0, git: null }, { shape: 'git-2' })
const menuA = atom({ plugin: 'files-panel', key: 'menu' } as const, null, { shape: 'menu-2' })
// The menu (by its id) drawn while the pane had the keyboard, and the one the keyboard then left.
// A click anywhere else in the app (the chat, the prompt) is heard only as the pane losing the keyboard.
let heldMenu = 0
let leftMenu = 0

// Height of one file row, and of the right-click menu, in cells.
const ROW = 1.5
const MENU_H = 6.5
const MENU_W = 24

// ---------- colours ----------
const PURPLE = '#8B6CEF'
const ORANGE = '#E07B39'
const BEIGE = '#C9B48A'
const GREEN = '#3E9B57'
const BLUE = '#4A90D9'

const BADGES: Record<string, [string, string]> = {
  js: ['JS', '#E8B923'], jsx: ['JSX', '#E8B923'], mjs: ['JS', '#E8B923'], cjs: ['JS', '#E8B923'],
  ts: ['TS', '#3178C6'], tsx: ['TSX', '#3178C6'],
  py: ['PY', '#3776AB'], ps1: ['PS', '#2C6EB5'], sh: ['SH', '#6B7280'], bat: ['BAT', '#6B7280'],
  pdf: ['PDF', '#D64545'],
  csv: ['CSV', '#2E9D5B'], xlsx: ['XLS', '#1F7A44'], xls: ['XLS', '#1F7A44'], xlsm: ['XLS', '#1F7A44'],
  md: ['MD', '#4A7BD0'], txt: ['TXT', '#8A8F98'], log: ['LOG', '#8A8F98'],
  doc: ['DOC', '#2B5BB8'], docx: ['DOC', '#2B5BB8'], ppt: ['PPT', '#C8532E'], pptx: ['PPT', '#C8532E'],
  json: ['{}', '#3E9B57'], yml: ['YML', '#9B59B6'], yaml: ['YML', '#9B59B6'], toml: ['TOML', '#9B59B6'],
  html: ['HTM', '#E34C26'], css: ['CSS', '#7952B3'],
  png: ['IMG', '#C2410C'], jpg: ['IMG', '#C2410C'], jpeg: ['IMG', '#C2410C'], gif: ['IMG', '#C2410C'], webp: ['IMG', '#C2410C'], svg: ['SVG', '#C2410C'],
  mp4: ['VID', '#7C3AED'], mov: ['VID', '#7C3AED'], mkv: ['VID', '#7C3AED'],
  wav: ['AUD', '#DB2777'], mp3: ['AUD', '#DB2777'],
  blend: ['BLD', '#E87D0D'], dxf: ['DXF', '#0E7490'], dwg: ['DWG', '#0E7490'],
  zip: ['ZIP', '#6B7280'], exe: ['EXE', '#6B7280'],
}
const OPENED_EXT = new Set(['pdf', 'docx', 'doc', 'xlsx', 'xls', 'xlsm', 'pptx', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'mp4', 'mov'])

// ---------- helpers ----------
// A drive's root keeps its slash: Windows reads "D:" as the current folder on that drive.
const norm = (p: string) => {
  const s = p.replace(/\\/g, '/').replace(/\/+$/, '')
  return /^[A-Za-z]:$/.test(s) || (!s && p) ? `${s}/` : s
}
const under = (dir: string) => (dir.endsWith('/') ? dir : `${dir}/`)
const keyOf = (p: string) => norm(p).toLowerCase()
const base = (p: string) => norm(p).split('/').pop() || p
const dirOf = (p: string) => { const n = norm(p); const i = n.lastIndexOf('/'); return i > 0 ? norm(n.slice(0, i)) : n }
const ext = (name: string) => { const i = name.lastIndexOf('.'); return i > 0 ? name.slice(i + 1).toLowerCase() : '' }
const join = (a: string, b: string) => `${under(norm(a))}${b}`
const rel = (p: string, root: string) => {
  const r = under(keyOf(root))
  return keyOf(p).startsWith(r) ? norm(p).slice(r.length) : norm(p)
}

function badgeOf(name: string, isDir = false): [string, string] {
  if (isDir) return ['', BLUE]
  if (name === '.gitignore' || name === '.gitattributes') return ['GIT', '#6B7280']
  if (name.startsWith('.env')) return ['ENV', '#6B7280']
  return BADGES[ext(name)] ?? [ext(name).slice(0, 3).toUpperCase() || 'FILE', '#8A8F98']
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
function when(ms: number): string {
  if (!ms) return ''
  const d = new Date(ms), n = new Date()
  const pad = (x: number) => String(x).padStart(2, '0')
  if (d.toDateString() === n.toDateString()) return `${pad(d.getHours())}:${pad(d.getMinutes())}`
  return d.getFullYear() === n.getFullYear()
    ? `${d.getDate()} ${MON[d.getMonth()]}`
    : `${MON[d.getMonth()]} ${d.getFullYear()}`
}
function size(b: number): string {
  if (b < 1024) return `${b} B`
  if (b < 1024 ** 2) return `${(b / 1024).toFixed(0)} KB`
  if (b < 1024 ** 3) return `${(b / 1024 ** 2).toFixed(1)} MB`
  return `${(b / 1024 ** 3).toFixed(1)} GB`
}

function pill(a: Act, isLive: boolean): { label: string; color: string } {
  if (a.kind === 'read') return isLive
    ? { label: 'Reading', color: PURPLE }
    : { label: OPENED_EXT.has(ext(a.path)) ? 'Opened' : 'Read', color: PURPLE }
  if (a.kind === 'edit') return { label: isLive ? 'Editing' : 'Edited', color: ORANGE }
  if (a.kind === 'create') return { label: isLive ? 'Writing' : 'Created', color: ORANGE }
  return { label: 'Committed', color: GREEN }
}

// ---------- svg icons ----------
const ICON_FOLDER = (open: boolean) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 16"><path d="M1.5 3.2c0-.9.7-1.6 1.6-1.6h4.2l1.8 2h7.8c.9 0 1.6.7 1.6 1.6v8c0 .9-.7 1.6-1.6 1.6H3.1c-.9 0-1.6-.7-1.6-1.6z" fill="${open ? BLUE : 'none'}" fill-opacity="${open ? 0.18 : 0}" stroke="${BLUE}" stroke-width="1.4" stroke-linejoin="round"/></svg>`
const DOT = (c: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="${c}"/></svg>`

// ---------- pixel Clawd scenes for the status card (40 x 40 grid) ----------
const CLAY = '#D97757'
const INK = '#1F1E1D'
type Px = [number, number, number, number, string]
const rects = (list: Px[]) => list.map(([x, y, w, h, c]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`).join('')
const g = (cls: string, list: Px[]) => `<g class="${cls}">${rects(list)}</g>`
// Each scene carries its own CSS under a scene prefix, so scenes never share keyframes.
const scene = (bg: string, css: string, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" shape-rendering="crispEdges"><style>g{transform-box:fill-box}${css}@media (prefers-reduced-motion: reduce){g{animation:none!important}}</style><circle cx="20" cy="20" r="20" fill="${bg}" fill-opacity="0.16"/>${body}</svg>`
// Clawd's body: 16 x 12 at (x, y), arms on both sides, two eyes.
const clawdBody = (x: number, y: number, eyes: Px[], armL: Px | null = [x - 4, y + 4, 4, 4, CLAY], armR: Px | null = [x + 16, y + 4, 4, 4, CLAY]): Px[] => [
  [x, y, 16, 12, CLAY],
  ...(armL ? [armL] : []),
  ...(armR ? [armR] : []),
  ...eyes,
]

// IDLE: Clawd asleep on the floor, breathing, with Zs drifting up.
const ICON_SLEEP = (c: string) =>
  scene(
    c,
    '.sb{animation:sb 3s ease-in-out infinite;transform-origin:50% 100%}@keyframes sb{50%{transform:scaleY(.92)}}' +
      '.z1,.z2{opacity:0;animation:zz 3s linear infinite}.z2{animation-delay:1.5s}@keyframes zz{0%{opacity:0;transform:translate(0,0)}20%{opacity:1}100%{opacity:0;transform:translate(4px,-8px)}}',
    rects([[6, 31, 28, 1, '#8A8F98']]) +
      g('sb', [
        ...clawdBody(10, 19, [[12, 23, 3, 1, INK], [21, 23, 3, 1, INK]], [7, 25, 3, 4, CLAY], [26, 25, 3, 4, CLAY]),
        [11, 31 - 1, 3, 1, CLAY],
        [22, 31 - 1, 3, 1, CLAY],
      ]) +
      g('z1', [[27, 13, 4, 1, c], [29, 14, 1, 1, c], [28, 15, 1, 1, c], [27, 16, 4, 1, c]]) +
      g('z2', [[31, 8, 3, 1, c], [32, 9, 1, 1, c], [31, 10, 3, 1, c]]),
  )

// Reading: Clawd on a sofa with an open book; a page turns now and then.
const ICON_READ = (c: string) =>
  scene(
    c,
    '.pg{animation:pg 2.4s ease-in-out infinite;transform-origin:0 50%}@keyframes pg{0%,70%{transform:scaleX(1)}80%{transform:scaleX(.5)}90%{transform:scaleX(-.2)}}' +
      '.eh{animation:eh 2.4s ease-in-out infinite}@keyframes eh{50%{transform:translateX(1px)}}',
    rects([
      [4, 15, 32, 11, '#5B6B8C'], // sofa back
      [2, 20, 5, 13, '#4A5877'], [33, 20, 5, 13, '#4A5877'], // arms
      [4, 26, 32, 6, '#6E7FA3'], // seat
      [5, 32, 2, 3, '#3A2A1E'], [33, 32, 2, 3, '#3A2A1E'], // feet
    ]) +
      rects(clawdBody(12, 14, [], [9, 21, 4, 4, CLAY], [27, 21, 4, 4, CLAY])) +
      g('eh', [[14, 17, 2, 2, INK], [24, 17, 2, 2, INK]]) +
      rects([
        [12, 21, 16, 7, '#6B3FA0'], // cover
        [13, 21, 7, 6, '#F8F6F1'], [20, 21, 7, 6, '#F8F6F1'], // pages
        [19, 21, 2, 7, '#4B2A78'], // spine
        [14, 23, 4, 1, '#B9BCC4'], [14, 25, 4, 1, '#B9BCC4'], [22, 23, 4, 1, '#B9BCC4'],
      ]) +
      g('pg', [[21, 21, 6, 6, '#ECE9E2'], [22, 23, 3, 1, '#B9BCC4']]),
  )

// Editing: Clawd at a desk writing a letter; the pen scribbles and the line grows.
const ICON_WRITE = (c: string) =>
  scene(
    c,
    '.pn{animation:pn .5s ease-in-out infinite alternate}@keyframes pn{to{transform:translate(-3px,1px)}}' +
      '.ln{animation:ln 2s linear infinite;transform-origin:0 0}@keyframes ln{0%{transform:scaleX(0)}100%{transform:scaleX(1)}}',
    rects(clawdBody(10, 11, [[13, 15, 2, 2, INK], [21, 15, 2, 2, INK]], [6, 18, 4, 4, CLAY], null)) +
      rects([
        [2, 25, 36, 3, '#9A6A3A'], // desk top
        [4, 28, 2, 9, '#7A5230'], [34, 28, 2, 9, '#7A5230'], // legs
        [15, 20, 14, 5, '#F8F6F1'], // letter
        [16, 21, 10, 1, '#B9BCC4'],
      ]) +
      g('ln', [[16, 23, 9, 1, INK]]) +
      g('pn', [[26, 18, 4, 4, CLAY], [28, 13, 2, 7, '#2F4A6B'], [28, 20, 1, 2, INK]]),
  )

// Done: Clawd hops and raises a waving chequered finish flag.
const ICON_FLAG = (c: string) =>
  scene(
    c,
    '.hp{animation:hp 1s ease-in-out infinite}@keyframes hp{50%{transform:translateY(-2px)}}' +
      '.fl{animation:fl .8s ease-in-out infinite alternate;transform-origin:0 50%}@keyframes fl{to{transform:skewY(8deg) scaleX(.9)}}',
    rects([[6, 35, 28, 1, '#8A8F98']]) +
      `<g class="hp">${rects([
        ...clawdBody(8, 18, [[11, 22, 2, 2, INK], [19, 22, 2, 2, INK]], [4, 22, 4, 4, CLAY], [24, 14, 4, 4, CLAY]),
        [8, 30, 2, 4, CLAY], [12, 30, 2, 4, CLAY], [18, 30, 2, 4, CLAY], [22, 30, 2, 4, CLAY],
        [26, 4, 1, 16, '#3A3A3C'], // pole
      ])}${g('fl', [
        [27, 4, 10, 7, '#F8F6F1'],
        [27, 4, 2, 2, INK], [31, 4, 2, 2, INK], [35, 4, 2, 2, INK],
        [29, 6, 2, 2, INK], [33, 6, 2, 2, INK],
        [27, 8, 2, 2, INK], [31, 8, 2, 2, INK], [35, 8, 2, 2, INK],
      ])}</g>`,
  )

// ---------- git ----------
async function runGit($: any, root: string, args: string[]) {
  const ran = await $.process.run(['git', '-C', root, ...args], { cwd: root, timeoutMs: 8000 })
  // a list cut short would read as "the rest is unchanged"
  if (ran.isStdoutTruncated) throw new Error('git answered more than can be read')
  return ran
}

// Git names files from the repository's top folder, which can be above `root`.
async function gitPaths($: any, root: string): Promise<((p: string) => string) | null> {
  const at = await runGit($, root, ['rev-parse', '--show-toplevel', '--show-prefix'])
  if (at.exitCode !== 0) return null
  const [top = '', prefix = ''] = String(at.stdout).split(/\r?\n/)
  // a file below `root` keeps the spelling of `root`, which may reach the repository through a link
  return p => join(...(p.toLowerCase().startsWith(prefix.toLowerCase()) ? [root, p.slice(prefix.length)] as const : [top, p] as const))
}

async function readGit($: any, root: string): Promise<Git> {
  try {
    const st = await runGit($, root, ['status', '--porcelain=v1', '-z', '-b'])
    if (st.exitCode !== 0) return null
    const full = await gitPaths($, root)
    if (!full) return null
    let branch: string | null = null
    const changed: Record<string, string> = {}
    const parts = String(st.stdout).split('\0')
    for (let i = 0; i < parts.length; i++) {
      const l = parts[i]!
      if (!l) continue
      if (l.startsWith('## ')) { branch = (l.slice(3).split('...')[0] ?? '').replace('No commits yet on ', ''); continue }
      changed[keyOf(full(l.slice(3)))] = l.slice(0, 2).trim() || 'M'
      // a rename or a copy is followed by the old name
      if (/[RC]/.test(l.slice(0, 2))) i++
    }
    const head = await runGit($, root, ['log', '-1', '--format=%h'])
    return { branch, changed, lastCommit: head.exitCode === 0 ? String(head.stdout).trim() || null : null }
  } catch {
    return null
  }
}

// Refreshes overlap: one that started earlier never replaces the answer of a later one.
// The order is kept with the answer, as a write can be retried, and grows across a reload of the mod.
let lastSeq = 0
async function refreshGit($: any, root: string): Promise<Git> {
  if (!root) return null
  const seq = lastSeq = Math.max(Date.now(), lastSeq + 1)
  const git = await readGit($, root)
  await update($, gitA, (was): GitRead => (was.seq > seq ? was : { seq, git }))
  return git
}

/** The commit HEAD is at; null in a repository without one; undefined when git cannot tell. */
async function headOf($: any, root: string): Promise<string | null | undefined> {
  try {
    const at = await runGit($, root, ['rev-parse', '-q', '--verify', 'HEAD'])
    return at.exitCode === 0 ? String(at.stdout).trim() : at.exitCode === 1 ? null : undefined
  } catch {
    return undefined
  }
}

/** The files (by key) in the commits made since `before`, each with its newest commit; none when HEAD did not move. */
async function committedSince($: any, root: string, before: string | null | undefined): Promise<Map<string, string>> {
  const none = new Map<string, string>()
  if (!root || before === undefined) return none
  const after = await headOf($, root)
  if (!after || after === before) return none
  try {
    const full = await gitPaths($, root)
    const log = await runGit($, root, ['log', '--name-only', '--no-renames', '-z', '--format=%x01%h', before ? `${before}..${after}` : after])
    if (!full || log.exitCode !== 0) return none
    const files = new Map<string, string>()
    let hash = ''
    for (const part of String(log.stdout).split('\0')) {
      if (part.startsWith('\x01')) { hash = part.slice(1); continue }
      const p = part.replace(/^\n/, '') // a commit's first file follows a line break
      if (p && !files.has(keyOf(full(p)))) files.set(keyOf(full(p)), hash)
    }
    return files
  } catch {
    return none
  }
}

// ---------- opening files ----------
const win = (p: string) => p.replace(/\//g, '\\')
// Both scripts read the path from the environment: no character in a file name (&, %, quotes)
// can become part of the command.
const runOnPath = ($: any, script: string, p: string) =>
  $.process.run(
    ['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', script],
    { env: { FILES_PANEL_PATH: win(p) }, timeoutMs: 20000 },
  )
// The file's default program; Windows' "Open with" chooser when its type has none (error 1155).
const OPEN_FILE = `$p = $env:FILES_PANEL_PATH
$info = New-Object System.Diagnostics.ProcessStartInfo $p
$info.UseShellExecute = $true
try { [void][System.Diagnostics.Process]::Start($info) } catch {
  if ($_.Exception.GetBaseException().NativeErrorCode -ne 1155) { exit 1 }
  Start-Process rundll32.exe -ArgumentList ('shell32.dll,OpenAs_RunDLL ' + $p)
}
exit 0
`
async function openFile($: any, p: string) {
  if (!(await $.fs.exists(p))) { $.ui.toast(`${base(p)} no longer exists`); return }
  const ran = await runOnPath($, OPEN_FILE, p)
  if (ran.exitCode !== 0) $.ui.toast(`${base(p)} could not be opened`)
}
// Explorer with the item selected. $.process.run starts programs hidden, and an Explorer started
// hidden keeps its window hidden, so PowerShell starts it, then brings the window to the front.
const SHOW_IN_EXPLORER = `$p = $env:FILES_PANEL_PATH; $q = [char]34
Start-Process explorer.exe -ArgumentList ('/select,' + $q + $p + $q)
Add-Type -Namespace FP -Name Win -MemberDefinition '[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h); [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int t, uint f); [DllImport("user32.dll")] public static extern void SwitchToThisWindow(IntPtr h, bool f);'
$shell = New-Object -ComObject Shell.Application
for ($i = 0; $i -lt 25; $i++) {
  foreach ($w in @($shell.Windows())) {
    try { $hit = @($w.Document.SelectedItems() | Where-Object { $_.Path -eq $p }).Count -gt 0 } catch { $hit = $false }
    if (-not $hit) { continue }
    $h = [IntPtr]$w.HWND
    $seen = [FP.Win]::IsWindowVisible($h)
    if (-not $seen -and $i -lt 12) { continue }
    if (-not $seen) { [void][FP.Win]::SetWindowPos($h, [IntPtr]::Zero, 0, 0, 0, 0, 0x43) }
    [void][FP.Win]::SetWindowPos($h, [IntPtr](-1), 0, 0, 0, 0, 0x53)
    [void][FP.Win]::SetWindowPos($h, [IntPtr](-2), 0, 0, 0, 0, 0x53)
    [FP.Win]::SwitchToThisWindow($h, $true)
    exit 0
  }
  Start-Sleep -Milliseconds 150
}
`
async function openLocation($: any, p: string) {
  if (!(await $.fs.exists(p))) { $.ui.toast(`${base(p)} no longer exists`); return }
  const ran = await runOnPath($, SHOW_IN_EXPLORER, p)
  if (ran.exitCode !== 0) $.ui.toast('Explorer could not be opened')
}
async function toggleDir($: any, p: string) {
  const k = keyOf(p)
  await update($, expandedA, l => (l.some(x => keyOf(x) === k) ? l.filter(x => keyOf(x) !== k) : [...l, p]))
}

// ---------- register ----------
export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'files-info', description: 'Open the Files pane (what Claude reads and edits, plus the file tree)' })
    const cwd = norm(await $.session.cwd())
    const root = (await read($, rootA)) || cwd
    if (!(await read($, rootA))) await update($, rootA, () => cwd)
    void $.ui.open({ id: PANE, title: `Files: ${base(root)}` })
    await update($, menuA, () => null)
    await update($, liveA, () => [])
    void refreshGit($, root)
    return next(e)
  })

  on('command.run', { command: 'files-info' }, async $ => {
    const root = (await read($, rootA)) || norm(await $.session.cwd())
    await $.ui.open({ id: PANE, title: `Files: ${base(root)}` })
    return { text: 'Files pane opened.' }
  })

  on('turn.start', async ($, e, next) => {
    await update($, turnA, () => Date.now())
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    const tool = e.tool
    const isRead = tool === 'Read'
    const isEdit = tool === 'Edit' || tool === 'NotebookEdit'
    const isWrite = tool === 'Write'
    const isBash = tool === 'Bash' || tool === 'PowerShell'
    const raw = (e as Record<string, unknown>).file_path ?? (e as Record<string, unknown>).notebook_path
    const file = typeof raw === 'string' ? norm(raw) : ''

    if ((isRead || isEdit || isWrite) && file) {
      let kind: ActKind = isRead ? 'read' : 'edit'
      if (isWrite) { try { kind = (await $.fs.exists(file)) ? 'edit' : 'create' } catch { kind = 'create' } }
      const k = keyOf(file)
      await update($, actsA, m => {
        const prev = m[k]
        // a file already edited stays "edited" when it is read again
        const keep = prev && prev.kind !== 'read' && kind === 'read' ? prev.kind : kind
        return { ...m, [k]: { path: file, kind: keep, at: Date.now() } }
      })
      const live: Live = { id: e.tool_use_id, kind, path: file }
      await update($, liveA, l => [...l, live])
      try {
        return await next(e)
      } finally {
        await update($, liveA, l => l.filter(x => x.id !== live.id))
        if (!isRead) void refreshGit($, await read($, rootA))
      }
    }

    if (isBash) {
      const cmd = String((e as Record<string, unknown>).command ?? '')
      const root = await read($, rootA)
      const isCommit = /\bgit\b[^\n]*\bcommit\b/.test(cmd)
      const before = isCommit && root ? await headOf($, root) : undefined
      const startedAt = Date.now()
      const ran = await next(e)
      if (isCommit) {
        const done = await committedSince($, root, before)
        const g = await refreshGit($, root)
        if (g && done.size > 0) {
          await update($, actsA, m => {
            const out: Record<string, Act> = {}
            for (const [k, a] of Object.entries(m)) {
              // one edited again since the commit began is an edit, whatever git said before that
              const isIn = (a.kind === 'edit' || a.kind === 'create') && a.at <= startedAt && done.has(k) && !g.changed[k]
              out[k] = isIn ? { ...a, kind: 'commit', hash: done.get(k) } : a
            }
            return out
          })
        }
      } else if (/\bgit\b|>|mv |cp |rm |New-Item|Remove-Item|Move-Item|Copy-Item|Set-Content|Out-File/.test(cmd)) {
        void refreshGit($, root)
      }
      return ran
    }

    return next(e)
  })

  // ---------- clicks on the rows (row-clicks.tsx) ----------
  on('ui.message', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    const d = (e.data ?? {}) as Record<string, unknown>
    if (d.act === 'close') { await update($, menuA, () => null); return {} }
    if (typeof d.item !== 'string') return next(e)
    // a folder ends with "/"; a path inside the project is relative to it
    const isDir = d.item.endsWith('/')
    const item = isDir ? d.item.slice(0, -1) : d.item
    const root = (await read($, rootA)) || norm(await $.session.cwd())
    const path = /^([A-Za-z]:|\/)/.test(item) ? item : join(root, item)
    if (d.act === 'menu') {
      const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : 0)
      const list = e.element === 'clicks-touched' ? 'touched' : 'tree'
      await update($, menuA, (): Menu => ({ id: Date.now(), list, path, x: Math.min(n(d.x), Math.max(0, n(d.columns) - MENU_W)), y: n(d.y) }))
    } else if (d.act === 'press') {
      const isFlat = !!(await read($, queryA)).trim()
      if (isDir && !isFlat) await toggleDir($, path)
      else await openFile($, path)
    }
    return {}
  })

  // The keyboard left the rows for an empty part of the pane: the menu goes. (Leaving the pane
  // altogether raises nothing here: the drawing sees it, as isFocused.)
  on('ui.focus', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    if (e.element === undefined && (await read($, menuA)) !== null) await update($, menuA, () => null)
    return next(e)
  })

  // ---------- render ----------
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const ui = $.ui.resolve(e) as any
    const { Box, Text, Button, Input } = ui
    const Svg = ui.Svg ?? (() => null)
    const { Client } = ui
    const cwd = norm(await $.session.cwd())
    const root = (await read($, rootA)) || cwd
    const expanded = await read($, expandedA)
    const query = await read($, queryA)
    const showSizes = await read($, sizesA)
    const hideHidden = true
    const acts = await read($, actsA)
    const live = await read($, liveA)
    const now = live.at(-1) ?? null
    const liveKeys = new Set(live.map(l => keyOf(l.path)))
    const turnAt = await read($, turnA)
    const { git } = await read($, gitA)
    const opened = await read($, menuA)
    if (opened && e.props.isFocused) heldMenu = opened.id
    else if (opened && heldMenu === opened.id) leftMenu = opened.id
    const menu = opened && leftMenu !== opened.id ? opened : null

    const touched = Object.values(acts).sort((a, b) => b.at - a.at)
    const thisTurn = touched.filter(a => a.at >= turnAt)
    const open = (p: string) => openFile($, p)

    // ----- status card -----
    let icon = ICON_SLEEP('#8A8F98'), label = 'IDLE', labelColor = '#8A8F98'
    let headline = 'Waiting for Claude', sub = base(root)
    if (now) {
      const isR = now.kind === 'read'
      icon = isR ? ICON_READ(PURPLE) : ICON_WRITE(ORANGE)
      label = 'RIGHT NOW'; labelColor = isR ? PURPLE : ORANGE
      headline = `Claude is ${isR ? 'reading' : now.kind === 'create' ? 'writing' : 'editing'} ${base(now.path)}`
      sub = `in ${rel(dirOf(now.path), root) === norm(dirOf(now.path)) ? dirOf(now.path) : rel(dirOf(now.path), root) || base(root)}`
    } else if (thisTurn.length) {
      const edited = thisTurn.filter(a => a.kind !== 'read')
      const readN = thisTurn.length - edited.length
      icon = ICON_FLAG(GREEN)
      label = 'DONE'; labelColor = GREEN
      headline = edited.length
        ? `Claude edited ${edited.length} file${edited.length > 1 ? 's' : ''}`
        : `Claude read ${readN} file${readN > 1 ? 's' : ''}`
      const parts: string[] = []
      if (edited.length) parts.push(edited.slice(0, 2).map(a => base(a.path)).join(', ') + (edited.length > 2 ? ` +${edited.length - 2}` : ''))
      if (edited.length && readN) parts.push(`opened ${readN} file${readN > 1 ? 's' : ''}`)
      if (!edited.length) parts.push(thisTurn.slice(0, 3).map(a => base(a.path)).join(', '))
      sub = parts.join(', ')
    }

    const dirty = git ? Object.keys(git.changed).length : 0
    const branchLine = git
      ? (dirty ? `${dirty} file${dirty > 1 ? 's' : ''} not committed` : 'clean, nothing changed')
      : 'not a git folder'

    // ----- tree -----
    type Row = { path: string; name: string; isDir: boolean; depth: number; size: number; mtime: number }
    const rows: Row[] = []
    const MAX = 400
    const exp = new Set(expanded.map(keyOf))
    async function walk(dir: string, depth: number) {
      if (rows.length >= MAX) return
      let list: { name: string; kind: string; size?: number; mtimeMs?: number }[] = []
      try { list = (await $.fs.list(dir)) as any } catch { return }
      list = list
        .filter(x => !(hideHidden && x.name.startsWith('.')))
        .filter(x => x.name !== 'node_modules' || !hideHidden)
        .sort((a, b) => (a.kind === 'dir' ? 0 : 1) - (b.kind === 'dir' ? 0 : 1) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
      for (const x of list) {
        if (rows.length >= MAX) return
        const p = join(dir, x.name)
        const isDir = x.kind === 'dir'
        rows.push({ path: p, name: x.name, isDir, depth, size: x.size ?? 0, mtime: x.mtimeMs ?? 0 })
        if (isDir && exp.has(keyOf(p))) await walk(p, depth + 1)
      }
    }

    const MAX_FOUND = 60
    let found: Row[] = []
    if (query.trim()) {
      const q = query.trim().toLowerCase()
      const queue: [string, number][] = [[root, 0]]
      let seen = 0
      while (queue.length && found.length < MAX_FOUND && seen < 3000) {
        const [dir, d] = queue.shift()!
        let list: { name: string; kind: string; size?: number; mtimeMs?: number }[] = []
        try { list = (await $.fs.list(dir)) as any } catch { continue }
        for (const x of list) {
          if (found.length >= MAX_FOUND) break
          seen++
          if (x.name === '.git' || x.name === 'node_modules') continue
          if (hideHidden && x.name.startsWith('.')) continue
          const p = join(dir, x.name)
          if (x.name.toLowerCase().includes(q)) found.push({ path: p, name: x.name, isDir: x.kind === 'dir', depth: 0, size: x.size ?? 0, mtime: x.mtimeMs ?? 0 })
          if (x.kind === 'dir' && d < 6) queue.push([p, d + 1])
        }
      }
    } else {
      await walk(root, 0)
    }

    const Badge = ({ name, isDir }: { name: string; isDir?: boolean }) => {
      const [t, c] = badgeOf(name, isDir)
      return <Text size="caption" weight="bold" mono color="#FFFFFF" backgroundColor={c}>{` ${t.padEnd(3, ' ')} `}</Text>
    }

    const toggle = (p: string) => toggleDir($, p)

    const MenuItem = ({ id, t, run }: { id: string; t: string; run: () => Promise<unknown> }) => (
      <Box key={`mi-${id}`} paddingX="sm" hover={{ backgroundColor: '#FFFFFF22' }}>
        <Button key={id} plain onPress={async () => { await update($, menuA, () => null); await run() }}>
          <Text color="#F5F5F5">{t}</Text>
        </Button>
      </Box>
    )

    // The rows, the layer that hears clicks on them, and the menu where the person right-clicked.
    // Without Client (a surface that has none) the rows' own Buttons still open files.
    const clickable = (list: 'tree' | 'touched', items: string[], drawn: unknown) => {
      const total = items.length * ROW
      const at = menu?.list === list ? menu : null
      // below the pointer, or above it when the list ends too soon; a short list grows to hold it
      const top = at ? (at.y + MENU_H > total && at.y >= MENU_H ? at.y - MENU_H : at.y) : 0
      const extra = at ? Math.max(0, top + MENU_H - total) : 0
      return (
        <Box flexDirection="column">
          {drawn}
          {extra > 0 ? <Box height={extra} flexShrink={0} /> : null}
          {Client && items.length > 0 ? (
            <Box position="absolute" top={0} left={0} right={0} height={total}>
              <Client key={`clicks-${list}`} module="./row-clicks.tsx" width="100%" height="100%"
                props={{ items, rowHeight: ROW, isMenuOpen: menu !== null }} />
            </Box>
          ) : null}
          {at ? (
            <Box key="menu" position="absolute" top={top} left={at.x} width={MENU_W} flexDirection="column" paddingY="xs"
              borderStyle="round" borderColor="#5A5A5E" backgroundColor="#2B2B2E">
              <Box flexDirection="row" justifyContent="space-between" alignItems="center" paddingX="sm">
                <Text size="caption" color="#A8A8AD" maxLines={1}>{base(at.path)}</Text>
                <Button key="menu-close" plain onPress={() => update($, menuA, () => null)}>
                  <Text color="#A8A8AD">✕</Text>
                </Button>
              </Box>
              <MenuItem id="menu-open" t="Open" run={() => openFile($, at.path)} />
              <MenuItem id="menu-location" t="Open file location" run={() => openLocation($, at.path)} />
            </Box>
          ) : null}
        </Box>
      )
    }
    // While the menu is open, a layer over a part of the pane that has no rows: a click there closes it.
    const shield = (id: string) => (Client && menu ? (
      <Box position="absolute" top={0} left={0} right={0} bottom={0}>
        <Client key={`shield-${id}`} module="./row-clicks.tsx" width="100%" height="100%"
          props={{ items: [], rowHeight: ROW, isMenuOpen: true }} />
      </Box>
    ) : null)
    const rowItems = (l: Row[]) => l.map(r => rel(r.path, root) + (r.isDir ? '/' : ''))

    const treeRow = (r: Row, flat: boolean) => {
      const k = keyOf(r.path)
      const a = acts[k]
      const gitCode = git?.changed[k]
      const isOpen = exp.has(k)
      const tint = a ? (a.kind === 'read' ? `${PURPLE}22` : a.kind === 'commit' ? `${GREEN}22` : `${ORANGE}22`) : gitCode ? `${BEIGE}26` : undefined
      const right = r.isDir ? '' : showSizes ? size(r.size) : when(r.mtime)
      const dot = a ? pill(a, liveKeys.has(k)).color : gitCode ? BEIGE : undefined
      return (
        <Box key={`r-${k}`} flexDirection="row" alignItems="center" gap="xs" height={ROW} flexShrink={0} overflow="hidden" paddingLeft={flat ? 0 : r.depth * 2} backgroundColor={tint} hover={{ backgroundColor: '#8882' }}>
          <Box flexGrow={1} flexDirection="row" alignItems="center" gap="xs" overflow="hidden">
            {r.isDir
              ? <Svg source={ICON_FOLDER(isOpen)} alt="folder" width={16} height={13} />
              : <Box width={0} />}
            <Button key={`b-${k}`} plain onPress={() => (r.isDir && !flat ? toggle(r.path) : open(r.path))}>
              {r.isDir ? <Text dimColor>{isOpen ? '▾ ' : '▸ '}</Text> : <Badge name={r.name} />}
              <Text weight={a ? 'semibold' : 'regular'}>{` ${r.name}`}</Text>
              {flat ? <Text dimColor size="footnote">{`  ${rel(dirOf(r.path), root)}`}</Text> : ''}
            </Button>
            {dot ? <Svg source={DOT(dot)} alt="status" width={7} height={7} /> : <Box width={0} />}
          </Box>
          <Text dimColor size="footnote" tabular>{right}</Text>
        </Box>
      )
    }

    const Legend = ({ c, t }: { c: string; t: string }) => (
      <Box flexDirection="row" alignItems="center" gap="xs">
        <Svg source={DOT(c)} alt={t} width={8} height={8} />
        <Text size="caption" dimColor>{t}</Text>
      </Box>
    )

    const ToolBtn = ({ id, t, onPress }: { id: string; t: string; onPress: () => unknown }) => (
      <Button key={id} variant="secondary" onPress={onPress as () => Promise<unknown>}>{t}</Button>
    )

    return (
      <Box flexDirection="column" gap="md" padding="sm">
        {/* status card */}
        <Box flexDirection="column" gap="sm" padding="md" borderStyle="round" borderColor={`${labelColor}66`} backgroundColor={`${labelColor}10`}>
          <Box flexDirection="row" gap="md" alignItems="center">
            <Svg source={icon} alt={label} width={40} height={40} />
            <Box flexDirection="column" flexGrow={1}>
              <Box flexDirection="row" justifyContent="space-between" alignItems="center">
                <Text size="caption" weight="bold" color={labelColor}>{label}</Text>
                <Button key="refresh" label="↻" plain onPress={() => refreshGit($, root)} />
              </Box>
              <Text weight="semibold" maxLines={1}>{headline}</Text>
              <Text size="footnote" dimColor maxLines={1}>{sub}</Text>
            </Box>
          </Box>
          <Box flexDirection="row" gap="xs" alignItems="center">
            <Text mono dimColor>⎇</Text>
            <Text weight="medium">{git?.branch ?? '-'}</Text>
            <Text dimColor size="footnote">{`· ${branchLine}`}</Text>
          </Box>
          <Box flexDirection="row" gap="md">
            <Legend c={PURPLE} t="Read" />
            <Legend c={ORANGE} t="Edited" />
            <Legend c={BEIGE} t="Not committed" />
            <Legend c={GREEN} t="Done" />
          </Box>
          {shield('card')}
        </Box>

        {/* search + actions */}
        {/* the search box takes the free width; the toggle keeps its own size beside it */}
        <Box flexDirection="row" gap="xs" alignItems="center">
          <Box flexGrow={1} flexShrink={1} minWidth={0}>
            <Input key="find" placeholder="Find a file" value={query}
              onInput={(v: string) => { void update($, queryA, () => v) }}
              onSubmit={(v: string) => { void update($, queryA, () => v) }} />
          </Box>
          <Box flexShrink={0}>
            <ToolBtn id="sizes" t={showSizes ? 'Show dates' : 'Show sizes'} onPress={() => update($, sizesA, v => !v)} />
          </Box>
          {shield('search')}
        </Box>

        {/* touched card */}
        {touched.length > 0 && (
          <Box flexDirection="column" gap="xs" padding="sm" borderStyle="round" borderColor="#8884">
            <Box flexDirection="row" justifyContent="space-between">
              <Text size="caption" weight="bold" dimColor>CLAUDE TOUCHED</Text>
              <Text size="caption" dimColor>{`${touched.length} FILE${touched.length > 1 ? 'S' : ''}`}</Text>
              {shield('touched')}
            </Box>
            {clickable('touched', touched.slice(0, 12).map(a => rel(a.path, root)), touched.slice(0, 12).map(a => {
              const p = pill(a, liveKeys.has(keyOf(a.path)))
              return (
                <Box key={`t-${keyOf(a.path)}`} flexDirection="row" alignItems="center" gap="xs" height={ROW} flexShrink={0} overflow="hidden">
                  <Box flexGrow={1} overflow="hidden">
                    <Button key={`tb-${keyOf(a.path)}`} plain onPress={() => open(a.path)}>
                      <Badge name={base(a.path)} />
                      <Text weight="medium">{` ${base(a.path)}`}</Text>
                      <Text dimColor size="footnote">{`  ${rel(dirOf(a.path), root)}`}</Text>
                    </Button>
                  </Box>
                  <Text size="caption" weight="semibold" color={p.color} backgroundColor={`${p.color}22`}>{` ${p.label}${a.kind === 'commit' && a.hash ? ' ' + a.hash : ''} `}</Text>
                </Box>
              )
            }))}
            {touched.length > 12 && <Text size="footnote" dimColor>{`+${touched.length - 12} more`}</Text>}
          </Box>
        )}

        {/* tree */}
        <Box flexDirection="column" gap="xs">
          <Box flexDirection="row" justifyContent="space-between">
            <Text size="caption" weight="bold" dimColor>{query.trim() ? `FOUND ${found.length}${found.length >= MAX_FOUND ? '+' : ''}` : 'ALL FILES'}</Text>
            <Text size="caption" dimColor maxLines={1}>{base(root).toUpperCase()}</Text>
            {shield('tree')}
          </Box>
          {query.trim()
            ? (found.length ? clickable('tree', rowItems(found), found.map(r => treeRow(r, true))) : <Text dimColor>No file matches.</Text>)
            : (rows.length ? clickable('tree', rowItems(rows), rows.map(r => treeRow(r, false))) : <Text dimColor>Empty folder.</Text>)}
          {!query.trim() && rows.length >= MAX && <Text size="footnote" dimColor>{`Showing first ${MAX} items`}</Text>}
        </Box>

        {/* footer */}
        {git?.lastCommit && (
          <Box flexDirection="row" gap="xs" alignItems="center">
            <Svg source={DOT(GREEN)} alt="commit" width={8} height={8} />
            <Text size="footnote" dimColor>{`last commit ${git.lastCommit}`}</Text>
          </Box>
        )}
      </Box>
    )
  })
}
