<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { History, Pencil, Plus, RefreshCw, RotateCcw, Save, Search, Upload, X } from '@lucide/vue'
import {
  adminApi,
  errorMessage,
  isUnauthorized,
  type AdminAccount,
  type ContentDocument,
  type ContentEntityType,
  type ContentState,
} from '../api'
import { dateTime, money, qualityLabel } from '../format'
import { itemBookIconUrl, itemGridIconUrl } from '../../data/itemIcons'
import { characterAvatarUrl, instrumentIconUrlByName } from '../../data/officialArt'

type EditableEntity = Record<string, any>

const props = defineProps<{ admin: AdminAccount }>()
const emit = defineEmits<{ unauthorized: [] }>()
const loading = ref(true)
const saving = ref(false)
const error = ref('')
const success = ref('')
const editorError = ref('')
const editorSuccess = ref('')
const isCreating = ref(false)
const content = ref<ContentDocument | null>(null)
const state = ref<ContentState | null>(null)
const type = ref<ContentEntityType>('items')
const query = ref('')
const selected = ref<EditableEntity | null>(null)
const form = ref<EditableEntity>({})
const editorReason = ref('')
const publishOpen = ref(false)
const publishMode = ref<'publish' | 'rollback'>('publish')
const publishVersionId = ref('')
const publishNote = ref('')
const publishBusy = ref(false)
const assetBusy = ref(false)
const canWrite = computed(() => props.admin.permissions.includes('content:write'))

const tabs: Array<{ key: ContentEntityType; label: string }> = [
  { key: 'items', label: '藏品' },
  { key: 'groups', label: '仪器组' },
  { key: 'instruments', label: '仪器' },
  { key: 'characters', label: '角色' },
]

const collectionKey: Record<ContentEntityType, keyof ContentDocument> = {
  items: 'ITEMS',
  groups: 'INSTRUMENT_GROUPS',
  instruments: 'INSTRUMENTS',
  characters: 'CHARACTERS',
}

const keyField: Record<ContentEntityType, string> = {
  items: 'id',
  groups: 'name',
  instruments: 'name',
  characters: 'index',
}

const assetField: Record<ContentEntityType, string> = {
  items: 'image',
  groups: '',
  instruments: 'icon',
  characters: 'portrait',
}

const assetPreview = computed(() => {
  const field = assetField[type.value]
  return field ? String(form.value[field] || '') : ''
})

const qualityOptions = ['white', 'green', 'blue', 'purple', 'gold', 'red', 'red_special']
const categoryOptions = computed(() => content.value?.CATEGORIES || ['古董', '宝石', '科技', '日用', '食品', '异象'])
const qualityColors: Record<string, string> = {
  white: '#a5a5a5',
  green: '#42d7ae',
  blue: '#3f99ff',
  purple: '#9041fe',
  gold: '#fe6f37',
  red: '#ff3433',
  red_special: '#ff3433',
}
const currentEntries = computed<EditableEntity[]>(() => {
  if (!content.value) return []
  return (content.value[collectionKey[type.value]] || []) as EditableEntity[]
})
const filteredEntries = computed(() => {
  const term = query.value.trim().toLowerCase()
  if (!term) return currentEntries.value
  return currentEntries.value.filter((entry) => Object.values(entry).some((value) => String(value ?? '').toLowerCase().includes(term)))
})

function draftInstrument(name: string): EditableEntity | null {
  const found = (content.value?.INSTRUMENTS || []).find((entry) => entry.name === name)
  return (found as EditableEntity | undefined) ?? null
}

function adminAssetUrl(url: string | null): string {
  if (!url) return ''
  return url.startsWith('/admin/') ? url.slice('/admin'.length) : url
}

function entityImages(entry: EditableEntity): string[] {
  if (type.value === 'items') {
    const image = adminAssetUrl(String(entry.image || '')
      || itemBookIconUrl(String(entry.id || ''))
      || itemGridIconUrl(String(entry.id || '')))
    return image ? [image] : []
  }
  if (type.value === 'characters') {
    const image = adminAssetUrl(String(entry.portrait || '') || characterAvatarUrl(String(entry.name || '')))
    return image ? [image] : []
  }
  if (type.value === 'instruments') {
    const image = adminAssetUrl(String(entry.icon || '') || instrumentIconUrlByName(String(entry.name || '')))
    return image ? [image] : []
  }
  const names = Array.isArray(entry.instruments) ? entry.instruments.slice(0, 4) : []
  return names
    .map((name) => adminAssetUrl(String(draftInstrument(String(name))?.icon || '') || instrumentIconUrlByName(String(name))))
    .filter((image): image is string => Boolean(image))
}

