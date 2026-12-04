import '../styles/brand.css'
import { APP_NAME } from '../lib/appName'

/**
 * Opencycle's open ring: centre 32,32, radius 22, 300 degrees, the gap at the top right.
 * The same path as app/brand/opencycle-mark.svg (the source of the app icon and the
 * splash screens, rendered by app/brand/render-icons.py). No moon.
 */
export const OPENCYCLE_RING_PATH = 'M53.25 26.31A22 22 0 1 1 37.69 10.75'
export const OPENCYCLE_RING_STROKE = 9

interface LunaraMarkProps {
  className?: string
  decorative?: boolean
  label?: string
  size?: number
}

/**
 * The canonical Opencycle brand mark. The component keeps its old name (and the
 * lunara-crescent class) so that no screen or style has to change with it.
 *
 * Keep the geometry in sync with the source SVGs under app/brand when native
 * launcher or splash assets are regenerated.
 */
export function LunaraMark({
  className = '',
  decorative = false,
  label = APP_NAME,
  size = 32,
}: LunaraMarkProps) {
  return (
    <svg
      className={`lunara-crescent${className ? ` ${className}` : ''}`}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      focusable="false"
      role={decorative ? undefined : 'img'}
      aria-hidden={decorative || undefined}
      aria-label={decorative ? undefined : label}
    >
      <path
        d={OPENCYCLE_RING_PATH}
        fill="none"
        stroke="currentColor"
        strokeWidth={OPENCYCLE_RING_STROKE}
        strokeLinecap="round"
      />
    </svg>
  )
}
