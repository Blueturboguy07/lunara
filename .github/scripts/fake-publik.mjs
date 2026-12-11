// A fake publik on this computer, for the iOS in-app sign-in test (CI only; no packages).
//
// The test-hooks build of Lunara points at it with PUBLIK_API_BASE_URL=http://localhost:8787/api/v1.
// It answers the calls the gate makes: POST /api/v1/installs, GET /api/v1/wallet (both give
// embed_url), the embedded sign-in page /embed/claim/<CODE>, /embed/done and POST /api/v1/telemetry.
//
// The embedded sign-in page works like publik's (components/embed/EmbedSignIn.tsx): it runs in the
// app's frame, "signs in" SIGN_IN_AFTER_MS after it loads (the install becomes "claimed"), then posts
// { source: "publik", type: "done", signed_in: true } to the frame's parent and moves to /embed/done,
// which posts "done" again. Before the sign-in it also posts one message that the app must ignore
// (source "not-publik"). The page logs the Sec-Fetch-Dest header of its request: "iframe" proves the
// page loaded in a frame inside the app, "document" means a browser or a whole-page load.
//
// The old browser pages (/claim/<CODE>, /in-app/claim/<CODE>) still answer, so the test can see and
// fail an app that opens them. Each event prints one line with the time in milliseconds; never a key.
import { randomBytes, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'

const PORT = Number(process.env.PORT ?? 8787)
const ORIGIN = `http://localhost:${PORT}`
const SIGN_IN_AFTER_MS = Number(process.env.SIGN_IN_AFTER_MS ?? 3_000)

/** key -> { code, installId, state } */
const installs = new Map()
/** claim code -> key */
const codes = new Map()

function log(line) {
  console.log(`fake-publik: ${line} at=${Date.now()}`)
}

function newInstall(key, installId) {
  const code = randomBytes(4).toString('hex').toUpperCase()
  const entry = { code, installId: installId || randomUUID(), state: 'anonymous' }
  installs.set(key, entry)
  codes.set(code, key)
  return entry
}

function wallet(entry) {
  const claimed = entry.state === 'claimed'
  return {
    claim_state: entry.state,
    claim_url: claimed ? null : `${ORIGIN}/claim/${entry.code}`,
    embed_url: claimed ? null : `${ORIGIN}/embed/claim/${entry.code}`,
    account: claimed ? { handle: 'embed-test' } : null,
    plan: { kind: 'none', label: null },
    balance_micros: 0,
    top_up_url: `${ORIGIN}/wallet`,
    linked_at: claimed ? new Date().toISOString() : null,
    install_id: entry.installId,
  }
}

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' })
  res.end(type === 'application/json' ? JSON.stringify(body) : body)
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = ''
    req.on('data', (chunk) => {
      data += chunk
    })
    req.on('end', () => {
      try {
        resolve(JSON.parse(data || '{}'))
      } catch {
        resolve({})
      }
    })
  })
}

const page = (title, script) =>
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title>` +
  `<p style="font:16px -apple-system,sans-serif;margin:16px">${title}</p><script>${script}</script>`

function embedClaimPage(code) {
  return page(
    'Fake publik sign-in',
    `(async () => {
      const tell = (data) => { try { parent.postMessage(data, '*') } catch (e) {} }
      tell({ source: 'publik', type: 'ready' })
      tell({ source: 'not-publik', type: 'done', signed_in: true })
      await new Promise((r) => setTimeout(r, ${SIGN_IN_AFTER_MS}))
      await fetch('/test/embed-sign-in?code=${code}', { method: 'POST' })
      tell({ source: 'publik', type: 'done', signed_in: true })
      location.replace('/embed/done?app=lunara')
    })()`,
  )
}

const DONE_PAGE = page('Signed in', `try { parent.postMessage({ source: 'publik', type: 'done', signed_in: true }, '*') } catch (e) {}`)

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', ORIGIN)
  const path = url.pathname.replace(/\/+$/, '') || '/'
  const bearer = /^Bearer (pk_\S+)$/.exec(req.headers.authorization ?? '')?.[1] ?? null
  const dest = String(req.headers['sec-fetch-dest'] ?? '')

  if (req.method === 'GET' && path === '/health') return send(res, 200, { ok: true })

  if (req.method === 'POST' && path === '/api/v1/installs') {
    const body = await readBody(req)
    const key = `pk_test_${randomBytes(12).toString('hex')}`
    const entry = newInstall(key, typeof body.install_id === 'string' ? body.install_id : '')
    log(`install created code=${entry.code}`)
    return send(res, 201, {
      key,
      install_id: entry.installId,
      claim_url: `${ORIGIN}/claim/${entry.code}`,
      embed_url: `${ORIGIN}/embed/claim/${entry.code}`,
      claim_state: 'anonymous',
      base_url: `${ORIGIN}/api/v1`,
      balance_micros: 0,
    })
  }

  if (req.method === 'GET' && path === '/api/v1/wallet') {
    if (!bearer) return send(res, 401, { error: { type: 'invalid_key', message: 'This key is not valid.' } })
    // A key from an earlier run (the Keychain outlives the app): treat it as a new anonymous install.
    const entry = installs.get(bearer) ?? newInstall(bearer, '')
    log(`wallet ${entry.state} code=${entry.code}`)
    return send(res, 200, wallet(entry))
  }

  const embed = /^\/embed\/claim\/([A-Z0-9]+)$/.exec(path)
  if (req.method === 'GET' && embed) {
    log(`embed page opened code=${embed[1]} known=${codes.has(embed[1])} dest=${dest || 'none'}`)
    return send(res, 200, embedClaimPage(embed[1]), 'text/html; charset=utf-8')
  }

  if (req.method === 'POST' && path === '/test/embed-sign-in') {
    const key = codes.get(url.searchParams.get('code') ?? '')
    const entry = key ? installs.get(key) : null
    if (entry) {
      entry.state = 'claimed'
      log(`claimed code=${entry.code}`)
    }
    return send(res, 200, { ok: Boolean(entry) })
  }

  if (req.method === 'GET' && path === '/embed/done') {
    log(`embed done page dest=${dest || 'none'}`)
    return send(res, 200, DONE_PAGE, 'text/html; charset=utf-8')
  }

  // The old browser sign-in pages: an app that opens them fails the test.
  const browserClaim = /^\/(?:in-app\/)?claim\/([A-Z0-9]+)$/.exec(path)
  if (req.method === 'GET' && browserClaim) {
    log(`browser claim page opened code=${browserClaim[1]} dest=${dest || 'none'}`)
    return send(res, 200, page('Old sign-in page', ''), 'text/html; charset=utf-8')
  }

  if (req.method === 'POST' && (path === '/api/v1/telemetry' || path === '/api/v1/installs/revoke')) {
    res.writeHead(204)
    return res.end()
  }

  log(`not found ${req.method} ${path}`)
  return send(res, 404, { error: { type: 'not_found', message: 'Not found.' } })
})

server.listen(PORT, () => log(`listening on ${ORIGIN}`))
