import type { LucideIcon } from 'lucide-react'
import { cn } from '../../lib/cn'
import { chipVars, type AccentFamily } from '../../lib/accents'

type ChipSize = 'sm' | 'md' | 'lg' | 'xl'
/** Hover treatment — driven by the closest ancestor with the `group` class. */
type ChipMotion = 'none' | 'lift' | 'tilt' | 'nudge'

const sizeClass: Record<ChipSize, string> = {
  sm: 'icon-chip-sm',
  md: 'icon-chip-md',
  lg: 'icon-chip-lg',
  xl: 'icon-chip-xl',
}

const iconSize: Record<ChipSize, string> = {
  sm: 'size-3.5',
  md: 'size-[17px]',
  lg: 'size-[19px]',
  xl: 'size-6',
}

const motionClass: Record<ChipMotion, string> = {
  none: '',
  lift: 'icon-chip-lift',
  tilt: 'icon-chip-tilt',
  nudge: 'icon-chip-nudge',
}

interface IconChipProps {
  icon: LucideIcon
  family?: AccentFamily
  size?: ChipSize
  motion?: ChipMotion
  /** Filled treatment for the single most important chip in a group. */
  solid?: boolean
  strong?: boolean
  className?: string
  strokeWidth?: number
}

/**
 * Consistent tinted icon container. Semantic colour comes from the accent
 * family so the same domain always reads the same way across the app.
 */
export function IconChip({
  icon: Icon,
  family = 'system',
  size = 'md',
  motion = 'lift',
  solid = false,
  strong = false,
  className,
  strokeWidth = 2,
}: IconChipProps) {
  return (
    <span
      className={cn(
        'icon-chip',
        sizeClass[size],
        motionClass[motion],
        solid && 'icon-chip-solid',
        className,
      )}
      style={chipVars(family, strong)}
      aria-hidden
    >
      <Icon className={iconSize[size]} strokeWidth={strokeWidth} />
    </span>
  )
}
