import { Pause, Play, RotateCcw } from 'lucide-react'
import { Button } from '../../components/ui/Button'

interface WorkflowPlayerProps {
  playing: boolean
  onPlay: () => void
  onPause: () => void
  onRestart: () => void
  stepLabel?: string | null
}

export function WorkflowPlayer({ playing, onPlay, onPause, onRestart, stepLabel }: WorkflowPlayerProps) {
  return (
    <div className="sf-player-controls" data-testid="workflow-player">
      {!playing ? (
        <Button type="button" variant="primary" size="sm" icon={<Play className="size-3.5" />} onClick={onPlay}>
          Play Workflow
        </Button>
      ) : (
        <Button type="button" variant="secondary" size="sm" icon={<Pause className="size-3.5" />} onClick={onPause}>
          Pause
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        icon={<RotateCcw className="size-3.5" />}
        onClick={onRestart}
        aria-label="Restart workflow playback"
      >
        Restart
      </Button>
      {stepLabel && (
        <span className="hidden text-[11px] text-[var(--color-text-muted)] sm:inline" data-testid="playback-step">
          Now: {stepLabel}
        </span>
      )}
    </div>
  )
}
