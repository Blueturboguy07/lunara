import { APP_NAME } from './appName'
import { APP_VERSION, bugReportUrl, loadLaunchOptions, readCredential } from './publik'
import './publik-report.js'

/**
 * "Report a Bug": the round button (components/BugButton.tsx), the icon menu
 * (native/runtime.ts) and the page of the publik module (publik-report.js).
 *
 * This is a health app. A report holds what the person wrote and picked, and the
 * lines that the page shows under "Also sent": the app version, the system, the
 * phone model, the screen size, the pages below, and the kind of an error that
 * stopped the app ("TypeError"). Never add a date, a log, a note, a setting, an
 * error text, or the name of a page that not every person has (pregnancy,
 * perimenopause, trying to conceive, reports, articles, the PIN lock).
 */
export type ReportPage = 'Sign in' | 'Setup' | 'Today' | 'Learn' | 'Trends' | 'Settings' | 'Error page'
const pages: ReportPage[] = []

export function sawPage(page: ReportPage): void {
  pages.push(page)
}

/** The publik key of this phone, for the answer to the person. A slow or broken storage never stops a report. */
async function installKey(): Promise<string | undefined> {
  const none = new Promise<null>((resolve) => setTimeout(() => resolve(null), 3_000))
  return (await Promise.race([readCredential().catch(() => null), none]))?.key
}

PublikReport.mount({
  target: null, // no floating button: each page has its own place for it
  app: APP_NAME,
  version: APP_VERSION,
  os: (globalThis as { publikReportOS?: string }).publikReportOS, // iPhone: LunaraBridgeViewController.swift
  pages: () => pages,
  errors: false,
  colors: {
    bg: 'var(--paper-100)',
    surface: 'var(--paper-200)',
    text: 'var(--ink-950)',
    muted: 'var(--ink-500)',
    line: 'var(--ink-300)',
    warn: 'var(--rose-700)',
    font: 'var(--font-sans)',
  },
  signedIn: true,
  send: async (report) => {
    const [key] = await Promise.all([installKey(), loadLaunchOptions()])
    return PublikReport.post(report, { url: bugReportUrl(), key })
  },
})
