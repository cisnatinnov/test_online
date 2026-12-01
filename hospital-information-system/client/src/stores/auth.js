import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

const ACTIVITY_KEY = 'hospital-last-activity'
const IDLE_TIMEOUT = 15 * 60 * 1000
function decodeToken(t) {
  try {
    const encoded = t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, '=')))
  } catch {
    return null
  }
}

function isTokenExpired(t) {
  const payload = decodeToken(t)
  if (!payload?.sid || typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) return true
  return Date.now() >= payload.exp * 1000
}

function readStoredJson(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback }
  catch { localStorage.removeItem(key); return fallback }
}

export const useAuthStore = defineStore('auth', () => {
  const storedToken = localStorage.getItem('hospital-token') || null
  const token = ref(storedToken && !isTokenExpired(storedToken) ? storedToken : null)
  const user = ref(readStoredJson('hospital-user', null))
  const tempToken = ref(localStorage.getItem('hospital-tempToken') || null)
  const channels = ref(readStoredJson('hospital-channels', []))
  const lastActivity = ref(Number(localStorage.getItem(ACTIVITY_KEY)) || 0)

  if (storedToken && isTokenExpired(storedToken)) {
    localStorage.removeItem('hospital-token')
    localStorage.removeItem('hospital-user')
    user.value = null
  }

  function sessionExpired() {
    return !token.value || isTokenExpired(token.value) || Date.now() - lastActivity.value >= IDLE_TIMEOUT
  }
  const isLoggedIn = computed(() => !sessionExpired())

  window.addEventListener('storage', (e) => {
    if (e.key === ACTIVITY_KEY && token.value === localStorage.getItem('hospital-token')) {
      lastActivity.value = Number(e.newValue) || 0
    }
    if (e.key === 'hospital-token') {
      if (!e.newValue || isTokenExpired(e.newValue)) {
        token.value = null
        user.value = null
        tempToken.value = null
        channels.value = []
        localStorage.removeItem('hospital-token')
        localStorage.removeItem('hospital-user')
        localStorage.removeItem('hospital-tempToken')
        localStorage.removeItem('hospital-channels')
      }
    }
    if (e.key === null) {
      token.value = null
      user.value = null
      tempToken.value = null
      channels.value = []
    }
  })

  function setAuth(t, u) {
    token.value = t
    user.value = u
    localStorage.setItem('hospital-token', t)
    localStorage.setItem('hospital-user', JSON.stringify(u))
    noteActivity(Date.now())
  }

  function noteActivity(at) {
    lastActivity.value = Math.max(lastActivity.value, at)
    localStorage.setItem(ACTIVITY_KEY, String(lastActivity.value))
  }

  function setTemp2FA(t, ch) {
    tempToken.value = t
    channels.value = ch
    localStorage.setItem('hospital-tempToken', t)
    localStorage.setItem('hospital-channels', JSON.stringify(ch))
  }

  function clearTemp2FA() {
    tempToken.value = null
    channels.value = []
    localStorage.removeItem('hospital-tempToken')
    localStorage.removeItem('hospital-channels')
  }

  function logout() {
    token.value = null
    user.value = null
    localStorage.removeItem('hospital-token')
    localStorage.removeItem('hospital-user')
    lastActivity.value = 0
    localStorage.removeItem(ACTIVITY_KEY)
    clearTemp2FA()
  }

  return { token, user, tempToken, channels, isLoggedIn, sessionExpired, noteActivity, setAuth, setTemp2FA, clearTemp2FA, logout }
})
