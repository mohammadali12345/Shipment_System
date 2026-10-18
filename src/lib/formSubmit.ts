import type { FormEvent } from 'react'

/** Capture form + FormData at submit time (safe before async). */
export function readSubmitForm(e: FormEvent<HTMLFormElement>) {
  e.preventDefault()
  const form = e.currentTarget
  return { form, fd: new FormData(form) }
}

/** Reset only if the form is still mounted (drawer may close after success). */
export function resetFormIfMounted(form: HTMLFormElement | null | undefined) {
  if (form?.isConnected) form.reset()
}
