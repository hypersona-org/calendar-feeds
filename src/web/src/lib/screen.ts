import { onScopeDispose, readonly, ref } from 'vue'

/** Whether the page is as narrow as a phone, where some parts are drawn another way. */
export function usePhone() {
  const query = matchMedia('(max-width: 600px)')
  const phone = ref(query.matches)
  const changed = () => { phone.value = query.matches }
  query.addEventListener('change', changed)
  onScopeDispose(() => query.removeEventListener('change', changed))
  return readonly(phone)
}

/** The time now, for "12 minutes ago". */
export function useNow() {
  const now = ref(new Date())
  const timer = setInterval(() => { now.value = new Date() }, 30_000)
  onScopeDispose(() => clearInterval(timer))
  return readonly(now)
}
