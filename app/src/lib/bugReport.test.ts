import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const screens = ['../screens/', '../components/'].flatMap((folder) =>
  readdirSync(new URL(folder, import.meta.url)).filter((name) => name.endsWith('.tsx')).map((name) => [name, read(folder + name)] as const),
)

describe('Report a Bug', () => {
  it('has the button on every page', () => {
    expect(screens.filter(([, text]) => text.includes('<BugButton')).map(([name]) => name).sort()).toEqual([
      'ArticleScreen.tsx', 'AssistantScreen.tsx', 'CalendarScreen.tsx', 'CycleReportScreen.tsx', 'DoctorReport.tsx',
      'Graphs.tsx', 'Insights.tsx', 'Onboarding.tsx', 'PerimenopauseScreen.tsx', 'PinLock.tsx', 'PregnancyDetailScreen.tsx',
      'PublikGate.tsx', 'Settings.tsx', 'StartupErrorBoundary.tsx', 'Today.tsx', 'TrackerCustomizeScreen.tsx', 'TtcDetailScreen.tsx',
    ])
  })

  it('names only the pages that every person has, and keeps no error texts', () => {
    const named = screens.flatMap(([, text]) => [...text.matchAll(/<BugButton[^>]*page=["{]([^">}]*)/g)].map((match) => match[1]))
    expect(named.sort()).toEqual(['Error page', 'Learn', 'Settings', 'Setup', 'Sign in', 'Today', 'Trends'])
    expect(read('./bugReport.ts')).toContain('errors: false')
    // The only text that the app itself gives: the kind of the error.
    expect(screens.flatMap(([, text]) => text.match(/PublikReport\.note\(.*\)/g) ?? [])).toEqual(['PublikReport.note(error.name) // the kind only: the text of an error can hold health data'.replace(/ \/\/.*/, '')])
  })

  it('opens from the menu of the app icon on both systems', () => {
    const address = "'lunara://report-a-bug'"
    expect(read('../native/runtime.ts')).toContain(address)
    expect(read('../../ios/App/App/AppDelegate.swift')).toContain(address.replaceAll("'", '"'))
    expect(read('../../ios/App/App/Info.plist')).toMatch(/<key>UIApplicationShortcutItemTitle<\/key>\s*<string>Report a Bug<\/string>/)
    const android = '../../android/app/src/main/'
    expect(read(`${android}java/app/lunara/mobile/ReportShortcut.java`)).toContain(address.replaceAll("'", '"'))
    expect(read(`${android}res/xml/shortcuts.xml`)).toContain('android:targetClass="app.lunara.mobile.ReportShortcut"')
    expect(read(`${android}AndroidManifest.xml`)).toMatch(/android:name="android.app.shortcuts"\s+android:resource="@xml\/shortcuts"/)
  })
})
