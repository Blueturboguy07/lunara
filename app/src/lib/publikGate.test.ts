import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Sign in with publik, run against a fake publik: the gate's screens and words,
 * the sign-in in a frame inside the app (never a browser), no plan screen and no
 * purchase screen, the offline start after the first sign-in, the self-test line,
 * the PUBLIK_API_BASE_URL test hook, the one US purchase link, and usage counting
 * (two events, no health data).
 */

// ---- module doubles ---------------------------------------------------------
const runtime = vi.hoisted(() => ({ isNative: true, nativePlatform: 'ios' as string }))
vi.mock('../native/runtime', () => ({
  get isNative() {
    return runtime.isNative
  },
  get nativePlatform() {
    return runtime.nativePlatform
  },
}))

// readError: reading the item that holds `value` fails like the native vault does (an Error with a code).
const vault = vi.hoisted(() => ({ store: new Map<string, string>(), readError: null as null | { code: string; message: string; value: string } }))
vi.mock('../native/secureVault', () => ({
  SECURE_SECRET_KEYS: { openAiApiKey: 'openai-api-key', anthropicApiKey: 'anthropic-api-key', publikApiKey: 'publik-api-key' },
  secureVaultStatus: async () => ({ available: true, persistence: 'keychain', hardwareBacked: false, platform: 'ios' }),
  setSecureSecret: async (key: string, value: string) => {
    vault.store.set(key, value)
  },
  getSecureSecret: async (key: string) => {
    if (vault.readError && vault.store.get(key) === vault.readError.value) throw Object.assign(new Error(vault.readError.message), { code: vault.readError.code })
    return vault.store.get(key) ?? null
  },
  deleteSecureSecret: async (key: string) => {
    vault.store.delete(key)
  },
}))

// failOnce: 'get:<key>', 'set:<key>' or 'remove:<key>' fails once (a closed database).
const settings = vi.hoisted(() => ({ store: new Map<string, string>(), failOnce: new Set<string>(), failAlways: '' }))
vi.mock('../db/schema', () => {
  const keys = [
    'birthYear', 'aiProvider', 'aiModel', 'aiBaseUrl',
    'publikInstallId', 'publikClaimUrl', 'publikClaimState', 'publikBaseUrl', 'publikModels', 'publikStarterMicros',
    'publikCostSentence', 'publikCardSeen', 'publikDisclosureVersion', 'publikChoice', 'publikTelemetryId', 'publikUsage',
    'aiHealthConsent',
  ]
  const fail = (op: string, key: string) => {
    if (settings.failOnce.delete(`${op}:${key}`) || settings.failAlways === `${op}:${key}`) throw new Error('The database is closed.')
  }
  return {
    SK: Object.fromEntries(keys.map((k) => [k, k])),
    getSetting: async (key: string) => {
      fail('get', key)
      return settings.store.get(key)
    },
    setSetting: async (key: string, value: string) => {
      fail('set', key)
      settings.store.set(key, value)
    },
    removeSetting: async (key: string) => {
      fail('remove', key)
      settings.store.delete(key)
    },
  }
})

vi.mock('./publikBuild', () => ({
  PUBLIK_BUILD: {
    appSlug: 'lunara',
    appVersion: '0.2.10',
    appToken: 'pat_lunara_' + 'g'.repeat(32),
    baseUrl: 'https://publikhq.com/api/v1',
    disclosureVersion: 3,
    dialects: ['responses'],
  },
  isPublikAppToken: (t: string) => /^pat_lunara_[a-z0-9]{32}$/.test(t),
  publikBuildAvailable: () => true,
}))

const native = vi.hoisted(() => ({
  launch: {} as Record<string, string>,
  selfTestLines: [] as string[],
  appState: null as null | ((state: { isActive: boolean }) => void),
  // Any page the app opens in a browser (@capacitor/browser) or in Safari (publikOpenExternal).
  browserOpened: [] as string[],
  external: [] as string[],
  testLines: [] as string[],
}))
vi.mock('../native/bridge', () => {
  const bridge = {
    publikLaunchOptions: async () => native.launch,
    publikSelfTestDone: async ({ line }: { line: string }) => {
      native.selfTestLines.push(line)
    },
    publikTestLine: async ({ line }: { line: string }) => {
      native.testLines.push(line)
    },
    publikOpenExternal: async ({ url }: { url: string }) => {
      native.external.push(url)
    },
  }
  return { getLunaraNativeBridge: () => bridge }
})
vi.mock('@capacitor/app', () => ({
  App: {
    addListener: async (_event: string, callback: (state: { isActive: boolean }) => void) => {
      native.appState = callback
      return { remove: async () => undefined }
    },
  },
}))
vi.mock('@capacitor/browser', () => ({
  Browser: {
    addListener: async () => ({ remove: async () => undefined }),
    close: async () => undefined,
    open: async ({ url }: { url: string }) => {
      native.browserOpened.push(url)
    },
  },
}))

// The fake publik: /installs, /wallet, /telemetry, /installs/revoke. `wallets` is a queue; the last one repeats.
// `atRevoke` records what this phone still held when the revoke call left.
type Wallet = { claim_state: 'anonymous' | 'claimed'; account?: { handle: string | null } | null; plan?: { kind: string; label: string | null }; balance_micros?: number }
const net = vi.hoisted(() => ({
  offline: false,
  wallets: [] as Wallet[],
  walletStatus: 200,
  installsStatus: 201,
  // true: publik sends no claim_url and no embed_url (POST /installs and GET /wallet).
  noClaimUrl: false,
  // GET /wallet's embed_url; '' = none (the app derives it from claim_url).
  embedUrl: '',
  revokedKey: '',
  calls: [] as Array<{ url: string; method: string; auth: string | null; body: string | null }>,
  atRevoke: null as null | { vaultKey: boolean; settings: string[]; healthConsent: string | undefined },
}))
vi.mock('./providerFetch', () => ({
  providerFetch: async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const headers = new Headers(init?.headers)
    net.calls.push({ url, method: init?.method ?? 'GET', auth: headers.get('authorization'), body: typeof init?.body === 'string' ? init.body : null })
    if (net.offline) throw new Error('Could not reach the AI provider. Check your network connection.')
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    const base = url.replace(/\/api\/v1\/.*$/, '')
    if (url.endsWith('/api/v1/installs')) {
      if (net.installsStatus !== 201) return json(net.installsStatus, { error: { type: 'invalid_app_token', message: 'This app token is not valid.' } })
      const sent = JSON.parse(String(init?.body)) as { install_id: string }
      return json(201, { key: 'pk_live_gatetest', install_id: sent.install_id, claim_url: net.noClaimUrl ? null : `${base}/claim/abc`, claim_state: 'anonymous', base_url: `${base}/api/v1`, balance_micros: 0 })
    }
    if (url.endsWith('/api/v1/wallet')) {
      if (net.walletStatus !== 200 || headers.get('authorization') === `Bearer ${net.revokedKey}`) return json(net.walletStatus !== 200 ? net.walletStatus : 401, { error: { type: 'invalid_key', message: 'This key is not valid.' } })
      const w = net.wallets.length > 1 ? net.wallets.shift()! : net.wallets[0]!
      return json(200, {
        plan: { kind: 'none', label: null },
        balance_micros: 0,
        account: null,
        ...w,
        claim_url: net.noClaimUrl ? null : `${base}/claim/abc`,
        embed_url: net.noClaimUrl || !net.embedUrl ? null : net.embedUrl,
        // publik's in-app plan page (not for phones): Lunara never opens it.
        plan_embed_url: `${base}/embed/plan/ticket123`,
        top_up_url: `${base}/wallet?top_up=1`,
        linked_at: null,
      })
    }
    if (url.endsWith('/api/v1/telemetry')) return new Response(null, { status: 204 })
    if (url.endsWith('/api/v1/installs/revoke')) {
      net.atRevoke = {
        vaultKey: vault.store.has('publik-api-key'),
        settings: [...settings.store.keys()].filter((k) => k.startsWith('publik') && k !== 'publikUsage' && k !== 'publikTelemetryId'),
        healthConsent: settings.store.get('aiHealthConsent'),
      }
      return new Response(null, { status: 204 })
    }
    return json(404, {})
  },
}))

