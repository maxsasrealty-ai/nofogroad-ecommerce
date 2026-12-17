const CONSENT_STORAGE = 'nofogroad:marketing-consent:v1'
const pixelId = String(import.meta.env.VITE_META_PIXEL_ID || '').trim()
const trackingMode = String(import.meta.env.VITE_META_TRACKING_MODE || 'off').trim().toLowerCase()
let initialized = false
let scriptLoaded = false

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
  if (typeof window !== 'undefined') {
    window.fbq?.('consent', granted ? 'grant' : 'revoke')
  }
  if (!granted) disableMetaPixel()
  return granted
}

function isAllowedEnvironment() {
  if (typeof window === 'undefined') return false
  if (window.location.pathname.replace(/\/+$/, '') === '/admin') return false
  if (!/^\d+$/.test(pixelId)) return false
  if (!['test', 'live'].includes(trackingMode)) return false
  const host = window.location.hostname.toLowerCase()
  if (trackingMode === 'live') {
    return host === 'www.nofogroad.in' || host === 'nofogroad.in'
  }
  return true
}

function loadScript() {
  if (scriptLoaded) return
  scriptLoaded = true
  if (document.querySelector('script[src="https://connect.facebook.net/en_US/fbevents.js"]')) return
  const script = document.createElement('script')
  script.async = true
  script.src = 'https://connect.facebook.net/en_US/fbevents.js'
  script.onerror = () => { scriptLoaded = false }
  document.head.appendChild(script)
}

export function initMetaPixel() {
  if (initialized || !isAllowedEnvironment() || !getMarketingConsent()) return false
  initialized = true
  try {
    window.fbq = window.fbq || function (...args) {
      (window.fbq.q = window.fbq.q || []).push(args)
    }
    window.fbq.loaded = true
    window.fbq.version = '2.0'
    window.fbq.queue = window.fbq.queue || []
    loadScript()
    window.fbq('init', pixelId)
  } catch {
    initialized = false
  }
  return initialized
}

export function disableMetaPixel() {
  initialized = false
  if (typeof window !== 'undefined' && Array.isArray(window.fbq?.q)) {
    window.fbq.q.length = 0
  }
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
