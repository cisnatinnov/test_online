<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import Sidebar from '../components/Sidebar.vue'
import api from '../api'
import { useAuthStore } from '../stores/auth'
import { recordChoices, recordForms } from '../utils/recordForms'
import { hospitalMenus } from '../utils/hospitalMenus'

const props = defineProps({ resource: { type: String, required: true } })
const { t, locale } = useI18n()
const sidebarOpen = ref(false)
const collapsed = ref(localStorage.getItem('hospital-sidebar-collapsed') === 'true')
const page = ref(1)
const records = ref(null)
const visibleFields = computed(() => (records.value?.fields || []).filter(field => !/^(?:id(?:_|$)|.+_id$)/.test(field)))
const loading = ref(false)
const failed = ref(false)
const auth = useAuthStore()
const route = useRoute()
const router = useRouter()
const emrMenu = hospitalMenus.find(group => group.key === 'emr')
const isEmr = computed(() => emrMenu.items.some(item => item.resource === props.resource))
const historyPatient = computed(() => isEmr.value && typeof route.query.patient === 'string' ? route.query.patient : '')
const historyMenus = computed(() => emrMenu.items.filter(item => item.roles.includes(auth.user?.role)))
const revision = ref(0)
const draft = ref(null)
const specialties = ref([])
const specialty = ref('')
const doctors = ref([])
const doctorLookupError = ref('')
const bookingFormOpen = computed(() => props.resource === 'my_appointments' && draft.value !== null)
const invoiceItems = ref([])
const prescriptionItems = ref([])
const replacePrescription = ref(false)
const showPrescriptionItems = computed(() => props.resource === 'prescriptions' && (!editingId.value || replacePrescription.value))
const editingId = ref(null)
const saving = ref(false)
const formError = ref('')
const notice = ref('')
const identitySearch = ref('')
const identityOptions = ref([])
const identityLookupFailed = ref(false)
const identityField = computed(() => {
  if (!draft.value) return null
  return ['user_id', 'identity_id', 'patient_id'].find(field => Object.hasOwn(draft.value, field)) || null
})
const formFields = computed(() => {
  if (props.resource === 'appointments' && auth.user?.role === 'nurse') return ['status']
  if (props.resource === 'lab_orders' && auth.user?.role === 'nurse') return ['status']
  const fields = (recordForms[props.resource] || '').split(' ').filter(Boolean)
  if (props.resource === 'staff_profiles' && !editingId.value) {
    return ['role', 'username', 'email', 'phone', 'password', ...fields]
  }
  if (editingId.value && props.resource === 'medication_batches') {
    return fields.filter(field => !['medication_id', 'batch_number'].includes(field))
  }
  if (!editingId.value) return fields
  return fields.filter(field => !['user_id', 'appointment_id', 'encounter_id', 'role', 'password'].includes(field)
    || (field === 'encounter_id' && !['encounter_diagnoses', 'lab_orders', 'prescriptions'].includes(props.resource)))
})

watch([() => props.resource, historyPatient], () => {
  page.value = 1
  draft.value = null
  notice.value = ''
}, { flush: 'sync' })
watch([() => props.resource, historyPatient, page, revision], async ([resource, patient, currentPage], _, onCleanup) => {
  const controller = new AbortController()
  onCleanup(() => controller.abort())
  records.value = null
  loading.value = true
  failed.value = false
  try {
    const response = await api.get(`/hospital-records/${resource}`, {
      params: { page: currentPage, ...(patient ? { patient_id: patient } : {}) },
      signal: controller.signal,
    })
    if (!controller.signal.aborted) records.value = response.data.data
  } catch {
    if (!controller.signal.aborted) failed.value = true
  } finally {
    if (!controller.signal.aborted) loading.value = false
  }
}, { immediate: true })

function showHistory(patient) {
  router.push({ name: props.resource, query: patient ? { patient } : {} })
}

watch(bookingFormOpen, async (open, _, onCleanup) => {
  specialties.value = []
  specialty.value = ''
  doctorLookupError.value = ''
  if (!open) return
  const controller = new AbortController()
  onCleanup(() => controller.abort())
  try {
    const response = await api.get('/hospital-records/booking/doctors', { signal: controller.signal })
    if (!controller.signal.aborted) specialties.value = response.data.data
  } catch {
    if (!controller.signal.aborted) doctorLookupError.value = t('hospital.loadError')
  }
})

