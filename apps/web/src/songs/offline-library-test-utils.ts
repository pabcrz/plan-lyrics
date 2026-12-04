import { vi } from 'vitest'

/** Cache Storage en memoria, como la del navegador; `failPut` simula un disco sin espacio. */
export function fakeCaches() {
  const stores = new Map<string, Map<string, Response>>()
  const state = { failPut: false }
  vi.stubGlobal('caches', {
    open: async (name: string) => {
      const store = stores.get(name) ?? new Map<string, Response>()
      stores.set(name, store)
      return {
        put: async (url: string, response: Response) => { if (state.failPut) throw new DOMException('Sin espacio', 'QuotaExceededError'); store.set(url, response) },
        match: async (url: string) => store.get(url)?.clone(),
      }
    },
    delete: async (name: string) => stores.delete(name),
  })
  return state
}
