import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Config, Label, ServiceType } from '../../services/api'
import { resetLocaleForTest } from '../../services/i18n'

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  save: vi.fn(),
  categories: vi.fn(),
  categoriesFor: vi.fn(),
  slots: vi.fn(),
  contexts: vi.fn(),
  languages: vi.fn(),
  serviceTypes: vi.fn(),
  serviceHelp: vi.fn(),
  updateProvider: vi.fn(),
  logFolder: vi.fn(),
  version: vi.fn(),
  takeSettingsPage: vi.fn(),
  setSettingsPage: vi.fn(),
  closeSettings: vi.fn(),
  shortcutProblems: vi.fn(),
  onCommand: vi.fn(() => () => undefined),
  onUpdateChanged: vi.fn(() => () => undefined),
}))

vi.mock('../../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/api')>()
  return {
    ...actual,
    Service: {
      ...actual.Service,
      TakeSettingsPage: mocks.takeSettingsPage,
      SetSettingsPage: mocks.setSettingsPage,
      CloseSettings: mocks.closeSettings,
      ShortcutProblems: mocks.shortcutProblems,
    },
    SettingsService: {
      ...actual.SettingsService,
      Get: mocks.get,
      Save: mocks.save,
      Categories: mocks.categories,
      CategoriesFor: mocks.categoriesFor,
      Slots: mocks.slots,
      Contexts: mocks.contexts,
      Languages: mocks.languages,
      ServiceTypes: mocks.serviceTypes,
      ServiceHelp: mocks.serviceHelp,
      UpdateProvider: mocks.updateProvider,
      LogFolder: mocks.logFolder,
      Version: mocks.version,
    },
    onCommand: mocks.onCommand,
    onUpdateChanged: mocks.onUpdateChanged,
  }
})

import SettingsWindow from './SettingsWindow'

const sampleConfig: Config = {
  ocr: [
    { id: 'ocr-1', category: 'ocr', kind: 'vision', label: '视觉大模型', enabled: true, model: 'gpt-4o-mini' },
  ],
  translate: [
    { id: 'tr-1', category: 'translate', kind: 'google', label: 'Google 翻译', enabled: true },
    { id: 'tr-2', category: 'translate', kind: 'openai', label: 'OpenAI', enabled: true, apiKey: '' },
  ],
  dict: [
    { id: 'dict-1', category: 'dict', kind: 'youdao', label: '有道词典', enabled: true },
  ],
  tts: [],
  seed: 1,
  shortcutSeed: 1,
  sourceLang: 'auto',
  targetLang: 'auto',
  firstLang: 'en',
  secondLang: 'zh-CN',
  detectOptimize: 'none',
  shortcuts: { input: ['cmd+shift+a'] },
  appShortcuts: {},
  selections: {},
  theme: 'dark',
  uiLang: 'zh-CN',
  proxy: '',
  timeout: 0,
  pinned: false,
  autoPin: false,
  mouseSelect: false,
  blocklist: [],
  ttsAuto: 'off',
  defaultTTS: '',
  pronunciation: 'us',
  resultFont: '3',
  hideSameLang: false,
  mainX: 0,
  mainY: 0,
  mainW: 0,
  mainH: 0,
  settingsX: 0,
  settingsY: 0,
  settingsW: 0,
  settingsH: 0,
  updateURL: '',
  autoUpdate: true,
  skippedUpdate: '',
  includeBeta: false,
  clearInputOnQuery: false,
  keepLastOnNoSelection: false,
  selectTextOnOpen: false,
  autoQueryOCR: true,
  autoQueryPaste: false,
  autoQueryTyping: false,
  autoPronounceWord: false,
  autoCopySelect: false,
  autoCopyOCR: false,
  autoCopy: false,
  showGoogleLink: true,
  showAppleDictLink: true,
  showEudicLink: false,
  showQuickActionButton: true,
  markdownRender: true,
  hideMainWindow: false,
  preferYoudaoWord: true,
  classicalMinLength: 20,
  autoShowQueryIcon: false,
  queryIconExcludeLang: '',
  queryIconMinLength: 0,
  queryIconClickOnly: false,
  forceCopy: false,
  forceCopyKind: 'menu',
  preferAppleScriptAPI: false,
  replaceCompatible: false,
  autoSelectAllText: false,
  removeBooksExcerpt: false,
  replaceNewlineSpace: false,
  autoRemoveComments: false,
  autoWordSegment: false,
  enableYoudaoOCR: false,
  ocrTextNormalize: true,
  hideScreenshotTip: false,
  maxHeightPct: 80,
  enableHTTPServer: false,
  httpPort: '8080',
  saveHistory: true,
  vocabularyNotebook: false,
  vocabularyDir: '',
  ankiEnabled: false,
  ankiEndpoint: 'http://127.0.0.1:8765',
  ankiDeck: 'Default',
  ankiModel: 'Basic',
  ankiMappings: [{ field: 'Front', template: '{Word}' }],
  windowConfig: { main: { input: true, langBar: true } },
  showInDock: false,
  hideMenuBarIcon: false,
  showOCRMenu: true,
  menuBarIconStyle: 'rounded',
  loginItem: false,
} as Config

const sampleCats: Label[] = [
  { key: 'translate', name: '翻译' },
  { key: 'dict', name: '词典' },
  { key: 'ocr', name: 'OCR' },
]

