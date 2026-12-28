/**
 * Every line the app writes. A line is a fixed event with an error's name, code and status, and nothing else: an error's
 * message can hold a link, an address or a code, so it is never written.
 */
export const EVENTS = {
  'connect.not_started': 'error',
  // The address of this request holds a code, and the platform keeps the details of what it calls an error.
  'connect.not_finished': 'warn',
  'request.failed': 'error',
  'update.failed': 'warn',
  // Someone gave a link that can't be followed. Nothing is wrong here.
  'link.refused': 'info',
} as const

export type Log = (event: keyof typeof EVENTS, error: unknown) => void

export const log: Log = (event, error) => {
  const { name, code, status } = (error ?? {}) as Record<string, unknown>
  console[EVENTS[event]]({
    event,
    error: word(name) ?? 'unknown',
    ...(word(code) === undefined ? {} : { code: word(code) }),
    ...(typeof status === 'number' ? { status } : {}),
  })
}

function word(value: unknown): string | undefined {
  return typeof value === 'string' && /^\w{1,64}$/u.test(value) ? value : undefined
}