function entityAccent(entry: EditableEntity): string {
  if (type.value === 'items') return qualityColors[String(entry.quality)] || '#9da8a5'
  if (type.value === 'groups') return '#e7a75b'
  if (type.value === 'characters') return '#68a8d8'
  return '#51c7b0'
}

function entityMeta(entry: EditableEntity): string {
  if (type.value === 'items') return `${qualityLabel(String(entry.quality))} · ${entry.category} · ${entry.shape} · ${money(Number(entry.price))}`
  if (type.value === 'groups') return `${entry.tier} · ${entry.type} · ${money(Number(entry.price))} · ${entry.count || 0} 件仪器`
  if (type.value === 'instruments') return `${entry.category} · ${entry.display} · ${entry.target}`
  return `角色 ${entry.index} · ${entry.skill}`
}

function handleError(caught: unknown) {
  if (isUnauthorized(caught)) emit('unauthorized')
  else error.value = errorMessage(caught)
}

function handleEditorError(caught: unknown) {
  if (isUnauthorized(caught)) emit('unauthorized')
  else editorError.value = errorMessage(caught)
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const response = await adminApi.getContentDraft()
    content.value = response.content
    state.value = response
  } catch (caught) {
    handleError(caught)
  } finally {
    loading.value = false
  }
}

function selectType(next: ContentEntityType) {
  type.value = next
  query.value = ''
  selected.value = null
}

function entryKey(entry: EditableEntity): string {
  return String(entry[keyField[type.value]] ?? '')
}

function entryTitle(entry: EditableEntity): string {
  if (type.value === 'characters') return String(entry.name || `角色 ${entry.index}`)
  return String(entry.name || entry.id || '未命名')
}

function openEditor(entry: EditableEntity, creating = false) {
  selected.value = entry
  isCreating.value = creating
  form.value = {
    ...entry,
    instrumentsText: Array.isArray(entry.instruments) ? entry.instruments.join('、') : '',
    groupsText: Array.isArray(entry.groups) ? entry.groups.join('、') : '',
  }
  editorReason.value = ''
  error.value = ''
  success.value = ''
  editorError.value = ''
  editorSuccess.value = ''
}

function openCreate() {
  const suffix = String(Date.now()).slice(-8)
  const templates: Record<ContentEntityType, EditableEntity> = {
    items: {
      id: `item-new-${suffix}`,
      name: '新藏品',
      quality: 'white',
      category: categoryOptions.value[0] || '古董',
      price: 100,
      w: 1,
      h: 1,
      cells: 1,
      shape: '1x1',
      enabled: true,
    },
    groups: {
      name: `新仪器组-${suffix}`,
      tier: '初级',
      type: '泛用',
      price: 0,
      priceNote: '',
      count: 0,
      instruments: [],
      enabled: true,
    },
    instruments: {
      name: `新仪器-${suffix}`,
      category: '品鉴',
      display: '品质',
      count: '1',
      target: '随机藏品',
      stat: '—',
      effect: '请填写仪器效果。',
      groups: [],
      enabled: true,
    },
    characters: {
      index: Math.max(0, ...currentEntries.value.map((entry) => Number(entry.index) || 0)) + 1,
      name: `新角色-${suffix}`,
      desc: '请填写角色描述。',
      line: '',
      skill: '新技能',
      effect: '请填写技能效果。',
      skills: [],
      enabled: true,
    },
  }
  openEditor(templates[type.value], true)
  editorReason.value = ''
}

function closeEditor() {
  selected.value = null
  form.value = {}
  isCreating.value = false
  editorError.value = ''
  editorSuccess.value = ''
}

