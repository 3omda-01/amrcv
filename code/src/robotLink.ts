import type { Command } from './yolo'

const STORAGE_KEY = 'amrcv.esp32.url'
const DEFAULT_URL = import.meta.env.VITE_ESP32_URL || 'http://192.168.1.50'

export type LinkStatus = 'idle' | 'online' | 'offline'

let baseUrl = readUrl()
let status: LinkStatus = 'idle'
const listeners = new Set<(value: LinkStatus) => void>()
let active: AbortController | undefined

function readUrl() {
  try {
    return localStorage.getItem(STORAGE_KEY) || DEFAULT_URL
  } catch {
    return DEFAULT_URL
  }
}

function setStatus(next: LinkStatus) {
  status = next
  listeners.forEach((listener) => listener(next))
}

export function getEsp32Url() {
  return baseUrl
}

export function setEsp32Url(value: string) {
  baseUrl = value.trim().replace(/\/+$/, '')
  try {
    localStorage.setItem(STORAGE_KEY, baseUrl)
  } catch {
    // Private browsing can disallow storage; the URL still applies for this session.
  }
}

export function subscribeLinkStatus(listener: (value: LinkStatus) => void) {
  listeners.add(listener)
  listener(status)
  return () => listeners.delete(listener)
}

export function sendCommand(command: Command, keepalive = false) {
  active?.abort()
  const controller = new AbortController()
  active = controller
  const timer = keepalive ? undefined : window.setTimeout(() => controller.abort(), 1500)
  fetch(`${baseUrl}/command`, {
    method: 'POST',
    mode: 'cors',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ command }),
    keepalive,
    signal: controller.signal,
  })
    .then((response) => setStatus(response.ok ? 'online' : 'offline'))
    .catch(() => {
      if (!controller.signal.aborted || keepalive) setStatus('offline')
    })
    .finally(() => {
      if (timer !== undefined) window.clearTimeout(timer)
    })
}
