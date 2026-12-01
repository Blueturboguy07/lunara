import { useEffect, useRef, useState } from 'react'
import {
  EMBED_FRAME_CLOSE,
  EMBED_FRAME_LOADING,
  EMBED_FRAME_SANDBOX,
  EMBED_FRAME_SLOW,
  EMBED_FRAME_SLOW_MS,
  EMBED_FRAME_TITLE,
  embedMessageResult,
  embedOrigin,
  type EmbedResult,
} from '../lib/embeddedSignIn'
import { testLine } from '../lib/publik'
import '../styles/publikEmbed.css'

/**
 * Sign in with publik INSIDE the app: publik's /embed/claim/<CODE> page in a sandboxed
 * frame over Lunara's own page (lib/embeddedSignIn.ts). No browser and no system browser
 * sheet opens. onEnd("done"): publik's page said it is done. onEnd("closed"): the person
 * tapped Close (or the page said "close"). The gate then reads GET /wallet again.
 */
export function PublikSignInFrame({ url, onEnd }: { url: string; onEnd: (result: EmbedResult) => void }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const ended = useRef(false)
  const [loaded, setLoaded] = useState(false)
  const [slow, setSlow] = useState(false)

  function end(result: EmbedResult) {
    if (ended.current) return
    ended.current = true
    testLine(`publik embed: ${result} at=${Date.now()}`)
    onEnd(result)
  }

  useEffect(() => {
    const origin = embedOrigin(url)
    const onMessage = (event: MessageEvent) => {
      if (!origin) return
      const result = embedMessageResult(event, { origin, source: frame.current?.contentWindow ?? null })
      if (result) end(result)
    }
    window.addEventListener('message', onMessage)
    testLine(`publik embed: opened at=${Date.now()}`)
    const timer = setTimeout(() => setSlow(true), EMBED_FRAME_SLOW_MS)
    return () => {
      window.removeEventListener('message', onMessage)
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url])

  return (
    <div className="publik-embed" role="dialog" aria-modal="true" aria-label={EMBED_FRAME_TITLE}>
      <div className="publik-embed-bar">
        <span className="publik-embed-title">{EMBED_FRAME_TITLE}</span>
        <button type="button" className="text-button publik-embed-close" onClick={() => end('closed')}>
          {EMBED_FRAME_CLOSE}
        </button>
      </div>
      {!loaded && (
        <p className="publik-embed-status" role="status">
          {slow ? EMBED_FRAME_SLOW : EMBED_FRAME_LOADING}
        </p>
      )}
      <iframe
        ref={frame}
        className="publik-embed-frame"
        src={url}
        title={EMBED_FRAME_TITLE}
        sandbox={EMBED_FRAME_SANDBOX}
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded(true)}
      />
    </div>
  )
}
