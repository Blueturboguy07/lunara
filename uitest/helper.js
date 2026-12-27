// Only in the test build (added to dist/index.html on the runner): jumps over the setup when the test asks, and tells the sizes of the page.
(() => {
  const FAKE = '__FAKE__', tell = what => fetch(FAKE + '/test/log', { method: 'POST', body: JSON.stringify(what) }).catch(() => 0)
  const sizes = why => { const p = document.createElement('div'); p.style.cssText = 'position:fixed;top:env(safe-area-inset-top);bottom:env(safe-area-inset-bottom)'; document.body.append(p); const c = getComputedStyle(p); tell({ why, inner: [innerWidth, innerHeight], view: [Math.round(visualViewport.width), Math.round(visualViewport.height)], safe: [c.top, c.bottom], os: window.publikReportOS, agent: navigator.userAgent, report: Boolean(document.querySelector('body > publik-report')) }); p.remove() }
  addEventListener('load', () => sizes('start')); visualViewport.addEventListener('resize', () => setTimeout(() => sizes('resize'), 400))
  let open = false; setInterval(() => { const now = Boolean(document.querySelector('body > publik-report')); if (now && !open) tell({ why: 'the report page opened', msAfterPageStart: Math.round(performance.now()) }); open = now }, 50)
  setInterval(async () => {
    if (localStorage.seeded) return
    const { seed } = await fetch(FAKE + '/test/seed').then(r => r.json()).catch(() => ({})); if (seed !== '1') return
    const r = indexedDB.open('lunara'); r.onsuccess = () => { const t = r.result.transaction('settings', 'readwrite'); t.objectStore('settings').put({ key: 'onboarded', value: '1' }); t.oncomplete = () => { localStorage.seeded = 1; r.result.close(); location.reload() } }
  }, 1000)
})()
