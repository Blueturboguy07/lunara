// The bug button on a real Android system (emulator, 360 x 640 dp), with adb only: node android.mjs app.apk out/
import { execFileSync } from 'node:child_process'; import { mkdirSync, writeFileSync } from 'node:fs'
const [apk, out] = process.argv.slice(2), PKG = 'app.lunara.mobile', FAKE = 'http://127.0.0.1:18787'; mkdirSync(out, { recursive: true })
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 1e8, timeout: 120000 }), sh = c => adb('shell', c).toString().trim(), wait = ms => new Promise(r => setTimeout(r, ms))
const set = q => fetch(`${FAKE}/test/set?${q}`), sent = () => fetch(`${FAKE}/test/reports`).then(r => r.json())
let bad = 0, n = 0; const check = (ok, text) => { if (!ok) bad++; console.log(`${ok ? 'ok   ' : 'WRONG'} ${text}`) }
const shot = name => writeFileSync(`${out}/${String(++n).padStart(2, '0')}-${name}.png`, adb('exec-out', 'screencap', '-p'))
const unxml = s => s.replace(/&#10;/g, '\n').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
function tree() {
  for (let i = 0; i < 4; i++) try { const x = adb('exec-out', 'uiautomator dump /dev/tty 2>/dev/null').toString(); if (!x.includes('<node')) continue
    return [...x.matchAll(/<node ([^>]*)>/g)].map(m => { const a = Object.fromEntries([...m[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(q => [q[1], unxml(q[2])])), [l, t, r, b] = a.bounds.match(/-?\d+/g).map(Number); return { ...a, name: a.text || a['content-desc'], l, t, r, b, x: (l + r) >> 1, y: (t + b) >> 1 } }) } catch {}
  return []
}
async function find(name, ms = 12000, o = {}) { const end = Date.now() + ms; do { const all = tree(), e = all.find(a => (name instanceof RegExp ? name.test(a.name) : a.name === name) && a.r > a.l && a.b > a.t && (!o.pkg || a.package === o.pkg) && (!o.cls || a.class.endsWith(o.cls))); if (e) return e; await wait(400) } while (Date.now() < end); return null }
const imeTop = () => Number(/touchable region=SkRegion\(\((\d+),(\d+)/.exec(sh('dumpsys window InputMethod'))?.[2] ?? 1e9)
async function tap(name, o) { if (keys() && (await find(name, 4000, o))?.b > imeTop()) { sh('input keyevent BACK'); await wait(900) }
  const e = await find(name, 12000, o); if (!e) { check(false, `not found: ${name}`); shot('not-found'); return null } sh(`input tap ${e.x} ${e.y}`); await wait(700); return e }
const front = () => /ResumedActivity.*?(\S+\/\S+)/.exec(sh('dumpsys activity activities | grep -i ResumedActivity'))?.[1] ?? '', keys = () => /mInputShown=true/.test(sh('dumpsys input_method | grep mInputShown'))
const crash = () => sh('logcat -d -b crash | tail -40')

/** Long press on the icon in the list of all apps, then "Report a Bug". */
async function iconMenu(name) {
  let item; for (let k = 0; k < 3 && !item; k++) {
    sh('input keyevent HOME'); await wait(2000); if (k !== 1) { sh(k ? 'input swipe 540 1250 540 200 250' : 'input keyevent KEYCODE_ALL_APPS'); await wait(2000) } // 1: the icon on the first screen; Android 17 did not open the list with the swipe
    let icon; for (let i = 0; i < 6 && !(icon = await find('Opencycle', 1500, { cls: 'TextView' })); i++) { sh('input swipe 540 1400 540 700 400'); await wait(800) }
    if (!icon) { console.log('no icon', JSON.stringify(tree().map(a => a.name).filter(Boolean)).slice(0, 600)); shot('no-icon'); continue }
    sh(`input swipe ${icon.x} ${icon.y} ${icon.x + 1} ${icon.y} 1500`); await wait(900); item = await find(/^Report a Bug/, 5000)
    if (!item) { console.log('no item', JSON.stringify(tree().map(a => a.name).filter(Boolean)).slice(0, 600)); shot('no-item') }
  }
  shot(`${name}-icon-menu`); check(item, `${name}: "Report a Bug" is in the menu of the icon`)
  if (!item) return
  const start = Date.now(); sh(`input tap ${item.x} ${item.y}`); const page = await find('What went wrong?', 30000)
  check(page, `${name}: the page opened after ${Date.now() - start} ms (with the time of the test tool)`); await wait(800); shot(`${name}-report`)
}
/** The keyboard, the text, and Send Report above the keyboard. */
async function write(text, name) {
  const box = await find(/^/, 8000, { cls: 'EditText' }); sh(`input tap ${box.x} ${box.y}`); await wait(1800); sh(`input text '${text.replaceAll(' ', '%s')}'`); await wait(1200)
  const up = keys(), send = await find('Send Report', 4000), frame = /mFrame=\S+|frame=\[[^ ]+/i.exec(sh('dumpsys window InputMethod | grep -i -m3 frame'))?.[0], touch = /touchable region=SkRegion\(\((\d+),(\d+)/.exec(sh('dumpsys window InputMethod'))?.[2]
  shot(`${name}-keyboard`); check(up, `${name}: the keyboard is open`); check(send && send.b - send.t > 60 && (!touch || send.b <= Number(touch)), `${name}: Send Report ends at ${send?.b}, the keyboard starts at ${touch} (${frame})`)
}
const also = () => tree().filter(a => /^Opencycle \d|^Pages:|^Messages:/m.test(a.name)).map(a => a.name).join(' / ')

console.log('Android', sh('getprop ro.build.version.release'), 'API', sh('getprop ro.build.version.sdk'), sh('getprop ro.product.model'), 'WebView', /versionName=(\S+)/.exec(sh('dumpsys package com.google.android.webview | grep versionName'))?.[1])
sh('wm size 1080x1920'); sh('wm density 480'); sh('settings put secure show_ime_with_hard_keyboard 1'); sh('cmd uimode night no'); await wait(4000)
adb('reverse', 'tcp:18787', 'tcp:18787')
sh('screencap -p /sdcard/Pictures/test.png'); sh('am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Pictures/test.png'); sh('content call --uri content://media --method scan_volume --arg external_primary || true')
adb('install', '-r', apk)

// 1. From a closed app that never ran, before the sign-in.
await set('claimed=0&reply=ok&seed=0'); await iconMenu('closed'); console.log('ALSO SENT:', JSON.stringify(also())); check(!keys(), 'the page opens with no keyboard')
await write('I cannot sign in on this phone.', 'closed')
sh('input keyevent BACK'); await wait(900); check(!keys() && await find('What went wrong?', 3000), 'back 1: the keyboard closes, the page stays')
sh('input keyevent BACK'); await wait(900); check(!(await find('What went wrong?', 1500)) && front().startsWith(PKG), `back 2: the page closes, the app stays (${front()})`)
check(await find('Sign in with publik', 8000), 'the sign-in page is under it'); shot('sign-in')
await tap('Report a Bug'); const kept = await find(/^I cannot sign in on this phone/, 5000); check(kept, 'the text is still there'); shot('sign-in-report-kept')

// 2. Pictures, a failure, the limit, and a sent report.
{ let mail = await find(/./, 100, { cls: 'EditText' }); const all = () => tree().filter(a => a.class.endsWith('EditText')); mail = all().at(-1); sh(`input tap ${mail.x} ${mail.y}`); await wait(1800); sh("input text 'person@example.com'"); await wait(900); mail = all().at(-1); const send = await find('Send Report', 3000); shot('email-keyboard'); check(mail?.name === 'person@example.com' && mail.b <= imeTop() && send?.b <= imeTop(), `the email field ends at ${mail?.b}, Send Report at ${send?.b}, the keyboard starts at ${imeTop()}`) }
sh('input keyevent BACK'); await wait(1200); sh('input swipe 540 600 540 1300 300'); await wait(1200)
const add = await tap('Add Screenshot'); await wait(3500); shot('picker'); console.log('picker:', front())
if (add) { const all = tree().filter(a => a.package !== PKG), photo = all.find(a => /^(Photo|Media item|Image) /i.test(a['content-desc'])) ?? all.find(a => /test\.png/.test(a.name)) ?? all.find(a => a.clickable === 'true' && a.r - a.l > 200 && a.b - a.t > 200)
  if (!photo) console.log(JSON.stringify(all.map(a => [a.name, a.class, a.bounds]).slice(0, 40)))
  else { sh(`input tap ${photo.x} ${photo.y}`); await wait(1500); shot('picker-picked'); const go = await find(/^(Add|Select|Open|Done)( \(\d\))?$/i, 8000); if (go) sh(`input tap ${go.x} ${go.y}`); else { console.log('picker has', JSON.stringify(tree().map(a => [a.name, a.bounds]).filter(a => a[0])).slice(0, 700)); const small = Number(sh('getprop ro.build.version.sdk')) < 37 ? 1612 : 1684; sh(`input tap 890 ${small}`) } await wait(2500); shot('picker-done') } }
check(await find('Screenshot 1', 6000), 'the picture is on the page'); shot('with-picture')
await set('reply=down'); await tap('Send Report'); await wait(1500); check(await find(/^The report was not sent/, 8000), 'no connection: the sentence shows'); check(await find(/^I cannot sign in on this phone/, 2000), 'no connection: the text stays'); shot('failure')
await set('reply=limit'); await tap('Send Report'); check(await find(/^Too many reports from here/, 8000), 'the limit: the sentence of the server shows'); shot('limit')
await set('reply=ok'); await tap('Send Report'); check(await find('Report sent', 10000), 'the report is sent'); shot('sent')
console.log('SENT', JSON.stringify((await sent()).at(-1))); await tap('Done'); check(!(await find('Report sent', 1500)), 'Done closes the page')

// 3. The signed-in app, the setup, the main pages, and the icon menu while the app is open.
sh(`am force-stop ${PKG}`); await set('claimed=1'); sh(`am start -n ${PKG}/.MainActivity`); await wait(6000); check(await find('Report a Bug', 10000), 'the button is on the setup'); shot('setup')
await set('seed=1'); await find('Open calendar', 20000)
for (const tab of ['Today', 'Learn', 'Trends', 'Settings']) { await tap(tab, { cls: 'Button' }); await wait(900); const b = await find('Report a Bug', 4000); check(b, `${tab}: the button is at ${b?.bounds}`); shot(tab.toLowerCase()) }
await iconMenu('open'); console.log('ALSO SENT:', JSON.stringify(also()))
await tap('Close'); check(await find(/^Cycle tracking/, 4000), 'the page Settings is still open under it: the app did not start again')
await tap('Report a Bug'); await write('The second report, from Settings.', 'open'); await tap('Send Report'); check(await find('Report sent', 10000), 'the second report is sent'); await tap('Done')
console.log('SENT', JSON.stringify((await sent()).at(-1)))

// 4. The icon menu when the app is closed and the person is signed in; then Android ends the app and the person comes back from Recents.
sh(`am force-stop ${PKG}`); await iconMenu('closed-signed-in'); if (keys()) { sh('input keyevent BACK'); await wait(800) } sh('input keyevent BACK'); await wait(800); check(await find('Open calendar', 8000), 'under it: Today')
sh('input keyevent HOME'); await wait(1500); sh(`am kill ${PKG}`); await wait(1500); console.log('process after the end:', sh(`pidof ${PKG} || echo none`))
sh('input keyevent APP_SWITCH'); await wait(2000); shot('recents'); sh('input tap 540 900'); await wait(7000); shot('back-from-recents'); check(front().startsWith(PKG) && !(await find('What went wrong?', 2500)), `back from Recents: the report page does not open again (${front()})`)
// The icon menu from a closed app, five times more: the page opens and the app stays in front.
let good = 0; for (let i = 1; i <= 5; i++) { sh(`am force-stop ${PKG}`); const before = bad; await iconMenu(`again-${i}`); await wait(4000); const still = await find('What went wrong?', 3000) && front().startsWith(PKG); if (still && bad === before) good++; else console.log('again', i, front()) } check(good === 5, `the icon menu from a closed app: ${good} of 5 more`)
// 5. A dark system.
sh('cmd uimode night yes'); await wait(1500); sh(`am force-stop ${PKG}`); sh(`am start -n ${PKG}/.MainActivity`); await find('Open calendar', 20000); await wait(800); shot('dark-system-today'); await tap('Report a Bug'); shot('dark-system-report')
if (/lunara/.test(crash())) { bad++; console.log('CRASH', crash()) }
console.log(bad ? `${bad} WRONG` : 'ALL OK'); process.exitCode = bad ? 1 : 0
