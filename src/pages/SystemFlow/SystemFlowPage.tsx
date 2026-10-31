import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FlowDetailsPanel } from './FlowDetailsPanel'
import { SystemFlowCanvas } from './SystemFlowCanvas'
import { WorkflowPlayer } from './WorkflowPlayer'
import {
  PLAYBACK_SEQUENCE,
  ROLE_LEGEND,
  VIEW_OPTIONS,
  getNode,
  type FlowView,
} from './flowDefinition'
import './systemFlow.css'

const STEP_MS = 2200

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReduced(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])
  return reduced
}

function useMobileLayout() {
  const [mobile, setMobile] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1024px)')
    const update = () => setMobile(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])
  return mobile
}

function usePageVisible() {
  const [visible, setVisible] = useState(
    typeof document === 'undefined' ? true : document.visibilityState === 'visible',
  )
  useEffect(() => {
    const onVis = () => setVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])
  return visible
}

export function SystemFlowPage() {
  const [view, setView] = useState<FlowView>('full')
  const [selectedId, setSelectedId] = useState<string | null>('customer')
  const [playing, setPlaying] = useState(false)
  const [playIndex, setPlayIndex] = useState(0)
  const [completedIds, setCompletedIds] = useState<Set<string>>(() => new Set())
  const [mobileDetailsOpen, setMobileDetailsOpen] = useState(false)
  const reduceMotion = usePrefersReducedMotion()
  const isMobileLayout = useMobileLayout()
  const pageVisible = usePageVisible()
  const timerRef = useRef<number | null>(null)

  const selected = useMemo(() => (selectedId ? getNode(selectedId) ?? null : null), [selectedId])

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const selectNode = useCallback(
    (id: string) => {
      setSelectedId(id)
      if (isMobileLayout) setMobileDetailsOpen(true)
    },
    [isMobileLayout],
  )

  useEffect(() => {
    if (!isMobileLayout) setMobileDetailsOpen(false)
  }, [isMobileLayout])

  const advancePlayback = useCallback(
    (index: number) => {
      if (index >= PLAYBACK_SEQUENCE.length) {
        setPlaying(false)
        return
      }
      const id = PLAYBACK_SEQUENCE[index]!
      setPlayIndex(index)
      setSelectedId(id)
      setCompletedIds((prev) => {
        const next = new Set(prev)
        for (let i = 0; i < index; i++) next.add(PLAYBACK_SEQUENCE[i]!)
        return next
      })
    },
    [],
  )

  useEffect(() => {
    clearTimer()
    if (!playing || reduceMotion || !pageVisible) return

    timerRef.current = window.setTimeout(() => {
      const next = playIndex + 1
      if (next >= PLAYBACK_SEQUENCE.length) {
        setPlaying(false)
        setCompletedIds(new Set(PLAYBACK_SEQUENCE))
        return
      }
      advancePlayback(next)
    }, STEP_MS)

    return clearTimer
  }, [playing, playIndex, reduceMotion, pageVisible, advancePlayback, clearTimer])

  const onPlay = () => {
    if (reduceMotion) {
      // Static walkthrough: jump to first step without timed animation
      advancePlayback(0)
      setPlaying(false)
      return
    }
    if (playIndex >= PLAYBACK_SEQUENCE.length - 1 && !playing) {
      setCompletedIds(new Set())
      advancePlayback(0)
    } else if (!selectedId || !PLAYBACK_SEQUENCE.includes(selectedId)) {
      advancePlayback(0)
    }
    setPlaying(true)
  }

  const onPause = () => {
    setPlaying(false)
    clearTimer()
  }

  const onRestart = () => {
    clearTimer()
    setCompletedIds(new Set())
    setPlayIndex(0)
    advancePlayback(0)
    if (!reduceMotion) setPlaying(true)
    else setPlaying(false)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileDetailsOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // This page is read-only explanatory — no API mutations.
  useEffect(() => {
    document.title = 'System Flow · SKY CARGO SERVICES'
  }, [])

  return (
    <div className="sf-page" data-testid="system-flow-page">
      <div className="sf-toolbar">
        <div className="sf-view-tabs" role="toolbar" aria-label="Workflow view filters">
          {VIEW_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className="sf-view-tab"
              aria-pressed={view === opt.id}
              data-testid={`flow-view-${opt.id}`}
              onClick={() => {
                setView(opt.id)
                setPlaying(false)
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <WorkflowPlayer
          playing={playing}
          onPlay={onPlay}
          onPause={onPause}
          onRestart={onRestart}
          stepLabel={playing || completedIds.size > 0 ? selected?.title : null}
        />
      </div>

      <div className="sf-legend" aria-label="Role legend">
        {ROLE_LEGEND.map((r) => (
          <span key={r.role} title={r.hint}>
            <strong>{r.label}</strong> — {r.hint}
          </span>
        ))}
      </div>

      <div className="sf-layout">
        <SystemFlowCanvas
          view={view}
          selectedId={selectedId}
          completedIds={completedIds}
          playing={playing && pageVisible}
          reduceMotion={reduceMotion}
          onSelect={(id) => {
            setPlaying(false)
            selectNode(id)
          }}
        />
        <div className="sf-details-desktop">
          <FlowDetailsPanel node={selected} />
        </div>
      </div>

      {mobileDetailsOpen && isMobileLayout && selected && (
        <div className="sf-mobile-only">
          <button
            type="button"
            className="sf-mobile-drawer-backdrop"
            aria-label="Dismiss details"
            onClick={() => setMobileDetailsOpen(false)}
          />
          <div className="sf-mobile-drawer" role="dialog" aria-modal="true" aria-label="Stage details">
            <FlowDetailsPanel node={selected} mobile onClose={() => setMobileDetailsOpen(false)} />
          </div>
        </div>
      )}
    </div>
  )
}
