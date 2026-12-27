import { beforeEach, describe, expect, it, vi } from 'vitest'

/** The wall's own promise: a failure is never cached, and a sign-out makes the wall ask again. */

vi.mock('../native/runtime', () => ({ isNative: false, nativePlatform: 'web' }))
const browser = vi.hoisted(() => ({ opened: [] as string[] }))
vi.mock('./BugButton', () => ({ BugButton: () => null }))
vi.mock('@capacitor/browser', () => ({
  Browser: {
    open: async ({ url }: { url: string }) => {
      browser.opened.push(url)
    },
  },
}))

const gate = vi.hoisted(() => ({
  results: [] as Array<'fail' | 'pass'>,
  calls: 0,
  // When set, the gate shows this page in the sign-in frame first and records how the frame ended.
  frameUrl: '',
  frameResults: [] as string[],
}))
vi.mock('../lib/publik', () => ({
  ensureSignedIn: async (ui: { signIn(url: string): Promise<string> }) => {
    gate.calls++
    if (gate.frameUrl) gate.frameResults.push(await ui.signIn(gate.frameUrl))
    if (gate.results.shift() === 'fail') throw Object.assign(new Error('Transaction aborted'), { name: 'AbortError' })
    return { key: 'pk_live_x', wallet: null, choice: null, offline: false }
  },
  gateScreen: (id: string, _w: unknown, note: string | null, message?: string) => ({
    id,
    title: 'Sign in with publik',
    body: message ?? 'publik is not reachable. Check your connection.',
    note,
    buttons: [{ action: 'retry', label: 'Retry' }],
  }),
  needsSignInOnDemand: async () => false,
  onPublikSignOut: () => () => undefined,
  openWithoutWall: async () => undefined,
  problemText: (error: unknown) =>
    error instanceof Error && error.name === 'AbortError' ? 'Opencycle could not read its data on this phone. Tap Retry.' : undefined,
  signInOnDemand: async () => null,
  testLine: () => undefined,
}))

import { useApp } from '../state/appStore'
import { _signInFrameForTests, forgetWall, passWall, startWall } from './PublikGate'

beforeEach(() => {
  forgetWall()
  gate.results = []
  gate.calls = 0
  gate.frameUrl = ''
  gate.frameResults = []
  browser.opened = []
  useApp.setState({ assistantOpen: false, aiKeyEntry: false })
})

describe('the wall never freezes', () => {
  it('a failed gate is not cached: fixed words (never the raw error) with Retry show, and Retry runs the gate again', async () => {
    gate.results = ['fail', 'pass']
    const shown: Array<{ id: string; body: string }> = []
    const result = await passWall(async (screen) => {
      shown.push({ id: screen.id, body: screen.body })
      return 'retry'
    })
    expect(result).toMatchObject({ key: 'pk_live_x' })
    expect(shown).toEqual([{ id: 'unreachable', body: 'Opencycle could not read its data on this phone. Tap Retry.' }])
    expect(JSON.stringify(shown)).not.toContain('Transaction aborted')
    expect(gate.calls).toBe(2)
  })

  it('startWall() forgets a failed promise by itself', async () => {
    gate.results = ['fail', 'pass']
    await expect(startWall()).rejects.toThrow('Transaction aborted')
    await expect(startWall()).resolves.toMatchObject({ key: 'pk_live_x' })
    expect(gate.calls).toBe(2)
  })

  it('a passed wall is shared; after a sign-out (forgetWall) the gate runs again', async () => {
    await passWall(async () => 'retry')
    await passWall(async () => 'retry')
    expect(gate.calls).toBe(1)
    forgetWall()
    await passWall(async () => 'retry')
    expect(gate.calls).toBe(2)
  })
})

describe('Sign in with publik: the frame inside the app', () => {
  it('signIn shows publik\'s page in the frame and waits; the frame\'s end resolves it; no browser opens', async () => {
    gate.frameUrl = 'https://publikhq.com/embed/claim/abc'
    const run = passWall(async () => 'retry')
    await Promise.resolve()
    await Promise.resolve()
    const open = _signInFrameForTests()
    expect(open?.url).toBe('https://publikhq.com/embed/claim/abc')
    open!.end('done')
    await expect(run).resolves.toMatchObject({ key: 'pk_live_x' })
    expect(gate.frameResults).toEqual(['done'])
    expect(_signInFrameForTests()).toBeNull()
    expect(browser.opened).toEqual([])
  })

  it('Close ends the frame with "closed"', async () => {
    gate.frameUrl = 'https://publikhq.com/embed/claim/abc'
    const run = passWall(async () => 'retry')
    await Promise.resolve()
    await Promise.resolve()
    _signInFrameForTests()!.end('closed')
    await run
    expect(gate.frameResults).toEqual(['closed'])
    expect(_signInFrameForTests()).toBeNull()
  })

  it('no plan step after the wall: the app does not open Opencycle AI or the key entry by itself', async () => {
    await passWall(async () => 'retry')
    expect(useApp.getState()).toMatchObject({ assistantOpen: false, aiKeyEntry: false })
  })
})
