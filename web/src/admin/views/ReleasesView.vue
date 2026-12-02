<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Ban, PackageCheck, Plus, RefreshCw, Send, X } from '@lucide/vue'
import {
  adminApi,
  errorMessage,
  isUnauthorized,
  type AdminAccount,
  type Release,
} from '../api'
import { dateTime } from '../format'

const props = defineProps<{ admin: AdminAccount }>()
const emit = defineEmits<{ unauthorized: [] }>()
const loading = ref(true)
const error = ref('')
const items = ref<Release[]>([])
const modalOpen = ref(false)
const busy = ref(false)
const canWrite = computed(() => props.admin.permissions.includes('releases:write'))
const form = ref({
  channel: 'apk' as Release['channel'],
  version: '',
  status: 'draft' as Release['status'],
  url: '',
  checksum: '',
  notes: '',
  mandatory: false,
  reason: '',
})

async function load() {
  loading.value = true
  error.value = ''
  try {
    items.value = (await adminApi.getReleases()).items
  } catch (caught) {
    if (isUnauthorized(caught)) emit('unauthorized')
    else error.value = errorMessage(caught)
  } finally {
    loading.value = false
  }
}

function openCreate() {
  form.value = {
    channel: 'apk',
    version: '',
    status: 'draft',
    url: '',
    checksum: '',
    notes: '',
    mandatory: false,
    reason: '',
  }
  modalOpen.value = true
}

async function create() {
  busy.value = true
  error.value = ''
  try {
    await adminApi.createRelease({ ...form.value })
    modalOpen.value = false
    await load()
  } catch (caught) {
    if (isUnauthorized(caught)) emit('unauthorized')
    else error.value = errorMessage(caught)
  } finally {
    busy.value = false
  }
}

async function setStatus(item: Release, status: Release['status']) {
  busy.value = true
  error.value = ''
  try {
    await adminApi.updateRelease(item.id, { status, reason: `版本状态调整：${status}` })
    await load()
  } catch (caught) {
    if (isUnauthorized(caught)) emit('unauthorized')
    else error.value = errorMessage(caught)
  } finally {
    busy.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="page-head">
    <div>
      <h2>APK / PWA 版本发布</h2>
      <p>维护版本状态、下载地址、校验值和强制更新标记</p>
    </div>
    <div class="page-actions">
      <button class="button small" @click="load"><RefreshCw />刷新</button>
      <button v-if="canWrite" class="button primary" @click="openCreate"><Plus />新增版本</button>
    </div>
  </div>

  <div v-if="error" class="notice error">{{ error }}</div>
  <div v-if="loading" class="loading-state"><div class="spinner"></div></div>
  <div v-else-if="items.length" class="content-grid">
    <article v-for="item in items" :key="item.id" class="content-card">
      <div class="content-card-head">
        <div>
          <span class="status-pill" :class="item.status">{{ item.status }}</span>
          <span class="status-pill" style="margin-left: 5px">{{ item.channel.toUpperCase() }}</span>
          <h3 style="margin-top: 9px">{{ item.version }}</h3>
        </div>
        <PackageCheck style="width: 18px; color: var(--admin-accent)" />
      </div>
      <p>{{ item.notes || '无版本说明' }}</p>
      <div class="content-meta">
        <span>{{ item.mandatory ? '强制更新' : '普通更新' }}</span>
        <span>发布 {{ dateTime(item.publishedAt) }}</span>
        <a :href="item.url" target="_blank" rel="noreferrer">{{ item.url }}</a>
      </div>
      <div v-if="canWrite" class="form-actions">
        <button v-if="item.status !== 'published'" class="button small" :disabled="busy" @click="setStatus(item, 'published')">
          <Send />发布
        </button>
        <button v-if="item.status !== 'revoked'" class="button small danger" :disabled="busy" @click="setStatus(item, 'revoked')">
          <Ban />撤销
        </button>
      </div>
    </article>
  </div>
  <div v-else class="panel empty-state">暂无版本记录</div>

  <div v-if="modalOpen" class="modal-backdrop" @click.self="modalOpen = false">
    <form class="modal" @submit.prevent="create">
      <div class="modal-head">
        <h3>新增版本记录</h3>
        <button class="icon-button" type="button" title="关闭" aria-label="关闭" @click="modalOpen = false"><X /></button>
      </div>
      <div class="modal-body">
        <div class="form-grid">
          <div class="field">
            <label for="release-channel">渠道</label>
            <select id="release-channel" v-model="form.channel">
              <option value="apk">Android APK</option>
              <option value="pwa">PWA</option>
            </select>
          </div>
          <div class="field">
            <label for="release-version">版本号</label>
            <input id="release-version" v-model="form.version" placeholder="例如 1.0.2" required />
          </div>
          <div class="field full">
            <label for="release-url">发布地址</label>
            <input id="release-url" v-model="form.url" placeholder="https://pmq.cavingou.top/app/..." required />
          </div>
          <div class="field full">
            <label for="release-checksum">校验值</label>
            <input id="release-checksum" v-model="form.checksum" placeholder="SHA-256，可选" />
          </div>
          <div class="field">
            <label for="release-status">状态</label>
            <select id="release-status" v-model="form.status">
              <option value="draft">草稿</option>
              <option value="published">发布</option>
              <option value="revoked">撤销</option>
            </select>
          </div>
          <div class="field">
            <label for="release-mandatory">更新策略</label>
            <select id="release-mandatory" v-model="form.mandatory">
              <option :value="false">普通更新</option>
              <option :value="true">强制更新</option>
            </select>
          </div>
          <div class="field full">
            <label for="release-notes">版本说明</label>
            <textarea id="release-notes" v-model="form.notes"></textarea>
          </div>
          <div class="field full">
            <label for="release-reason">操作原因</label>
            <input id="release-reason" v-model="form.reason" placeholder="选填" />
          </div>
        </div>
        <div class="form-actions">
          <button class="button" type="button" @click="modalOpen = false">取消</button>
          <button class="button primary" type="submit" :disabled="busy">{{ busy ? '保存中' : '保存版本' }}</button>
        </div>
      </div>
    </form>
  </div>
</template>
