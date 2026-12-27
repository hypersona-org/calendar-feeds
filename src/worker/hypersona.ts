/**
 * Reaches Hypersona from a Worker. The SDK asks that a redirect is an error, which a browser and Node understand and a
 * Worker refuses. So a redirect is stopped here, and is an error all the same.
 */
export const reach: typeof fetch = async (input, init = {}) => {
  const { redirect } = init
  const answer = await fetch(input, { ...init, redirect: redirect === 'error' ? 'manual' : redirect })
  if (redirect === 'error' && answer.status >= 300 && answer.status < 400) throw new TypeError('A redirect where none may be')
  return answer
}
