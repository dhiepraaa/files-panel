export type ActKind = 'read' | 'edit' | 'create' | 'commit'

export type Act = {
  path: string
  kind: ActKind
  at: number
  isLive: boolean
  hash?: string
}

export type Now = { kind: ActKind; path: string } | null

export type Git = {
  branch: string | null
  changed: Record<string, string>
  lastCommit: string | null
} | null

declare module 'claude-code' {
  interface PluginState {
    'files-panel': {
      root: string
      expanded: Shaped<string[]>
      query: string
      showSizes: boolean
      hideHidden: boolean
      acts: Shaped<Record<string, Act>>
      now: Shaped<Now>
      turnAt: number
      git: Shaped<Git>
    }
  }
}