function normalizeForm(): EditableEntity {
  const data = { ...form.value }
  delete data.instrumentsText
  delete data.groupsText
  if (type.value === 'groups') {
    data.instruments = String(form.value.instrumentsText || '')
      .split(/[、,，\n]/)
      .map((value) => value.trim())
      .filter(Boolean)
  }
  if (type.value === 'instruments') {
    data.groups = String(form.value.groupsText || '')
      .split(/[、,，\n]/)
      .map((value) => value.trim())
      .filter(Boolean)
  }
  if (type.value === 'items') {
    data.price = Math.round(Number(data.price) || 0)
    data.w = Math.floor(Number(data.w) || 1)
    data.h = Math.floor(Number(data.h) || 1)
    data.cells = data.w * data.h
    data.shape = `${data.w}x${data.h}`
  }
  if (type.value === 'groups') {
    data.price = Math.round(Number(data.price) || 0)
    data.count = Array.isArray(data.instruments) ? data.instruments.length : Number(data.count) || 0
  }
  data.enabled = data.enabled !== false
  return data
}

async function saveEntity() {
  if (!selected.value || !canWrite.value) return
  if (editorReason.value.trim().length < 4) {
    editorError.value = '请填写至少 4 个字的修改原因。'
    return
  }
  saving.value = true
  editorError.value = ''
  editorSuccess.value = ''
  try {
    const key = entryKey(selected.value)
    const response = await adminApi.updateContentEntity(type.value, key, normalizeForm(), editorReason.value.trim())
    state.value = response.state
    const message = '草稿已保存，发布前不会影响线上版本。'
    await load()
    closeEditor()
    success.value = message
  } catch (caught) {
    handleEditorError(caught)
  } finally {
    saving.value = false
  }
}

async function prepareImage(file: File): Promise<Blob> {
  const objectUrl = URL.createObjectURL(file)
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image()
      element.onload = () => resolve(element)
      element.onerror = () => reject(new Error('图片读取失败。'))
      element.src = objectUrl
    })
    if (type.value === 'items') {
      const source = document.createElement('canvas')
      source.width = image.naturalWidth
      source.height = image.naturalHeight
      const sourceContext = source.getContext('2d', { willReadFrequently: true })
      if (!sourceContext) throw new Error('浏览器无法处理该图片。')
      sourceContext.drawImage(image, 0, 0)
      const pixels = sourceContext.getImageData(0, 0, source.width, source.height)
      let left = source.width
      let top = source.height
      let right = -1
      let bottom = -1
      for (let y = 0; y < source.height; y += 1) {
        for (let x = 0; x < source.width; x += 1) {
          const alpha = pixels.data[(y * source.width + x) * 4 + 3]
          if (alpha <= 4) continue
          left = Math.min(left, x)
          top = Math.min(top, y)
          right = Math.max(right, x)
          bottom = Math.max(bottom, y)
        }
      }
      if (right < left || bottom < top) throw new Error('图片没有可见内容。')
      const cropWidth = right - left + 1
      const cropHeight = bottom - top + 1
      const scale = Math.min(1, 1024 / Math.max(cropWidth, cropHeight))
      const output = document.createElement('canvas')
      output.width = Math.max(1, Math.round(cropWidth * scale))
      output.height = Math.max(1, Math.round(cropHeight * scale))
      output.getContext('2d')?.drawImage(
        source,
        left,
        top,
        cropWidth,
        cropHeight,
        0,
        0,
        output.width,
        output.height,
      )
      return await new Promise<Blob>((resolve, reject) => {
        output.toBlob((blob) => blob ? resolve(blob) : reject(new Error('透明图处理失败。')), 'image/webp', 0.92)
      })
    }
    const scale = Math.min(1, 1024 / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('图片压缩失败。')), 'image/webp', 0.92)
    })
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

async function uploadAsset(event: Event) {
  if (!selected.value || !canWrite.value) return
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  assetBusy.value = true
  editorError.value = ''
  editorSuccess.value = ''
  try {
    const blob = await prepareImage(file)
    if (blob.size > 5 * 1024 * 1024) {
      throw new Error('处理后的图片仍超过 5MB，请换一张尺寸更小的图片。')
    }
    const creatingForUpload = isCreating.value
    const typeLabel = tabs.find((tab) => tab.key === type.value)?.label || '内容'
    const auditReason = editorReason.value.trim() || `${creatingForUpload ? '新建' : '更新'}${typeLabel}素材`
    const key = entryKey(selected.value)
    if (creatingForUpload) {
      const created = await adminApi.updateContentEntity(type.value, key, normalizeForm(), auditReason)
      state.value = created.state
      isCreating.value = false
    }
    const response = await adminApi.uploadContentAsset(
      type.value,
      key,
      blob,
      auditReason,
    )
    const field = assetField[type.value]
    form.value[field] = response.asset.url
    state.value = response.state
    editorSuccess.value = `素材已上传并写入草稿：${response.asset.url}`
    await load()
  } catch (caught) {
    handleEditorError(caught)
  } finally {
    assetBusy.value = false
  }
}