const sampleTypes: Record<string, ServiceType[]> = {
  translate: [
    {
      category: 'translate',
      kind: 'google',
      name: 'Google 翻译',
      free: true,
      multi: false,
      fields: [],
      default: sampleConfig.translate![0],
    },
    {
      category: 'translate',
      kind: 'openai',
      name: 'OpenAI',
      free: false,
      multi: true,
      fetchModels: true,
      fields: [{ key: 'apiKey', label: 'API Key', secret: true, required: true }],
      default: sampleConfig.translate![1],
    },
  ],
  dict: [
    {
      category: 'dict',
      kind: 'youdao',
      name: '有道词典',
      free: true,
      multi: false,
      fields: [],
      default: sampleConfig.dict![0],
    },
  ],
  ocr: [
    {
      category: 'ocr',
      kind: 'vision',
      name: '视觉大模型',
      free: false,
      multi: true,
      fetchModels: true,
      fields: [
        { key: 'apiKey', label: 'API Key', secret: true, required: true },
        { key: 'model', label: '模型', secret: false, required: false },
      ],
      default: sampleConfig.ocr![0],
    },
  ],
}

describe('SettingsShell & Pages', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    resetLocaleForTest('zh-CN')
    mocks.get.mockResolvedValue(sampleConfig)
    mocks.save.mockResolvedValue(undefined)
    mocks.categories.mockResolvedValue(sampleCats)
    mocks.categoriesFor.mockResolvedValue(sampleCats)
    mocks.slots.mockResolvedValue([{ key: 'input', name: '输入翻译' }])
    mocks.contexts.mockResolvedValue([{ key: 'main', name: '主窗口' }])
    mocks.languages.mockResolvedValue([
      { code: 'en', name: '英语' },
      { code: 'zh-CN', name: '简体中文' },
    ])
    mocks.serviceTypes.mockImplementation((cat: string) =>
      Promise.resolve(sampleTypes[cat] ?? []),
    )
    mocks.serviceHelp.mockResolvedValue({ title: '', url: '' })
    mocks.updateProvider.mockResolvedValue(undefined)
    mocks.logFolder.mockResolvedValue('/tmp/logs')
    mocks.version.mockResolvedValue('0.2.0')
    mocks.takeSettingsPage.mockResolvedValue('')
    mocks.setSettingsPage.mockResolvedValue(undefined)
    mocks.shortcutProblems.mockResolvedValue([])
  })

  afterEach(() => {
    cleanup()
  })

  it('narrows visible sections via search filter and renders semantic non-error Toast on save', async () => {
    render(<SettingsWindow />)

    await screen.findByText('查询语言')
    expect(screen.getByText('自动复制')).toBeInTheDocument()

    // Search narrows General sections down to Display (字体大小) and hides unrelated cards.
    const searchBox = screen.getByLabelText('搜索设置…')
    fireEvent.change(searchBox, { target: { value: '字体' } })
    expect(screen.getByText('字体大小')).toBeInTheDocument()
    expect(screen.queryByText('查询语言')).not.toBeInTheDocument()
    expect(screen.queryByText('自动复制')).not.toBeInTheDocument()

    // Clear search and toggle a setting -> renders semantic success Toast (role="status", not error).
    fireEvent.change(searchBox, { target: { value: '' } })
    const toggle = await screen.findByLabelText('粘贴后自动查询')
    fireEvent.click(toggle)

    const toast = await screen.findByRole('status')
    expect(toast).toHaveClass('td-toast--success')
    expect(toast).not.toHaveClass('td-toast--error')
    expect(toast).toHaveTextContent('已保存')
  })

  it('auto-selects first provider on ServicesPage and avoids tab-switch re-fetch storm (P0-5)', async () => {
    render(<SettingsWindow />)
    await screen.findByText('查询语言')

    const initialGetCalls = mocks.get.mock.calls.length

    // Switch to Services tab — should NOT re-fetch SettingsService.Get.
    fireEvent.click(screen.getByRole('tab', { name: '服务' }))

    // First provider in first category (Google 翻译) is auto-selected immediately in detail header.
    await screen.findByRole('heading', { name: 'Google 翻译' })
    expect(screen.queryByText('从左侧选择一个服务查看配置。')).not.toBeInTheDocument()
    // Localized requirement badge instead of raw 'no-key' slug.
    expect(screen.getAllByText('免密钥').length).toBeGreaterThan(0)

    // Switch to OCR category -> auto-selects first OCR provider (视觉大模型) and exposes FetchModels button!
    fireEvent.click(screen.getByRole('tab', { name: 'OCR' }))
    await screen.findByRole('heading', { name: '视觉大模型' })
    expect(await screen.findByRole('button', { name: '从云端获取模型' })).toBeInTheDocument()

    // Switching back and forth between tabs triggers 0 extra SettingsService.Get calls.
    fireEvent.click(screen.getByRole('tab', { name: '快捷键' }))
    await screen.findByText('全局快捷键')
    expect(mocks.get.mock.calls.length).toBe(initialGetCalls)
  })

  it('buffers Anki input edits locally and commits on blur instead of per keystroke (P0-5)', async () => {
    render(<SettingsWindow />)
    await screen.findByText('查询语言')

    fireEvent.click(screen.getByRole('tab', { name: '高级' }))
    const deckInput = await screen.findByDisplayValue('Default')

    // Typing multiple times must NOT invoke SettingsService.Save yet.
    fireEvent.change(deckInput, { target: { value: 'V' } })
    fireEvent.change(deckInput, { target: { value: 'Vo' } })
    fireEvent.change(deckInput, { target: { value: 'Vocab' } })
    expect(mocks.save).not.toHaveBeenCalled()

    // Blurring commits once with the final value.
    fireEvent.blur(deckInput)
    await waitFor(() => {
      expect(mocks.save).toHaveBeenCalledTimes(1)
    })
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ ankiDeck: 'Vocab' }))
  })
})
