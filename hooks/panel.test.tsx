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
