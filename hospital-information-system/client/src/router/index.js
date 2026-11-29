import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore } from '../stores/auth'

const LoginView = () => import('../views/LoginView.vue')
const RegisterView = () => import('../views/RegisterView.vue')
const Verify2FAView = () => import('../views/Verify2FAView.vue')
const ProfileView = () => import('../views/ProfileView.vue')
const ListView = () => import('../views/ListView.vue')
const HistoryView = () => import('../views/HistoryView.vue')
const HealthMonitorView = () => import('../views/HealthMonitorView.vue')

const routes = [
  { path: '/', alias: '/health', name: 'dashboard', component: HealthMonitorView, meta: { auth: true } },
  { path: '/login', name: 'login', component: LoginView, meta: { guest: true } },
  { path: '/register', name: 'register', component: RegisterView, meta: { guest: true } },
  { path: '/verify-2fa', name: 'verify-2fa', component: Verify2FAView, meta: { guest: true } },
  { path: '/profile', name: 'profile', component: ProfileView, meta: { auth: true } },
  { path: '/list', name: 'list', component: ListView, meta: { auth: true, admin: true } },
  { path: '/history/:id', name: 'history', component: HistoryView, meta: { auth: true } },
]

const router = createRouter({ history: createWebHistory(), routes })

router.beforeEach((to) => {
  const auth = useAuthStore()
  if (to.meta.auth && !auth.isLoggedIn) {
    auth.logout()
    return { name: 'login', query: { redirect: to.fullPath } }
  }
  if (to.meta.guest && auth.isLoggedIn) return { name: 'dashboard' }
  if (to.meta.admin && auth.user?.role !== 'admin') return { name: 'dashboard' }
})

export default router
