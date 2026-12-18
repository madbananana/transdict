import type { ToastTone } from '../../components'
import type { Config, Provider, ServiceType } from '../../services/api'
import { SettingsService } from '../../services/api'

export type SettingsPageId =
  | 'general'
  | 'services'
  | 'shortcuts'
  | 'favorites'
  | 'disabled'
  | 'advanced'
  | 'privacy'
  | 'about'

export interface StatusMessage {
  tone: ToastTone
  text: string
}

export type SetStatus = (msg: StatusMessage | string | null, tone?: ToastTone) => void

export type RunAction = (
  label: string,
  call: () => Promise<unknown>,
  after?: (result: unknown) => string | StatusMessage | null,
) => void

export interface SearchSection {
  id: string
  page: SettingsPageId
  titleKey: string
  keywords: string[]
}

// Searchable index across every Settings page (both Chinese & English keywords)
// so typing in the sidebar search box immediately narrows sections or jumps to matching tabs.
export const SETTINGS_SEARCH_INDEX: SearchSection[] = [
  // General
  {
    id: 'general-languages',
    page: 'general',
    titleKey: '查询语言',
    keywords: ['查询语言', '原文语言', '译文语言', '第一语言', '第二语言', '语种识别', 'Google', '百度', 'language', 'source', 'target', 'detect'],
  },
  {
    id: 'general-input',
    page: 'general',
    titleKey: '输入框',
    keywords: ['输入框', '清空查询内容', '保留上次结果', '自动选中', 'input', 'clear', 'select'],
  },
  {
    id: 'general-auto-query',
    page: 'general',
    titleKey: '自动查询',
    keywords: ['自动查询', '划词后自动查询', '图片 OCR 后自动查询', '粘贴后自动查询', '输入时自动查询', '英语发音', '自动朗读', 'auto query', 'pronounce', 'tts', 'speech'],
  },
  {
    id: 'general-auto-copy',
    page: 'general',
    titleKey: '自动复制',
    keywords: ['自动复制', '划词文本', '截图 OCR', '翻译结果', 'clipboard', 'auto copy'],
  },
  {
    id: 'general-quick-actions',
    page: 'general',
    titleKey: '快捷功能',
    keywords: ['快捷功能', 'Google', '苹果词典', '欧路词典', '快捷设置', 'quick links', 'eudic', 'dictionary'],
  },
  {
    id: 'general-display',
    page: 'general',
    titleKey: '显示',
    keywords: ['显示', 'Markdown', '隐藏与原文相同的译文', '字体', '字体大小', 'display', 'font', 'size', 'markdown'],
  },
  {
    id: 'general-app',
    page: 'general',
    titleKey: '应用设置',
    keywords: ['应用设置', '显示语言', '主题', '浅色', '深色', '开机自启动', '隐藏菜单栏图标', '隐藏系统托盘图标', '程序坞', '任务栏', '隐藏主窗口', 'theme', 'dark', 'light', 'locale', 'startup', 'dock', 'tray'],
  },
  // Services
  {
    id: 'services-providers',
    page: 'services',
    titleKey: '服务与窗口',
    keywords: ['服务', '翻译', '词典', 'OCR', '朗读', 'TTS', 'OpenAI', 'DeepL', 'Google', '有道', '百度', '窗口配置', '模型', 'API Key', 'MDict', 'services', 'providers', 'models', 'window'],
  },
  // Shortcuts
  {
    id: 'shortcuts-global',
    page: 'shortcuts',
    titleKey: '全局快捷键',
    keywords: ['全局快捷键', '快捷键', '热键', '划词翻译', '截图翻译', '输入翻译', 'shortcut', 'hotkey', 'global'],
  },
  {
    id: 'shortcuts-inapp',
    page: 'shortcuts',
    titleKey: '应用内快捷键',
    keywords: ['应用内快捷键', '快捷键', '清空', '复制', '钉住', '字体', 'in-app', 'shortcuts'],
  },
  // Favorites
  {
    id: 'favorites-history',
    page: 'favorites',
    titleKey: '收藏',
    keywords: ['收藏', '历史', '查询历史', '导出', '搜索历史', 'favorites', 'history', 'export', 'star'],
  },
  // Blocklist
  {
    id: 'blocklist-apps',
    page: 'disabled',
    titleKey: '禁止名单',
    keywords: ['禁止名单', '禁用应用', '屏蔽', '划词', 'blocklist', 'disabled', 'apps'],
  },
  // Advanced
  {
    id: 'advanced-general',
    page: 'advanced',
    titleKey: '常规设置',
    keywords: ['常规设置', '默认 TTS', '有道发音', '古文', 'tts', 'classical', 'pronunciation'],
  },
  {
    id: 'advanced-mouse',
    page: 'advanced',
    titleKey: '鼠标划词查询',
    keywords: ['鼠标划词查询', '查询图标', '最小字符长度', 'mouse', 'selection', 'query icon'],
  },
  {
    id: 'advanced-capture',
    page: 'advanced',
    titleKey: '取词与文本替换',
    keywords: ['取词', '文本替换', '强制取词', 'AppleScript', '兼容模式', 'Books', 'replace', 'capture', 'selection'],
  },
  {
    id: 'advanced-text-process',
    page: 'advanced',
    titleKey: '查询文本处理',
    keywords: ['查询文本处理', '换行符', '代码注释', '单词分词', 'newline', 'comments', 'segment'],
  },
  {
    id: 'advanced-ocr',
    page: 'advanced',
    titleKey: 'OCR 设置',
    keywords: ['OCR 设置', '有道 OCR', '格式优化', 'OCR 菜单', '隐藏截图提示', 'ocr', 'screenshot'],
  },
  {
    id: 'advanced-window',
    page: 'advanced',
    titleKey: '窗口管理',
    keywords: ['窗口管理', '最大高度', '自动钉住', 'window', 'height', 'pin'],
  },
  {
    id: 'advanced-network',
    page: 'advanced',
    titleKey: '网络',
    keywords: ['网络', '网络代理', 'proxy', '服务超时', 'timeout', 'network', 'http', 'socks5'],
  },
  {
    id: 'advanced-http',
    page: 'advanced',
    titleKey: 'HTTP 服务器',
    keywords: ['HTTP 服务器', 'HTTP 端口', 'API', '127.0.0.1', 'server', 'port'],
  },
  {
    id: 'advanced-logs',
    page: 'advanced',
    titleKey: '日志',
    keywords: ['日志', '调试日志', '导出日志', '日志目录', 'logs', 'debug'],
  },
  {
    id: 'advanced-data',
    page: 'advanced',
    titleKey: '数据',
    keywords: ['数据', '查询历史', '生词本', '导出设置', '导入设置', '恢复默认设置', 'data', 'vocabulary', 'backup', 'reset', 'import', 'export'],
  },
  {
    id: 'advanced-anki',
    page: 'advanced',
    titleKey: 'Anki Connect',
    keywords: ['Anki', 'Anki Connect', 'Anki 字段', '牌组', '笔记类型', 'deck', 'note', 'flashcard'],
  },
  // Privacy
  {
    id: 'privacy-statement',
    page: 'privacy',
    titleKey: '隐私声明',
    keywords: ['隐私', '隐私声明', '权限', '屏幕录制', '辅助功能', 'privacy', 'permissions', 'accessibility', 'screen recording'],
  },
  // About
  {
    id: 'about-app',
    page: 'about',
    titleKey: '关于',
    keywords: ['关于', '版本', '更新', '检查更新', '自动检查应用更新', 'Beta', '更新源', 'GitHub', '贡献者', '开源致谢', 'about', 'version', 'update', 'credits'],
  },
]

