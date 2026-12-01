<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowRight, LogOut, UserRound } from '@lucide/vue'
import { useMultiplayerStore } from '../stores/multiplayerStore'

const multiplayer = useMultiplayerStore()

const mode = ref<'login' | 'register'>('login')
const username = ref('')
const password = ref('')
const registerNickname = ref('')
const nicknameDraft = ref('')
const submitting = ref(false)
const localError = ref('')
const localNotice = ref('')

const monogram = computed(() => {
  const name = multiplayer.account?.nickname || multiplayer.account?.username || ''
  return name.slice(0, 1).toUpperCase() || 'G'
})

watch(
  () => multiplayer.account?.nickname,
  (nickname) => {
    nicknameDraft.value = nickname ?? ''
    if (nickname) {
      submitting.value = false
      password.value = ''
      localError.value = ''
    }
  },
  { immediate: true },
)

watch(
  () => multiplayer.error,
  (message) => {
    if (!submitting.value || !message) return
    submitting.value = false
    localError.value = message
    multiplayer.clearError()
  },
)

watch(
  () => multiplayer.notice,
  (message) => {
    if (message) localNotice.value = message
  },
)

function submit(): void {
  localError.value = ''
  localNotice.value = ''
  const name = username.value.trim()
  if (!name) {
    localError.value = '请输入账号。'
    return
  }
  if (password.value.length < 6) {
    localError.value = '密码至少 6 位。'
    return
  }
  submitting.value = true
  if (mode.value === 'register') {
    const nickname = registerNickname.value.trim() || name
    void multiplayer.registerAccount(name, password.value, nickname).catch((error: Error) => {
      submitting.value = false
      localError.value = error.message
    })
  } else {
    void multiplayer.loginAccount(name, password.value).catch((error: Error) => {
      submitting.value = false
      localError.value = error.message
    })
  }
}

function saveNickname(): void {
  const nickname = nicknameDraft.value.trim()
  if (!nickname) {
    localError.value = '昵称不能为空。'
    return
  }
  localError.value = ''
  localNotice.value = ''
  multiplayer.renameAccount(nickname)
}

function logout(): void {
  if (!window.confirm('确定退出当前账号？')) return
  multiplayer.logoutAccount()
}
</script>

<template>
  <section class="hud-panel account-card">
    <div class="account-head">
      <h3>{{ multiplayer.account ? '账户' : '登录 / 注册' }}</h3>
      <span class="account-status" :class="{ online: multiplayer.account }">
        <span></span>
        {{ multiplayer.account ? '已登录' : '未登录' }}
      </span>
    </div>

    <template v-if="multiplayer.account">
      <div class="account-profile">
        <span class="account-monogram">{{ monogram }}</span>
        <div class="account-identity">
          <b>{{ multiplayer.account.nickname || multiplayer.account.username }}</b>
          <span>@{{ multiplayer.account.username }}</span>
        </div>
        <button type="button" class="account-icon-btn" title="退出账号" aria-label="退出账号" @click="logout">
          <LogOut />
        </button>
      </div>

      <div class="account-edit">
        <label for="account-nickname">展示昵称</label>
        <div class="account-nick-row">
          <input id="account-nickname" v-model="nicknameDraft" maxlength="12" placeholder="输入新昵称" />
          <button type="button" class="mini account-action" @click="saveNickname">保存</button>
        </div>
      </div>
    </template>

    <form v-else class="account-form" @submit.prevent="submit">
      <div class="account-tabs">
        <button type="button" :class="{ active: mode === 'login' }" @click="mode = 'login'">登录</button>
        <button type="button" :class="{ active: mode === 'register' }" @click="mode = 'register'">注册</button>
      </div>
      <label class="account-field">
        <span>账号</span>
        <input v-model="username" maxlength="16" placeholder="3-16 位账号" autocomplete="username" />
      </label>
      <label class="account-field">
        <span>密码</span>
        <input
          v-model="password"
          type="password"
          maxlength="64"
          placeholder="至少 6 位"
          :autocomplete="mode === 'register' ? 'new-password' : 'current-password'"
        />
      </label>
      <label v-if="mode === 'register'" class="account-field">
        <span>游戏昵称</span>
        <input v-model="registerNickname" maxlength="12" placeholder="可留空" autocomplete="nickname" />
      </label>
      <button type="submit" class="btn btn-primary btn-block account-submit" :disabled="submitting">
        <UserRound v-if="mode === 'login'" />
        <ArrowRight v-else />
        {{ submitting ? '处理中...' : mode === 'login' ? '进入拍场' : '创建会员档案' }}
      </button>
    </form>

    <p v-if="localError" class="account-error">{{ localError }}</p>
    <p v-else-if="localNotice" class="account-notice">{{ localNotice }}</p>
  </section>
