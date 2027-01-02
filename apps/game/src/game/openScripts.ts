import type { Program } from './farm.ts'

// The unnamed tab is the current global draft. A shared job has one source
// but each vehicle needs its own run target when returning via a tab.
export type ScriptTab = {
  name?: string
  machineId?: string
  fieldId: number
  visited: number
}

export function tabKey(name?: string, machineId?: string) {
  return JSON.stringify([name, machineId])
}

export function visitScript(
  tabs: ScriptTab[],
  fieldId: number,
  name?: string,
  machineId?: string,
): ScriptTab[] {
  const match = tabs.find((tab) => tab.name === name && tab.machineId === machineId)
  const visited = Math.max(0, ...tabs.map((tab) => tab.visited))
  if (match?.visited === visited && match.fieldId === fieldId) return tabs
  const next = { name, machineId, fieldId, visited: visited + 1 }
  return match ? tabs.map((tab) => (tab === match ? next : tab)) : [...tabs, next]
}

export function reconcileTabs(tabs: ScriptTab[], files: Program[], renamed?: string): ScriptTab[] {
  return tabs.flatMap((tab) => {
    if (!tab.name) return [tab]
    const file =
      files.find((p) => p.name === tab.name) ?? (renamed && files.find((p) => p.name === renamed))
    if (!file || (tab.machineId && !file.machines?.includes(tab.machineId))) return []
    if (!tab.machineId && file.machines?.length) return []
    return [{ ...tab, name: file.name }]
  })
}

export function lastVisited(tabs: ScriptTab[]) {
  return tabs.reduce((last, tab) => (tab.visited > last.visited ? tab : last))
}