function openPublish(mode: 'publish' | 'rollback', versionId = '') {
  publishMode.value = mode
  publishVersionId.value = versionId
  publishNote.value = mode === 'rollback' ? '回滚内容版本' : '发布内容更新'
  publishOpen.value = true
}

async function submitPublish() {
  if (publishNote.value.trim().length < 2) return
  publishBusy.value = true
  error.value = ''
  try {
    const response = publishMode.value === 'publish'
      ? await adminApi.publishContent(publishNote.value.trim())
      : await adminApi.rollbackContent(publishVersionId.value, publishNote.value.trim())
    state.value = response.state
    success.value = `内容版本 v${response.version.versionNumber} 已发布。安全重启服务后运行版本会切换。`
    publishOpen.value = false
  } catch (caught) {
    handleError(caught)
  } finally {
    publishBusy.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="page-head">
    <div>
      <h2>内容管理</h2>
      <p>藏品、仪器组、仪器和角色的草稿与发布版本</p>
    </div>
    <div class="page-actions">
      <button class="button small" @click="load"><RefreshCw />刷新</button>
      <button v-if="canWrite" class="button small" @click="openCreate"><Plus />新增{{ tabs.find((tab) => tab.key === type)?.label }}</button>
      <button v-if="canWrite" class="button primary" :disabled="!state?.draft?.dirty" @click="openPublish('publish')">
        <Upload />发布草稿
      </button>
    </div>
  </div>

  <div v-if="error && !selected" class="notice error">{{ error }}</div>
  <div v-if="success && !selected" class="notice success" style="margin-bottom: 12px">{{ success }}</div>
  <div v-if="state?.runtimePending" class="risk-note" style="margin-bottom: 12px">
    已发布版本尚未在当前进程生效。请在确认没有进行中对局后安全重启后端。
  </div>
  <div v-if="loading" class="loading-state"><div class="spinner"></div></div>
  <template v-else-if="content">
    <section class="content-status-grid">
      <article class="detail-stat">
        <span>线上版本</span>
        <strong>{{ state?.activeVersion ? `v${state.activeVersion.versionNumber}` : '—' }}</strong>
      </article>
      <article class="detail-stat">
        <span>运行版本</span>
        <strong>{{ state?.runtimeVersionId ? state.runtimeVersionId.slice(-8) : '—' }}</strong>
      </article>
      <article class="detail-stat">
        <span>草稿状态</span>
        <strong>{{ state?.draft?.dirty ? '有未发布修改' : '与线上一致' }}</strong>
      </article>
      <article class="detail-stat">
        <span>当前条目</span>
        <strong>{{ currentEntries.length }}</strong>
      </article>
    </section>

    <div class="tabs" style="max-width: 540px">
      <button
        v-for="tab in tabs"
        :key="tab.key"
        class="tab-button"
        :class="{ active: type === tab.key }"
        @click="selectType(tab.key)"
      >
        {{ tab.label }}
      </button>
    </div>

    <div class="split-layout">
      <section class="panel">
        <div class="toolbar" style="padding: 12px 14px 0">
          <div class="search-field">
            <Search />
            <input v-model="query" placeholder="搜索名称、ID、效果或描述" />
          </div>
          <span class="faint">{{ filteredEntries.length }} 条</span>
        </div>
        <div class="content-gallery-grid">
          <article
            v-for="entry in filteredEntries"
            :key="entryKey(entry)"
            class="content-gallery-card"
            :class="{ disabled: entry.enabled === false }"
            :style="{ '--card-accent': entityAccent(entry) }"
            @click="openEditor(entry)"
          >
            <div class="content-card-visual" :class="`visual-${type}`">
              <div
                v-if="entityImages(entry).length"
                class="content-card-images"
                :class="{ multiple: entityImages(entry).length > 1 }"
              >
                <img
                  v-for="image in entityImages(entry)"
                  :key="image"
                  :src="image"
                  :alt="entryTitle(entry)"
                  loading="lazy"
                />
              </div>
              <div v-else class="content-card-image-empty">
                <span>{{ type === 'items' ? '藏' : type === 'groups' ? '组' : type === 'instruments' ? '仪' : '角' }}</span>
              </div>
              <span class="status-pill content-card-status" :class="entry.enabled === false ? 'disabled' : 'active'">
                {{ entry.enabled === false ? '停用' : '启用' }}
              </span>
            </div>
            <div class="content-card-copy">
              <div>
                <strong>{{ entryTitle(entry) }}</strong>
                <span>{{ entityMeta(entry) }}</span>
              </div>
              <button
                class="icon-button content-edit-button"
                type="button"
                title="编辑"
                aria-label="编辑"
                :disabled="!canWrite"
                @click.stop="openEditor(entry)"
              >
                <Pencil />
              </button>
            </div>
            <div class="content-card-key mono">{{ entry[keyField[type]] }}</div>
          </article>
        </div>
      </section>

      <aside class="panel drawer-panel">
        <div class="panel-head">
          <h3><History style="width: 15px; vertical-align: middle" /> 版本历史</h3>
          <span class="faint">{{ state?.versions.length || 0 }} 个版本</span>
        </div>
        <div class="content-version-list">
          <article v-for="version in state?.versions" :key="version.id" class="content-version-item">
            <div class="content-version-head">
              <strong>v{{ version.versionNumber }}</strong>
              <span v-if="version.active" class="status-pill success">线上</span>
              <span v-else class="faint">{{ dateTime(version.createdAt) }}</span>
            </div>
            <p>{{ version.note }}</p>
            <button
              v-if="canWrite && !version.active"
              class="button small"
              @click="openPublish('rollback', version.id)"
            >
              <RotateCcw />回滚
            </button>
          </article>
        </div>
      </aside>
    </div>
  </template>

  <div v-if="selected" class="modal-backdrop" @click.self="closeEditor">
    <form class="modal" @submit.prevent="saveEntity">
      <div class="modal-head">
        <h3>{{ isCreating ? '新建' : '编辑' }}{{ tabs.find((tab) => tab.key === type)?.label }} · {{ entryTitle(selected) }}</h3>
        <button class="icon-button" type="button" title="关闭" aria-label="关闭" @click="closeEditor"><X /></button>
      </div>
      <div class="modal-body">
        <div v-if="type === 'items'" class="form-grid">
          <div class="field full"><label>名称</label><input v-model="form.name" required /></div>
          <div class="field"><label>品质</label><select v-model="form.quality"><option v-for="quality in qualityOptions" :key="quality" :value="quality">{{ qualityLabel(quality) }}</option></select></div>
          <div class="field"><label>品类</label><select v-model="form.category"><option v-for="category in categoryOptions" :key="category" :value="category">{{ category }}</option></select></div>
          <div class="field"><label>价格</label><input v-model.number="form.price" type="number" min="0" /></div>
          <div class="field"><label>宽</label><input v-model.number="form.w" type="number" min="1" max="10" /></div>
          <div class="field"><label>高</label><input v-model.number="form.h" type="number" min="1" max="25" /></div>
          <div class="field"><label>状态</label><select v-model="form.enabled"><option :value="true">启用</option><option :value="false">停用</option></select></div>
        </div>
        <div v-else-if="type === 'groups'" class="form-grid">
          <div class="field full"><label>名称</label><input v-model="form.name" required /></div>
          <div class="field"><label>等级</label><input v-model="form.tier" /></div>
          <div class="field"><label>类型</label><input v-model="form.type" /></div>
          <div class="field"><label>价格</label><input v-model.number="form.price" type="number" min="0" /></div>
          <div class="field"><label>状态</label><select v-model="form.enabled"><option :value="true">启用</option><option :value="false">停用</option></select></div>
          <div class="field full"><label>包含仪器</label><textarea v-model="form.instrumentsText" placeholder="用顿号或逗号分隔" /></div>
        </div>
        <div v-else-if="type === 'instruments'" class="form-grid">
          <div class="field full"><label>名称</label><input v-model="form.name" required /></div>
          <div class="field"><label>分类</label><input v-model="form.category" /></div>
          <div class="field"><label>展示</label><input v-model="form.display" /></div>
          <div class="field"><label>数量</label><input v-model="form.count" /></div>
          <div class="field"><label>目标</label><input v-model="form.target" /></div>
          <div class="field"><label>统计字段</label><input v-model="form.stat" /></div>
          <div class="field"><label>状态</label><select v-model="form.enabled"><option :value="true">启用</option><option :value="false">停用</option></select></div>
          <div class="field full"><label>效果</label><textarea v-model="form.effect" /></div>
          <div class="field full"><label>所属仪器组</label><textarea v-model="form.groupsText" placeholder="用顿号或逗号分隔" /></div>
        </div>
        <div v-else class="form-grid">
          <div class="field full"><label>名称</label><input v-model="form.name" required /></div>
          <div class="field"><label>角色编号</label><input :value="form.index" disabled /></div>
          <div class="field"><label>状态</label><select v-model="form.enabled"><option :value="true">启用</option><option :value="false">停用</option></select></div>
          <div class="field full"><label>技能名称</label><input v-model="form.skill" /></div>
          <div class="field full"><label>技能效果</label><textarea v-model="form.effect" /></div>
          <div class="field full"><label>角色描述</label><textarea v-model="form.desc" /></div>
          <div class="field full"><label>角色台词</label><input v-model="form.line" /></div>
        </div>
        <div v-if="type !== 'groups'" class="content-asset-editor">
          <div>
            <label>{{ type === 'items' ? '藏品透明图' : type === 'instruments' ? '仪器图标' : '角色立绘' }}</label>
            <span class="faint">
              {{ type === 'items' ? '上传后自动裁掉透明边，并缩放到最长边 1024px。' : '图片会等比缩放到最大 1024px。' }}
            </span>
          </div>
          <img v-if="assetPreview" :src="assetPreview" alt="当前内容素材" />
          <div class="form-actions" style="margin-top: 0">
            <label class="button small" :class="{ primary: !assetBusy }">
              {{ assetBusy ? '处理中' : '选择图片' }}
              <input type="file" accept="image/png,image/jpeg,image/webp" hidden :disabled="assetBusy" @change="uploadAsset" />
            </label>
          </div>
        </div>
        <div v-if="editorError" class="notice error" style="margin-top: 10px">{{ editorError }}</div>
        <div v-if="editorSuccess" class="notice success" style="margin-top: 10px">{{ editorSuccess }}</div>
        <div class="field" style="margin-top: 12px">
          <label>修改原因</label>
          <textarea v-model="editorReason" placeholder="说明配置调整依据，至少 4 个字" />
        </div>
        <div class="risk-note" style="margin-top: 10px">保存只修改草稿。发布后仍需安全重启后端才会运行新版本，玩家端会在下次加载时读取已发布内容。</div>
        <div class="form-actions">
          <button class="button" type="button" @click="closeEditor">取消</button>
          <button class="button primary" type="submit" :disabled="saving"><Save />{{ saving ? '保存中' : '保存草稿' }}</button>
        </div>
      </div>
    </form>
  </div>

  <div v-if="publishOpen" class="modal-backdrop" @click.self="publishOpen = false">
    <form class="modal" @submit.prevent="submitPublish">
      <div class="modal-head">
        <h3>{{ publishMode === 'rollback' ? '回滚内容版本' : '发布内容草稿' }}</h3>
        <button class="icon-button" type="button" title="关闭" aria-label="关闭" @click="publishOpen = false"><X /></button>
      </div>
      <div class="modal-body">
        <div class="risk-note">
          {{ publishMode === 'rollback' ? '回滚会创建一个新的发布版本，历史版本不会被删除。' : '发布后线上玩家会在后续加载中读取新内容；后端运行版本需要安全重启后切换。' }}
        </div>
        <div class="field" style="margin-top: 12px">
          <label>发布说明</label>
          <textarea v-model="publishNote" maxlength="500" />
        </div>
        <div class="form-actions">
          <button class="button" type="button" @click="publishOpen = false">取消</button>
          <button class="button primary" type="submit" :disabled="publishBusy">
            {{ publishBusy ? '处理中' : publishMode === 'rollback' ? '确认回滚' : '确认发布' }}
          </button>
        </div>
      </div>
    </form>
  </div>
</template>

<style scoped>
.content-status-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  margin-bottom: 12px;
}

.content-gallery-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 10px;
  padding: 12px;
}

