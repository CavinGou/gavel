<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Archive, Megaphone, Plus, RefreshCw, Send, X } from '@lucide/vue'
import {
  adminApi,
  errorMessage,
  isUnauthorized,
  type AdminAccount,
  type Announcement,
} from '../api'
import { dateTime } from '../format'

const props = defineProps<{ admin: AdminAccount }>()
const emit = defineEmits<{ unauthorized: [] }>()
const loading = ref(true)
const error = ref('')
const items = ref<Announcement[]>([])
const modalOpen = ref(false)
const busy = ref(false)
const canWrite = computed(() => props.admin.permissions.includes('announcements:write'))
const form = ref({
  title: '',
  body: '',
  level: 'info' as Announcement['level'],
  status: 'published' as Announcement['status'],
  startsAt: '',
  endsAt: '',
  reason: '',
})

async function load() {
  loading.value = true
  error.value = ''
  try {
    items.value = (await adminApi.getAnnouncements()).items
  } catch (caught) {
    if (isUnauthorized(caught)) emit('unauthorized')
    else error.value = errorMessage(caught)
  } finally {
    loading.value = false
  }
}

function openCreate() {
  form.value = { title: '', body: '', level: 'info', status: 'published', startsAt: '', endsAt: '', reason: '' }
  modalOpen.value = true
}

async function create() {
  busy.value = true
  error.value = ''
  try {
    await adminApi.createAnnouncement({
      title: form.value.title,
      body: form.value.body,
      level: form.value.level,
      status: form.value.status,
      startsAt: form.value.startsAt ? new Date(form.value.startsAt).getTime() : Date.now(),
      endsAt: form.value.endsAt ? new Date(form.value.endsAt).getTime() : null,
      reason: form.value.reason,
    })
    modalOpen.value = false
    await load()
  } catch (caught) {
    if (isUnauthorized(caught)) emit('unauthorized')
    else error.value = errorMessage(caught)
  } finally {
    busy.value = false
  }
}

async function setStatus(item: Announcement, status: Announcement['status']) {
  busy.value = true
  error.value = ''
  try {
    await adminApi.updateAnnouncement(item.id, { status, reason: `公告状态调整：${status}` })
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
      <h2>公告管理</h2>
      <p>管理面向玩家的公告草稿、发布时间和状态</p>
    </div>
    <div class="page-actions">
      <button class="button small" @click="load"><RefreshCw />刷新</button>
      <button v-if="canWrite" class="button primary" @click="openCreate"><Plus />新建公告</button>
    </div>
  </div>

  <div v-if="error" class="notice error">{{ error }}</div>
  <div v-if="loading" class="loading-state"><div class="spinner"></div></div>
  <div v-else-if="items.length" class="content-grid">
    <article v-for="item in items" :key="item.id" class="content-card">
      <div class="content-card-head">
        <div>
          <span class="status-pill" :class="item.status">{{ item.status }}</span>
          <span class="status-pill" :class="item.level" style="margin-left: 5px">{{ item.level }}</span>
          <h3 style="margin-top: 9px">{{ item.title }}</h3>
        </div>
        <Megaphone style="width: 18px; color: var(--admin-warm)" />
      </div>
      <p>{{ item.body }}</p>
      <div class="content-meta">
        <span>开始 {{ dateTime(item.startsAt) }}</span>
        <span>结束 {{ dateTime(item.endsAt) }}</span>
        <span>{{ item.id }}</span>
      </div>
      <div v-if="canWrite" class="form-actions">
        <button v-if="item.status !== 'published'" class="button small" :disabled="busy" @click="setStatus(item, 'published')">
          <Send />发布
        </button>
        <button v-if="item.status !== 'archived'" class="button small" :disabled="busy" @click="setStatus(item, 'archived')">
          <Archive />归档
        </button>
      </div>
    </article>
  </div>
  <div v-else class="panel empty-state">暂无公告</div>

  <div v-if="modalOpen" class="modal-backdrop" @click.self="modalOpen = false">
    <form class="modal" @submit.prevent="create">
      <div class="modal-head">
        <h3>新建公告</h3>
        <button class="icon-button" type="button" title="关闭" aria-label="关闭" @click="modalOpen = false"><X /></button>
      </div>
      <div class="modal-body">
        <div class="form-grid">
          <div class="field full">
            <label for="announcement-title">标题</label>
            <input id="announcement-title" v-model="form.title" maxlength="120" required />
          </div>
          <div class="field full">
            <label for="announcement-body">正文</label>
            <textarea id="announcement-body" v-model="form.body" maxlength="5000" required></textarea>
          </div>
          <div class="field">
            <label for="announcement-level">级别</label>
            <select id="announcement-level" v-model="form.level">
              <option value="info">信息</option>
              <option value="warning">警告</option>
              <option value="critical">重要</option>
            </select>
          </div>
          <div class="field">
            <label for="announcement-status">状态</label>
            <select id="announcement-status" v-model="form.status">
              <option value="draft">草稿</option>
              <option value="published">发布</option>
              <option value="archived">归档</option>
            </select>
          </div>
          <div class="field">
            <label for="announcement-start">开始时间</label>
            <input id="announcement-start" v-model="form.startsAt" type="datetime-local" />
          </div>
          <div class="field">
            <label for="announcement-end">结束时间</label>
            <input id="announcement-end" v-model="form.endsAt" type="datetime-local" />
          </div>
          <div class="field full">
            <label for="announcement-reason">操作原因</label>
            <input id="announcement-reason" v-model="form.reason" placeholder="选填" />
          </div>
        </div>
        <div class="form-actions">
          <button class="button" type="button" @click="modalOpen = false">取消</button>
          <button class="button primary" type="submit" :disabled="busy">{{ busy ? '保存中' : '保存公告' }}</button>
        </div>
      </div>
    </form>
  </div>
</template>
