import { useId } from 'react'
import { cn } from '../../lib/cn'

/**
 * SKY CARGO brand mark: a flight arc rising from a cargo deck, inside a gradient tile.
 * Original artwork; scales cleanly from 24px to 64px.
 */
export function SkyCargoMark({ className, animated = false }: { className?: string; animated?: boolean }) {
  const id = useId().replace(/:/g, '')
  return (
    <svg viewBox="0 0 40 40" className={cn('shrink-0', className)} aria-hidden>
      <defs>
        <linearGradient id={`scm-bg-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3a6dff" />
          <stop offset="0.55" stopColor="#2a7bff" />
          <stop offset="1" stopColor="#12bfd6" />
        </linearGradient>
        <linearGradient id={`scm-hl-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.35" />
          <stop offset="0.6" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="40" height="40" rx="11" fill={`url(#scm-bg-${id})`} />
      <rect x="0" y="0" width="40" height="40" rx="11" fill={`url(#scm-hl-${id})`} />
      {/* cargo deck */}
      <rect x="8" y="26" width="10" height="6" rx="1.6" fill="#fff" fillOpacity="0.92" />
      <rect x="19.5" y="26" width="7" height="6" rx="1.6" fill="#fff" fillOpacity="0.6" />
      {/* flight arc */}
      <path
        d="M9 22.5 C 15 13, 23 10, 31.5 10.5"
        fill="none"
        stroke="#fff"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeDasharray={animated ? '3 3.2' : undefined}
        className={animated ? 'sc-mark-dash' : undefined}
      />
      {/* aircraft */}
      <path d="M31.8 7.2 l2.6 3.3 -3.9 1.3 z" fill="#fff" />
      <circle cx="9" cy="22.5" r="1.9" fill="#fff" />
    </svg>
  )
}
