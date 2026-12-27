// A fake publik for the bug button test: the sign-in calls and /api/report. It never calls the real server.
// Prints one line for each report. GET /test/reports gives all of them; /test/set?reply=ok|limit|down&claimed=0|1 changes the answers.
import { createServer } from 'node:http'
const PORT = Number(process.env.PORT ?? 18787), ORIGIN = `http://127.0.0.1:${PORT}`
const state = { reply: 'ok', claimed: process.env.CLAIMED ?? '1' }, reports = []
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { ...CORS, 'content-type': type, 'cache-control': 'no-store' }); res.end(type === 'application/json' ? JSON.stringify(body) : body) }
const install = () => ({ claim_state: state.claimed === '1' ? 'claimed' : 'anonymous', claim_url: state.claimed === '1' ? null : `${ORIGIN}/claim/TEST`, embed_url: state.claimed === '1' ? null : `${ORIGIN}/embed/claim/TEST`, account: state.claimed === '1' ? { handle: 'test' } : null, plan: { kind: 'none', label: null }, balance_micros: 0, install_id: '00000000-0000-4000-8000-000000000001', linked_at: null })
/** Width and height of a JPEG. */
function size(b) { for (let i = 2; i < b.length;) { if (b[i] !== 0xff) return null; const m = b[i + 1], n = b.readUInt16BE(i + 2); if (m >= 0xc0 && m <= 0xc3) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; i += 2 + n } return null }
createServer(async (req, res) => {
  const url = new URL(req.url, ORIGIN), path = url.pathname
  if (req.method === 'OPTIONS') return send(res, 204, '')
  if (path === '/test/quit') { send(res, 200, 'bye'); return setTimeout(() => process.exit(), 100) }
  if (path === '/health') return send(res, 200, { ok: true })
  if (path === '/test/set') { Object.assign(state, Object.fromEntries(url.searchParams)); return send(res, 200, state) }
  if (path === '/test/seed') return send(res, 200, { seed: state.seed ?? '0' })
  if (path === '/test/reports') return send(res, 200, reports)
  const chunks = []; for await (const c of req) chunks.push(c)
  const body = Buffer.concat(chunks)
  if (path === '/api/v1/installs' && req.method === 'POST') return send(res, 201, { key: 'pk_test_fake0000000000000000', base_url: `${ORIGIN}/api/v1`, ...install() })
  if (path === '/api/v1/wallet') return send(res, 200, install())
  if (path === '/test/log') { console.log('PAGE', body.toString()); return send(res, 200, {}) }
  if (path.startsWith('/embed/claim')) return send(res, 200, '<!doctype html><p>Fake publik sign-in', 'text/html')
  if (path === '/api/report' && req.method === 'POST') {
    if (state.reply === 'down') return res.destroy()
    const form = await new Response(body, { headers: { 'content-type': req.headers['content-type'] } }).formData()
    const got = { bytes: body.length, origin: req.headers.origin, key: /^Bearer pk_/.test(req.headers.authorization ?? ''), cookie: Boolean(req.headers.cookie), agent: req.headers['user-agent'], fields: {}, files: [] }
    for (const [k, v] of form) if (typeof v === 'string') got.fields[k] = v; else { const b = Buffer.from(await v.arrayBuffer()); got.files.push({ field: k, name: v.name, type: v.type, bytes: b.length, size: size(b) }) }
    got.answer = state.reply; reports.push(got); console.log('REPORT', JSON.stringify(got))
    if (state.reply === 'limit') return send(res, 429, { ok: false, error: 'Too many reports from here. Try again in an hour.' })
    return send(res, 200, { ok: true, statusPath: '/reports/test' })
  }
  if (path.startsWith('/api/')) return send(res, 200, { ok: true })
  send(res, 404, '')
}).listen(PORT, process.env.HOST ?? '127.0.0.1', () => console.log('fake publik on', PORT))
setTimeout(() => process.exit(), 3 * 3600e3)
