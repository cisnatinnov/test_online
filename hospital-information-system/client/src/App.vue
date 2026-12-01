<script setup>
import { onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from './stores/auth'
import api from './api'

const auth = useAuthStore()
const router = useRouter()
const activityEvents = ['pointerdown', 'keydown', 'scroll']
let checkTimer
let lastHeartbeat = 0

function checkSession() {
  if (!auth.token || !auth.sessionExpired()) return
  auth.logout()
  router.replace({ name: 'login' })
}

function reportActivity(event) {
  checkSession()
  const now = Date.now()
  if (!event.isTrusted || !auth.token || now - lastHeartbeat < 60000) return
  lastHeartbeat = now
  api.post('/session/activity').catch(() => {})
}

onMounted(() => {
  checkTimer = window.setInterval(checkSession, 1000)
  document.addEventListener('visibilitychange', checkSession)
  for (const event of activityEvents) window.addEventListener(event, reportActivity, { passive: true, capture: true })
})

onUnmounted(() => {
  window.clearInterval(checkTimer)
  document.removeEventListener('visibilitychange', checkSession)
  for (const event of activityEvents) window.removeEventListener(event, reportActivity, true)
})
</script>

<template>
  <router-view />
</template>