import { gateMode, isAppStoreBuild } from './buildFlags'
import { _setStorefrontForTests } from './storefront'
import {
  _resetPublikForTests,
  accountDeletionUrl,
  activeAiProvider,
  deletePublikDataOnThisPhone,
  disconnectPublik,
  embedUrlFor,
  ensureSignedIn,
  gateScreen,
  isEmbedClaimUrl,
  NO_SIGN_IN_LINK,
  loadLaunchOptions,
  needsSignInOnDemand,
  onboardingSkipsAiStep,
  onPublikSignOut,
  openPurchaseLink,
  openWithoutWall,
  problemText,
  publikAiBlockedByStorefront,
  publikAvailable,
  publikPrivacyUrl,
  publikSupportUrl,
  purchaseLinkTarget,
  SIGN_IN_BODY,
  STORAGE_PROBLEM,
  storageHiccup,
  REPORT_ANSWER_LABEL,
  REPORT_ANSWER_NOTE,
  REPORT_REASONS,
  signedInHere,
  signInOnDemand,
  type GateAction,
  type GateScreen,
  type GateUI,
} from './publik'

const WORDS = {
  title: 'Sign in with publik',
  signInBody: 'This app uses your publik account. Tap Sign in with publik and sign in here. No browser opens.',
  unreachable: 'publik is not reachable. Check your connection.',
} as const

const EMBED = 'https://publikhq.com/embed/claim/abc'

const anonymous: Wallet = { claim_state: 'anonymous' }
const claimedEmpty: Wallet = { claim_state: 'claimed', account: { handle: 'mann' }, plan: { kind: 'none', label: null }, balance_micros: 0 }
const claimedPlan: Wallet = { claim_state: 'claimed', account: { handle: 'mann' }, plan: { kind: 'plan', label: 'Plus' }, balance_micros: 0 }

/**
 * Presses a button by screen title, or the first button of a screen with no note; otherwise waits.
 * signIn(): the frame inside the app. It ends with `frame` ("done" by default) after one second of the
 * person's time; "wait" keeps it open until the test calls `end`.
 */
function scriptedUI(press: Record<string, string> = {}, frame: 'done' | 'closed' | 'wait' = 'done') {
  const screens: GateScreen[] = []
  const signIns: string[] = []
  let end: (result: 'done' | 'closed') => void = () => undefined
  const ui: GateUI = {
    show(screen) {
      screens.push(screen)
      const want = press[screen.title]
      if (want === 'wait') return new Promise(() => {})
      if (want) return Promise.resolve(screen.buttons.find((b) => b.label === want)!.action)
      if (!screen.note && screen.id !== 'unreachable') return Promise.resolve(screen.buttons[0]!.action)
      return new Promise(() => {})
    },
    signIn(url) {
      signIns.push(url)
      if (frame === 'wait') {
        return new Promise((resolve) => {
          end = resolve
        })
      }
      return new Promise((resolve) => setTimeout(() => resolve(frame), 1_000))
    },
  }
  return { ui, screens, signIns, end: (result: 'done' | 'closed') => end(result) }
}

const telemetryCalls = () => net.calls.filter((c) => c.url.endsWith('/api/v1/telemetry'))
const walletCalls = () => net.calls.filter((c) => c.url.endsWith('/api/v1/wallet'))

beforeEach(() => {
  vi.useFakeTimers()
  _resetPublikForTests()
  // The US App Store storefront. Other storefronts have their own tests below.
  _setStorefrontForTests('USA')
  runtime.isNative = true
  runtime.nativePlatform = 'ios'
  vault.store.clear()
  vault.readError = null
  settings.store.clear()
  settings.failOnce.clear()
  settings.failAlways = ''
  settings.store.set('birthYear', '1990')
  native.launch = {}
  native.selfTestLines = []
  native.browserOpened = []
  native.external = []
  native.testLines = []
  net.offline = false
  net.wallets = [anonymous]
  net.walletStatus = 200
  net.installsStatus = 201
  net.noClaimUrl = false
  net.embedUrl = ''
  net.revokedKey = ''
  net.calls = []
  net.atRevoke = null
})

