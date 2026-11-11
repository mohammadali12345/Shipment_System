import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '../../lib/cn'

interface DataTableProps {
  children: ReactNode
  className?: string
  animateKey?: string | number
}

/** Wrapper for tables: enter transition plus dual-edge horizontal scroll fades. */
export function DataTable({ children, className, animateKey }: DataTableProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ left: false, right: false })

  const measure = useCallback(() => {
    const el = ref.current
    if (!el) return
    const max = el.scrollWidth - el.clientWidth
    setEdges({ left: el.scrollLeft > 2, right: max > 2 && el.scrollLeft < max - 2 })
  }, [])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    el.addEventListener('scroll', measure, { passive: true })
    return () => {
      ro.disconnect()
      el.removeEventListener('scroll', measure)
    }
  }, [measure, animateKey, children])

  // Replay the entrance animation when the filter/page key changes WITHOUT re-mounting the table:
  // re-mounting would also tear down any drawer or menu the table owns (and lose what the person typed).
  const firstRun = useRef(true)
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false
      return
    }
    const el = ref.current
    if (!el) return
    el.classList.remove('table-enter')
    void el.offsetWidth
    el.classList.add('table-enter')
  }, [animateKey])

  return (
    <div
      ref={ref}
      className={cn(
        'table-enter table-scroll scrollbar-thin min-w-0 w-full max-w-full overflow-x-auto',
        edges.left && 'is-scrollable-left',
        edges.right && 'is-scrollable-right',
        className,
      )}
    >
      {children}
    </div>
  )
}

export function DataTableShell({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn('ui-card sc-table-shell min-w-0 w-full max-w-full overflow-hidden', className)}>{children}</div>
  )
}
