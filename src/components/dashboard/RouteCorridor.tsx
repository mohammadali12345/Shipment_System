import { prefersReducedMotion } from '../../hooks/useCountUp'

const AIR = 'M44 118 C 150 6, 370 6, 476 118'
const SEA = 'M44 136 C 170 178, 350 178, 476 136'

/**
 * Turkey → Lebanon corridor. The upper arc is the air lane, the lower curve the sea lane.
 * Aircraft / vessel markers travel their lane only when that lane has shipments in it.
 */
export function RouteCorridor({ air, sea, decorative = false }: { air: number | null; sea: number | null; decorative?: boolean }) {
  const animate = !prefersReducedMotion()
  return (
    <svg viewBox="0 0 520 190" className="h-auto w-full" role="img" aria-label={decorative ? 'Turkey to Lebanon air and sea lanes' : `Turkey to Lebanon corridor: ${air ?? 0} air and ${sea ?? 0} sea shipments active`}>
      <defs>
        <linearGradient id="ct-air" x1="0" x2="1">
          <stop offset="0" stopColor="#8fb0ff" stopOpacity="0.2" />
          <stop offset="0.5" stopColor="#bcd0ff" />
          <stop offset="1" stopColor="#2dd4e6" stopOpacity="0.4" />
        </linearGradient>
        <linearGradient id="ct-sea" x1="0" x2="1">
          <stop offset="0" stopColor="#2dd4e6" stopOpacity="0.2" />
          <stop offset="0.5" stopColor="#7ee6f3" />
          <stop offset="1" stopColor="#8fb0ff" stopOpacity="0.3" />
        </linearGradient>
        <radialGradient id="ct-node">
          <stop offset="0" stopColor="#fff" />
          <stop offset="1" stopColor="#bcd0ff" />
        </radialGradient>
      </defs>

      {/* lanes */}
      <path d={AIR} fill="none" stroke="url(#ct-air)" strokeWidth="1" opacity="0.5" />
      <path d={AIR} fill="none" stroke="url(#ct-air)" strokeWidth="2.2" strokeLinecap="round" className="ct-route-path" />
      <path d={SEA} fill="none" stroke="url(#ct-sea)" strokeWidth="1" opacity="0.5" />
      <path d={SEA} fill="none" stroke="url(#ct-sea)" strokeWidth="2.2" strokeLinecap="round" className="ct-route-path" style={{ animationDuration: '3.6s' }} />

      {/* lane labels */}
      <text x="260" y="20" textAnchor="middle" fill="#cfe0ff" fontSize="11" fontWeight="700" letterSpacing="1.4">
        {decorative ? 'AIR LANE' : `AIR · ${air ?? '—'}`}
      </text>
      <text x="260" y="186" textAnchor="middle" fill="#a7eef7" fontSize="11" fontWeight="700" letterSpacing="1.4">
        {decorative ? 'SEA LANE' : `SEA · ${sea ?? '—'}`}
      </text>

      {/* aircraft */}
      {decorative || (air ?? 0) > 0 ? (
        <g>
          <g transform="translate(-9 -9)">
            <path d="M9 1 L11 7 L17 9 L11 11 L9 17 L8 11 L3 13 L4 9 L3 5 L8 7 Z" fill="#fff" transform="rotate(90 9 9)" />
          </g>
          {animate ? <animateMotion dur="7s" repeatCount="indefinite" rotate="auto" path={AIR} keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines="0.45 0 0.55 1" /> : null}
          {!animate ? <animateMotion dur="0.01s" fill="freeze" path={AIR} keyPoints="0.55;0.55" keyTimes="0;1" calcMode="linear" /> : null}
        </g>
      ) : null}

      {/* vessel */}
      {decorative || (sea ?? 0) > 0 ? (
        <g>
          <g transform="translate(-10 -7)">
            <path d="M1 7 L19 7 L16 12 L4 12 Z" fill="#7ee6f3" />
            <rect x="6" y="2" width="5" height="5" rx="1" fill="#fff" />
            <rect x="12" y="4" width="4" height="3" rx="1" fill="#dff8fc" />
          </g>
          {animate ? <animateMotion dur="16s" repeatCount="indefinite" rotate="auto" path={SEA} /> : null}
          {!animate ? <animateMotion dur="0.01s" fill="freeze" path={SEA} keyPoints="0.4;0.4" keyTimes="0;1" calcMode="linear" /> : null}
        </g>
      ) : null}

      {/* hubs */}
      {[
        { x: 44, y: 127, code: 'IST', name: 'Turkey' },
        { x: 476, y: 127, code: 'BEY', name: 'Lebanon' },
      ].map((h) => (
        <g key={h.code}>
          <circle cx={h.x} cy={h.y} r="8" fill="#8fb0ff" opacity="0.35" className={animate ? 'ct-pulse' : undefined} />
          <circle cx={h.x} cy={h.y} r="6" fill="url(#ct-node)" stroke="#fff" strokeWidth="1.5" />
          <text x={h.x} y={h.y - 16} textAnchor="middle" fill="#fff" fontSize="13" fontWeight="800" letterSpacing="1">
            {h.code}
          </text>
          <text x={h.x} y={h.y + 24} textAnchor="middle" fill="#b8c9ee" fontSize="10" fontWeight="600">
            {h.name}
          </text>
        </g>
      ))}
    </svg>
  )
}
