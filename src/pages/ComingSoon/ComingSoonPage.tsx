import { useNavigate } from 'react-router-dom'
import { useApp } from '../../app/providers/AppProvider'

interface ComingSoonPageProps {
  pageName: string
}

export function ComingSoonPage({ pageName }: ComingSoonPageProps) {
  const navigate = useNavigate()
  const { showToast } = useApp()

  return (
    <div className="flex flex-col items-center justify-center gap-4 p-16 text-center">
      <p className="text-[13px] font-semibold tracking-[0.5px] text-[var(--color-text-muted)] uppercase">
        Coming Soon
      </p>
      <h2 className="text-[22px] font-bold text-[var(--color-text-primary)]">{pageName}</h2>
      <p className="max-w-md text-[14px] text-[var(--color-text-secondary)]">
        This screen will be implemented in the next phase with Figma-accurate UI and working frontend
        interactions on mock data.
      </p>
      <button
        type="button"
        onClick={() => {
          showToast(`Returning to Dashboard`, 'info')
          navigate('/')
        }}
        className="rounded-[var(--radius-md)] bg-[var(--color-action)] px-4 py-2.5 text-[13px] font-semibold text-[var(--color-text-inverse)]"
      >
        Back to Dashboard
      </button>
    </div>
  )
}
