import { afterEach, expect, it, vi } from 'vitest'

/** Updates on Android: what the phone hears. The phone here answers as UpdatePlugin.java does. No test calls a server. */
const phone = vi.hoisted(() => ({ os: 'android', heard: [] as string[] }))
vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => phone.os },
  registerPlugin: () => ({
    act: async ({ what }: { what: string }) => { phone.heard.push(what); return {} },
    free: async ({ free }: { free: boolean }) => { phone.heard.push(free ? 'free' : 'not free') },
    addListener: async () => ({}),
  }),
}))
vi.mock('./publik-report.js', () => ({}))
vi.mock('../styles/publik-update.css', () => ({}))
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); phone.heard = [] })

async function start(os: string) {
  phone.os = os
  const hears: Record<string, () => void> = {}, report = { busy: () => false }
  vi.stubGlobal('document', { addEventListener: (type: string, f: () => void) => { hears[type] = f } })
  vi.stubGlobal('PublikReport', report)
  return { ...(await import('./update')), hears, report }
}

it('Android hears that it may close the app only when nothing waits', async () => {
  const { sayFree, hears, report } = await start('android')
  sayFree(true)
  sayFree(true)
  // "Report a Bug" opens and takes the focus. A person who leaves the app with a written report: still not free.
  report.busy = () => true
  hears.focusin()
  hears.visibilitychange()
  report.busy = () => false
  hears.click()
  sayFree(false)
  expect(phone.heard).toEqual(['state', 'free', 'not free', 'free', 'not free'])
})

it('an iPhone hears nothing: Iris installs its updates', async () => {
  const { sayFree, hears } = await start('ios')
  sayFree(true)
  expect([phone.heard, Object.keys(hears)]).toEqual([[], []])
})
