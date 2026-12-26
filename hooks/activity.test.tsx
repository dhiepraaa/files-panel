import { expect, mock, test } from 'claude-code/testing'

const PANE = { plugin: 'files-panel', component: 'Pane', requestId: 'files', props: { title: 'Files', isFocused: false, bodyColumns: 40, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} } } as const

type Entry = { name: string; kind: string; size?: number; mtimeMs?: number }
type Repo = {
  /** Where the session is, and where git says the repository starts. */
  cwd: string; top: string; prefix: string
  head: string | null; status: string[]; committed: string[]
  /** Several commits at once, newest first; else `committed` went into `head`. */
  log?: [hash: string, files: string[]][]
  /** Git cannot be read at all: not a repository, or it failed. */
  isBroken?: boolean
}

const file = (name: string): Entry => ({ name, kind: 'file', size: 1, mtimeMs: 0 })
const ok = (stdout: string) => ({ value: { exitCode: 0, stdout, stderr: '' } })
const fail = (exitCode: number) => ({ value: { exitCode, stdout: '', stderr: 'fatal' } })

// Answers as git does: `-z` gives raw names ended by NUL, without it a non-ASCII name is quoted in octal.
const quoted = (l: string) => {
  const p = l.slice(3)
  if (l.startsWith('## ') || !/[^\x20-\x7e]/.test(p)) return l
  return `${l.slice(0, 3)}"${[...new TextEncoder().encode(p)].map(b => (b > 126 ? `\\${b.toString(8)}` : String.fromCharCode(b))).join('')}"`
}
const git = (r: Repo, argv: readonly string[]) => {
  if (r.isBroken) return fail(128)
  const isZ = argv.includes('-z')
  if (argv.includes('status')) return ok(isZ ? r.status.map(l => `${l}\0`).join('') : r.status.map(l => `${quoted(l)}\n`).join(''))
  if (argv.includes('--show-toplevel')) return ok(`${r.top}\n${r.prefix}\n`)
  if (argv.includes('--name-only')) return ok((r.log ?? [[r.head!.slice(0, 7), r.committed]] as const).map(([h, l]) => `\x01${h}\0\n${l.map(p => `${p}\0`).join('')}`).join(''))
  if (argv.includes('rev-parse')) return r.head ? ok(`${r.head}\n`) : fail(1)
  if (argv.includes('log')) return r.head ? ok(`${r.head.slice(0, 7)}\n`) : fail(128)
  return fail(1)
}

const repo = (o: Partial<Repo> = {}): Repo =>
  ({ cwd: 'C:/proj', top: 'C:/proj', prefix: '', head: 'aaaaaaa1', status: ['## main'], committed: [], ...o })

