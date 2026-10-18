import { z } from 'zod'

/**
 * A text box that staff may leave empty. Empty or blank text becomes the given default,
 * so records still read well in lists and statements without forcing anyone to type filler.
 */
export function optionalText(fallback: string) {
  return z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().trim().max(500, 'This text is too long (500 characters at most).').default(fallback),
  )
}

/** "INTERNATIONAL_FREIGHT" -> "International freight" */
export function humanizeKey(key: string): string {
  const words = key.toLowerCase().replace(/_/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}
