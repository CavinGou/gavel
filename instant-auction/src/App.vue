<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  BookOpenText,
  Coins,
  Gavel,
  HandCoins,
  House,
  Megaphone,
  Warehouse,
  X,
} from '@lucide/vue'
import { useRealPlayerStore } from './stores/realPlayerStore'
import { useMultiplayerStore } from './stores/multiplayerStore'
import { formatMoney } from './utils/format'
import { homeBgUrl } from './data/officialArt'
import AccountCard from './components/AccountCard.vue'
import { loadPlatformBootstrap, type PlatformAnnouncement } from './services/platformApi'

const player = useRealPlayerStore()
const multiplayer = useMultiplayerStore()
const authResolved = ref(false)
const isAuthenticated = computed(() => Boolean(multiplayer.account))
const activeAnnouncement = ref<PlatformAnnouncement | null>(null)
const dismissedAnnouncement = ref('')
const currentPassword = ref('')
const newPassword = ref('')
const confirmPassword = ref('')
const passwordBusy = ref(false)
const passwordError = ref('')
const mustChangePassword = computed(() => Boolean(multiplayer.account?.mustChangePassword))

const visibleAnnouncement = computed(() => (
  activeAnnouncement.value && activeAnnouncement.value.id !== dismissedAnnouncement.value
    ? activeAnnouncement.value
    : null
))

async function loadAnnouncements() {
  if (!isAuthenticated.value) return
  const config = await loadPlatformBootstrap()
  if (!config?.announcements.length) {
    activeAnnouncement.value = null
    return
  }
  const priority = { critical: 3, warning: 2, info: 1 }
  activeAnnouncement.value = [...config.announcements]
    .sort((left, right) => priority[right.level] - priority[left.level])[0] ?? null
  const dismissed = localStorage.getItem('gavel-dismissed-announcement') || ''
  if (activeAnnouncement.value?.id === dismissed) dismissedAnnouncement.value = dismissed
}

function dismissAnnouncement() {
  if (!activeAnnouncement.value) return
  dismissedAnnouncement.value = activeAnnouncement.value.id
  try {
    localStorage.setItem('gavel-dismissed-announcement', activeAnnouncement.value.id)
  } catch {
    // Ignore unavailable local storage.
  }
}

function changeForcedPassword() {
  passwordError.value = ''
  if (!currentPassword.value) {
    passwordError.value = '请输入临时密码。'
    return
  }
  if (newPassword.value.length < 6) {
    passwordError.value = '新密码至少需要 6 位。'
    return
  }
  if (newPassword.value !== confirmPassword.value) {
    passwordError.value = '两次输入的新密码不一致。'
    return
  }
  if (newPassword.value === currentPassword.value) {
    passwordError.value = '新密码不能与临时密码相同。'
    return
  }
  passwordBusy.value = true
  multiplayer.changePassword(currentPassword.value, newPassword.value)
}

onMounted(async () => {
  try {
    await multiplayer.connect()
  } catch {
    // The account form remains available if the room service is temporarily offline.
  } finally {
    authResolved.value = true
  }
})

watch(isAuthenticated, (authenticated) => {
  if (authenticated) void loadAnnouncements()
}, { immediate: true })

watch(
  () => multiplayer.account?.mustChangePassword,
  (required) => {
    if (!required) {
      passwordBusy.value = false
      currentPassword.value = ''
      newPassword.value = ''
      confirmPassword.value = ''
      passwordError.value = ''
    }
  },
)

watch(
  () => multiplayer.error,
  (message) => {
    if (!passwordBusy.value || !message) return
    passwordBusy.value = false
    passwordError.value = message
    multiplayer.clearError()
  },
)
</script>

