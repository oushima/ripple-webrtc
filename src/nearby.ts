import { ref, shallowRef } from 'vue'
import { token, validId } from './invites'

export type Neighbour = { id: string; name: string }
export const range = 500
export function useNearby(transmit: (data: object) => boolean) {
  const people = shallowRef<Neighbour[]>([])
  const stage = ref<'off' | 'locating' | 'connecting' | 'visible'>('off')
  const error = ref('')
  const deadline = ref(0)
  const supported = window.isSecureContext && !!navigator.geolocation?.getCurrentPosition
  let request = '',
    timer = 0
  function stop(reason = '', tell = true) {
    const id = request
    const sent = stage.value === 'connecting' || stage.value === 'visible'
    request = ''
    stage.value = 'off'
    people.value = []
    deadline.value = 0
    error.value = reason
    clearTimeout(timer)
    if (id && tell && sent) transmit({ type: 'hide', id })
  }
  function start(name: string) {
    if (!name.trim() || stage.value !== 'off' || document.hidden) return
    if (!supported) {
      error.value = 'Nearby needs location access in a secure browser.'
      return
    }
    const id = (request = token())
    stage.value = 'locating'
    error.value = ''
    const fail = () => {
      if (id === request) stop('Location unavailable. Check location access or dial a code instead.')
    }
    timer = window.setTimeout(fail, 20000)
    try {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          if (id !== request || document.hidden) return
          const { latitude, longitude, accuracy } = coords
          if (
            ![latitude, longitude, accuracy].every(Number.isFinite) ||
            accuracy > range ||
            accuracy < 0
          ) {
            stop('Location is too imprecise. Try again or use a code.')
            return
          }
          // Only a rounded cell goes to signaling. Never send a position object,
          // timestamp, speed, accuracy or the device's precise coordinates.
          const area = [Math.round(latitude * 500), Math.round(longitude * 500)]
          stage.value = 'connecting'
          if (!transmit({ type: 'discover', id, area, name: name.trim().slice(0, 32) })) {
            stop('Reconnect to find people nearby.', false)
            return
          }
          clearTimeout(timer)
          timer = window.setTimeout(() => stop('Nearby is unavailable. Try again later.'), 8000)
        },
        fail,
        { enableHighAccuracy: false, maximumAge: 0, timeout: 15000 },
      )
    } catch {
      fail()
    }
  }
  function receive(m: { type: string; id: string; to?: string; nearby?: Neighbour[] }) {
    if (!request || request !== m.id) return
    if (m.type === 'nearby-full') return stop('Too many people in this area. Use a code instead.', false)
    if (m.type === 'nearby-ended') return stop('Visibility ended.', false)
    if (m.type === 'nearby-denied') return stop('Wait a few seconds before trying again.', false)
    if (m.type === 'nearby-remove') {
      people.value = people.value.filter((p) => p.id !== m.to)
      return
    }
    if (m.type === 'nearby' && stage.value === 'connecting') {
      clearTimeout(timer)
      stage.value = 'visible'
      deadline.value = Date.now() + 120000
      timer = window.setTimeout(() => stop('Visibility ended.'), 120000)
    }
    if (stage.value !== 'visible' || !Array.isArray(m.nearby)) return
    const list = m.nearby.filter(
      (p) => p && validId(p.id) && typeof p.name === 'string' && p.name.length <= 64,
    )
    people.value = m.type === 'nearby' ? list : people.value.concat(list)
  }
  return { stage, people, deadline, error, supported, stop, start, receive }
}
export type Nearby = ReturnType<typeof useNearby>
