// Updates on Android, from publikhq.com. PublikUpdate.java asks, downloads, checks and installs. The page shows its state,
// and tells it when Android may close the app. On an iPhone nothing of it shows: Iris installs the updates there.
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import '../styles/publik-update.css'
import './publik-report.js'

export type UpdateState = {
  /** false: the app came from a store. */ offered: boolean
  /** The card shows on the main page. */ card: boolean
  /** The same for a page where the person asked. */ settings: boolean
  step: 'none' | 'ready' | 'allow' | 'loading' | 'installing' | 'failed' | 'updated'
  title: string; detail: string; /** In percent. */ progress: number
  /** The version, or the answer to "Check for updates". */ line: string
  automatic: boolean; automaticDetail: string
}
type Act = 'state' | 'update' | 'later' | 'ok' | 'check' | 'automatic' | 'by hand'
const phone = Capacitor.getPlatform() === 'android' ? registerPlugin<{
  act(o: { what: Act }): Promise<UpdateState>
  free(o: { free: boolean }): Promise<void>
  addListener(event: 'change', cb: (s: UpdateState) => void): Promise<PluginListenerHandle>
}>('Update') : null

let state: UpdateState = { offered: false, card: false, settings: false, step: 'none', title: '', detail: '', progress: 0, line: '', automatic: true, automaticDetail: '' }
/** The person read in the settings that Update is on the main page. */
let told = false
const views = new Set<() => void>()
const hear = (s: UpdateState) => { state = s; views.forEach(f => f()) }
const act = (what: Act) => { void phone?.act({ what }).then(hear, () => {}) }
const useUpdate = () => useSyncExternalStore(f => { views.add(f); return () => { views.delete(f) } }, () => state, () => state)

// ---- Free: nothing runs or stands open that ends when Android closes the app ----
let quiet = false, said: boolean | null = null
const look = () => {
  const free = quiet && !PublikReport.busy()
  if (!phone || free === said) return
  said = free
  phone.free({ free }).catch(() => { said = null })
}
/** The main page says it, and the sign-in page while no sign-in runs. "Report a Bug" is known here. */
export function sayFree(free: boolean) { quiet = free; look() }
export function useUpdateFree(free: boolean) {
  useEffect(() => { sayFree(free); return () => sayFree(false) }, [free])
}
if (phone) {
  // The report page takes the focus when it opens. A person who leaves the app, and each tap, look again.
  for (const type of ['focusin', 'click', 'visibilitychange']) document.addEventListener(type, look)
  phone.addListener('change', hear).catch(() => {})
  act('state')
}

/** "Version X is ready", and the steps after it. Nothing while there is nothing to say. */
export function UpdateCard() {
  const now = useUpdate(), [done, setDone] = useState<UpdateState | null>(null), seen = useRef(false)
  // "Updated to X" stays until OK, and does not come again after the next start.
  useEffect(() => {
    if (now.step !== 'updated' || seen.current) return
    seen.current = true
    setDone(now)
    act('ok')
  }, [now])
  const s = done ?? now, { step } = s
  if (!done && (!now.offered || !(now.card || told && now.settings))) return null
  return <section className="publik-update" role="status">
    <b>{s.title}</b>
    {s.detail && <p>{s.detail}</p>}
    {step === 'loading' && <i className="publik-update-bar"><i style={{ width: `${s.progress}%` }} /></i>}
    {step === 'updated' || step === 'failed' ? <div><button type="button" onClick={() => done ? setDone(null) : act('ok')}>OK</button></div>
      : (step === 'ready' || step === 'allow') && <div>
        <button type="button" onClick={() => { told = false; act('later') }}>Later</button>
        <button type="button" className="yes" onClick={() => { look(); act('update') }}>{step === 'allow' ? 'Open settings' : 'Update'}</button>
      </div>}
  </section>
}

/** For the settings page. An update does not start from there. `main` is the name of the page with the card. */
export function useUpdateSettings(main: string) {
  const now = useUpdate(), waits = now.settings && (now.step === 'ready' || now.step === 'allow')
  useEffect(() => { if (waits) told = true }, [waits])
  return { ...now, line: waits ? `${now.title}. Update is on ${main}.` : now.line, check: () => act('check'), setAutomatic: (on: boolean) => act(on ? 'automatic' : 'by hand') }
}