export function matchSearchSections(query: string): SearchSection[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  return SETTINGS_SEARCH_INDEX.filter(
    (s) =>
      s.titleKey.toLowerCase().includes(q) ||
      s.keywords.some((kw) => kw.toLowerCase().includes(q)),
  )
}

export function listOf(cfg: Config, category: string): Provider[] {
  switch (category) {
    case 'ocr':
      return cfg.ocr ?? []
    case 'translate':
      return cfg.translate ?? []
    case 'dict':
      return cfg.dict ?? []
    case 'tts':
      return cfg.tts ?? []
    default:
      return []
  }
}

const directFields: Record<string, keyof Provider> = {
  apiKey: 'apiKey',
  secret: 'secret',
  appId: 'appId',
  baseUrl: 'baseUrl',
  model: 'model',
  prompt: 'prompt',
}

export function fieldOf(p: Provider, key: string): string {
  const name = directFields[key]
  if (name) return (p[name] as string | undefined) ?? ''
  return p.extra?.[key] ?? ''
}

export function setField(p: Provider, key: string, value: string): Provider {
  if (directFields[key]) return { ...p, [key]: value } as Provider
  return { ...p, extra: { ...(p.extra ?? {}), [key]: value } }
}

export function usable(p: Provider, typ?: ServiceType): boolean {
  if (!typ) return true
  return (typ.fields ?? []).every((f) => !f.required || fieldOf(p, f.key) !== '')
}

export const REQUIREMENT_ORDER = ['built-in', 'no-key', 'cli', 'key'] as const
export type Requirement = (typeof REQUIREMENT_ORDER)[number]

export function requirementOf(kind: string, meta?: ServiceType): Requirement {
  if (kind.endsWith('-cli')) return 'cli'
  if (meta?.free) return 'no-key'
  if (!meta) return 'built-in'
  if ((meta.fields ?? []).some((f) => f.required)) return 'key'
  return 'built-in'
}

export async function saveList(category: string, list: Provider[]): Promise<void> {
  const fresh = await SettingsService.Get()
  const next: Config = { ...fresh }
  if (category === 'ocr') next.ocr = list
  if (category === 'translate') next.translate = list
  if (category === 'dict') next.dict = list
  if (category === 'tts') next.tts = list
  await SettingsService.Save(next)
}

export function orderProviders(list: Provider[], selected: string[]): Provider[] {
  const by = new Map(list.map((p) => [p.id, p]))
  const picked = selected.map((id) => by.get(id)).filter((p): p is Provider => !!p)
  for (const p of picked) by.delete(p.id)
  return [...picked, ...by.values()]
}
