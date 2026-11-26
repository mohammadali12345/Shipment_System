import { ScanLine } from 'lucide-react'
import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import { searchApi } from '../../api/search'
import { useApp } from '../../app/providers/AppProvider'
import { inputClassName } from '../ui/FormField'
import { cn } from '../../lib/cn'

/**
 * Scan or type a code and press Enter: a bag / barcode number, or a receiving, shipment, delivery or load number opens
 * its record (only records the person may open). Works with any keyboard or USB barcode scanner, which types the code
 * and presses Enter. The box clears and keeps focus, ready for the next scan.
 */
export function ScanBox({ className, placeholder = 'Scan or type a bag, shipment or delivery number…' }: { className?: string; placeholder?: string }) {
  const navigate = useNavigate()
  const { showToast } = useApp()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  const submit = async () => {
    const value = code.trim()
    if (value.length < 2 || busy) return
    setBusy(true)
    try {
      const { match } = await searchApi.scan(value)
      if (!match) { showToast(`Nothing found for "${value}".`, 'error'); return }
      setCode('')
      navigate(match.to)
    } catch (e) {
      showToast(apiErrorMessage(e, 'The scan could not be looked up.'), 'error')
    } finally {
      setBusy(false)
      ref.current?.focus()
    }
  }
  return (
    <label className={cn('relative flex items-center', className)}>
      <span className="sr-only">Scan a code</span>
      <ScanLine aria-hidden className="pointer-events-none absolute left-3 size-4 text-[var(--color-text-muted)]" />
      <input
        ref={ref}
        name="scan"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void submit() } }}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        aria-busy={busy}
        className={cn(inputClassName, 'pl-9')}
      />
    </label>
  )
}
