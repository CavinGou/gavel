<template>
  <view class="app-shell">
    <web-view
      v-if="webUrl"
      :key="webviewKey"
      class="app-webview"
      :src="webUrl"
      @load="handleWebviewLoad"
      @error="handleWebviewError"
    />

    <view v-if="showLaunchLayer" class="launch-layer">
      <view class="launch-card">
        <image class="launch-icon" src="/static/icons/icon-192.png" mode="aspectFit" />
        <text class="launch-title">即刻落槌</text>
        <text v-if="failed" class="launch-message">连接失败，请检查网络后重试。</text>
        <text v-else-if="slow" class="launch-message">网络较慢，正在继续连接…</text>
        <text v-else class="launch-message">正在进入拍卖会场…</text>
        <button v-if="failed" class="retry-button" @click="retryWebview">重新连接</button>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { onBackPress, onHide, onShow } from '@dcloudio/uni-app'

const APP_URL = 'https://pmq.cavingou.top/?source=android-apk'
const CURRENT_VERSION_CODE = 2
const UPDATE_URL = 'https://pmq.cavingou.top/app/update.json'

const webUrl = ref('')
const webviewKey = ref(0)
const loading = ref(true)
const failed = ref(false)
const slow = ref(false)
const online = ref(true)
let slowTimer: ReturnType<typeof setTimeout> | null = null
let loadFallbackTimer: ReturnType<typeof setTimeout> | null = null
let updateChecked = false

const showLaunchLayer = computed(() => loading.value || failed.value)

function clearSlowTimer() {
  if (slowTimer) {
    clearTimeout(slowTimer)
    slowTimer = null
  }
}

function clearLoadFallbackTimer() {
  if (loadFallbackTimer) {
    clearTimeout(loadFallbackTimer)
    loadFallbackTimer = null
  }
}

function mountWebview() {
  clearSlowTimer()
  clearLoadFallbackTimer()
  loading.value = true
  failed.value = false
  slow.value = false
  webviewKey.value += 1
  webUrl.value = `${APP_URL}&shell=1&t=${Date.now()}`
  slowTimer = setTimeout(() => {
    if (loading.value) slow.value = true
  }, 8000)
  loadFallbackTimer = setTimeout(() => {
    loading.value = false
    slow.value = false
  }, 15000)
}

function handleWebviewLoad() {
  clearSlowTimer()
  clearLoadFallbackTimer()
  loading.value = false
  failed.value = false
  slow.value = false
}

function handleWebviewError() {
  clearSlowTimer()
  clearLoadFallbackTimer()
  loading.value = false
  failed.value = true
}

function retryWebview() {
  if (!online.value) {
    uni.showToast({ title: '当前网络不可用', icon: 'none' })
    return
  }
  webUrl.value = ''
  setTimeout(mountWebview, 60)
}

function configureNativeWindow() {
  // #ifdef APP-PLUS
  const plusApi = (globalThis as any).plus
  plusApi?.screen?.lockOrientation?.('landscape-primary')
  plusApi?.navigator?.setFullscreen?.(true)
  plusApi?.navigator?.hideSystemNavigation?.()
  plusApi?.device?.setWakelock?.(true)
  // #endif
}

function checkForUpdate() {
  if (updateChecked) return
  updateChecked = true
  uni.request({
    url: UPDATE_URL,
    method: 'GET',
    timeout: 8000,
    success: (response) => {
      const data = response.data as {
        versionCode?: number
        versionName?: string
        apkUrl?: string
        notes?: string
      }
      if (!data?.versionCode || data.versionCode <= CURRENT_VERSION_CODE || !data.apkUrl) return
      uni.showModal({
        title: `发现新版本 ${data.versionName || ''}`.trim(),
        content: data.notes || '请下载安装最新版本。',
        confirmText: '下载更新',
        cancelText: '稍后',
        success: (result) => {
          if (!result.confirm || !data.apkUrl) return
          // #ifdef APP-PLUS
          const plusApi = (globalThis as any).plus
          plusApi?.runtime?.openURL?.(data.apkUrl)
          // #endif
          // #ifdef H5
          window.open(data.apkUrl, '_blank')
          // #endif
        },
      })
    },
  })
}

function refreshNetworkState() {
  uni.getNetworkType({
    success: ({ networkType }) => {
      online.value = networkType !== 'none'
      if (!online.value) failed.value = true
    },
  })
}

type NetworkStatusHandler = Parameters<typeof uni.onNetworkStatusChange>[0]

const handleNetworkStatusChange: NetworkStatusHandler = (state) => {
  online.value = state.isConnected
  if (!state.isConnected) {
    failed.value = true
  } else if (failed.value) {
    retryWebview()
  }
}

onMounted(() => {
  configureNativeWindow()
  setTimeout(configureNativeWindow, 250)
  refreshNetworkState()
  mountWebview()
  setTimeout(checkForUpdate, 2500)
  uni.onNetworkStatusChange(handleNetworkStatusChange)
})

onUnmounted(() => {
  clearSlowTimer()
  clearLoadFallbackTimer()
  uni.offNetworkStatusChange(handleNetworkStatusChange)
})

onShow(() => {
  configureNativeWindow()
  refreshNetworkState()
})

onHide(() => {
  // WebView keeps its own history and form state while the app is backgrounded.
})

onBackPress(() => {
  // #ifdef APP-PLUS
  const plusApi = (globalThis as any).plus
  const current = plusApi?.webview?.currentWebview?.()
  const child = current?.children?.()[0]
  if (child?.canBack?.()) {
    child.back()
    return true
  }
  // #endif
  return false
})
</script>

<style>
page,
.app-shell {
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #0d0b14;
}

.app-shell {
  position: relative;
}

.app-webview {
  width: 100%;
  height: 100%;
}

.launch-layer {
  position: fixed;
  inset: 0;
  z-index: 9999;
  display: flex;
  align-items: center;
  justify-content: center;
  background:
    radial-gradient(circle at 50% 12%, rgba(228, 179, 101, 0.14), transparent 36%),
    linear-gradient(180deg, #17121b 0%, #0d0b14 62%, #08070a 100%);
}

.launch-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  min-width: 260px;
  padding: 26px 34px;
  border: 1px solid rgba(228, 179, 101, 0.28);
  border-radius: 8px;
  background: rgba(13, 11, 20, 0.84);
}

.launch-icon {
  width: 82px;
  height: 82px;
  border-radius: 18px;
}

.launch-title {
  color: #f4eee3;
  font-family: serif;
  font-size: 26px;
  letter-spacing: 0.12em;
}

.launch-message {
  color: #9c958d;
  font-size: 13px;
}

.retry-button {
  min-width: 132px;
  margin: 4px 0 0;
  border: 1px solid rgba(228, 179, 101, 0.5);
  border-radius: 7px;
  background: rgba(228, 179, 101, 0.12);
  color: #e4b365;
  font-size: 14px;
  line-height: 38px;
}
</style>
