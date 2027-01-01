import runtimeUrl from '@micropython/micropython-webassembly-pyscript/micropython.mjs?url'
import wasm from '@micropython/micropython-webassembly-pyscript/micropython.wasm?url'
import { compile } from './python'

let loader: Promise<typeof import('@micropython/micropython-webassembly-pyscript')> | undefined
const wasmHref = new URL(wasm, self.location.href).href

self.onmessage = async ({ data }) => {
  const { id, code, farm } = data
  try {
    loader ??= import(/* @vite-ignore */ new URL(runtimeUrl, self.location.href).href)
    const { loadMicroPython } = await loader
    const mp = await loadMicroPython({ url: wasmHref })
    self.postMessage({ id, ready: true })
    const steps = compile(mp, code, farm, { fieldId: data.fieldId, programs: data.programs })
    self.postMessage({ id, steps })
  } catch (e) {
    self.postMessage({ id, error: (e as Error).message })
  }
}