</template>

<style scoped>
.account-card {
  padding: 15px;
  background:
    linear-gradient(150deg, rgba(228, 179, 101, 0.07), transparent 45%),
    linear-gradient(180deg, rgba(23, 22, 27, 0.97), rgba(10, 10, 13, 0.99));
}

.account-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--line);
}

.account-head h3 {
  margin: 0;
  font-family: var(--serif);
  font-size: 18px;
  font-weight: 500;
  letter-spacing: 0.08em;
}

.account-status {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--text-faint);
  font-size: 9px;
}

.account-status span {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--text-faint);
}

.account-status.online {
  color: var(--green);
}

.account-status.online span {
  background: var(--green);
  box-shadow: 0 0 8px rgba(121, 187, 164, 0.7);
}

.account-profile {
  display: grid;
  grid-template-columns: 46px minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  padding: 15px 0 12px;
}

.account-monogram {
  width: 46px;
  height: 46px;
  display: grid;
  place-items: center;
  border: 1px solid var(--line-gold);
  border-radius: 50%;
  color: var(--gold-2);
  background: rgba(228, 179, 101, 0.07);
  font-family: var(--serif);
  font-size: 22px;
}

.account-identity {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.account-identity b {
  overflow: hidden;
  color: var(--text);
  font-size: 14px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.account-identity span {
  overflow: hidden;
  color: var(--text-faint);
  font-family: var(--mono);
  font-size: 9px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.account-icon-btn {
  width: 31px;
  height: 31px;
  display: grid;
  place-items: center;
  border: 1px solid var(--line);
  border-radius: 50%;
  color: var(--text-faint);
  transition: color 0.16s ease, border-color 0.16s ease;
}

.account-icon-btn:hover {
  color: #e9a3a8;
  border-color: rgba(217, 93, 103, 0.4);
}

.account-icon-btn svg {
  width: 13px;
  height: 13px;
}

.account-edit {
  margin-top: auto;
  padding-top: 12px;
  border-top: 1px solid var(--line);
}

.account-edit label,
.account-field > span {
  display: block;
  margin-bottom: 6px;
  color: var(--text-faint);
  font-family: var(--mono);
  font-size: 8px;
  letter-spacing: 0.13em;
}

.account-nick-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.account-nick-row input {
  min-height: 36px;
}

.account-nick-row .mini {
  flex: 0 0 auto;
  min-height: 36px;
  padding: 0 13px;
}

.account-form {
  display: flex;
  flex-direction: column;
  gap: 11px;
  padding-top: 14px;
}

.account-tabs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 3px;
  padding: 3px;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: rgba(0, 0, 0, 0.18);
}

.account-tabs button {
  min-height: 32px;
  border-radius: 5px;
  color: var(--text-faint);
  font-size: 11px;
  font-weight: 700;
}

.account-tabs button.active {
  color: var(--gold-2);
  background: rgba(228, 179, 101, 0.1);
  box-shadow: inset 0 0 0 1px var(--line-gold);
}

.account-field input {
  min-height: 39px;
}

.account-submit {
  min-height: 40px;
  margin-top: 4px;
}

.account-error,
.account-notice {
  margin: 10px 0 0;
  font-size: 10px;
  line-height: 1.5;
}

.account-error {
  color: #e9a3a8;
}

.account-notice {
  color: var(--green);
}

@media (orientation: landscape) and (max-height: 520px) {
  .account-card {
    padding: 10px;
  }

  .account-head {
    padding-bottom: 7px;
  }

  .account-head h3 {
    font-size: 15px;
  }

  .account-profile {
    grid-template-columns: 34px minmax(0, 1fr) auto;
    padding: 8px 0;
  }

  .account-monogram {
    width: 34px;
    height: 34px;
    font-size: 17px;
  }

  .account-edit {
    padding-top: 7px;
  }

  .account-nick-row input,
  .account-nick-row .mini {
    min-height: 30px;
  }

  .account-form {
    gap: 7px;
    padding-top: 8px;
  }
}
</style>
