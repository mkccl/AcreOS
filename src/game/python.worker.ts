import runtimeUrl from '@micropython/micropython-webassembly-pyscript/micropython.mjs?url'
import wasm from '@micropython/micropython-webassembly-pyscript/micropython.wasm?url'
import { compile } from './python'

self.onmessage = async ({ data }) => {
  try {
    const { loadMicroPython }: typeof import('@micropython/micropython-webassembly-pyscript') =
      await import(/* @vite-ignore */ new URL(runtimeUrl, self.location.href).href)
    const mp = await loadMicroPython({ url: new URL(wasm, self.location.href).href })
    self.postMessage({ ready: true })
    const steps = compile(mp, data.code, data.farm)
    self.postMessage({ steps })
  } catch (e) {
    self.postMessage({ error: (e as Error).message })
  }
}
