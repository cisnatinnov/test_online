import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore } from '../stores/auth'
import { hospitalMenus } from '../utils/hospitalMenus'

const LoginView = () => import('../views/LoginView.vue')
const RegisterView = () => import('../views/RegisterView.vue')
const Verify2FAView = () => import('../views/Verify2FAView.vue')
const ProfileView = () => import('../views/ProfileView.vue')
const HistoryView = () => import('../views/HistoryView.vue')
const HealthMonitorView = () => import('../views/HealthMonitorView.vue')
const HospitalRecordsView = () => import('../views/HospitalRecordsView.vue')

const routes = [
  { path: '/', alias: '/health', name: 'dashboard', component: HealthMonitorView, meta: { auth: true } },
  { path: '/login', name: 'login', component: LoginView, meta: { guest: true } },
  { path: '/register', name: 'register', component: RegisterView, meta: { guest: true } },
  { path: '/verify-2fa', name: 'verify-2fa', component: Verify2FAView, meta: { guest: true } },
  { path: '/profile', name: 'profile', component: ProfileView, meta: { auth: true } },
  { path: '/list', name: 'list', redirect: { name: 'patients' } },
  { path: '/history/:id', name: 'history', component: HistoryView, meta: { auth: true } },
  ...hospitalMenus.flatMap(group => group.items.map(({ resource, roles }) => ({
    path: `/${group.key}/${resource}`,
    name: resource,
    component: HospitalRecordsView,
    props: { resource },
    meta: { auth: true, roles },
  }))),
]

const router = createRouter({ history: createWebHistory(), routes })
const routeReloadKey = 'hospital-route-reload'

router.onError((error, to) => {
  const assetLoadFailed = /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|unable to preload css/i.test(error.message)
  if (!assetLoadFailed) return

  const destination = router.resolve(to.fullPath).href
  if (sessionStorage.getItem(routeReloadKey) === destination) return

  sessionStorage.setItem(routeReloadKey, destination)
  window.location.replace(destination)
})

router.afterEach((to, _from, failure) => {
  if (!failure && sessionStorage.getItem(routeReloadKey) === router.resolve(to.fullPath).href) {
    sessionStorage.removeItem(routeReloadKey)
  }
})

router.beforeEach((to) => {
  const auth = useAuthStore()
  if (to.meta.auth && !auth.isLoggedIn) {
    auth.logout()
    return { name: 'login', query: { redirect: to.fullPath } }
  }
  if (to.meta.guest && auth.isLoggedIn) return { name: 'dashboard' }
  if (to.meta.roles && !to.meta.roles.includes(auth.user?.role)) return { name: 'dashboard' }
})

export default router