.content-gallery-card {
  position: relative;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--admin-line);
  border-radius: 8px;
  background: #151a1d;
  cursor: pointer;
  transition: border-color 0.16s ease, transform 0.16s ease;
}

.content-gallery-card:hover {
  border-color: color-mix(in srgb, var(--card-accent) 60%, var(--admin-line));
  transform: translateY(-1px);
}

.content-gallery-card.disabled {
  opacity: 0.58;
}

.content-card-visual {
  position: relative;
  min-height: 160px;
  display: grid;
  place-items: center;
  padding: 18px;
  border-bottom: 1px solid var(--admin-line);
  background:
    radial-gradient(circle at 50% 52%, color-mix(in srgb, var(--card-accent) 15%, transparent), transparent 62%),
    #101518;
}

.content-card-images {
  width: 100%;
  height: 132px;
  display: grid;
  place-items: center;
}

.content-card-images.multiple {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: center;
  justify-items: center;
  gap: 4px;
}

.content-card-images img {
  display: block;
  max-width: 100%;
  max-height: 132px;
  width: 86%;
  height: 86%;
  object-fit: contain;
  object-position: center;
  filter: drop-shadow(0 6px 12px rgba(0, 0, 0, 0.42));
}

.content-card-images.multiple img {
  width: 88%;
  height: 66%;
}

