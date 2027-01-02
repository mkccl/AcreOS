// Just enough of React's hooks to drive one stateful hook without a DOM.
let current

const slot = (init) => {
  const i = current.index++
  return (current.slots[i] ??= init())
}
const changed = (a, b) => !a || !b || a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]))

export function useState(initial) {
  const host = current
  const cell = slot(() => ({ value: typeof initial === 'function' ? initial() : initial }))
  cell.set ??= (next) => {
    cell.value = typeof next === 'function' ? next(cell.value) : next
    host.dirty = true
  }
  return [cell.value, cell.set]
}
export const useRef = (initial) => slot(() => ({ current: initial }))
export function useMemo(make, deps) {
  const cell = slot(() => ({}))
  if (changed(cell.deps, deps)) Object.assign(cell, { deps, value: make() })
  return cell.value
}
export const useCallback = (fn, deps) => useMemo(() => fn, deps)
export function useEffect(run, deps) {
  const cell = slot(() => ({}))
  if (!changed(cell.deps, deps)) return
  cell.deps = deps
  current.effects.push(() => {
    cell.cleanup?.()
    cell.cleanup = run()
  })
}
export const useLayoutEffect = useEffect

export function mount(hook) {
  const host = { slots: [], effects: [], index: 0, dirty: true, value: undefined }
  const render = () => {
    while (host.dirty) {
      Object.assign(host, { index: 0, dirty: false })
      current = host
      host.value = hook()
      current = undefined
      for (const effect of host.effects.splice(0)) effect()
    }
    return host.value
  }
  render()
  return {
    get now() {
      return render()
    },
    update: () => {
      host.dirty = true
      return render()
    },
    // Lets pending requests finish.
    async settle() {
      for (let i = 0; i < 10; i++) {
        await new Promise((resolve) => setTimeout(resolve, 2))
        render()
      }
      return host.value
    },
    // Waits for slower work, such as a test run in the simulator.
    async until(done) {
      for (let i = 0; i < 500; i++) {
        if (done(render())) return host.value
        await new Promise((resolve) => setTimeout(resolve, 5))
      }
      throw Error('Timed out waiting for the hook')
    },
    unmount() {
      for (const cell of host.slots) cell.cleanup?.()
    },
  }
}
