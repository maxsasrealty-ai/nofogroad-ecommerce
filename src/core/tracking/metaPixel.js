const CONSENT_STORAGE = 'nofogroad:marketing-consent:v1'
const STATE_KEY = '__nofogroadMetaPixelState'
const PIXEL_SCRIPT_SELECTOR = 'script[src*="connect.facebook.net"][src*="fbevents.js"]'
const pixelId = String(import.meta.env.VITE_META_PIXEL_ID || '').trim()
const trackingMode = String(import.meta.env.VITE_META_TRACKING_MODE || 'off').trim().toLowerCase()

function getState() {
  if (typeof window === 'undefined') return null
  if (!window[STATE_KEY]) {
    window[STATE_KEY] = {
      pixelId: null,
      initialized: false,
      scriptRequested: false,
    }
  }
  return window[STATE_KEY]
}

function getInitializedPixelIds(fbq) {
  const ids = new Set()
  try {
    const state = fbq.getState?.()
    for (const pixel of state?.pixels || []) {
      if (typeof pixel.id === 'string') ids.add(pixel.id)
    }
  } catch {}

  const queue = fbq.queue || fbq.q || []
  for (const command of queue) {
    const args = Array.from(command || [])
    if (args[0] === 'init' && typeof args[1] === 'string') ids.add(args[1])
  }
  return ids
}

function getFbq() {
  if (typeof window.fbq === 'function') return window.fbq
  const fbq = function (...args) {
    if (fbq.callMethod) fbq.callMethod.apply(fbq, args)
    else fbq.queue.push(args)
  }
  fbq.queue = []
  fbq.loaded = true
  fbq.version = '2.0'
  window.fbq = fbq
  if (!window._fbq) window._fbq = fbq
  return fbq
}

function loadPixelScript(state) {
  if (state.scriptRequested || document.querySelector(PIXEL_SCRIPT_SELECTOR)) {
    state.scriptRequested = true
    return
  }
  state.scriptRequested = true

  const script = document.createElement('script')
  script.async = true
  script.src = 'https://connect.facebook.net/en_US/fbevents.js'
  script.onerror = () => {
    state.scriptRequested = false
    script.remove()
  }
  document.head.appendChild(script)
}

export function getMarketingConsent() {
  try {
    return localStorage.getItem(CONSENT_STORAGE) === 'granted'
  } catch {
    return false
  }
}

export function setMarketingConsent(granted) {
  try {
    localStorage.setItem(CONSENT_STORAGE, granted ? 'granted' : 'denied')
  } catch {}
  if (typeof window !== 'undefined' && typeof window.fbq === 'function') {
    try {
      window.fbq('consent', granted ? 'grant' : 'revoke')
    } catch {}
  }
  return granted
}

function isAllowedEnvironment() {
  if (typeof window === 'undefined') return false
  if (window.location.pathname.replace(/\/+$/, '') === '/admin') return false
  if (!/^\d+$/.test(pixelId) || !['test', 'live'].includes(trackingMode)) return false

  const host = window.location.hostname.toLowerCase()
  if (trackingMode === 'live') {
    return host === 'www.nofogroad.in' || host === 'nofogroad.in'
  }
  return true
}

export function initMetaPixel() {
  if (!isAllowedEnvironment() || !getMarketingConsent()) return false

  const state = getState()
  if (!state) return false
  if (state.initialized) {
    if (state.pixelId !== pixelId) return false
    loadPixelScript(state)
    return true
  }
  if (state.pixelId && state.pixelId !== pixelId) return false

  try {
    const fbq = getFbq()
    const existingIds = getInitializedPixelIds(fbq)
    if ([...existingIds].some(id => id !== pixelId)) {
      console.warn('Meta Pixel initialization skipped because another Pixel ID is already active.')
      return false
    }

    state.pixelId = pixelId
    state.initialized = true
    if (!existingIds.has(pixelId)) fbq('init', pixelId)
    fbq('consent', 'grant')
    loadPixelScript(state)
    return true
  } catch {
    state.initialized = false
    return false
  }
}

export function disableMetaPixel() {
  setMarketingConsent(false)
}

export function trackMetaEvent(eventName, params = {}, eventId) {
  if (!getMarketingConsent() || !initMetaPixel()) return
  try {
    if (eventId) window.fbq('track', eventName, params, { eventID: eventId })
    else window.fbq('track', eventName, params)
  } catch {}
}

export function getAttribution() {
  if (!getMarketingConsent()) return null
  try {
    const cookies = new Map(document.cookie.split(';').map(part => {
      const index = part.indexOf('=')
      return [part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1))]
    }))
    return {
      fbp: cookies.get('_fbp') || null,
      fbc: cookies.get('_fbc') || null,
      client_user_agent: navigator.userAgent || null,
      event_source_url: sanitizeSourceUrl(window.location.href),
    }
  } catch {
    return null
  }
}

export function sanitizeSourceUrl(value) {
  try {
    const url = new URL(value)
    const allowedHosts = new Set(['www.nofogroad.in', 'nofogroad.in'])
    if (!allowedHosts.has(url.hostname.toLowerCase()) && trackingMode === 'live') return null
    url.search = ''
    url.hash = ''
    return url.origin + url.pathname
  } catch {
    return null
  }
}
