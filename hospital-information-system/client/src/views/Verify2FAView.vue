<script setup>
import { ref, computed, nextTick, onMounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { postLoginPath } from '../utils/redirect'
import { useAuthStore } from '../stores/auth'
import { useI18n } from 'vue-i18n'
import LanguageSwitcher from '../components/LanguageSwitcher.vue'
import AuthShell from '../components/AuthShell.vue'
import api from '../api'

const { t, locale } = useI18n()
const router = useRouter()
const route = useRoute()
const auth = useAuthStore()

const code = ref('')
const error = ref('')
const loading = ref(false)
const sending = ref(false)
const channels = computed(() => auth.channels.filter(channel => ['email', 'sms', 'whatsapp'].includes(channel)))
const selectedChannel = ref(channels.value[0] || '')
const sentChannel = ref('')
const codeInput = ref(null)

async function sendCode() {
  if (sending.value || !selectedChannel.value) return
  error.value = ''
  sending.value = true
  try {
    const { data: res } = await api.post('/auth/send-2fa', { tempToken: auth.tempToken, channel: selectedChannel.value, lang: locale.value })
    sentChannel.value = res.data.channel
    code.value = ''
    await nextTick()
    codeInput.value?.focus()
  } catch (e) {
    error.value = e.response?.data?.error || t('flash.codeSendFailed')
  } finally {
    sending.value = false
  }
}

onMounted(async () => {
  if (!auth.tempToken) { router.push('/login'); return }
  if (channels.value.length === 1) await sendCode()
})

async function verify() {
  error.value = ''
  loading.value = true
  try {
    const { data: res } = await api.post('/auth/verify-2fa', { tempToken: auth.tempToken, code: code.value })
    auth.clearTemp2FA()
    auth.setAuth(res.data.token, res.data.user)
    router.push(postLoginPath(router, route.query.redirect))
  } catch (e) {
    error.value = e.response?.data?.error || t('flash.invalidCode')
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <AuthShell>
    <div class="card" style="width:100%;max-width:400px">
      <div style="display:flex;justify-content:center;margin-bottom:12px"><LanguageSwitcher /></div>
      <h2 style="text-align:center;margin-bottom:20px;color:#fff;font-size:1.4rem">{{ t('auth.verification') }}</h2>
      <form v-if="channels.length" @submit.prevent="sendCode" style="margin-bottom:16px">
        <label for="delivery-channel">{{ t('auth.deliveryMethod') }}</label>
        <select id="delivery-channel" v-model="selectedChannel" :disabled="sending || loading" class="input" style="margin:8px 0">
          <option v-for="channel in channels" :key="channel" :value="channel">{{ t('auth.channel.' + channel) }}</option>
        </select>
        <button type="submit" :disabled="sending || loading" class="btn btn-block">
          {{ t(sending ? 'auth.sendingCode' : sentChannel === selectedChannel ? 'auth.resendCode' : 'auth.sendCode') }}
        </button>
      </form>
      <p v-if="sentChannel" role="status">{{ t('auth.codeSentTo') }} {{ t('auth.channel.' + sentChannel) }}</p>
      <div v-if="error" class="flash flash-error">{{ error }}</div>
      <form @submit.prevent="verify">
        <div style="margin-bottom:16px">
          <input ref="codeInput" v-model="code" :aria-label="t('auth.enterCode')" :placeholder="t('auth.enterCode')" autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required class="input" style="text-align:center;font-size:18px;letter-spacing:4px" />
        </div>
        <button type="submit" :disabled="loading || sending" class="btn btn-green btn-block">
          {{ loading ? t('auth.verifying') : t('auth.verify') }}
        </button>
      </form>
      <p style="text-align:center;margin-top:16px;color:var(--text-secondary)">
        <a href="#" @click.prevent="router.push('/login')">{{ t('auth.backToLogin') }}</a>
      </p>
    </div>
  </AuthShell>
</template>
