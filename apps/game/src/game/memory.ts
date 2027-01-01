type Data = string | boolean | number | Data[] | { [key: string]: Data }
export type Memory = Record<string, Data>

function plain(value: unknown, depth: number): boolean {
  if (depth > 16) return false
  if (typeof value === 'number') return Number.isFinite(value)
  if (typeof value !== 'object' || value === null)
    return typeof value === 'boolean' || typeof value === 'string'
  return Object.values(value).every((item) => plain(item, depth + 1))
}

export function checkMemory(memory: unknown): asserts memory is Memory {
  if (!memory || typeof memory !== 'object' || Array.isArray(memory) || !plain(memory, 0))
    throw Error('Memory needs plain data at most 16 levels deep.')
  if (new TextEncoder().encode(JSON.stringify(memory)).length > 8192)
    throw Error('Farm memory exceeds 8 KiB. Store smaller values or clear memory in Schedules.')
}

export function updateMemory(previous: Memory = {}, payload: string) {
  const [key, value] = JSON.parse(payload)
  if (typeof key !== 'string') throw Error('Use a string memory key.')
  const memory = { ...previous, [key]: value }
  checkMemory(memory)
  return memory
}
