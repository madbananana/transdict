// The single typed boundary between React and Go Wails v3 bindings.
// Re-exports generated bindings + models, provides safeCall() to prevent
// unhandled promise rejections, platform helpers, and event subscriptions.
import { useEffect, useState } from 'react'
import { Browser, Events } from '@wailsio/runtime'
import { appAccel, isMacPlatform, type AppAction } from '../lib/appkeys'
import { applyLocale, t, uiLocale } from './i18n'
import { applyTheme } from './theme'
import {
  playAudioUrl,
  phoneticKey,
  readAloud,
  speak,
  stopSpeech,
  toggleAudioUrl,
  toggleSpeech,
  usePlayingKey,
} from './audio'

import { Service, SettingsService } from '../../bindings/transdict/internal/gui/index.js'
import {
  AppCommand,
  AppConfig,
  AppMenuAction,
  AppTheme,
  AppUiLang,
  AppUpdateChanged,
  QueryBusy,
  QueryResult,
} from '../../bindings/events/index.js'

import type {
  Busy,
  CaptureArea,
  MenuAction,
  OCRPreview,
  PermissionState,
  UpdateInfo,
  UpdateReport,
} from '../../bindings/transdict/internal/gui/models.js'
import type { Response } from '../../bindings/transdict/internal/query/models.js'
import type { AnkiMapping, Config, Field, Label, Provider, ServiceType } from '../../bindings/transdict/internal/settings/models.js'
import type { Entry, Result as DictResult } from '../../bindings/transdict/internal/dict/models.js'
import type { Entry as HistoryEntry, ServiceCount } from '../../bindings/transdict/internal/history/models.js'
import type { MaskRect } from '../../bindings/transdict/internal/capture/models.js'
import type { Block as OCRBlock, Outcome as OCROutcome } from '../../bindings/transdict/internal/ocr/models.js'
import type { Problem as ShortcutProblem } from '../../bindings/transdict/internal/shortcut/models.js'
import type { Result as TranslateResult } from '../../bindings/transdict/internal/translate/models.js'
import type { Lang } from '../../bindings/transdict/internal/langs/models.js'

export {
  Service,
  SettingsService,
  applyTheme,
  usePlayingKey,
  speak,
  stopSpeech,
  readAloud,
  toggleSpeech,
  playAudioUrl,
  toggleAudioUrl,
  phoneticKey,
}

export type {
  AnkiMapping,
  Busy,
  CaptureArea,
  Config,
  DictResult,
  Entry,
  Field,
  HistoryEntry,
  Label,
  Lang,
  MaskRect,
  OCRBlock,
  OCROutcome,
  OCRPreview,
  PermissionState,
  Provider,
  Response,
  ServiceCount,
  ServiceType,
  ShortcutProblem,
  TranslateResult,
  UpdateInfo,
  UpdateReport,
}

// Subscribe once to global locale and theme events emitted by Go.
Events.On(AppUiLang, (ev: { data: string }) => {
  if (ev?.data) applyLocale(ev.data)
})

Events.On(AppTheme, (ev: { data: string }) => {
  if (ev?.data) applyTheme(ev.data)
})

export type Role = 'main' | 'capture' | 'settings'

/** errMsg strips Wails/JS error class prefixes and localizes Go-owned messages. */
export function errMsg(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e ?? '')
  return t(text.replace(/^(RuntimeError|TypeError|DOMException|Error):\s*/, ''))
}

/** safeCall awaits a Wails RPC promise and routes failures to onError (or
 * swallows cleanly) so components never emit unhandled promise rejections. */
export function safeCall<T>(
  promise: Promise<T>,
  onError?: (message: string, raw: unknown) => void,
): Promise<T | undefined> {
  return promise.then(
    (value) => value,
    (err) => {
      onError?.(errMsg(err), err)
      return undefined
    },
  )
}

export function rememberView(key: string, id: string) {
  try {
    localStorage.setItem(key, id)
  } catch {
    // Storage may be unavailable; window falls back to default view.
  }
}

export function restoreView(key: string, valid: string[], fallback: string): string {
  try {
    const id = localStorage.getItem(key)
    if (id && valid.includes(id)) return id
  } catch {
    // Same fallback as empty storage.
  }
  return fallback
}

export function roleOf(_context: string): Role {
  return 'main'
}

export function onResult(role: Role, fn: (res: Response) => void): () => void {
  return Events.On(QueryResult, (ev: { data: Response }) => {
    if (ev?.data && roleOf(ev.data.context) === role) fn(ev.data)
  })
}

export function onBusy(role: Role, fn: (text: string) => void): () => void {
  return Events.On(QueryBusy, (ev: { data: Busy }) => {
    if (ev?.data && ev.data.target === role) fn(ev.data.text ?? '')
  })
}

export function onCommand(fn: (name: string) => void): () => void {
  return Events.On(AppCommand, (ev: { data: string }) => {
    if (ev?.data) fn(ev.data)
  })
}

export type { MenuAction }

export function onMenuAction(role: Role, fn: (action: string) => void): () => void {
  return Events.On(AppMenuAction, (ev: { data: MenuAction }) => {
    if (ev?.data && ev.data.target === role) fn(ev.data.action)
  })
}

export function onConfig(fn: () => void): () => void {
  return Events.On(AppConfig, () => fn())
}

export function onUpdateChanged(fn: (i: UpdateInfo) => void): () => void {
  return Events.On(AppUpdateChanged, (ev: { data: UpdateInfo }) => {
    if (ev?.data) fn(ev.data)
  })
}