afterEach(() => {
  _resetPublikForTests()
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('the gate words', () => {
  it('are the words of every publik module: the sign-in runs here, and no browser opens', () => {
    expect(SIGN_IN_BODY).toBe(WORDS.signInBody)
    expect(gateScreen('sign_in', null)).toEqual({ id: 'sign_in', title: WORDS.title, body: WORDS.signInBody, note: null, buttons: [{ action: 'sign_in', label: 'Sign in with publik' }] })
    expect(gateScreen('unreachable', null)).toMatchObject({ title: WORDS.title, body: WORDS.unreachable, buttons: [{ action: 'retry', label: 'Retry' }] })
    // Phone words: no "click", "computer" or "publik page" on any gate screen.
    expect(JSON.stringify([gateScreen('sign_in', null), gateScreen('unreachable', null)])).not.toMatch(/click|computer|publik page/i)
  })

  it('no gate screen names a plan, a price or a place to buy, on any storefront', () => {
    for (const storefront of ['USA', 'CAN', 'GBR', null]) {
      _setStorefrontForTests(storefront)
      const text = JSON.stringify([gateScreen('sign_in', null, NO_SIGN_IN_LINK), gateScreen('unreachable', null)])
      expect(text).not.toMatch(/plan|price|\$|pack|credit|google|search|buy|subscribe/i)
    }
  })

  it('the module file holds what the publik scan looks for, in code', () => {
    const code = readFileSync(new URL('./publik.ts', import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '')
    expect(code).toContain('/api/v1/installs')
    expect(code).toContain('/api/v1/telemetry')
    expect(code).toContain("'app_opened'")
    expect(code).toMatch(/export const APP_SLUG = "lunara"/)
  })

  it('the sign-in code opens no browser: no Browser.open, no window.open, no openUrl, no SFSafariViewController', () => {
    const strip = (path: string) =>
      readFileSync(new URL(path, import.meta.url), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
    for (const path of ['./publik.ts', './embeddedSignIn.ts', '../components/PublikGate.tsx', '../components/PublikSignInFrame.tsx']) {
      const code = strip(path)
      expect(code, path).not.toMatch(/Browser\.open|window\.open|openUrl|App\.openUrl|SFSafari|publikSheet/)
    }
    const swift = readFileSync(new URL('../../ios/App/App/LunaraNativePlugin.swift', import.meta.url), 'utf8')
    expect(swift).not.toMatch(/SFSafariViewController|import SafariServices|publikSheet/)
  })
})

describe('Sign in with publik runs in a frame inside the app', () => {
  it('sign in, the frame says done, the gate reads the wallet again and lets the person in; then counts the open', async () => {
    net.wallets = [anonymous, claimedEmpty]
    const { ui, screens, signIns } = scriptedUI()
    const result = ensureSignedIn(ui)
    await vi.advanceTimersByTimeAsync(5_000)
    const gate = await result
    expect(screens.map((s) => [s.id, s.note])).toEqual([['sign_in', null]])
    // publik sent no embed_url: the app made it from claim_url. Never a browser, never a sheet.
    expect(signIns).toEqual([EMBED])
    expect(native.browserOpened).toEqual([])
    expect(native.external).toEqual([])
    expect(gate).toMatchObject({ key: 'pk_live_gatetest', choice: null, offline: false })
    expect(gate).not.toHaveProperty('chosenNow')
    expect(settings.store.get('publikClaimState')).toBe('claimed')
    expect(walletCalls()).toHaveLength(2) // one before the frame, one after "done"; none while it was open

    // Usage counting: after the gate, with the install key, the telemetry fields and nothing else.
    const events = telemetryCalls()
    expect(events).toHaveLength(1)
    expect(events[0]!.auth).toBe('Bearer pk_live_gatetest')
    const first = JSON.parse(events[0]!.body!) as Record<string, unknown>
    expect(Object.keys(first).sort()).toEqual(['app', 'app_version', 'event', 'install_id', 'os', 'v'])
    expect(first).toMatchObject({ v: 1, app: 'lunara', event: 'app_opened', os: 'ios' })
    expect(String(first.install_id)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    await vi.advanceTimersByTimeAsync(30 * 60_000)
    expect(JSON.parse(telemetryCalls()[1]!.body!)).toMatchObject({ event: 'active_session', install_id: first.install_id })

    // /installs carries no key; every /wallet call carries it; no screen shows it.
    expect(net.calls.filter((c) => c.url.endsWith('/installs')).every((c) => c.auth === null)).toBe(true)
    expect(walletCalls().every((c) => c.auth === 'Bearer pk_live_gatetest')).toBe(true)
    expect(JSON.stringify(screens)).not.toContain('pk_live')
  })

  it('uses embed_url from publik as it is', async () => {
    net.embedUrl = 'https://publikhq.com/embed/claim/XY12'
    net.wallets = [anonymous, claimedEmpty]
    const { ui, signIns } = scriptedUI()
    const run = ensureSignedIn(ui)
    await vi.advanceTimersByTimeAsync(5_000)
    await run
    expect(signIns).toEqual(['https://publikhq.com/embed/claim/XY12'])
  })

  it('an embed_url on another host, or a plan page, is never framed: the app uses claim_url made /embed/claim/', async () => {
    for (const bad of ['https://evil.example/embed/claim/abc', 'https://publikhq.com/embed/plan/ticket123', 'http://publikhq.com/embed/claim/abc']) {
      _resetPublikForTests()
      net.calls = []
      net.embedUrl = bad
      net.wallets = [anonymous, claimedEmpty]
      const { ui, signIns } = scriptedUI()
      const run = ensureSignedIn(ui)
      await vi.advanceTimersByTimeAsync(5_000)
      await run
      expect(signIns).toEqual([EMBED])
    }
  })

  it('no wallet check while the frame is open, however long; one read right after "done"', async () => {
    net.wallets = [anonymous]
    const { ui, signIns, end } = scriptedUI({}, 'wait')
    const run = ensureSignedIn(ui)
    await vi.advanceTimersByTimeAsync(10)
    expect(signIns).toEqual([EMBED])
    const before = walletCalls().length
    await vi.advanceTimersByTimeAsync(15 * 60_000)
    expect(walletCalls().length).toBe(before)
    net.wallets = [claimedPlan]
    end('done')
    await vi.advanceTimersByTimeAsync(10)
    expect(walletCalls().length).toBe(before + 1)
    expect(await run).toMatchObject({ key: 'pk_live_gatetest', offline: false })
  })

  it('"done" while publik still writes the claim: the gate reads again (up to 3 times) before any screen', async () => {
    net.wallets = [anonymous, anonymous, anonymous, claimedEmpty]
    const { ui, screens } = scriptedUI()
    const run = ensureSignedIn(ui)
    await vi.advanceTimersByTimeAsync(10_000)
    await run
    expect(screens.map((s) => s.id)).toEqual(['sign_in'])
  })

  it('Close in the frame: the sign-in screen shows again, and there is no other way past it while publik says anonymous', async () => {
    const { ui, screens, signIns } = scriptedUI({}, 'closed')
    let passed = false
    void ensureSignedIn(ui).then(() => {
      passed = true
    })
    await vi.advanceTimersByTimeAsync(11 * 60_000)
    expect(passed).toBe(false)
    expect(signIns.length).toBeGreaterThan(1)
    expect(new Set(signIns)).toEqual(new Set([EMBED]))
    expect(screens.every((s) => s.id === 'sign_in' && s.buttons.length === 1 && s.note === null)).toBe(true)
    expect(telemetryCalls()).toHaveLength(0)
    expect(native.browserOpened).toEqual([])
  })

  it('a frame that fails (the UI throws) counts as closed: the gate never freezes and opens no browser', async () => {
    const screens: GateScreen[] = []
    let shown = 0
    void ensureSignedIn({
      show(screen) {
        screens.push(screen)
        return ++shown === 1 ? Promise.resolve<GateAction>('sign_in') : new Promise<GateAction>(() => {})
      },
      signIn: () => Promise.reject(new Error('no frame')),
    })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(screens.map((s) => s.id)).toEqual(['sign_in', 'sign_in'])
    expect(native.browserOpened).toEqual([])
  })

  it('a signed-in phone opens with no screen: no plan screen for an adult, a minor, or a phone with no age yet', async () => {
    for (const birthYear of ['1990', String(new Date().getFullYear() - 15), null]) {
      _resetPublikForTests()
      if (birthYear) settings.store.set('birthYear', birthYear)
      else settings.store.delete('birthYear')
      net.wallets = [claimedEmpty]
      const { ui, screens, signIns } = scriptedUI()
      const run = ensureSignedIn(ui)
      await vi.advanceTimersByTimeAsync(1_000)
      expect(await run).toMatchObject({ choice: null })
      expect(screens).toEqual([])
      expect(signIns).toEqual([])
    }
  })

  it('a choice kept from an earlier version is returned as it is; the gate asks nothing', async () => {
    settings.store.set('publikChoice', 'own_key')
    vault.store.set('publik-api-key', 'pk_live_saved')
    settings.store.set('publikClaimState', 'claimed')
    net.wallets = [claimedEmpty]
    const { ui, screens } = scriptedUI()
    const run = ensureSignedIn(ui)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(await run).toMatchObject({ key: 'pk_live_saved', choice: 'own_key' })
    expect(screens).toEqual([])
  })

  it('offline before the first sign-in: "publik is not reachable" and Retry, nothing else', async () => {
    net.offline = true
    const { ui, screens } = scriptedUI()
    let passed = false
    void ensureSignedIn(ui).then(() => {
      passed = true
    })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(passed).toBe(false)
    expect(screens).toEqual([{ id: 'unreachable', title: WORDS.title, body: WORDS.unreachable, note: null, buttons: [{ action: 'retry', label: 'Retry' }] }])
  })

  it('offline after the first sign-in: Opencycle opens on the last answer, with no screen', async () => {
    vault.store.set('publik-api-key', 'pk_live_saved')
    settings.store.set('publikInstallId', '11111111-1111-4111-8111-111111111111')
    settings.store.set('publikClaimState', 'claimed')
    settings.store.set('publikChoice', 'own_key')
    net.offline = true
    const { ui, screens } = scriptedUI()
    const run = ensureSignedIn(ui)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(await run).toMatchObject({ key: 'pk_live_saved', choice: 'own_key', offline: true })
    expect(screens).toEqual([])
  })

  it('a phone that signed in before also opens when publik answers 5xx', async () => {
    vault.store.set('publik-api-key', 'pk_live_saved')
    settings.store.set('publikClaimState', 'claimed')
    settings.store.set('publikChoice', 'publik')
    net.walletStatus = 503
    const { ui, screens } = scriptedUI()
    const run = ensureSignedIn(ui)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(await run).toMatchObject({ choice: 'publik', offline: true })
    expect(screens).toEqual([])
  })

  it('a revoked key (401) provisions a new install, which must sign in again', async () => {
    vault.store.set('publik-api-key', 'pk_live_old')
    settings.store.set('publikClaimState', 'claimed')
    net.revokedKey = 'pk_live_old'
    const { ui, screens } = scriptedUI({ [WORDS.title]: 'wait' })
    void ensureSignedIn(ui)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(net.calls.filter((c) => c.url.endsWith('/api/v1/installs'))).toHaveLength(1)
    expect(vault.store.get('publik-api-key')).toBe('pk_live_gatetest')
    expect(settings.store.get('publikClaimState')).toBe('anonymous')
    expect(screens.map((s) => s.id)).toEqual(['sign_in'])
  })

  it('a new key that publik refuses at once too waits for Retry instead of looping', async () => {
    net.walletStatus = 401
    const { ui, screens } = scriptedUI()
    void ensureSignedIn(ui)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(net.calls.filter((c) => c.url.endsWith('/api/v1/installs'))).toHaveLength(2)
    expect(screens).toEqual([{ id: 'unreachable', title: WORDS.title, body: 'This key is not valid.', note: null, buttons: [{ action: 'retry', label: 'Retry' }] }])
  })
})

describe('embed URL rules', () => {
  it('embedUrlFor: publik\'s embed_url as it is; else claim_url with /claim/ made /embed/claim/, with no query and no fragment', () => {
    expect(embedUrlFor('https://publikhq.com/embed/claim/XY12', 'https://publikhq.com/claim/abc')).toBe('https://publikhq.com/embed/claim/XY12')
    expect(embedUrlFor(null, 'https://publikhq.com/claim/abc')).toBe(EMBED)
    expect(embedUrlFor(undefined, 'https://publikhq.com/claim/abc?in_app=1&app=lunara#top')).toBe(EMBED)
    expect(embedUrlFor('https://evil.example/embed/claim/abc', 'https://publikhq.com/claim/abc')).toBe(EMBED)
    // publik's in-app plan page is never the sign-in page.
    expect(embedUrlFor('https://publikhq.com/embed/plan/ticket123', null)).toBeNull()
    expect(embedUrlFor(null, 'https://evil.example/claim/abc')).toBeNull()
    expect(embedUrlFor(null, 'https://publikhq.com/wallet')).toBeNull()
    expect(embedUrlFor(null, null)).toBeNull()
    expect(embedUrlFor(null, 'not a url')).toBeNull()
  })

  it('isEmbedClaimUrl: this publik\'s /embed/claim/<CODE> over https only', () => {
    expect(isEmbedClaimUrl('https://publikhq.com/embed/claim/abc')).toBe(true)
    expect(isEmbedClaimUrl('https://publikhq.com/embed/claim/')).toBe(false)
    expect(isEmbedClaimUrl('https://publikhq.com/embed/done')).toBe(false)
    expect(isEmbedClaimUrl('https://publikhq.com/embed/plan/x')).toBe(false)
    expect(isEmbedClaimUrl('http://publikhq.com/embed/claim/abc')).toBe(false)
    expect(isEmbedClaimUrl('https://www.publikhq.com.evil.example/embed/claim/abc')).toBe(false)
    expect(isEmbedClaimUrl('https://publikhq.com/embed/claim/a b')).toBe(false)
    expect(isEmbedClaimUrl('https://publikhq.com/embed/claim/a\\b')).toBe(false)
    expect(isEmbedClaimUrl(null)).toBe(false)
  })
})

describe('3.1.1: publik AI use and the one purchase link follow the App Store storefront', () => {
  it('publik AI is offered in the iOS app on the US storefront only; Android is not changed', async () => {
    _setStorefrontForTests('USA')
    expect(await publikAvailable()).toBe(true)
    expect(await publikAiBlockedByStorefront()).toBe(false)
    for (const storefront of ['CAN', 'GBR', 'IND', null]) {
      _setStorefrontForTests(storefront)
      expect(await publikAvailable()).toBe(false)
      expect(await publikAiBlockedByStorefront()).toBe(true)
    }
    runtime.nativePlatform = 'android'
    _setStorefrontForTests(null)
    expect(await publikAvailable()).toBe(true)
    expect(await publikAiBlockedByStorefront()).toBe(false)
  })

  it('outside the US a stored "publik" provider falls back to the own-key path', async () => {
    settings.store.set('aiProvider', 'publik')
    _setStorefrontForTests('USA')
    expect(await activeAiProvider()).toBe('publik')
    _setStorefrontForTests('DEU')
    expect(await activeAiProvider()).toBe('anthropic')
  })

  it('the US link opens in Safari, outside the app, and only on the US storefront of the iOS app', async () => {
    _setStorefrontForTests('USA')
    expect(await openPurchaseLink('https://publikhq.com/wallet?top_up=1')).toBe(true)
    expect(native.external).toEqual(['https://publikhq.com/wallet?top_up=1'])
    for (const storefront of ['CAN', 'GBR', null]) {
      _setStorefrontForTests(storefront)
      expect(await openPurchaseLink('https://publikhq.com/wallet?top_up=1')).toBe(false)
    }
    runtime.nativePlatform = 'android'
    _setStorefrontForTests('USA')
    expect(await openPurchaseLink('https://publikhq.com/wallet?top_up=1')).toBe(false)
    expect(native.external).toEqual(['https://publikhq.com/wallet?top_up=1'])
    expect(native.browserOpened).toEqual([])
  })

  it('the US link never opens a sign-in page or a frame page in Safari, and never another host', async () => {
    expect(purchaseLinkTarget('https://publikhq.com/claim/HK7F')).toBe('https://publikhq.com/wallet')
    expect(purchaseLinkTarget('https://publikhq.com/in-app/claim/HK7F')).toBe('https://publikhq.com/wallet')
    expect(purchaseLinkTarget('https://publikhq.com/embed/plan/ticket123')).toBe('https://publikhq.com/wallet')
    expect(purchaseLinkTarget('https://publikhq.com/dashboard/api/add')).toBe('https://publikhq.com/dashboard/api/add')
    expect(purchaseLinkTarget('https://evil.example/wallet')).toBeNull()
    expect(purchaseLinkTarget(null)).toBeNull()
    _setStorefrontForTests('USA')
    expect(await openPurchaseLink('https://evil.example/wallet')).toBe(false)
    expect(await openPurchaseLink('https://publikhq.com/claim/HK7F')).toBe(true)
    expect(native.external).toEqual(['https://publikhq.com/wallet'])
  })

  it('onboarding has no AI step in the phone app (no plan or price there)', () => {
    expect(onboardingSkipsAiStep()).toBe(true)
  })
})

describe('the self-test and the test hook', () => {
  it('PUBLIK_SELF_TEST prints the ok line only after a real GET /wallet answers, then ends the app', async () => {
    native.launch = { PUBLIK_SELF_TEST: '1' }
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const { ui, screens } = scriptedUI()
    void ensureSignedIn(ui)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(native.selfTestLines).toEqual(['publik self-test: ok lunara 0.2.10'])
    expect(net.calls.map((c) => c.url)).toEqual(['https://publikhq.com/api/v1/installs', 'https://publikhq.com/api/v1/wallet'])
    expect(JSON.parse(net.calls[0]!.body!)).toMatchObject({ app_slug: 'lunara', os: 'ios' })
    expect(screens).toEqual([])
    log.mockRestore()
  })

  it('the self-test names the failure', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    native.launch = { PUBLIK_SELF_TEST: '1' }
    net.walletStatus = 500
    void ensureSignedIn(scriptedUI().ui)
    await vi.advanceTimersByTimeAsync(1_000)
    _resetPublikForTests()
    net.offline = true
    void ensureSignedIn(scriptedUI().ui)
    await vi.advanceTimersByTimeAsync(30_000)
    _resetPublikForTests()
    net.offline = false
    net.installsStatus = 401
    vault.store.clear()
    settings.store.delete('publikInstallId')
    void ensureSignedIn(scriptedUI().ui)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(native.selfTestLines).toEqual([
      'publik self-test: failed: This key is not valid.',
      'publik self-test: failed: publik is not reachable. Check your connection.',
      'publik self-test: failed: This app token is not valid.',
    ])
    log.mockRestore()
  })

  it('PUBLIK_API_BASE_URL points every call, and the sign-in frame, at another publik', async () => {
    native.launch = { PUBLIK_API_BASE_URL: 'http://127.0.0.1:8787/api/v1/' }
    net.wallets = [anonymous, claimedPlan]
    const { ui, signIns } = scriptedUI()
    const run = ensureSignedIn(ui)
    await vi.advanceTimersByTimeAsync(10_000)
    await run
    expect(signIns).toEqual(['http://127.0.0.1:8787/embed/claim/abc'])
    expect(net.calls.length).toBeGreaterThan(2)
    expect(net.calls.every((c) => c.url.startsWith('http://127.0.0.1:8787/api/v1/'))).toBe(true)
    expect(telemetryCalls()).toHaveLength(1)
  })

  it('PUBLIK_TEST_SIGN_IN (test builds only): presses Sign in once by itself and prints the pass line when the gate lets the person in', async () => {
    native.launch = { PUBLIK_TEST_SIGN_IN: '1' }
    net.wallets = [anonymous, claimedEmpty]
    settings.store.delete('birthYear')
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const { ui, screens, signIns } = scriptedUI({ [WORDS.title]: 'wait' })
    const run = ensureSignedIn(ui)
    await vi.advanceTimersByTimeAsync(4_000)
    await run
    expect(signIns).toEqual([EMBED])
    expect(screens).toEqual([])
    expect(native.testLines).toEqual(['publik sign-in test: passed lunara 0.2.10'])
    log.mockRestore()
  })

  it('a production bundle ignores PUBLIK_TEST_SIGN_IN', async () => {
    vi.stubEnv('DEV', false)
    _resetPublikForTests()
    native.launch = { PUBLIK_TEST_SIGN_IN: '1' }
    const { ui, signIns } = scriptedUI({ [WORDS.title]: 'wait' })
    void ensureSignedIn(ui)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(signIns).toEqual([])
    expect(native.testLines).toEqual([])
  })
})

describe('usage counting can be turned off', () => {
  it('Settings "Count my use" off: no event, no telemetry ID', async () => {
    settings.store.set('publikUsage', 'off')
    net.wallets = [claimedPlan]
    settings.store.set('publikChoice', 'publik')
    const run = ensureSignedIn(scriptedUI().ui)
    await vi.advanceTimersByTimeAsync(31 * 60_000)
    await run
    expect(telemetryCalls()).toHaveLength(0)
    expect(settings.store.has('publikTelemetryId')).toBe(false)
  })

  it('DO_NOT_TRACK at launch: no event', async () => {
    native.launch = { DO_NOT_TRACK: '1' }
    net.wallets = [claimedPlan]
    settings.store.set('publikChoice', 'own_key')
    const run = ensureSignedIn(scriptedUI().ui)
    await vi.advanceTimersByTimeAsync(1_000)
    await run
    expect(telemetryCalls()).toHaveLength(0)
  })
})

describe('PUBLIK_GATE_MODE and APP_STORE_BUILD build settings', () => {
  it('gate mode is required unless the build says optional', () => {
    expect(gateMode()).toBe('required')
    vi.stubEnv('PUBLIK_GATE_MODE', 'optional')
    expect(gateMode()).toBe('optional')
    vi.stubEnv('PUBLIK_GATE_MODE', ' Optional ')
    expect(gateMode()).toBe('optional')
    vi.stubEnv('PUBLIK_GATE_MODE', 'off')
    expect(gateMode()).toBe('required')
  })

  it('APP_STORE_BUILD is on by default in the iOS app only; 1 and 0 decide everywhere', () => {
    expect(isAppStoreBuild()).toBe(true) // iOS, not set
    runtime.nativePlatform = 'android'
    expect(isAppStoreBuild()).toBe(false)
    runtime.isNative = false
    runtime.nativePlatform = 'web'
    expect(isAppStoreBuild()).toBe(false)
    vi.stubEnv('APP_STORE_BUILD', '1')
    expect(isAppStoreBuild()).toBe(true)
    vi.stubEnv('APP_STORE_BUILD', 'true')
    expect(isAppStoreBuild()).toBe(true)
    runtime.isNative = true
    runtime.nativePlatform = 'ios'
    vi.stubEnv('APP_STORE_BUILD', '0')
    expect(isAppStoreBuild()).toBe(false) // the opt-out; an Xcode Release archive refuses it
  })
})

describe('required mode: the wall', () => {
  it('no screen offers "Not now"', async () => {
    const { ui, screens } = scriptedUI({}, 'closed')
    void ensureSignedIn(ui)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(screens.length).toBeGreaterThan(0)
    expect(screens.flatMap((s) => s.buttons.map((b) => b.action))).not.toContain('not_now')
  })
})

describe('optional mode: no wall, sign-in on demand', () => {
  it('opens with no screen and no request when this phone never signed in', async () => {
    await openWithoutWall()
    await vi.advanceTimersByTimeAsync(31 * 60_000)
    expect(net.calls).toEqual([]) // no /installs, no /wallet, no /telemetry
    expect(await signedInHere()).toBe(false)
    expect(await needsSignInOnDemand()).toBe(true)
  })

  it('a phone that signed in before counts the open at start, with no wallet call', async () => {
    vault.store.set('publik-api-key', 'pk_live_gatetest')
    settings.store.set('publikClaimState', 'claimed')
    settings.store.set('publikChoice', 'own_key')
    await openWithoutWall()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(walletCalls()).toHaveLength(0)
    expect(telemetryCalls()).toHaveLength(1)
    expect(JSON.parse(telemetryCalls()[0]!.body!)).toMatchObject({ event: 'app_opened', app: 'lunara' })
    expect(await needsSignInOnDemand()).toBe(false)
  })

  it('"Not now" on the sign-in screen resolves null and sends no usage event', async () => {
    const { ui, screens } = scriptedUI({ [WORDS.title]: 'Not now' })
    const run = signInOnDemand(ui)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(await run).toBeNull()
    expect(screens[0]!.buttons.map((b) => b.label)).toEqual(['Sign in with publik', 'Not now'])
    expect(screens[0]!.body).toBe(WORDS.signInBody) // the same gate words
    expect(telemetryCalls()).toHaveLength(0)
  })

  it('sign in from Opencycle AI in the frame; no plan screen; counting starts only after sign-in', async () => {
    net.wallets = [anonymous, claimedEmpty]
    const { ui, screens, signIns } = scriptedUI()
    const run = signInOnDemand(ui)
    await vi.advanceTimersByTimeAsync(500)
    expect(telemetryCalls()).toHaveLength(0) // still anonymous: the frame is open
    await vi.advanceTimersByTimeAsync(5_000)
    expect(await run).toMatchObject({ choice: null, offline: false })
    expect(screens.map((s) => s.id)).toEqual(['sign_in'])
    expect(signIns).toEqual([EMBED])
    expect(telemetryCalls()).toHaveLength(1)
    // Signed in: Lunara AI opens without the gate, for an adult or a minor (no plan question).
    expect(await needsSignInOnDemand()).toBe(false)
    settings.store.set('birthYear', String(new Date().getFullYear() - 15))
    expect(await needsSignInOnDemand()).toBe(false)
  })

  it('the self-test also runs in optional mode', async () => {
    native.launch = { PUBLIK_SELF_TEST: '1' }
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    void openWithoutWall()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(native.selfTestLines).toEqual(['publik self-test: ok lunara 0.2.10'])
    log.mockRestore()
  })
})

describe('the publik pages Opencycle opens from Settings and from "Report this answer"', () => {
  it('account deletion and the privacy policy are the in-app pages, not the site pages', () => {
    expect(accountDeletionUrl()).toBe('https://publikhq.com/in-app/delete-account')
    expect(publikPrivacyUrl()).toBe('https://publikhq.com/in-app/privacy')
    expect(accountDeletionUrl()).not.toContain('/settings/profile')
    expect(publikPrivacyUrl()).not.toMatch(/publikhq\.com\/privacy/)
  })

  it('Help and support: the in-app support page with the app name', () => {
    expect(publikSupportUrl()).toBe('https://publikhq.com/in-app/support?app=lunara&app_name=Opencycle')
  })
})

describe('Report this answer (App Store rule 1.2)', () => {
  it('opens the support page with the app name, the topic and the reason the person picked', () => {
    expect(REPORT_ANSWER_LABEL).toBe('Report this answer')
    expect(REPORT_REASONS.map((r) => r.id)).toEqual(['wrong', 'unsafe', 'offensive', 'other'])
    expect(publikSupportUrl({ reason: 'unsafe' })).toBe('https://publikhq.com/in-app/support?app=lunara&app_name=Opencycle&topic=ai-answer&reason=unsafe&reason_label=Unsafe+or+harmful')
    for (const reason of REPORT_REASONS) {
      const url = new URL(publikSupportUrl({ reason: reason.id }))
      expect(url.origin + url.pathname).toBe('https://publikhq.com/in-app/support')
      expect([...url.searchParams.keys()]).toEqual(['app', 'app_name', 'topic', 'reason', 'reason_label'])
      expect(url.searchParams.get('reason')).toBe(reason.id)
      // Round 2, L8: the page can show the app name and the reason the person picked.
      expect(url.searchParams.get('app_name')).toBe('Opencycle')
      expect(url.searchParams.get('reason_label')).toBe(reason.label)
    }
  })

  it('sends no chat text and no health data: the function takes only a reason id', () => {
    // The URL has fixed keys and fixed words only, no free text; the type allows only a reason id.
    expect(publikSupportUrl.length).toBeLessThanOrEqual(1)
    const url = publikSupportUrl({ reason: 'wrong' })
    // The app name "Opencycle" holds the word "cycle": check it on its own, then the rest of the URL.
    expect(new URL(url).searchParams.get('app_name')).toBe('Opencycle')
    expect(url.replace('app_name=Opencycle', 'app_name=APP')).not.toMatch(/content|message|answer=|cycle|period|symptom|text=/i)
    expect(REPORT_ANSWER_NOTE).toContain('no chat text and no health data')
    expect(REPORT_ANSWER_NOTE).toContain('You can paste text on that page if you choose.')
  })
})

describe('publik sent no sign-in link', () => {
  it('opens no frame and no other page; says so and waits for another try', async () => {
    net.noClaimUrl = true
    net.wallets = [anonymous]
    const { ui, screens, signIns } = scriptedUI()
    void ensureSignedIn(ui)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(signIns).toEqual([])
    expect(native.browserOpened).toEqual([])
    expect(NO_SIGN_IN_LINK).toBe('publik sent no sign-in link. Try again.')
    expect(screens.map((s) => [s.title, s.note])).toEqual([
      [WORDS.title, null],
      [WORDS.title, 'publik sent no sign-in link. Try again.'],
    ])
    expect(screens.at(-1)!.buttons.map((b) => b.label)).toEqual(['Sign in with publik'])
  })
})

describe('Delete account', () => {
  it('names publik\'s deletion page; the test hook moves it with every other call', async () => {
    expect(accountDeletionUrl()).toBe('https://publikhq.com/in-app/delete-account')
    expect(publikPrivacyUrl()).toBe('https://publikhq.com/in-app/privacy')
    native.launch = { PUBLIK_API_BASE_URL: 'http://127.0.0.1:8787/api/v1' }
    await loadLaunchOptions()
    expect(accountDeletionUrl()).toBe('http://127.0.0.1:8787/in-app/delete-account')
    expect(publikPrivacyUrl()).toBe('http://127.0.0.1:8787/in-app/privacy')
    expect(publikSupportUrl({ reason: 'other' })).toBe('http://127.0.0.1:8787/in-app/support?app=lunara&app_name=Opencycle&topic=ai-answer&reason=other&reason_label=Something+else')
  })

  it('revokes the key and deletes the publik data on this phone, but not the cycle data or "Count my use: Off"', async () => {
    net.wallets = [claimedPlan]
    settings.store.set('publikChoice', 'publik')
    const run = ensureSignedIn(scriptedUI().ui)
    await vi.advanceTimersByTimeAsync(1_000)
    await run
    settings.store.set('publikUsage', 'off')
    settings.store.set('publikTelemetryId', '1b4e28ba-2fa1-4d2e-8b6f-2b3a4c5d6e7f')
    await deletePublikDataOnThisPhone()
    const revoke = net.calls.find((c) => c.url.endsWith('/installs/revoke'))
    expect(revoke).toMatchObject({ method: 'POST', auth: 'Bearer pk_live_gatetest' })
    expect(vault.store.has('publik-api-key')).toBe(false)
    for (const key of ['publikInstallId', 'publikClaimUrl', 'publikClaimState', 'publikChoice', 'publikTelemetryId']) {
      expect(settings.store.has(key)).toBe(false)
    }
    expect(settings.store.get('publikUsage')).toBe('off')
    expect(settings.store.get('birthYear')).toBe('1990')
    expect(await signedInHere()).toBe(false)
  })
})

/** A UI that answers "not reachable" with Retry at once, and waits on every other screen. */
function retryingUI() {
  const screens: GateScreen[] = []
  const ui: GateUI = {
    show(screen) {
      screens.push(screen)
      return screen.id === 'unreachable' ? Promise.resolve<GateAction>('retry') : new Promise<GateAction>(() => {})
    },
    signIn: () => new Promise(() => {}),
  }
  return { ui, screens }
}

describe('the test hooks work only in a test build', () => {
  it('a production bundle (no PUBLIK_TEST_HOOKS) ignores PUBLIK_API_BASE_URL and PUBLIK_SELF_TEST', async () => {
    vi.stubEnv('DEV', false)
    vi.stubEnv('PUBLIK_API_BASE_URL', 'http://127.0.0.1:8787/api/v1')
    _resetPublikForTests()
    native.launch = { PUBLIK_API_BASE_URL: 'http://127.0.0.1:8787/api/v1', PUBLIK_SELF_TEST: '1' }
    await loadLaunchOptions()
    expect(accountDeletionUrl()).toBe('https://publikhq.com/in-app/delete-account')
    expect(publikPrivacyUrl()).toBe('https://publikhq.com/in-app/privacy')
    expect(publikSupportUrl()).toBe('https://publikhq.com/in-app/support?app=lunara&app_name=Opencycle')
    void ensureSignedIn(scriptedUI({ [WORDS.title]: 'wait' }).ui)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(native.selfTestLines).toEqual([])
    expect(net.calls.length).toBeGreaterThan(0)
    expect(net.calls.every((c) => c.url.startsWith('https://publikhq.com/api/v1/'))).toBe(true)
  })

  it('a test build (PUBLIK_TEST_HOOKS=1) honours them', async () => {
    vi.stubEnv('DEV', false)
    vi.stubEnv('PUBLIK_TEST_HOOKS', '1')
    _resetPublikForTests()
    native.launch = { PUBLIK_API_BASE_URL: 'http://10.0.2.2:8787/api/v1' }
    await loadLaunchOptions()
    expect(accountDeletionUrl()).toBe('http://10.0.2.2:8787/in-app/delete-account')
    expect(publikPrivacyUrl()).toBe('http://10.0.2.2:8787/in-app/privacy')
    expect(publikSupportUrl()).toBe('http://10.0.2.2:8787/in-app/support?app=lunara&app_name=Opencycle')
  })

  it('PUBLIK_API_BASE_URL must point at this computer (127.0.0.1, localhost, 10.0.2.2)', async () => {
    native.launch = { PUBLIK_API_BASE_URL: 'https://publik.example.org/api/v1' }
    await loadLaunchOptions()
    expect(accountDeletionUrl()).toBe('https://publikhq.com/in-app/delete-account')
    expect(publikPrivacyUrl()).toBe('https://publikhq.com/in-app/privacy')
    _resetPublikForTests()
    native.launch = { PUBLIK_API_BASE_URL: 'http://localhost:8787' }
    await loadLaunchOptions()
    expect(accountDeletionUrl()).toBe('http://localhost:8787/in-app/delete-account')
    expect(publikPrivacyUrl()).toBe('http://localhost:8787/in-app/privacy')
  })
})

describe('a vault item that cannot be read never locks the person out', () => {
  it('"Secret could not be decrypted": the item is deleted and the gate sets up a new install', async () => {
    vault.store.set('publik-api-key', 'pk_live_unreadable')
    vault.readError = { code: 'KEYSTORE_READ_FAILED', message: 'Secret could not be decrypted.', value: 'pk_live_unreadable' }
    settings.store.set('publikInstallId', '11111111-1111-4111-8111-111111111111')
    settings.store.set('publikClaimState', 'claimed')
    const { ui, screens } = scriptedUI({ [WORDS.title]: 'wait' })
    void ensureSignedIn(ui)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(screens.map((s) => s.id)).toEqual(['sign_in'])
    expect(vault.store.get('publik-api-key')).toBe('pk_live_gatetest')
    expect(net.calls.filter((c) => c.url.endsWith('/api/v1/installs'))).toHaveLength(1)
    expect(await signedInHere()).toBe(false)
  })

  it('KEYCHAIN_LOCKED (the iPhone is still locked): the key stays, "not reachable" shows, and Retry goes on', async () => {
    vault.store.set('publik-api-key', 'pk_live_saved')
    vault.readError = { code: 'KEYCHAIN_LOCKED', message: 'The phone is locked.', value: 'pk_live_saved' }
    settings.store.set('publikClaimState', 'claimed')
    settings.store.set('publikChoice', 'own_key')
    net.wallets = [claimedPlan]
    let retry: (action: GateAction) => void = () => undefined
    const screens: GateScreen[] = []
    const run = ensureSignedIn({
      show(screen) {
        screens.push(screen)
        return new Promise<GateAction>((resolve) => {
          retry = resolve
        })
      },
      signIn: () => new Promise(() => {}),
    })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(screens.map((s) => [s.id, s.body])).toEqual([['unreachable', 'Unlock your iPhone, then tap Retry.']])
    expect(vault.store.get('publik-api-key')).toBe('pk_live_saved')
    expect(net.calls.filter((c) => c.url.endsWith('/api/v1/installs'))).toHaveLength(0)
    vault.readError = null // unlocked
    retry('retry')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(await run).toMatchObject({ key: 'pk_live_saved', choice: 'own_key' })
  })
})

describe('sign-out: the phone forgets first, then tells publik; counting stops; the gate comes back', () => {
  async function signedIn() {
    net.wallets = [claimedPlan]
    settings.store.set('publikChoice', 'publik')
    const run = ensureSignedIn(scriptedUI().ui)
    await vi.advanceTimersByTimeAsync(1_000)
    await run
    expect(telemetryCalls()).toHaveLength(1)
  }

  it('deletes the key, the settings and the AI chat agreement with publik before the revoke call, which still carries the key', async () => {
    await signedIn()
    settings.store.set('aiHealthConsent', JSON.stringify({ v: 3, agreed: { publik: ['cycle'], anthropic: ['symptoms'] } }))
    const announced: string[] = []
    onPublikSignOut(() => announced.push('gate'))
    await disconnectPublik()
    expect(net.calls.find((c) => c.url.endsWith('/installs/revoke'))).toMatchObject({ method: 'POST', auth: 'Bearer pk_live_gatetest' })
    expect(net.atRevoke).toEqual({ vaultKey: false, settings: [], healthConsent: JSON.stringify({ v: 3, agreed: { anthropic: ['symptoms'] } }) })
    expect(announced).toEqual(['gate']) // required mode: PublikGate shows the wall again
    await vi.advanceTimersByTimeAsync(2 * 30 * 60_000)
    expect(telemetryCalls()).toHaveLength(1) // no "still open" after sign-out
    expect(await signedInHere()).toBe(false)
  })

  it('offline: the phone is signed out all the same, and the gate comes back', async () => {
    await signedIn()
    const announced: string[] = []
    onPublikSignOut(() => announced.push('gate'))
    net.offline = true
    await disconnectPublik()
    expect(vault.store.has('publik-api-key')).toBe(false)
    expect(settings.store.has('publikClaimState')).toBe(false)
    expect(announced).toEqual(['gate'])
  })

  it('Delete account also forgets the telemetry ID before the revoke; Delete all data (returnToGate: false) restarts the app itself', async () => {
    await signedIn()
    const announced: string[] = []
    onPublikSignOut(() => announced.push('gate'))
    await deletePublikDataOnThisPhone()
    expect(net.atRevoke).toMatchObject({ vaultKey: false, settings: [] })
    expect(settings.store.has('publikTelemetryId')).toBe(false)
    expect(announced).toEqual(['gate'])

    vault.store.set('publik-api-key', 'pk_live_again')
    await disconnectPublik(undefined, { returnToGate: false })
    expect(vault.store.has('publik-api-key')).toBe(false)
    expect(announced).toEqual(['gate']) // not announced again
  })

  it('a revoked key (401) found by a later gate run stops counting too', async () => {
    await signedIn()
    net.revokedKey = 'pk_live_gatetest'
    net.installsStatus = 400 // the new install cannot be set up: the gate waits on "not reachable"
    void ensureSignedIn(scriptedUI().ui)
    await vi.advanceTimersByTimeAsync(2 * 30 * 60_000)
    expect(telemetryCalls()).toHaveLength(1)
  })
})

describe('the gate never freezes', () => {
  it('a storage hiccup while it forgets a revoked key is tried again with no screen; the gate goes on to Sign in', async () => {
    vault.store.set('publik-api-key', 'pk_live_old')
    settings.store.set('publikClaimState', 'claimed')
    net.revokedKey = 'pk_live_old'
    settings.failOnce.add('remove:publikChoice') // forgetInstall() removes it; the database fails once
    const { ui, screens } = retryingUI()
    void ensureSignedIn(ui)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(screens.map((s) => [s.id, s.body])).toEqual([['sign_in', WORDS.signInBody]])
  })

  it('a storage hiccup while it reads the sign-in state is tried again: no Retry screen', async () => {
    vault.store.set('publik-api-key', 'pk_live_saved')
    settings.store.set('publikClaimState', 'claimed')
    net.wallets = [claimedEmpty]
    settings.failOnce.add('get:publikClaimState')
    const { ui, screens } = retryingUI()
    const run = ensureSignedIn(ui)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(await run).toMatchObject({ key: 'pk_live_saved' })
    expect(screens).toEqual([])
  })

  it('"Transaction aborted" right after the frame (iOS paused the web view): no raw text; the gate sees the claim and goes on', async () => {
    net.wallets = [anonymous]
    const { ui, screens, end } = scriptedUI({}, 'wait')
    const run = ensureSignedIn(ui)
    await vi.advanceTimersByTimeAsync(10)
    net.wallets = [claimedPlan]
    settings.failOnce.add('get:publikClaimState')
    settings.failOnce.add('set:publikClaimState')
    end('done')
    await vi.advanceTimersByTimeAsync(3_000)
    expect(await run).toMatchObject({ key: 'pk_live_gatetest' })
    expect(JSON.stringify(screens)).not.toMatch(/Transaction aborted|database is closed/i)
    expect(screens.map((s) => s.id)).toEqual(['sign_in'])
  })

  it('storage that keeps failing shows fixed words with Retry, never the raw error', async () => {
    const aborted = () => Object.assign(new Error('Transaction aborted'), { name: 'AbortError' })
    expect(storageHiccup(aborted())).toBe(true)
    expect(storageHiccup(new Error('This key is not valid.'))).toBe(false)
    expect(problemText(aborted())).toBe(STORAGE_PROBLEM)
    expect(problemText(new Error('Something odd: 0x1f'))).toBeUndefined()
    expect(STORAGE_PROBLEM).toBe('Opencycle could not read its data on this phone. Tap Retry.')
    settings.failAlways = 'get:publikClaimState' // the read fails every time
    const { ui, screens } = retryingUI()
    void ensureSignedIn(ui)
    await vi.advanceTimersByTimeAsync(1_500)
    settings.failAlways = ''
    expect(screens[0]).toMatchObject({ id: 'unreachable', body: STORAGE_PROBLEM, buttons: [{ action: 'retry', label: 'Retry' }] })
    expect(JSON.stringify(screens)).not.toContain('database is closed')
  })
})