async function seat($: any, on: any, r: Repo, files: Entry[], run?: (argv: readonly string[]) => unknown) {
  const listed: string[] = []
  const runs: (readonly string[])[] = []
  const tools: Record<string, () => unknown> = {}
  mock.clock(on)
  mock.store(on)
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: r.cwd }))
  on('command.register', () => ({ value: { command: 'files-info' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('fs.list', (_: any, e: any) => { listed.push(e.path); return { value: files } })
  on('fs.exists', () => ({ value: true }))
  on('process.run', (_: any, e: any) => { runs.push(e.argv); return run?.(e.argv) ?? git(r, e.argv) })
  on('tool.call', async (_: any, e: any) => { await tools[e.file_path ?? e.command]?.(); return { result: { stdout: '' } } })
  await $.session.start({ cwd: r.cwd, surface: 'desktop', isInteractive: true })
  await settle()
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  return { ui, listed, runs, tools }
}
const settle = () => new Promise(done => setTimeout(done, 20))
const gate = () => { let open = () => {}; const until = new Promise<void>(done => { open = done }); return { until, open: () => open() } }
const shows = async (ui: any, text: string | RegExp) => (await ui.find({ type: 'Text', text })) !== undefined
const COMMIT = 'git commit -m x'

test('a commit marks exactly the edited files that went into it', async ($, on) => {
  const r = repo({ status: ['## main', ' M a.ts', ' M b.ts'] })
  const { ui, tools } = await seat($, on, r, [file('a.ts')])
  await ($ as any).tool.call({ tool: 'Edit', file_path: 'C:/proj/a.ts' })
  tools[COMMIT] = () => { r.head = 'bbbbbbb2'; r.status = ['## main', ' M b.ts']; r.committed = ['a.ts'] }
  await ($ as any).tool.call({ tool: 'Bash', command: COMMIT })
  expect(await shows(ui, /Committed bbbbbbb/)).toBe(true)
  // edited after the commit, somewhere git does not report (an ignored file): not part of it
  await ($ as any).tool.call({ tool: 'Edit', file_path: 'C:/proj/.env' })
  tools[COMMIT] = () => { r.head = 'ccccccc3'; r.status = ['## main']; r.committed = ['b.ts'] }
  await ($ as any).tool.call({ tool: 'Bash', command: COMMIT })
  expect(await shows(ui, /Edited \s*$/)).toBe(true)
  expect(await shows(ui, /Committed ccccccc/)).toBe(false)
  await ui.unmount()
})

test('the first commit of a repository counts', async ($, on) => {
  const r = repo({ head: null, status: ['## No commits yet on main', '?? a.ts'] })
  const { ui, tools } = await seat($, on, r, [file('a.ts')])
  await ($ as any).tool.call({ tool: 'Edit', file_path: 'C:/proj/a.ts' })
  tools[COMMIT] = () => { r.head = 'bbbbbbb2'; r.status = ['## main']; r.committed = ['a.ts'] }
  await ($ as any).tool.call({ tool: 'Bash', command: COMMIT })
  expect(await shows(ui, /Committed bbbbbbb/)).toBe(true)
  await ui.unmount()
})

test('no commit label when git cannot be read, or the commit failed', async ($, on) => {
  const r = repo({ isBroken: true })
  const { ui } = await seat($, on, r, [file('a.ts')])
  await ($ as any).tool.call({ tool: 'Edit', file_path: 'C:/proj/a.ts' })
  await ($ as any).tool.call({ tool: 'Bash', command: COMMIT })
  expect(await shows(ui, /^ Committed/)).toBe(false)
  r.isBroken = false
  await ($ as any).tool.call({ tool: 'Bash', command: COMMIT })
  expect(await shows(ui, /^ Committed/)).toBe(false)
  await ui.unmount()
})

test('the card stays on RIGHT NOW until the last parallel call ends', async ($, on) => {
  const { ui, tools } = await seat($, on, repo(), [file('a.ts'), file('b.ts')])
  const a = gate(), b = gate()
  tools['C:/proj/a.ts'] = () => a.until
  tools['C:/proj/b.ts'] = () => b.until
  const first = ($ as any).tool.call({ tool: 'Read', file_path: 'C:/proj/a.ts' })
  const second = ($ as any).tool.call({ tool: 'Read', file_path: 'C:/proj/b.ts' })
  await settle()
  a.open(); await first
  expect(await shows(ui, 'RIGHT NOW')).toBe(true)
  expect(await shows(ui, 'Claude is reading b.ts')).toBe(true)
  b.open(); await second
  expect(await shows(ui, 'RIGHT NOW')).toBe(false)
  expect(await shows(ui, 'DONE')).toBe(true)
  await ui.unmount()
})

test('a call that throws does not leave the card on RIGHT NOW', async ($, on) => {
  const { ui, tools } = await seat($, on, repo(), [file('a.ts')])
  tools['C:/proj/a.ts'] = () => { throw new Error('boom') }
  try { await ($ as any).tool.call({ tool: 'Read', file_path: 'C:/proj/a.ts' }) } catch { /* the call's own failure */ }
  expect(await shows(ui, 'RIGHT NOW')).toBe(false)
  expect(await shows(ui, /Reading/)).toBe(false)
  await ui.unmount()
})

const dots = async (ui: any) => (await ui.findAll({ type: 'Svg' })).filter((s: any) => s.props.alt === 'status').length

test('a session in a subfolder of the repository still marks changed files', async ($, on) => {
  const r = repo({ cwd: 'C:/repo/src', top: 'C:/repo', prefix: 'src/', status: ['## main', ' M src/a.ts'] })
  const { ui } = await seat($, on, r, [file('a.ts')])
  expect(await dots(ui)).toBe(1)
  await ui.unmount()
})

test('names with letters outside ASCII, spaces and renames are matched', async ($, on) => {
  const r = repo({ status: ['## main', ' M é.ts', ' M a -> b.ts', 'R  new.ts', 'old.ts'] })
  const { ui } = await seat($, on, r, [file('é.ts'), file('a -> b.ts'), file('new.ts'), file('old.ts')])
  expect(await dots(ui)).toBe(3)
  await ui.unmount()
})

test('a slow git answer never replaces a newer one', async ($, on) => {
  const r = repo({ status: ['## main'] })
  const slow = gate()
  let hold = false
  const { ui } = await seat($, on, r, [file('a.ts')], argv => {
    if (!hold || !argv.includes('status')) return undefined
    hold = false
    const old = git({ ...r, status: ['## old'] }, argv)
    return slow.until.then(() => old)
  })
  hold = true
  const first = ui.press({ key: 'refresh' })
  await settle()
  r.status = ['## new']
  const second = ui.press({ key: 'refresh' })
  await settle()
  slow.open()
  await Promise.all([first, second])
  await settle()
  expect(await shows(ui, 'new')).toBe(true)
  await ui.unmount()
})

test('a session at the root of a drive lists that root', async ($, on) => {
  const { ui, listed, runs } = await seat($, on, repo({ cwd: 'D:\\', top: 'D:/', status: ['## main', ' M a.ts'] }), [file('a.ts')])
  expect(listed.length > 0).toBe(true)
  for (const p of listed) expect(p.replace(/\\/g, '/')).toBe('D:/')
  for (const argv of runs) expect(argv[2]).toBe('D:/')
  expect(await dots(ui)).toBe(1)
  await ui.unmount()
})

test('a search stops at 60 results inside one big folder', async ($, on) => {
  const { ui } = await seat($, on, repo(), Array.from({ length: 500 }, (_, i) => file(`x${i}.ts`)))
  await ui.input({ key: 'find', text: 'x' })
  expect(await shows(ui, 'FOUND 60+')).toBe(true)
  await ui.unmount()
})

test('a file edited again while the commit is being read stays an edit', async ($, on) => {
  const r = repo({ status: ['## main', ' M a.ts'] })
  const slow = gate()
  let hold = false
  const { ui, tools } = await seat($, on, r, [file('a.ts')], argv => {
    if (!hold || !argv.includes('--format=%h')) return undefined
    hold = false
    const old = git(r, argv)
    return slow.until.then(() => old)
  })
  await ($ as any).tool.call({ tool: 'Edit', file_path: 'C:/proj/a.ts' })
  await settle()
  tools[COMMIT] = () => { r.head = 'bbbbbbb2'; r.status = ['## main']; r.committed = ['a.ts']; hold = true }
  const commit = ($ as any).tool.call({ tool: 'Bash', command: COMMIT })
  await settle()
  r.status = ['## main', ' M a.ts']
  await ($ as any).clock?.advance?.(1000)
  await ($ as any).tool.call({ tool: 'Edit', file_path: 'C:/proj/a.ts' })
  await settle()
  slow.open()
  await commit
  expect(await shows(ui, /Committed bbbbbbb/)).toBe(false)
  await ui.unmount()
})

test('a git list cut short is not taken as whole', async ($, on) => {
  const r = repo({ status: ['## main', ' M a.ts'] })
  const { ui, tools } = await seat($, on, r, [file('a.ts')], argv => {
    const all = git(r, argv) as any
    return argv.includes('status') ? { value: { ...all.value, isStdoutTruncated: true } } : all
  })
  await ($ as any).tool.call({ tool: 'Edit', file_path: 'C:/proj/a.ts' })
  tools[COMMIT] = () => { r.head = 'bbbbbbb2'; r.status = ['## main']; r.committed = ['a.ts'] }
  await ($ as any).tool.call({ tool: 'Bash', command: COMMIT })
  expect(await shows(ui, /Committed bbbbbbb/)).toBe(false)
  await ui.unmount()
})

test('two commits in one command: each file has its own', async ($, on) => {
  const r = repo({ status: ['## main', ' M a.ts', ' M b.ts'] })
  const { ui, tools } = await seat($, on, r, [file('a.ts')])
  for (const p of ['a.ts', 'b.ts']) await ($ as any).tool.call({ tool: 'Edit', file_path: `C:/proj/${p}` })
  tools[COMMIT] = () => { r.head = 'ccccccc3'; r.status = ['## main']; r.log = [['ccccccc', ['b.ts']], ['bbbbbbb', ['a.ts']]] }
  await ($ as any).tool.call({ tool: 'Bash', command: COMMIT })
  expect(await shows(ui, /Committed bbbbbbb/)).toBe(true)
  expect(await shows(ui, /Committed ccccccc/)).toBe(true)
  await ui.unmount()
})

test('a delayed write of an older git answer does not win', async ($, on) => {
  const r = repo()
  const slow = gate()
  let hold = false
  on('state.set', async (_: any, e: any, next: any) => {
    if (hold && e.key === 'git') { hold = false; await slow.until }
    return next(e)
  })
  const { ui } = await seat($, on, r, [file('a.ts')])
  hold = true
  r.status = ['## old']
  const first = ui.press({ key: 'refresh' })
  await settle()
  expect(hold).toBe(false)
  r.status = ['## new']
  const second = ui.press({ key: 'refresh' })
  await settle()
  slow.open()
  await Promise.all([first, second])
  await settle()
  expect(await shows(ui, 'new')).toBe(true)
  await ui.unmount()
})
