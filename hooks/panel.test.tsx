import { expect, mock, test } from 'claude-code/testing'

const PANE = { plugin: 'files-panel', component: 'Pane', requestId: 'files', props: { title: 'Files', isFocused: false, bodyColumns: 40, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} } } as const

test('status card: refresh icon inside, plain legend, no folder buttons', async ($, on) => {
  mock.clock(on)
  mock.store(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: 'C:/proj' }) as never)
  on('command.register', () => ({ value: { command: 'files-info' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('fs.list', () => ({ value: [{ name: 'a.ts', kind: 'file', size: 10, mtimeMs: 0 }] }) as never)
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '' } }) as never)
  await $.session.start({ cwd: 'C:/proj', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' } as never)
  expect(await ui.find({ type: 'Button', text: '↻' })).toBeDefined()
  // Idle: the sleeping Clawd scene, with its drifting Zs.
  expect(((await ui.find({ type: 'Svg' } as never)) as any)?.props.source).toContain('@keyframes zz')
  for (const t of ['Read', 'Edited', 'Not committed', 'Done']) expect(await ui.find({ type: 'Text', text: t })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Claude read|Claude edited/ })).toBeUndefined()
  for (const t of ['Up a folder', 'Collapse all', 'Back to project', 'Refresh'])
    expect(await ui.find({ type: 'Button', text: t })).toBeUndefined()
  await ui.unmount()
})

async function seat($: any, on: any, files: unknown[]) {
  const runs: string[][] = []
  const envs: unknown[] = []
  mock.clock(on)
  mock.store(on)
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: 'C:/proj' }))
  on('command.register', () => ({ value: { command: 'files-info' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('fs.list', () => ({ value: files }))
  on('fs.exists', () => ({ value: true }))
  on('ui.focus', () => ({}))
  on('process.run', (_: any, e: any) => { runs.push([...e.argv]); envs.push(e.init?.env ?? e.env); return { value: { exitCode: e.argv[0] === 'git' ? 1 : 0, stdout: '', stderr: '' } } })
  await $.session.start({ cwd: 'C:/proj', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  runs.length = 0
  envs.length = 0
  return { ui, runs, envs }
}
const TWO = [{ name: 'a b.ts', kind: 'file', size: 1, mtimeMs: 0 }, { name: 'src', kind: 'dir' }]
const at = (y: number, type: string, button: string) => ({ type, x: 3, y: Math.floor(y), fine: { x: 3, y }, button, in: 'clicks-tree' })

test('right-click: menu opens the file or its location', async ($, on) => {
  const { ui, runs, envs } = await seat($, on, TWO)
  expect(await ui.find({ key: 'menu-open' })).toBeUndefined()

  // row 0 is the folder "src", row 1 the file
  await ui.pointer(at(2, 'down', 'right'))
  expect(await ui.find({ type: 'Button', text: 'Open file location' })).toBeDefined()
  await ui.press({ key: 'menu-location' })
  expect(runs.length).toBe(1)
  expect(runs[0]![0]).toBe('powershell.exe')
  expect(envs).toEqual([{ FILES_PANEL_PATH: 'C:\\proj\\a b.ts' }])
  expect(await ui.find({ key: 'menu-open' })).toBeUndefined()

  runs.length = 0
  await ui.pointer(at(2, 'down', 'right'))
  await ui.press({ key: 'menu-open' })
  expect(runs.length).toBe(1)
  expect(runs[0]!.join(' ')).toContain('UseShellExecute')
  expect(envs[1]).toEqual({ FILES_PANEL_PATH: 'C:\\proj\\a b.ts' })
  await ui.unmount()
})

test('left click still opens, and only closes an open menu', async ($, on) => {
  const { ui, runs, envs } = await seat($, on, TWO)
  await ui.pointer(at(0.5, 'down', 'right'))
  expect(await ui.find({ key: 'menu-open' })).toBeDefined()
  await ui.pointer(at(2, 'down', 'left'))
  await ui.pointer(at(2, 'up', 'left'))
  expect(await ui.find({ key: 'menu-open' })).toBeUndefined()
  expect(runs).toEqual([])

  await ui.pointer(at(2, 'down', 'left'))
  await ui.pointer(at(2, 'up', 'left'))
  expect(runs.length).toBe(1)
  expect(envs).toEqual([{ FILES_PANEL_PATH: 'C:\\proj\\a b.ts' }])
  await ui.unmount()
})

test('a click outside the rows, or the focus leaving the pane, closes the menu', async ($, on) => {
  const { ui, runs } = await seat($, on, TWO)
  expect(await ui.find({ key: 'shield-card' })).toBeUndefined()
  for (const part of ['card', 'search', 'tree']) {
    await ui.pointer(at(2, 'down', 'right'))
    expect(await ui.find({ key: 'menu-open' })).toBeDefined()
    await ui.pointer({ type: 'down', x: 0, y: 0, button: 'left', in: `shield-${part}` })
    await ui.pointer({ type: 'up', x: 0, y: 0, button: 'left', in: `shield-${part}` })
    expect(await ui.find({ key: 'menu-open' })).toBeUndefined()
  }
  await ui.pointer(at(2, 'down', 'right'))
  await ($ as any).ui.focus({ component: 'Pane', requestId: 'files', origin: { kind: 'person' } })
  expect(await ui.find({ key: 'menu-open' })).toBeUndefined()
  expect(runs).toEqual([])
  await ui.unmount()
})

test('a click in the chat, which takes the keyboard from the pane, closes the menu', async ($, on) => {
  const { ui } = await seat($, on, TWO)
  const focus = (isFocused: boolean) => ui.redraw({ ...PANE.props, isFocused })
  for (let round = 0; round < 2; round++) {
    await ui.pointer(at(2, 'down', 'right'))
    // drawn once before the app says the pane has the keyboard: it stays
    expect(await ui.find({ key: 'menu-open' })).toBeDefined()
    await focus(true)
    expect(await ui.find({ key: 'menu-open' })).toBeDefined()
    await focus(false)
    expect(await ui.find({ key: 'menu-open' })).toBeUndefined()
    expect(await ui.find({ key: 'shield-card' })).toBeUndefined()
    await new Promise(r => setTimeout(r, 5))
  }
  await ui.unmount()
})

test('a file name never becomes part of the command', async ($, on) => {
  const { ui, runs, envs } = await seat($, on, [{ name: 'A&B%TEMP%.ts', kind: 'file', size: 1, mtimeMs: 0 }])
  await ui.pointer(at(0.5, 'down', 'left'))
  await ui.pointer(at(0.5, 'up', 'left'))
  expect(runs.length).toBe(1)
  expect(runs[0]!.join(' ')).not.toContain('A&B')
  expect(envs).toEqual([{ FILES_PANEL_PATH: 'C:\\proj\\A&B%TEMP%.ts' }])
  await ui.unmount()
})
