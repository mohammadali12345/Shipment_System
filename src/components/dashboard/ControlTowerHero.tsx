import type { LucideIcon } from 'lucide-react'
import { Radio } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { AnimatedNumber } from '../ui/AnimatedNumber'
import { RouteCorridor } from './RouteCorridor'

export interface CorridorStation {
  key: string
  label: string
  hint: string
  count: number | null
  to: string | null
  dot: string
}

export interface DockAction {
  id: string
  label: string
  hint?: string
  icon: LucideIcon
  onClick: () => void
}

function greeting(now = new Date()): string {
  const h = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Beirut' }).format(now))
  if (h < 12) return 'Good morning'
  if (h < 18) return 'Good afternoon'
  return 'Good evening'
}

/**
 * The control-tower band: who is on shift, the live Turkey → Lebanon corridor,
 * the jobs this person can start, and every stage of the shipment pipeline as a station.
 */
export function ControlTowerHero({
  firstName,
  headline,
  air,
  sea,
  stations,
  actions,
  dateLabel,
}: {
  firstName: string
  headline: string
  air: number | null
  sea: number | null
  stations: CorridorStation[]
  actions: DockAction[]
  dateLabel: string
}) {
  const navigate = useNavigate()
  const total = stations.reduce((s, st) => s + (st.count ?? 0), 0)

  return (
    <section className="ct-hero p-4 sm:p-6 lg:p-7" aria-label="Cargo control tower">
      <div className="grid grid-cols-1 items-center gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,500px)]">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-2.5 py-1 text-[10.5px] font-bold tracking-[0.16em] text-[#cfe0ff] uppercase ring-1 ring-white/15">
            <span className="relative flex size-2">
              <span className="absolute inset-0 animate-ping rounded-full bg-[#34d399] opacity-70 motion-reduce:animate-none" />
              <span className="relative size-2 rounded-full bg-[#34d399]" />
            </span>
            Control tower · live
          </p>
          <h2 className="font-display mt-3 text-[1.65rem] leading-[1.1] font-extrabold tracking-[-0.03em] text-white sm:text-[2.1rem]">
            {greeting()}{firstName ? `, ${firstName}` : ''}.
          </h2>
          <p className="mt-2 max-w-[56ch] text-[13.5px] leading-relaxed text-[#c7d6f5]">{headline}</p>
          <p className="mt-1 text-[12px] font-medium text-[#9fb4de]">{dateLabel}</p>

          {actions.length > 0 ? (
            <div className="-mx-1 mt-5 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] sm:flex-wrap sm:overflow-visible" aria-label="Start a job">
              {actions.map((a) => {
                const Icon = a.icon
                return (
                  <button key={a.id} type="button" title={a.hint} onClick={a.onClick} className="ct-dock-btn motion-reduce:transform-none">
                    <span className="ct-dock-ico">
                      <Icon className="size-4" aria-hidden />
                    </span>
                    {a.label}
                  </button>
                )
              })}
            </div>
          ) : null}
        </div>

        <div className="ct-glass relative hidden rounded-[20px] px-3 pt-3 pb-1 sm:block">
          <div className="flex items-center justify-between px-1 text-[10.5px] font-bold tracking-[0.14em] text-[#b8c9ee] uppercase">
            <span className="inline-flex items-center gap-1.5">
              <Radio className="size-3.5" aria-hidden /> Live corridor
            </span>
            <span>Turkey → Lebanon</span>
          </div>
          <RouteCorridor air={air} sea={sea} />
        </div>
      </div>

      {/* Stations */}
      <div className="mt-6">
        <div className="mb-2.5 flex items-baseline justify-between gap-3">
          <p className="text-[11px] font-bold tracking-[0.14em] text-[#b8c9ee] uppercase">Shipment journey</p>
          <p className="text-[12px] font-semibold text-[#c7d6f5] tabular-nums">
            <AnimatedNumber value={total} /> shipments in the pipeline
          </p>
        </div>
        <ol className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-7">
          {stations.map((st, i) => {
            const share = total > 0 && st.count !== null ? st.count / total : 0
            const inner = (
              <>
                <span className="flex items-center justify-between gap-2">
                  <span className="ct-station-dot" style={{ ['--ct-dot' as string]: st.dot }} aria-hidden />
                  <span className="text-[10px] font-bold text-[#9fb4de] tabular-nums">{String(i + 1).padStart(2, '0')}</span>
                </span>
                <span className="font-display text-[1.6rem] leading-none font-extrabold tracking-[-0.02em] text-white tabular-nums">
                  {st.count === null ? '—' : <AnimatedNumber value={st.count} />}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[12.5px] font-bold text-white">{st.label}</span>
                  <span className="block truncate text-[11px] text-[#a9bce4]">{st.hint}</span>
                </span>
                <span className="ct-station-bar" aria-hidden>
                  <span style={{ width: `${Math.max(share * 100, st.count ? 4 : 0)}%` }} />
                </span>
              </>
            )
            return (
              <li key={st.key} className="relative min-w-0">
                {st.to ? (
                  <button type="button" className="ct-station w-full motion-reduce:transform-none" onClick={() => navigate(st.to!)} aria-label={`${st.label}: ${st.count ?? 'unknown'}. Open`}>
                    {inner}
                  </button>
                ) : (
                  <div className="ct-station">{inner}</div>
                )}
              </li>
            )
          })}
        </ol>
      </div>
    </section>
  )
}
