import type { Program } from './farm.ts'
import type { Machine } from './machines.ts'
import type { Slot } from '../lib/saves.ts'

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function isScriptId(value: unknown): boolean {
  return typeof value === 'string' && /^#[A-HJ-NP-Z2-9]{6}$/.test(value)
}

export function newScriptId(programs: Program[]): string {
  // Avoid ambiguous characters and names already present in older libraries.
  let id: string
  do {
    const bytes = crypto.getRandomValues(new Uint8Array(6))
    id = '#' + Array.from(bytes, (n) => alphabet[n % alphabet.length]).join('')
  } while (programs.some((p) => p.scriptId === id || p.name === id))
  return id
}

// Assign missing IDs once when the editor opens. Save parsing must remain
// deterministic because the store re-reads the previous snapshot on writes.
export function withScriptIds(programs: Program[]) {
  if (!programs.some((p) => p.role === 'machine' && !p.scriptId)) return programs
  const files = programs.slice()
  for (const [index, p] of files.entries()) {
    if (p.role === 'machine' && !p.scriptId) files[index] = { ...p, scriptId: newScriptId(files) }
  }
  return files
}

export function machineCall(unit: Pick<Machine, 'kind' | 'id'>, reference: string) {
  return (
    'machines.' +
    unit.kind +
    '(' +
    JSON.stringify(unit.id) +
    ').run(' +
    JSON.stringify(reference) +
    ')'
  )
}

export function jobHash(slot: Slot, machineId: string, scriptId: string) {
  return '#' + new URLSearchParams({ job: scriptId.slice(1), machine: machineId, slot }).toString()
}

export function readJobHash(hash: string) {
  const params = new URLSearchParams(hash.slice(1))
  const job = params.get('job')
  const machineId = params.get('machine')
  const slot = params.get('slot')
  if (!job || !isScriptId('#' + job) || !machineId || !slot || params.has('script')) return
  return { slot, machineId, scriptId: '#' + job }
}

export function linkedScript(programs: Program[], machineId: string, scriptId: string) {
  return programs.find((p) => p.scriptId === scriptId && p.machines?.includes(machineId))
}
