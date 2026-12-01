<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Plus, RefreshCw, X } from '@lucide/vue'
import {
  adminApi,
  errorMessage,
  isUnauthorized,
  type AdminAccount,
} from '../api'
import { dateTime } from '../format'

const props = defineProps<{ admin: AdminAccount }>()
const emit = defineEmits<{ unauthorized: [] }>()
const loading = ref(true)
const error = ref('')
const admins = ref<AdminAccount[]>([])
const modalOpen = ref(false)
const busy = ref(false)
const canWrite = computed(() => props.admin.permissions.includes('admins:write'))
const form = ref({
  username: '',
  displayName: '',
  password: '',
  reason: '',
})

async function load() {
  loading.value = true
  error.value = ''
  try {
    const response = await adminApi.getAdmins()
    admins.value = response.items
  } catch (caught) {
    if (isUnauthorized(caught)) emit('unauthorized')
    else error.value = errorMessage(caught)
  } finally {
    loading.value = false
  }
}

function openCreate() {
  form.value = {
    username: '',
    displayName: '',
    password: '',
    reason: '',
  }
  modalOpen.value = true
}

async function create() {
  busy.value = true
  error.value = ''
  try {
    await adminApi.createAdmin({ ...form.value })
    modalOpen.value = false
    await load()
  } catch (caught) {
    if (isUnauthorized(caught)) emit('unauthorized')
    else error.value = errorMessage(caught)
  } finally {
    busy.value = false
  }
}

async function toggleStatus(account: AdminAccount) {
  busy.value = true
  error.value = ''
  try {
    await adminApi.updateAdmin(account.id, {
      status: account.status === 'active' ? 'disabled' : 'active',
      reason: account.status === 'active' ? '停用管理员账号' : '恢复管理员账号',
    })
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
      <h2>管理员</h2>
      <p>所有管理员均为超级管理员，账号变更会写入审计</p>
    </div>
    <div class="page-actions">
      <button class="button small" @click="load"><RefreshCw />刷新</button>
      <button v-if="canWrite" class="button primary" @click="openCreate"><Plus />新增管理员</button>
    </div>
  </div>

  <div v-if="error" class="notice error">{{ error }}</div>
  <div v-if="loading" class="loading-state"><div class="spinner"></div></div>
  <template v-else>
    <section class="panel">
      <div class="panel-head">
        <h3>管理员账号</h3>
        <span class="faint">{{ admins.length }} 个账号</span>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>管理员</th>
              <th>角色</th>
              <th>状态</th>
              <th>最近登录</th>
              <th>创建时间</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="account in admins" :key="account.id">
              <td>
                <strong>{{ account.displayName }}</strong>
                <div class="mono faint">{{ account.username }} · {{ account.id }}</div>
              </td>
              <td><span class="status-pill success">超级管理员</span></td>
              <td><span class="status-pill" :class="account.status">{{ account.status }}</span></td>
              <td class="muted">{{ dateTime(account.lastLoginAt) }}</td>
              <td class="muted">{{ dateTime(account.createdAt) }}</td>
              <td>
                <button
                  v-if="canWrite && account.id !== admin.id"
                  class="button small"
                  :class="{ danger: account.status === 'active' }"
                  :disabled="busy"
                  @click="toggleStatus(account)"
                >
                  {{ account.status === 'active' ? '停用' : '启用' }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

  </template>

  <div v-if="modalOpen" class="modal-backdrop" @click.self="modalOpen = false">
    <form class="modal" @submit.prevent="create">
      <div class="modal-head">
        <h3>新增管理员</h3>
        <button class="icon-button" type="button" title="关闭" aria-label="关闭" @click="modalOpen = false"><X /></button>
      </div>
      <div class="modal-body">
        <div class="form-grid">
          <div class="field">
            <label for="new-admin-username">登录账号</label>
            <input id="new-admin-username" v-model="form.username" autocomplete="off" required />
          </div>
          <div class="field">
            <label for="new-admin-name">显示名称</label>
            <input id="new-admin-name" v-model="form.displayName" required />
          </div>
          <div class="field">
            <label for="new-admin-password">初始密码</label>
            <input id="new-admin-password" v-model="form.password" type="password" autocomplete="new-password" minlength="8" required />
          </div>
          <div class="field full">
            <label for="new-admin-reason">创建原因</label>
            <input id="new-admin-reason" v-model="form.reason" placeholder="例如：新运营人员入职" />
          </div>
        </div>
        <div class="form-actions">
          <button class="button" type="button" @click="modalOpen = false">取消</button>
          <button class="button primary" type="submit" :disabled="busy">{{ busy ? '创建中' : '创建管理员' }}</button>
        </div>
      </div>
    </form>
  </div>
</template>
