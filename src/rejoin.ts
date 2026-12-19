import { validId } from './invites'
import { appRoot } from './route'
import { service as signalService } from './dial'

const key = 'ripple:reload:' + appRoot
const service = signalService || location.origin
export type ReturnCall = { room: string; phone: boolean; ice: boolean; anonymous?: boolean }

// Only a reload of this tab can redeem the hint. Never persist SDP, identity,
// device choices, messages, TURN credentials or recording permission.
export function rememberCall(hint: ReturnCall | null) {
  try {
    if (hint) sessionStorage.setItem(key, JSON.stringify({ ...hint, service, at: Date.now() }))
    else sessionStorage.removeItem(key)
  } catch {
    /* Storage can be disabled or partitioned by the embedding page. */
  }
}
export function takeCall(): ReturnCall | undefined {
  try {
    const value = sessionStorage.getItem(key)
    sessionStorage.removeItem(key)
    if (!value || location.hash || value.length > 512) return
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    if (nav?.type !== 'reload') return
    const item = JSON.parse(value)
    if (
      item?.service !== service ||
      !Number.isFinite(item.at) ||
      item.at > Date.now() ||
      Date.now() - item.at > 300000
    )
      return
    if (item.room !== '' && !validId(item.room)) return
    return {
      room: item.room,
      phone: item.phone === true,
      ice: item.ice === true,
      anonymous: item.anonymous === true,
    }
  } catch {
    return
  }
}
