declare module '@micropython/micropython-webassembly-pyscript' {
  export function loadMicroPython(options: { url: string }): Promise<import('./python').Runtime>
}