<template>
  <div class="app-shell" :class="{ 'auth-shell': !isAuthenticated }">
    <header v-if="isAuthenticated" class="topbar">
      <RouterLink class="brand" to="/" aria-label="即刻落槌首页">
        <span class="brand-seal"><Gavel /></span>
        <span class="brand-copy">
          <b>即刻落槌</b>
        </span>
      </RouterLink>

      <nav class="navlinks" aria-label="主导航">
        <RouterLink class="navlink" to="/">
          <House />
          <span>大厅</span>
        </RouterLink>
        <RouterLink class="navlink" to="/rooms">
          <Gavel />
          <span>开始竞拍</span>
        </RouterLink>
        <RouterLink class="navlink" to="/book">
          <BookOpenText />
          <span>藏品图鉴</span>
        </RouterLink>
        <RouterLink class="navlink" to="/warehouse">
          <Warehouse />
          <span>藏品仓库</span>
        </RouterLink>
      </nav>

      <div class="topbar-meta">
        <button
          class="low-income-chip"
          :class="{ available: player.canClaimLowIncome }"
          :disabled="!player.canClaimLowIncome"
          :title="player.canClaimLowIncome ? '额度低于 10 万，可领取 20 万低保金' : `当前额度不低于 10 万或今日已领 ${player.lowIncomeClaimsToday}/5 次`"
          @click="player.claimDaily()"
        >
          <HandCoins />
          <span class="low-income-label">补给金 +20万</span>
          <span class="low-income-count">{{ player.lowIncomeClaimsToday }}/5</span>
        </button>
        <span class="money-chip">
          <Coins />
          <b>{{ formatMoney(player.currency) }}</b>
          <span class="unit">金贝铢</span>
        </span>
      </div>
    </header>

    <aside v-if="isAuthenticated && visibleAnnouncement" class="announcement-bar" :class="visibleAnnouncement.level">
      <Megaphone />
      <strong>{{ visibleAnnouncement.title }}</strong>
      <span>{{ visibleAnnouncement.body }}</span>
      <button aria-label="关闭公告" title="关闭公告" @click="dismissAnnouncement"><X /></button>
    </aside>

    <main>
      <div v-if="!authResolved && !isAuthenticated" class="auth-loading">
        正在验证账户...
      </div>
      <div
        v-else-if="!isAuthenticated"
        class="auth-gate auth-gate-compact"
        :style="{ backgroundImage: `linear-gradient(90deg, rgba(6,6,8,.82), rgba(6,6,8,.55)), url(${homeBgUrl()})` }"
      >
        <section class="auth-panel">
          <div class="auth-panel-head">
            <span class="brand-seal"><Gavel /></span>
            <div>
              <b>即刻落槌</b>
              <small>登录以同步资产、库存与竞拍记录</small>
            </div>
          </div>
          <AccountCard />
          <p v-if="multiplayer.error" class="auth-server-error">{{ multiplayer.error }}</p>
        </section>
      </div>
      <RouterView v-else />
    </main>
  </div>

  <div class="rotate-gate" role="dialog" aria-modal="true" aria-label="请横屏游玩">
    <div class="rotate-card">
      <div class="rotate-phone" aria-hidden="true"></div>
      <h2>请横屏游玩</h2>
      <p>「即刻落槌」按横屏拍卖大厅设计，旋转设备即可继续。</p>
      <p class="rotate-hint">若设备已横放但仍看到此提示，请关闭系统方向锁定后刷新页面。</p>
    </div>
  </div>

  <div v-if="mustChangePassword" class="password-gate" role="dialog" aria-modal="true" aria-label="修改临时密码">
    <form class="password-gate-card" @submit.prevent="changeForcedPassword">
      <span class="brand-seal"><Gavel /></span>
      <h2>修改临时密码</h2>
      <p>管理员已重置你的登录密码。修改完成前不能进入拍场。</p>
      <label>
        <span>临时密码</span>
        <input v-model="currentPassword" type="password" autocomplete="current-password" />
      </label>
      <label>
        <span>新密码</span>
        <input v-model="newPassword" type="password" autocomplete="new-password" minlength="6" />
      </label>
      <label>
        <span>确认新密码</span>
        <input v-model="confirmPassword" type="password" autocomplete="new-password" minlength="6" />
      </label>
      <div v-if="passwordError" class="auth-server-error">{{ passwordError }}</div>
      <button class="btn btn-primary btn-block" type="submit" :disabled="passwordBusy">
        {{ passwordBusy ? '正在修改...' : '保存新密码' }}
      </button>
    </form>
  </div>
</template>
