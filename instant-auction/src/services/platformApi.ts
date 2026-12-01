export interface PlatformAnnouncement {
  id: string
  title: string
  body: string
  level: 'info' | 'warning' | 'critical'
  startsAt: number
  endsAt: number | null
}

export interface PlatformRelease {
  id: string
  channel: 'pwa' | 'apk'
  version: string
  url: string
  mandatory: boolean
  notes: string
  publishedAt: number | null
}

export interface PlatformBootstrap {
  announcements: PlatformAnnouncement[]
  releases: PlatformRelease[]
  serverTime: number
}

export async function loadPlatformBootstrap(): Promise<PlatformBootstrap | null> {
  try {
    const response = await fetch('/public-api/bootstrap', {
      cache: 'no-store',
      credentials: 'same-origin',
    })
    if (!response.ok) return null
    return await response.json() as PlatformBootstrap
  } catch {
    return null
  }
}
