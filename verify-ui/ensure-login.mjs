import { setTimeout as delay } from 'node:timers/promises'

async function waitFor(fn, timeoutMs, label) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      if (await fn()) return
    } catch { /* page may be navigating */ }
    await delay(150)
  }
  throw new Error(`timeout: ${label}`)
}

export async function ensureLoggedIn(cdp, prefix = 'audit') {
  const hostname = await cdp.evaluate(`location.hostname`)
  if (hostname === 'pmq.cavingou.top') {
    throw new Error('production test registration is permanently disabled; run against the local server')
  }
  const alreadyLoggedIn = await cdp.evaluate(`Boolean(document.querySelector('.navlinks'))`)
  if (alreadyLoggedIn) return

  await waitFor(
    () => cdp.evaluate(`Boolean(document.querySelector('.auth-gate .account-card'))`),
    30000,
    'authentication gate',
  )

  const suffix = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`.slice(-10)
  const username = `${prefix}${suffix}`.slice(0, 16)
  const password = 'audit123456'
  const nickname = `${prefix}${suffix}`.slice(0, 12)

  const registerSelected = await cdp.evaluate(`(() => {
    const registerTab = [...document.querySelectorAll('.account-tabs button')]
      .find((button) => button.textContent.trim() === '注册')
    if (!registerTab) return false
    registerTab.click()
    return true
  })()`)
  if (!registerSelected) throw new Error('failed to select registration')
  await delay(120)

  const submitted = await cdp.evaluate(`(() => {
    const setInput = (placeholder, value) => {
      const input = [...document.querySelectorAll('.auth-gate input')]
        .find((item) =>
          item.placeholder.includes(placeholder)
          || item.closest('label')?.textContent?.includes(placeholder)
          || (placeholder === '密码' && item.type === 'password'),
        )
      if (!input) return false
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setter.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
      return true
    }

    if (!setInput('账号', ${JSON.stringify(username)})) return false
    if (!setInput('密码', ${JSON.stringify(password)})) return false
    if (!setInput('游戏昵称', ${JSON.stringify(nickname)})) return false

    const submit = document.querySelector('.auth-gate .account-submit')
    if (!submit || submit.disabled) return false
    submit.click()
    return true
  })()`)

  if (!submitted) throw new Error('failed to submit registration form')
  await waitFor(
    () => cdp.evaluate(`Boolean(document.querySelector('.navlinks') && !document.querySelector('.auth-gate'))`),
    30000,
    'account registration',
  )
  return { username, password, nickname }
}
