/**
 * Sign in with publik inside the app: the contract of publik's embedded sign-in page,
 * the same logic as https://publikhq.com/embed.js, bundled here (no remote script runs
 * in Lunara's web view).
 *
 * The page /embed/claim/<CODE> runs in an <iframe> over Lunara's own page
 * (components/PublikSignInFrame.tsx). It signs the person in (a code by email, or the
 * password), links this phone, and shows no plan and no price for a phone (os ios or
 * android). When it ends, it moves to /embed/done, and both pages post
 * `{ source: "publik", type: "done", signed_in }` to the frame's parent. `{ type: "close" }`
 * means the person left it. The host then closes the frame and reads GET /wallet again.
 * The message carries no secret; the host still trusts only GET /wallet.
 */

/**
 * The frame's sandbox: scripts, its own origin (its fetch calls) and forms only. No
 * `allow-popups` and no `allow-top-navigation`: the page cannot open a window, a tab or a
 * browser, and cannot move Lunara's own page. No browser opens.
 */
export const EMBED_FRAME_SANDBOX = 'allow-scripts allow-same-origin allow-forms'

/** The words on the frame. */
export const EMBED_FRAME_TITLE = 'Sign in with publik'
export const EMBED_FRAME_CLOSE = 'Close'
export const EMBED_FRAME_LOADING = 'The publik sign-in is loading.'
export const EMBED_FRAME_SLOW = 'The publik sign-in did not load. Check your connection. Then tap Close and try again.'
/** After this many milliseconds without the page, EMBED_FRAME_SLOW shows. */
export const EMBED_FRAME_SLOW_MS = 15_000

export type EmbedResult = 'done' | 'closed'

interface MessageLike {
  origin: string
  source: unknown
  data: unknown
}

/**
 * The result of one `message` event, or null when it is not publik's message from this frame:
 * it must come from the frame's own window and from the origin of the page it loaded
 * (embed.js: `event.origin !== origin || event.source !== frame.contentWindow`).
 */
export function embedMessageResult(event: MessageLike, expected: { origin: string; source: unknown }): EmbedResult | null {
  if (!expected.source || event.source !== expected.source || event.origin !== expected.origin) return null
  const data = event.data as { source?: unknown; type?: unknown; signed_in?: unknown } | null
  if (!data || typeof data !== 'object' || data.source !== 'publik') return null
  if (data.type === 'done') return data.signed_in === false ? 'closed' : 'done'
  if (data.type === 'close') return 'closed'
  return null
}

/** The origin a frame for `embedUrl` must send its messages from, or null for a URL that cannot be parsed. */
export function embedOrigin(embedUrl: string): string | null {
  try {
    return new URL(embedUrl).origin
  } catch {
    return null
  }
}
