import type { ClientModule } from 'claude-code'

// A see-through layer over a list of equal-height rows. A Button hears the left button alone,
// so this layer hears both: it posts which row was clicked, with which button, and where.
export type RowClicksProps = { items: string[]; rowHeight: number; isMenuOpen: boolean }
type State = { hover: number }

const RowClicks: ClientModule<RowClicksProps, State> = ({ items, rowHeight, isMenuOpen }, surface) => {
  const { Box } = surface.elements
  const hover = surface.state?.hover ?? -1
  const rowAt = (y: number) => {
    const i = Math.floor(y / rowHeight)
    return i >= 0 && i < items.length ? i : -1
  }

  // Listening for keys lets a click give this layer the focus, so losing it (a click elsewhere,
  // Escape) reaches the hooks module, which closes the menu.
  surface.onKey(() => {})

  surface.onPointer(e => {
    if (e.type === 'leave') { if (hover !== -1) surface.setState({ hover: -1 }); return }
    if (e.type === 'enter') return
    const x = e.fine?.x ?? e.x, y = e.fine?.y ?? e.y
    const i = rowAt(y)
    if (e.type === 'move') { if (i !== hover) surface.setState({ hover: i }); return }
    if (e.type === 'down' && e.button === 'right') {
      if (i !== -1) surface.post({ act: 'menu', item: items[i]!, x, y, columns: surface.columns })
      else if (isMenuOpen) surface.post({ act: 'close' })
    } else if (e.type === 'up' && e.button === 'left') {
      // with the menu open, a click beside it only closes it
      if (isMenuOpen) surface.post({ act: 'close' })
      else if (i !== -1 && x >= 0 && (surface.columns === 0 || x <= surface.columns + 1)) surface.post({ act: 'press', item: items[i]! })
    }
  })

  return (
    <Box width="100%" height="100%">
      {hover >= 0 && hover < items.length && !isMenuOpen
        ? <Box position="absolute" top={hover * rowHeight} left={0} right={0} height={rowHeight} backgroundColor="#8882" />
        : null}
    </Box>
  )
}

export default RowClicks
