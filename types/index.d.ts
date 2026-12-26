export type ActKind = 'read' | 'edit' | 'create' | 'commit'

export type Act = {
  path: string
  kind: ActKind
  at: number
  hash?: string
}

/** A call on a file that is running now. */
export type Live = { id: string; kind: ActKind; path: string }

/** The open right-click menu: which list it is in, on what, and where (cells from that list's corner). */
export type Menu = { id: number; list: 'tree' | 'touched'; path: string; x: number; y: number } | null

export type Git = {
  branch: string | null
  changed: Record<string, string>
  lastCommit: string | null
} | null

/** What the last refresh found; `seq` orders refreshes that overlap. */
export type GitRead = { seq: number; git: Git }

declare module 'claude-code' {
  interface PluginState {
    'files-panel': {
      root: string
      expanded: Shaped<string[]>
      query: string
      showSizes: boolean
      hideHidden: boolean
      acts: Shaped<Record<string, Act>>
      live: Shaped<Live[]>
      turnAt: number
      git: Shaped<GitRead>
      menu: Shaped<Menu>
    }
  }
}