.visual-characters .content-card-images img {
  width: 100%;
  height: 132px;
  object-position: center 18%;
}

.content-card-image-empty {
  width: 74px;
  height: 74px;
  display: grid;
  place-items: center;
  border: 1px dashed var(--admin-line-strong);
  border-radius: 50%;
  color: var(--card-accent);
  font-size: 24px;
}

.content-card-status {
  position: absolute;
  top: 8px;
  right: 8px;
  backdrop-filter: blur(6px);
}

.content-card-copy {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 10px 6px;
}

.content-card-copy > div {
  min-width: 0;
}

.content-card-copy strong,
.content-card-copy span {
  display: block;
}

.content-card-copy strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
}

.content-card-copy span {
  margin-top: 4px;
  overflow: hidden;
  color: var(--admin-muted);
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.content-edit-button {
  flex: 0 0 auto;
  width: 30px;
  height: 30px;
  min-height: 30px;
}

.content-card-key {
  overflow: hidden;
  padding: 0 10px 9px;
  color: var(--admin-faint);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.content-version-list {
  display: grid;
  gap: 8px;
  padding: 10px;
}

.content-version-item {
  padding: 10px;
  border: 1px solid var(--admin-line);
  border-radius: 6px;
  background: #151a1d;
}

.content-version-head {
  display: flex;
  align-items: center;
  gap: 7px;
}

.content-version-item p {
  margin: 7px 0;
  color: var(--admin-muted);
  font-size: 10px;
}

.content-asset-editor {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 120px auto;
  gap: 12px;
  align-items: center;
  margin-top: 14px;
  padding: 12px;
  border: 1px solid var(--admin-line);
  border-radius: 7px;
  background: #151a1d;
}

.content-asset-editor label,
.content-asset-editor span {
  display: block;
}

.content-asset-editor label {
  color: var(--admin-text);
  font-size: 11px;
  font-weight: 650;
}

.content-asset-editor span {
  margin-top: 4px;
  font-size: 10px;
}

.content-asset-editor img {
  width: 120px;
  height: 90px;
  object-fit: contain;
  border: 1px solid var(--admin-line);
  border-radius: 6px;
  background: #0d1214;
}

@media (max-width: 760px) {
  .content-status-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .content-asset-editor {
    grid-template-columns: 1fr auto;
  }

  .content-asset-editor img {
    grid-column: 1 / -1;
  }

  .content-gallery-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    padding: 10px;
  }

  .content-card-visual {
    min-height: 130px;
    padding: 12px;
  }

  .content-card-images {
    height: 108px;
  }

  .content-card-images img,
  .visual-characters .content-card-images img {
    height: 108px;
  }
}
</style>