watch([identityField, identitySearch, () => props.resource], ([field, search, resource], _, onCleanup) => {
  identityOptions.value = []
  identityLookupFailed.value = false
  if (!field) return
  const controller = new AbortController()
  const timer = setTimeout(async () => {
    try {
      const { data } = await api.get('/hospital-records/identity/options', {
        params: { resource, search }, signal: controller.signal,
      })
      if (!controller.signal.aborted) identityOptions.value = data.data
    } catch {
      if (!controller.signal.aborted) identityLookupFailed.value = true
    }
  }, 250)
  onCleanup(() => { clearTimeout(timer); controller.abort() })
})

watch(specialty, async (value, _, onCleanup) => {
  doctors.value = []
  if (!bookingFormOpen.value) return
  draft.value.doctor_id = ''
  doctorLookupError.value = ''
  if (!value) return
  const controller = new AbortController()
  onCleanup(() => controller.abort())
  try {
    const response = await api.get('/hospital-records/booking/doctors', {
      params: { specialization: value }, signal: controller.signal,
    })
    if (!controller.signal.aborted) doctors.value = response.data.data
  } catch {
    if (!controller.signal.aborted) doctorLookupError.value = t('hospital.loadError')
  }
})

function fieldLabel(field) {
  if (['identity_id', 'id_identity', 'patient_id', 'patient_name'].includes(field) ||
      (field === 'user_id' && props.resource === 'patients')) return t('hospital.patientName')
  if (props.resource === 'my_appointments' && field === 'doctor_id') return t('hospital.chooseDoctor')
  return field.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2')
}

function displayCell(row, field) {
  if (props.resource === 'my_appointments' && field === 'scheduled_at' && row[field]) {
    return new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(row[field]))
  }
  return row[field] ?? '-'
}

function choices(field) {
  if (field === 'role' && props.resource === 'users') return ['user', 'lab_technician']
  if (field === 'status' && props.resource === 'lab_orders') return auth.user?.role === 'nurse'
    ? ['sample_collected'] : ['ordered', 'sample_collected', 'completed']
  if (field === 'status' && props.resource === 'prescriptions') return editingId.value ? ['pending', 'cancelled'] : ['pending']
  if (field === 'status' && auth.user?.role === 'nurse') return ['checked_in']
  return recordChoices[field]
}

function openForm(row) {
  identitySearch.value = ''
  editingId.value = row?.[records.value.key] ?? null
  draft.value = Object.fromEntries(formFields.value.map(field => [
    field, choices(field)?.length === 1 ? choices(field)[0]
      : field === 'quantity_on_hand' ? '' : row?.[field] ?? '',
  ]))
  formError.value = ''
  notice.value = ''
  invoiceItems.value = [newInvoiceItem()]
  prescriptionItems.value = [newPrescriptionItem()]
  replacePrescription.value = false
}

function newPrescriptionItem() {
  return { medication_id: '', dosage_instruction: '', duration_days: 1, quantity_prescribed: 1 }
}

function newInvoiceItem() {
  return { item_type: 'service', itemId: '', quantity: 1 }
}

