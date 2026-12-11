import { getLunaraNativeBridge } from '../native/bridge'
import { isNative, nativePlatform } from '../native/runtime'

/**
 * What the App Store storefront allows (App Store Review Guidelines 3.1.1, 3.1.1(a), 3.1.3;
 * App Review, Nov 28 2026: Lunara 0.2.7 accessed AI credit bought outside the app).
 *
 *   US storefront ("USA"): Lunara AI may use the publik account's AI use, and ONE
 *   external link (AssistantScreen: "Get a plan on publikhq.com", in Safari, outside
 *   the app) shows when that account has no AI use left. Apple needs no entitlement
 *   and no disclosure sheet for a link on the US storefront (guideline 3.1.1(a)).
 *   Every other storefront, or an unknown one (StoreKit gave no answer, the simulator):
 *   the iOS app uses no publik credit, and shows no purchase link, no purchase button,
 *   no price, no plan words and no text that tells the person where to buy.
 *   Lunara AI there works only with the person's own AI provider key.
 *
 * Android and a browser build are not App Store builds: they show no purchase link either
 * (no storefront), but their publik AI use is not changed by this rule.
 * Until the storefront is read, the answer is "no" (the safe side).
 */

/** ISO 3166-1 alpha-3, as StoreKit gives it. */
const US_STOREFRONT = 'USA'

let storefront: string | null = null
let reading: Promise<string | null> | null = null

interface StorefrontBridge {
  appStoreStorefront(): Promise<{ countryCode?: string | null }>
}

async function readStorefront(): Promise<string | null> {
  if (!isNative || nativePlatform !== 'ios') return null
  try {
    const { countryCode } = await getLunaraNativeBridge<StorefrontBridge>().appStoreStorefront()
    return typeof countryCode === 'string' && countryCode.trim() ? countryCode.trim().toUpperCase() : null
  } catch {
    return null
  }
}

/** Reads the App Store storefront once per launch. Never throws. */
export function loadStorefront(): Promise<string | null> {
  if (!reading) {
    reading = readStorefront().then((code) => {
      storefront = code
      return code
    })
  }
  return reading
}

/** True only on the US App Store storefront: the one external purchase link may show. */
export function purchaseLinksAllowed(): boolean {
  return storefront === US_STOREFRONT
}

/**
 * True where Lunara AI may run on the publik account's AI use (a plan, prepaid use, a trial).
 * The iOS app: the US storefront only. Android and a browser build: yes (not the App Store).
 */
export function publikCreditAllowed(): boolean {
  if (isNative && nativePlatform === 'ios') return storefront === US_STOREFRONT
  return true
}

export function _setStorefrontForTests(code: string | null): void {
  storefront = code
  reading = Promise.resolve(code)
}
