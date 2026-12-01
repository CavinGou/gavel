<script setup lang="ts">
import { computed, markRaw, onMounted, ref } from 'vue'
import {
  BadgeCheck,
  Coins,
  Database,
  Gavel,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  PackageCheck,
  PackageSearch,
  RadioTower,
  ReceiptText,
  RefreshCw,
  ScrollText,
  ShieldCheck,
  Users,
  X,
} from '@lucide/vue'
import { adminApi, errorMessage, isUnauthorized, type AdminAccount, type Permission } from './api'
import DashboardView from './views/DashboardView.vue'
import UsersView from './views/UsersView.vue'
import RoomsView from './views/RoomsView.vue'
import SettlementsView from './views/SettlementsView.vue'
import LedgerView from './views/LedgerView.vue'
import AnnouncementsView from './views/AnnouncementsView.vue'
import ContentView from './views/ContentView.vue'
import ReleasesView from './views/ReleasesView.vue'
import AdminsView from './views/AdminsView.vue'
import AuditView from './views/AuditView.vue'
import SystemView from './views/SystemView.vue'

type Section = 'dashboard' | 'users' | 'rooms' | 'settlements' | 'ledger' | 'content' | 'announcements' | 'releases' | 'admins' | 'audit' | 'system'

const sections: Array<{
  key: Section
  label: string
  group: string
  icon: typeof LayoutDashboard
  permission: Permission
  component: ReturnType<typeof markRaw>
}> = [
  { key: 'dashboard', label: '数据看板', group: '概览', icon: LayoutDashboard, permission: 'dashboard:read', component: markRaw(DashboardView) },
  { key: 'users', label: '用户与资产', group: '业务', icon: Users, permission: 'users:read', component: markRaw(UsersView) },
  { key: 'rooms', label: '对局监控', group: '业务', icon: RadioTower, permission: 'rooms:read', component: markRaw(RoomsView) },
  { key: 'settlements', label: '结算查询', group: '业务', icon: ReceiptText, permission: 'settlements:read', component: markRaw(SettlementsView) },
  { key: 'ledger', label: '全局资产流水', group: '业务', icon: Coins, permission: 'assets:read', component: markRaw(LedgerView) },
  { key: 'content', label: '内容管理', group: '内容', icon: PackageSearch, permission: 'content:read', component: markRaw(ContentView) },
  { key: 'announcements', label: '公告管理', group: '内容', icon: Megaphone, permission: 'announcements:read', component: markRaw(AnnouncementsView) },
  { key: 'releases', label: '版本发布', group: '内容', icon: PackageCheck, permission: 'releases:read', component: markRaw(ReleasesView) },
  { key: 'admins', label: '管理员', group: '系统', icon: ShieldCheck, permission: 'admins:read', component: markRaw(AdminsView) },
  { key: 'audit', label: '操作审计', group: '系统', icon: ScrollText, permission: 'audit:read', component: markRaw(AuditView) },
  { key: 'system', label: '系统维护', group: '系统', icon: Database, permission: 'system:read', component: markRaw(SystemView) },
]

const admin = ref<AdminAccount | null>(null)
const active = ref<Section>('dashboard')
const loading = ref(true)
const loginBusy = ref(false)
const loginError = ref('')
const username = ref('')
const password = ref('')
const initialized = ref(true)
const mobileOpen = ref(false)
const refreshKey = ref(0)
const passwordOpen = ref(false)
const passwordBusy = ref(false)
const passwordError = ref('')
const passwordSuccess = ref('')
const currentPassword = ref('')
const nextPassword = ref('')

const availableSections = computed(() => {
  const permissions = new Set(admin.value?.permissions || [])
  return sections.filter((section) => permissions.has(section.permission))
})

const activeSection = computed(() => (
  availableSections.value.find((section) => section.key === active.value)
  || availableSections.value[0]
  || sections[0]
))

const groupedSections = computed(() => {
  const groups = new Map<string, typeof sections>()
  for (const section of availableSections.value) {
    groups.set(section.group, [...(groups.get(section.group) || []), section])
  }
  return [...groups.entries()]
})

async function restore() {
  loading.value = true
  try {
    admin.value = await adminApi.restoreSession()
    if (!availableSections.value.some((section) => section.key === active.value)) {
      active.value = availableSections.value[0]?.key || 'dashboard'
    }
  } catch (error) {
    if (!isUnauthorized(error)) loginError.value = errorMessage(error)
    try {
      initialized.value = (await adminApi.bootstrapStatus()).initialized
    } catch {
      initialized.value = false
    }
  } finally {
    loading.value = false
  }
}

async function login() {
  if (!username.value.trim() || !password.value) {
    loginError.value = '请输入管理员账号和密码。'
    return
  }
  loginBusy.value = true
  loginError.value = ''
  try {
    admin.value = await adminApi.login(username.value.trim(), password.value)
    password.value = ''
    if (!availableSections.value.some((section) => section.key === active.value)) {
      active.value = availableSections.value[0]?.key || 'dashboard'
    }
  } catch (error) {
    loginError.value = errorMessage(error)
  } finally {
    loginBusy.value = false
  }
}

function choose(section: Section) {
  active.value = section
  mobileOpen.value = false
  refreshKey.value += 1
}

function refresh() {
  refreshKey.value += 1
}

async function logout() {
  try {
    await adminApi.logout()
  } catch {
    // Clear the local UI even if the session already expired.
  }
  admin.value = null
  password.value = ''
}

function openPassword() {
  currentPassword.value = ''
  nextPassword.value = ''
  passwordError.value = ''
  passwordSuccess.value = ''
  passwordOpen.value = true
}