async function save() {
  const resource = props.resource
  const path = `/hospital-records/${resource}`
  saving.value = true
  formError.value = ''
  try {
    const payload = Object.fromEntries(Object.entries(draft.value).filter(([, value]) => value !== ''))
    if (showPrescriptionItems.value && payload.status !== 'cancelled') payload.items = prescriptionItems.value
    if (resource === 'clinical_templates' && payload.active !== undefined) payload.active = String(payload.active) === 'true'
    if (editingId.value) {
      for (const field of ['icd10_code', 'complaint', 'visit_summary', 'clinical_findings', 'care_plan', 'result_summary', 'result_file_url', 'phone']) {
        if (draft.value[field] === '') payload[field] = null
      }
    }
    if (resource === 'my_appointments') payload.scheduled_at = new Date(payload.scheduled_at).toISOString()
    if (resource === 'invoices') {
      payload.items = invoiceItems.value.map(({ item_type, itemId, quantity }) => ({
        item_type, [item_type === 'service' ? 'service_id' : 'medication_id']: itemId, quantity,
      }))
    }
    if (editingId.value) await api.patch(`${path}/${editingId.value}`, payload)
    else await api.post(path, payload)
    if (props.resource !== resource) return
    draft.value = null
    notice.value = t('hospital.saved')
    revision.value++
  } catch (error) {
    if (props.resource === resource) formError.value = error.response?.data?.error || t('hospital.saveError')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Sidebar :open="sidebarOpen" @close="sidebarOpen = false" @collapsed-change="collapsed = $event" />
  <main class="records-page" :class="{ collapsed }">
    <header>
      <button class="menu-toggle" type="button" @click="sidebarOpen = true">{{ t('hospital.menu') }}</button>
      <h1>{{ t('hospital.' + resource) }}</h1>
      <button v-if="records?.actions.includes('create')" type="button" @click="openForm()">{{ t(resource === 'my_appointments' ? 'hospital.bookAppointment' : resource === 'staff_profiles' ? 'hospital.addStaff' : 'hospital.add') }}</button>
    </header>
    <nav v-if="historyPatient" class="pagination history-nav" :aria-label="t('hospital.patientHistory')">
      <button type="button" @click="showHistory()">{{ t('hospital.latestRecords') }}</button>
      <span>{{ t('hospital.patientHistory') }}</span>
      <RouterLink v-for="{ resource: tab } in historyMenus" :key="tab"
        :to="{ name: tab, query: { patient: historyPatient } }"
        :aria-current="tab === resource ? 'page' : undefined">{{ t('hospital.' + tab) }}</RouterLink>
    </nav>

    <p v-if="notice" role="status">{{ notice }}</p>
    <form v-if="draft" class="record-form" @submit.prevent="save">
      <p v-if="formError" role="alert">{{ formError }}</p>
      <p v-if="bookingFormOpen && doctorLookupError" role="alert">{{ doctorLookupError }}</p>
      <p v-if="identityLookupFailed" role="alert">{{ t('hospital.loadError') }}</p>
      <div class="record-fields">
        <label v-if="bookingFormOpen">
          {{ t('hospital.specialization') }}
          <select v-model="specialty" required>
            <option value="">{{ t('hospital.chooseSpecialization') }}</option>
            <option v-for="item in specialties" :key="item">{{ item }}</option>
          </select>
        </label>
        <label v-for="field in formFields.filter(field => field !== 'items')" :key="field">
          {{ field === 'quantity_on_hand' && editingId ? t('hospital.restockQuantity') : fieldLabel(field) }}
          <template v-if="field === identityField">
            <input v-model="identitySearch" type="search" :aria-label="t('hospital.searchPatient')" :placeholder="t('hospital.searchPatient')" />
            <select v-model="draft[field]" required>
              <option value="">{{ t('hospital.patientName') }}</option>
              <option v-if="draft[field] && !identityOptions.some(option => option.id === draft[field])" :value="draft[field]">
                {{ records.rows.find(row => row[records.key] === editingId)?.patient_name || t('hospital.patientName') }}
              </option>
              <option v-for="option in identityOptions" :key="option.id" :value="option.id">
                {{ option.name === option.username ? option.name : option.name + ' (' + option.username + ')' }}
              </option>
            </select>
          </template>
          <select v-else-if="bookingFormOpen && field === 'doctor_id'" v-model="draft[field]" required :disabled="!specialty">
            <option value="">{{ t('hospital.chooseDoctor') }}</option>
            <option v-for="doctor in doctors" :key="doctor.id" :value="doctor.id">{{ doctor.name }}</option>
          </select>
          <input v-else-if="bookingFormOpen && field === 'scheduled_at'" v-model="draft[field]" type="datetime-local" required />
          <input v-else-if="field === 'password'" v-model="draft[field]" type="password" autocomplete="new-password" minlength="8" required />
          <select v-else-if="choices(field)" v-model="draft[field]">
            <option value="">—</option>
            <option v-for="choice in choices(field)" :key="choice">{{ choice }}</option>
          </select>
          <textarea v-else-if="['content', 'complaint', 'visit_summary', 'clinical_findings', 'care_plan', 'result_summary'].includes(field)" v-model.trim="draft[field]" />
          <input v-else v-model.trim="draft[field]" :type="['birthdate', 'expiry_date'].includes(field) ? 'date' : 'text'" />
        </label>
      </div>
      <label v-if="resource === 'prescriptions' && editingId && draft.status !== 'cancelled'">
        <input v-model="replacePrescription" type="checkbox" /> {{ t('hospital.replacePrescriptionItems') }}
      </label>
      <fieldset v-if="showPrescriptionItems && draft.status !== 'cancelled'">
        <legend>{{ t('hospital.prescription_items') }}</legend>
        <div v-for="(item, index) in prescriptionItems" :key="index" class="record-fields">
          <label>{{ t('hospital.itemId') }} <input v-model.trim="item.medication_id" required /></label>
          <label>{{ t('hospital.dosageInstruction') }} <input v-model.trim="item.dosage_instruction" required /></label>
          <label>{{ t('hospital.durationDays') }} <input v-model.number="item.duration_days" type="number" min="1" required /></label>
          <label>{{ t('hospital.quantity') }} <input v-model.number="item.quantity_prescribed" type="number" min="1" required /></label>
          <button v-if="prescriptionItems.length > 1" type="button" @click="prescriptionItems.splice(index, 1)">{{ t('hospital.removeItem') }}</button>
        </div>
        <button type="button" :disabled="prescriptionItems.length >= 100" @click="prescriptionItems.push(newPrescriptionItem())">{{ t('hospital.addItem') }}</button>
      </fieldset>
      <fieldset v-if="resource === 'invoices'">
        <legend>{{ t('hospital.invoice_items') }}</legend>
        <div v-for="(item, index) in invoiceItems" :key="index" class="record-fields">
          <label>{{ t('hospital.itemType') }}
            <select v-model="item.item_type"><option value="service">Service</option><option value="medication">Medication</option></select>
          </label>
          <label>{{ t('hospital.itemId') }} <input v-model.trim="item.itemId" required /></label>
          <label>{{ t('hospital.quantity') }} <input v-model.number="item.quantity" type="number" min="1" required /></label>
          <button v-if="invoiceItems.length > 1" type="button" @click="invoiceItems.splice(index, 1)">{{ t('hospital.removeItem') }}</button>
        </div>
        <button type="button" :disabled="invoiceItems.length >= 100" @click="invoiceItems.push(newInvoiceItem())">{{ t('hospital.addItem') }}</button>
      </fieldset>
      <button :disabled="saving || (bookingFormOpen && !draft.doctor_id)" type="submit">{{ t('hospital.save') }}</button>
      <button :disabled="saving" type="button" @click="draft = null">{{ t('hospital.cancel') }}</button>
    </form>
    <p v-if="loading" role="status">{{ t('hospital.loading') }}</p>
    <p v-else-if="failed" role="alert">{{ t('hospital.loadError') }}</p>
    <template v-else-if="records">
      <p v-if="!records.rows.length" role="status">{{ t('hospital.empty') }}</p>
      <div v-else class="records-table" tabindex="0" role="region" :aria-label="t('hospital.' + resource)">
        <table>
          <thead>
            <tr><th v-for="field in visibleFields" :key="field" scope="col">{{ fieldLabel(field) }}</th>
              <th v-if="records.actions.includes('update')" scope="col">{{ t('hospital.edit') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in records.rows" :key="row[records.key]">
              <td v-for="field in visibleFields" :key="field">
                <button v-if="field === 'patient_name' && isEmr && !historyPatient && row.emr_patient_id && row.patient_name"
                  type="button" @click="showHistory(row.emr_patient_id)">{{ row.patient_name }}</button>
                <template v-else>{{ displayCell(row, field) }}</template>
              </td>
              <td v-if="records.actions.includes('update')">
                <button v-if="resource !== 'prescriptions' || row.status === 'pending'" type="button" @click="openForm(row)">{{ t('hospital.edit') }}</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <nav v-if="page > 1 || records.count > records.pageSize" class="pagination" :aria-label="t('hospital.pagination')">
        <button type="button" :disabled="page === 1" @click="page--">{{ t('hospital.previous') }}</button>
        <span>{{ page }} / {{ Math.max(1, Math.ceil(records.count / records.pageSize)) }}</span>
        <button type="button" :disabled="page * records.pageSize >= records.count" @click="page++">{{ t('hospital.next') }}</button>
      </nav>
    </template>
  </main>
</template>

<style scoped>
.records-page { margin-left: 240px; min-width: 0; padding: 24px; }
.records-page.collapsed { margin-left: 60px; }
header, .pagination { display: flex; align-items: center; gap: 12px; }
.history-nav { flex-wrap: wrap; margin-bottom: 16px; }
header, .records-table { margin-bottom: 16px; }
.records-table { overflow-x: auto; border: 1px solid var(--border-color); border-radius: 8px; }
table { width: 100%; border-collapse: collapse; }
th, td { padding: 10px 12px; text-align: left; border-bottom: 1px solid var(--border-color); }
th { white-space: nowrap; text-transform: capitalize; }
td { min-width: 96px; overflow-wrap: anywhere; }
button { padding: 6px 12px; border: 1px solid var(--border-color); border-radius: 6px; color: var(--text-primary); background: transparent; cursor: pointer; }
button:disabled { opacity: .5; cursor: default; }
.record-form { padding: 16px; margin-bottom: 16px; border: 1px solid var(--border-color); border-radius: 8px; }
.record-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; margin-bottom: 12px; }
.record-fields label { display: grid; gap: 4px; }
.record-fields input, .record-fields select, .record-fields textarea { width: 100%; }
.menu-toggle { display: none; }
@media (max-width: 768px) {
  .records-page, .records-page.collapsed { margin-left: 0; padding: 16px; }
  .menu-toggle { display: inline-block; }
}
</style>
