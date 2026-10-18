import { ChevronDown } from 'lucide-react'
import { cn } from '../../lib/cn'
import { selectClassName } from './FormField'
interface FilterSelectProps {
  label: string
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string }[]
  className?: string
}

export function FilterSelect({ label, value, onChange, options, className }: FilterSelectProps) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <label className="text-[11px] font-semibold tracking-[0.5px] text-[var(--color-text-muted)] uppercase">
        {label}
      </label>
      <div className="relative">
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={cn(selectClassName, 'min-w-[120px] appearance-none pr-8')}
        >
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute top-1/2 right-2 size-4 -translate-y-1/2 text-[var(--color-text-muted)]" />
      </div>
    </div>
  )
}