async function changePassword() {
  if (nextPassword.value.length < 8) {
    passwordError.value = '新密码至少需要 8 位。'
    return
  }
  passwordBusy.value = true
  passwordError.value = ''
  try {
    await adminApi.changePassword(currentPassword.value, nextPassword.value)
    passwordSuccess.value = '密码已修改，其他设备上的后台会话已失效。'
    currentPassword.value = ''
    nextPassword.value = ''
  } catch (error) {
    passwordError.value = errorMessage(error)
  } finally {
    passwordBusy.value = false
  }
}

function expireSession() {
  admin.value = null
  loginError.value = '登录已过期，请重新登录。'
}

onMounted(restore)
</script>

<template>
  <div v-if="loading" class="login-page">
    <div class="spinner" aria-label="正在验证管理员会话"></div>
  </div>

  <div v-else-if="!admin" class="login-page">
    <section class="login-panel">
      <div class="login-brand">
        <span class="admin-brand-mark"><Gavel /></span>
        <div>
          <h1>即刻落槌后台</h1>
          <p>内部运营与审计入口</p>
        </div>
      </div>
      <form class="login-form" @submit.prevent="login">
        <div class="field">
          <label for="admin-username">管理员账号</label>
          <input id="admin-username" v-model="username" autocomplete="username" placeholder="输入管理员账号" />
        </div>
        <div class="field">
          <label for="admin-password">密码</label>
          <input id="admin-password" v-model="password" type="password" autocomplete="current-password" placeholder="输入密码" />
        </div>
        <div v-if="loginError" class="notice error">{{ loginError }}</div>
        <div v-else-if="!initialized" class="notice error">后台尚未初始化管理员，请先在服务器执行引导脚本。</div>
        <button class="button primary" type="submit" :disabled="loginBusy || !initialized">
          <BadgeCheck />
          {{ loginBusy ? '正在登录' : '进入后台' }}
        </button>
      </form>
      <div class="login-meta">仅限授权管理员访问，所有操作均记录审计日志</div>
    </section>
  </div>

  <div v-else class="admin-shell">
    <aside class="admin-sidebar" :class="{ open: mobileOpen }">
      <div class="admin-brand">
        <span class="admin-brand-mark"><Gavel /></span>
        <div class="admin-brand-copy">
          <strong>即刻落槌</strong>
          <span>运营管理后台</span>
        </div>
        <button class="icon-button mobile-sidebar-close" title="关闭导航" aria-label="关闭导航" @click="mobileOpen = false">
          <X />
        </button>
      </div>

      <nav class="admin-nav" aria-label="后台导航">
        <template v-for="[group, entries] in groupedSections" :key="group">
          <div class="admin-nav-group">{{ group }}</div>
          <button
            v-for="section in entries"
            :key="section.key"
            class="admin-nav-button"
            :class="{ active: active === section.key }"
            @click="choose(section.key)"
          >
            <component :is="section.icon" />
            <span>{{ section.label }}</span>
          </button>
        </template>
      </nav>

      <div class="admin-account">
        <div class="admin-account-name">
          <strong>{{ admin.displayName }}</strong>
          <span>{{ admin.roleName }} · {{ admin.username }}</span>
        </div>
        <div class="admin-account-actions">
          <button class="icon-button" title="修改密码" aria-label="修改密码" @click="openPassword">
            <KeyRound />
          </button>
          <button class="icon-button" title="退出登录" aria-label="退出登录" @click="logout">
            <LogOut />
          </button>
        </div>
      </div>
    </aside>

    <main class="admin-main">
      <header class="admin-topbar">
        <div class="admin-topbar-title">
          <button class="icon-button mobile-nav-button" title="打开导航" aria-label="打开导航" @click="mobileOpen = !mobileOpen">
            <component :is="mobileOpen ? X : Menu" />
          </button>
          <h1>{{ activeSection.label }}</h1>
          <span>INTERNAL / {{ activeSection.key.toUpperCase() }}</span>
        </div>
        <div class="admin-topbar-actions">
          <button class="icon-button" title="刷新当前页面" aria-label="刷新当前页面" @click="refresh">
            <RefreshCw />
          </button>
        </div>
      </header>

      <div class="admin-content">
        <component
          :is="activeSection.component"
          :key="`${activeSection.key}-${refreshKey}`"
          :admin="admin"
          @unauthorized="expireSession"
        />
      </div>
    </main>

    <div v-if="passwordOpen" class="modal-backdrop" @click.self="passwordOpen = false">
      <form class="modal" @submit.prevent="changePassword">
        <div class="modal-head">
          <h3>修改管理员密码</h3>
          <button class="icon-button" type="button" title="关闭" aria-label="关闭" @click="passwordOpen = false"><X /></button>
        </div>
        <div class="modal-body">
          <div class="form-grid">
            <div class="field full">
              <label for="admin-current-password">当前密码</label>
              <input id="admin-current-password" v-model="currentPassword" type="password" autocomplete="current-password" required />
            </div>
            <div class="field full">
              <label for="admin-next-password">新密码</label>
              <input id="admin-next-password" v-model="nextPassword" type="password" autocomplete="new-password" minlength="8" required />
            </div>
          </div>
          <div v-if="passwordError" class="notice error" style="margin-top: 10px">{{ passwordError }}</div>
          <div v-if="passwordSuccess" class="notice success" style="margin-top: 10px">{{ passwordSuccess }}</div>
          <div class="form-actions">
            <button class="button" type="button" @click="passwordOpen = false">关闭</button>
            <button class="button primary" type="submit" :disabled="passwordBusy">
              {{ passwordBusy ? '正在修改' : '确认修改' }}
            </button>
          </div>
        </div>
      </form>
    </div>
  </div>
</template>
