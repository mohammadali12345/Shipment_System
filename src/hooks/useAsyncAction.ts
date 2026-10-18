import { useCallback, useState } from 'react'
import { apiErrorMessage } from '../api/client'
import { useApp } from '../app/providers/AppProvider'

export function useAsyncAction() {
  const { showToast } = useApp()
  const [loading, setLoading] = useState(false)

  const run = useCallback(
    async (action: () => Promise<unknown>, successMessage?: string) => {
      if (loading) return
      setLoading(true)
      try {
        const result = await action()
        if (successMessage) showToast(successMessage, 'success')
        return result
      } catch (error) {
        showToast(apiErrorMessage(error, 'Action failed.'), 'error')
        throw error
      } finally {
        setLoading(false)
      }
    },
    [loading, showToast],
  )

  return { run, loading }
}