export function openURL(url: string) {
  if (!/^https?:\/\//i.test(url)) return
  void safeCall(Browser.OpenURL(url))
}

export function openQuickLink(url: string): Promise<boolean> {
  if (!/^(https?:\/\/|dict:\/\/|eudic:\/\/)/i.test(url)) return Promise.resolve(false)
  return Service.OpenQuickLink(url).then(() => true, () => false)
}

export function openSystemSettings(url: string) {
  if (!/^x-apple\.systempreferences:/i.test(url)) return
  void safeCall(Browser.OpenURL(url))
}

const macGlyphs: Record<string, string> = {
  cmd: '⌘',
  alt: '⌥',
  shift: '⇧',
  ctrl: '⌃',
  super: '',
  return: '↩',
}

const winLabels: Record<string, string> = {
  cmd: 'Ctrl',
  alt: 'Alt',
  shift: 'Shift',
  ctrl: 'Ctrl',
  super: 'Win',
  return: 'Enter',
}

export const isMac = isMacPlatform()
export const isWindows = typeof navigator !== 'undefined' && /Win/.test(navigator.platform)
export const isLinux = !isMac && !isWindows

/** prettyShortcut renders a Wails accelerator in the current OS notation. */
export function prettyShortcut(accel: string): string {
  if (!accel) return t('未设置')
  const map = isMac ? macGlyphs : winLabels
  return accel
    .split('+')
    .map((p) => map[p.trim().toLowerCase()] ?? p.toUpperCase())
    .join(isMac ? '' : '+')
}

export function accelLabel(
  cfg: { appShortcuts?: Record<string, string | undefined> | null } | null | undefined,
  action: AppAction,
): string {
  const accel = appAccel(cfg, action)
  return accel ? prettyShortcut(accel) : ''
}

export function accelHint(
  cfg: { appShortcuts?: Record<string, string | undefined> | null } | null | undefined,
  action: AppAction,
): string {
  const label = accelLabel(cfg, action)
  return label ? `, ${label}` : ''
}

export function timeAgo(unixSeconds: number): string {
  const seconds = Math.max(0, Math.floor(Date.now() / 1000) - unixSeconds)
  if (seconds < 60) return t('刚刚')
  if (seconds < 3600) return t('{n} 分钟前', { n: Math.floor(seconds / 60) })
  if (seconds < 86400) return t('{n} 小时前', { n: Math.floor(seconds / 3600) })
  if (seconds < 86400 * 7) return t('{n} 天前', { n: Math.floor(seconds / 86400) })
  return new Date(unixSeconds * 1000).toLocaleDateString(uiLocale() === 'en' ? 'en-US' : undefined)
}

let langNamesPromise: Promise<Record<string, string>> | null = null

export function useLangNames(): Record<string, string> {
  const [names, setNames] = useState<Record<string, string>>({})
  useEffect(() => {
    langNamesPromise ??= SettingsService.Languages()
      .then((ls) => Object.fromEntries((ls ?? []).map((l) => [l.code, l.name])))
      .catch(() => ({}))
    let live = true
    void langNamesPromise.then((m) => {
      if (live) setNames(m)
    })
    return () => {
      live = false
    }
  }, [])
  return names
}

export function langName(code: string | undefined, names: Record<string, string>): string {
  if (!code || code === 'auto') return ''
  return names[code] ?? names[code.toLowerCase()] ?? ''
}

export function pickableLangs<T extends { code: string }>(langs: T[]): T[] {
  return langs.filter((l) => l.code !== 'auto' && l.code !== 'zh-classical')
}

const languageFlags: Record<string, string> = {
  auto: '🌐',
  'zh-CN': '🇨🇳', 'zh-TW': '🇭🇰', 'zh-classical': '📜', en: '🇬🇧', ja: '🇯🇵', ko: '🇰🇷',
  fr: '🇫🇷', de: '🇩🇪', es: '🇪🇸', ru: '🇷🇺', it: '🇮🇹', pt: '🇵🇹', 'pt-BR': '🇧🇷', th: '🇹🇭', vi: '🇻🇳',
  ar: '🇸🇦', nl: '🇳🇱', pl: '🇵🇱', tr: '🇹🇷', fa: '🇮🇷', hi: '🇮🇳', id: '🇮🇩', ms: '🇲🇾',
  sv: '🇸🇪', no: '🇳🇴', da: '🇩🇰', fi: '🇫🇮', cs: '🇨🇿', sk: '🇸🇰', hu: '🇭🇺', ro: '🇷🇴',
  bg: '🇧🇬', el: '🇬🇷', uk: '🇺🇦', he: '🇮🇱', ca: '🇪🇸', et: '🇪🇪', lv: '🇱🇻', lt: '🇱🇹',
  sl: '🇸🇮', hr: '🇭🇷', sr: '🇷🇸', mk: '🇲🇰', sq: '🇦🇱', hy: '🇦🇲', az: '🇦🇿', be: '🇧🇾',
  ka: '🇬🇪', kk: '🇰🇿', ky: '🇰🇬', lo: '🇱🇦', my: '🇲🇲', ne: '🇳🇵', mn: '🇲🇳', tl: '🇵🇭',
}

export function flagFor(code: string | undefined): string {
  if (!isMac || !code) return ''
  return languageFlags[code] ?? languageFlags[code.toLowerCase()] ?? ''
}

export function langOption(code: string, name: string): string {
  const flag = flagFor(code)
  return flag ? `${flag} ${name}` : name
}

export function useWhere(): Record<string, string> {
  const [labels, setLabels] = useState<Record<string, string>>({})
  useEffect(() => {
    void Promise.all([SettingsService.Contexts(), SettingsService.Slots()])
      .then(([cs, ss]) => {
        const map: Record<string, string> = {}
        for (const l of [...(cs ?? []), ...(ss ?? [])] as Label[]) map[l.key] = l.name
        setLabels(map)
      })
      .catch(() => setLabels({}))
  }, [])
  return labels
}
