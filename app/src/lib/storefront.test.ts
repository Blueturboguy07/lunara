import { beforeEach, describe, expect, it, vi } from 'vitest'

const runtime = vi.hoisted(() => ({ isNative: true, nativePlatform: 'ios' as string }))
vi.mock('../native/runtime', () => ({
  get isNative() {
    return runtime.isNative
  },
  get nativePlatform() {
    return runtime.nativePlatform
  },
}))

const bridge = vi.hoisted(() => ({ calls: 0, answer: (): Promise<{ countryCode?: string | null }> => Promise.resolve({ countryCode: 'USA' }) }))
vi.mock('../native/bridge', () => ({
  getLunaraNativeBridge: () => ({
    appStoreStorefront: () => {
      bridge.calls += 1
      return bridge.answer()
    },
  }),
}))

async function freshStorefront() {
  vi.resetModules()
  return import('./storefront')
}

beforeEach(() => {
  runtime.isNative = true
  runtime.nativePlatform = 'ios'
  bridge.calls = 0
  bridge.answer = () => Promise.resolve({ countryCode: 'USA' })
})

describe('purchase links follow the App Store storefront', () => {
  it('the US storefront allows purchase links', async () => {
    const s = await freshStorefront()
    expect(await s.loadStorefront()).toBe('USA')
    expect(s.purchaseLinksAllowed()).toBe(true)
  })

  it('every other storefront: no purchase links', async () => {
    for (const code of ['CAN', 'GBR', 'DEU', 'IND', 'BRA', 'JPN']) {
      bridge.answer = () => Promise.resolve({ countryCode: code })
      const s = await freshStorefront()
      expect(await s.loadStorefront()).toBe(code)
      expect(s.purchaseLinksAllowed()).toBe(false)
    }
  })

  it('unknown storefront: no purchase links (no answer, an empty answer, an error, Android, a browser)', async () => {
    for (const answer of [() => Promise.resolve({}), () => Promise.resolve({ countryCode: null }), () => Promise.resolve({ countryCode: '  ' }), () => Promise.reject(new Error('no StoreKit'))]) {
      bridge.answer = answer
      const s = await freshStorefront()
      expect(await s.loadStorefront()).toBeNull()
      expect(s.purchaseLinksAllowed()).toBe(false)
    }
    runtime.nativePlatform = 'android'
    let s = await freshStorefront()
    expect(await s.loadStorefront()).toBeNull()
    expect(s.purchaseLinksAllowed()).toBe(false)
    runtime.isNative = false
    runtime.nativePlatform = 'web'
    s = await freshStorefront()
    expect(await s.loadStorefront()).toBeNull()
    expect(s.purchaseLinksAllowed()).toBe(false)
    expect(bridge.calls).toBe(4) // Android and the browser never ask StoreKit
  })

  it('no links until the storefront is read; the storefront is read once per launch', async () => {
    const s = await freshStorefront()
    expect(s.purchaseLinksAllowed()).toBe(false)
    await Promise.all([s.loadStorefront(), s.loadStorefront()])
    await s.loadStorefront()
    expect(bridge.calls).toBe(1)
    expect(s.purchaseLinksAllowed()).toBe(true)
  })

  it('a lower-case answer is read as the same storefront', async () => {
    bridge.answer = () => Promise.resolve({ countryCode: ' usa ' })
    const s = await freshStorefront()
    expect(await s.loadStorefront()).toBe('USA')
    expect(s.purchaseLinksAllowed()).toBe(true)
  })

  it('publik AI use (credit bought outside the app): the iOS app on the US storefront only', async () => {
    let s = await freshStorefront()
    expect(s.publikCreditAllowed()).toBe(false) // not read yet: the safe side
    await s.loadStorefront()
    expect(s.publikCreditAllowed()).toBe(true)
    for (const answer of [() => Promise.resolve({ countryCode: 'GBR' }), () => Promise.resolve({ countryCode: 'CAN' }), () => Promise.resolve({ countryCode: null }), () => Promise.reject(new Error('no StoreKit'))]) {
      bridge.answer = answer
      s = await freshStorefront()
      await s.loadStorefront()
      expect(s.publikCreditAllowed()).toBe(false)
    }
    // Android and a browser build are not App Store builds: this rule does not change them.
    runtime.nativePlatform = 'android'
    s = await freshStorefront()
    await s.loadStorefront()
    expect(s.publikCreditAllowed()).toBe(true)
  })

  it('the no-credit words are neutral on every storefront: no price, no link, no plan offer, no Google sentence', async () => {
    const api = await import('./publikApi')
    expect(api.AI_NOT_AVAILABLE).toBe('AI features are not available on this account right now.')
    const now = new Date('2026-12-01T12:00:00Z')
    for (const text of [api.notLinkedText(), api.planLimitText(null, now), api.planLimitText('2026-12-03T00:00:00Z', now)]) {
      expect(text.startsWith(api.AI_NOT_AVAILABLE)).toBe(true)
      expect(text).not.toMatch(/\$|https?:|publikhq\.com|top up|buy|price|plan|pack|link|google|search/i)
    }
    expect((api as Record<string, unknown>).NO_LINK_PLAN_TEXT).toBeUndefined()
    expect((await freshStorefront() as Record<string, unknown>).NO_LINK_PLAN_TEXT).toBeUndefined()
  })

  it('the one purchase link button: US storefront only, only with no AI use left, only with a publikhq.com link', async () => {
    bridge.answer = () => Promise.resolve({ countryCode: null })
    const s = await freshStorefront()
    await s.loadStorefront()
    const allowed = s.purchaseLinksAllowed()
    expect(allowed).toBe(false)
    const api = await import('./publikApi')
    const needsCredit = { kind: 'needs_credit' as const, link: 'https://publikhq.com/wallet?top_up=1' }
    const planLimit = { kind: 'rate_limited' as const, link: 'https://publikhq.com/wallet', planLimit: true }
    expect(api.publikErrorLinkLabel(needsCredit, allowed)).toBeNull()
    expect(api.publikErrorLinkLabel(planLimit, allowed)).toBeNull()
    // The US storefront: exactly one button, with one label.
    expect(api.publikErrorLinkLabel(needsCredit, true)).toBe('Get a plan on publikhq.com')
    expect(api.publikErrorLinkLabel(planLimit, true)).toBe('Get a plan on publikhq.com')
    // Not for a daily cap or a busy server, never without publik's own link.
    expect(api.publikErrorLinkLabel({ kind: 'rate_limited', link: 'https://publikhq.com/wallet' }, true)).toBeNull()
    expect(api.publikErrorLinkLabel({ kind: 'needs_credit', link: null }, true)).toBeNull()
    expect(api.publikErrorLinkLabel({ kind: 'needs_credit', link: 'https://example.com/buy' }, true)).toBeNull()
    expect(api.publikErrorLinkLabel({ kind: 'unreachable', link: 'https://publikhq.com/wallet' }, true)).toBeNull()
  })
})
