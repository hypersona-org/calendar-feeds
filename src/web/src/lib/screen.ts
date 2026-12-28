import { onScopeDispose, readonly, ref, watch } from 'vue'

/** Whether the page is as narrow as a phone, where some parts are drawn another way. */
export function usePhone() {
  const query = matchMedia('(max-width: 600px)')
  const phone = ref(query.matches)
  const changed = () => { phone.value = query.matches }
  query.addEventListener('change', changed)
  onScopeDispose(() => query.removeEventListener('change', changed))
  return readonly(phone)
}

/** Asks again while something is being done, less and less often, and not for ever. */
export function askWhile(busy: () => boolean, ask: () => Promise<void>): void {
  let turn = 0
  const stop = () => { turn++ }
  watch(busy, async (is) => {
    stop()
    const mine = turn
    for (let tries = 0, wait = 1_500; is && tries < 40; tries++, wait = Math.min(wait * 1.25, 15_000)) {
      await new Promise(resolve => setTimeout(resolve, wait))
      // Something else began, or the page shows something else.
      if (mine !== turn) return
      await ask()
      if (mine !== turn) return
    }
  }, { immediate: true })
  onScopeDispose(stop)
}

/** The time now, for "12 minutes ago". */
export function useNow() {
  const now = ref(new Date())
  const timer = setInterval(() => { now.value = new Date() }, 30_000)
  onScopeDispose(() => clearInterval(timer))
  return readonly(now)
}
