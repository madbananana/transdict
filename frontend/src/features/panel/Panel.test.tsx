import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Config, HistoryEntry, Response } from '../../services/api'

const mocks = vi.hoisted(() => {
  const resultHandlers = new Set<(res: Response) => void>()
  const busyHandlers = new Set<(text: string) => void>()
  const commandHandlers = new Set<(name: string) => void>()
  const configHandlers = new Set<() => void>()
  const menuHandlers = new Set<(action: string) => void>()

  return {
    resultHandlers,
    busyHandlers,
    commandHandlers,
    configHandlers,
    menuHandlers,
    onResultCount: 0,
    Service: {
      Ask: vi.fn(),
      Prompt: vi.fn(),
      PanelLast: vi.fn(),
      History: vi.fn(),
      FitMain: vi.fn(),
      ClosePanel: vi.fn(),
      OpenSettings: vi.fn(),
      OpenHistory: vi.fn(),
      OpenLogs: vi.fn(),
      OpenPermission: vi.fn(),
      Start: vi.fn(),
      CatchSelection: vi.fn(),
      ClipboardQuery: vi.fn(),
      CopyText: vi.fn(),
      TogglePin: vi.fn(),
      TransformText: vi.fn(),
      FavoriteQuery: vi.fn(),
      ForgetLast: vi.fn(),
      ReTranslate: vi.fn(),
      SetResultFont: vi.fn(),
      SetTargetLang: vi.fn(),
      DetectText: vi.fn(),
      StarHistory: vi.fn(),
      Retry: vi.fn(),
      RetryOCR: vi.fn(),
      StopTranslate: vi.fn(),
      QueryText: vi.fn(),
      QueryInApp: vi.fn(),
      ClipboardText: vi.fn(),
      ReplaceWithText: vi.fn(),
      AddToAnki: vi.fn(),
      Toast: vi.fn(),
      OpenLink: vi.fn(),
      OpenQuickLink: vi.fn(),
      MaskAndRecognize: vi.fn(),
    },
    SettingsService: {
      Get: vi.fn(),
      Languages: vi.fn(),
      ServiceTypes: vi.fn(),
      SetSourceLang: vi.fn(),
      SetTargetLang: vi.fn(),
      SelectModel: vi.fn(),
    },
  }
})

vi.mock('../../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/api')>()
  return {
    ...actual,
    Service: mocks.Service,
    SettingsService: mocks.SettingsService,
    onResult: (_role: string, fn: (res: Response) => void) => {
      mocks.onResultCount++
      mocks.resultHandlers.add(fn)
      return () => {
        mocks.resultHandlers.delete(fn)
      }
    },
    onBusy: (_role: string, fn: (text: string) => void) => {
      mocks.busyHandlers.add(fn)
      return () => {
        mocks.busyHandlers.delete(fn)
      }
    },
    onCommand: (fn: (name: string) => void) => {
      mocks.commandHandlers.add(fn)
      return () => {
        mocks.commandHandlers.delete(fn)
      }
    },
    onConfig: (fn: () => void) => {
      mocks.configHandlers.add(fn)
      return () => {
        mocks.configHandlers.delete(fn)
      }
    },
    onMenuAction: (_role: string, fn: (action: string) => void) => {
      mocks.menuHandlers.add(fn)
      return () => {
        mocks.menuHandlers.delete(fn)
      }
    },
    useLangNames: () => ({ en: '英语', 'zh-CN': '简体中文' }),
    usePlayingKey: () => '',
    stopSpeech: vi.fn(),
    toggleSpeech: vi.fn().mockResolvedValue(undefined),
    readAloud: vi.fn().mockResolvedValue(undefined),
    openQuickLink: vi.fn().mockResolvedValue(true),
  }
})

import { resetLocaleForTest } from '../../services/i18n'
import { EmptyState } from './EmptyState'
import Panel from './Panel'

function makeConfig(overrides: Partial<Config> = {}): Config {
  return {
    sourceLang: 'auto',
    targetLang: 'zh-CN',
    theme: 'dark',
    uiLang: 'zh-CN',
    resultFont: '1',
    pinned: false,
    showQuickActionButton: true,
    markdownRender: true,
    translate: [
      { id: 'openai-1', kind: 'openai', label: 'OpenAI', enabled: true },
    ],
    dict: [],
    ...overrides,
  } as unknown as Config
}

beforeEach(() => {
  resetLocaleForTest('zh-CN')
  mocks.resultHandlers.clear()
  mocks.busyHandlers.clear()
  mocks.commandHandlers.clear()
  mocks.configHandlers.clear()
  mocks.menuHandlers.clear()
  mocks.onResultCount = 0

  for (const fn of Object.values(mocks.Service)) fn.mockReset()
  for (const fn of Object.values(mocks.SettingsService)) fn.mockReset()

  mocks.SettingsService.Get.mockResolvedValue(makeConfig())
  mocks.SettingsService.Languages.mockResolvedValue([
    { code: 'en', name: '英语' },
    { code: 'zh-CN', name: '简体中文' },
  ])
  mocks.SettingsService.ServiceTypes.mockResolvedValue([
    { kind: 'openai', prompt: true },
  ])
  mocks.Service.PanelLast.mockResolvedValue(null)
  mocks.Service.History.mockResolvedValue([])
  mocks.Service.FitMain.mockResolvedValue(undefined)
  mocks.Service.Ask.mockResolvedValue(undefined)
  mocks.Service.Prompt.mockResolvedValue(undefined)
  mocks.Service.OpenSettings.mockResolvedValue(undefined)
  mocks.Service.ClosePanel.mockResolvedValue(undefined)
  mocks.Service.CopyText.mockResolvedValue(true)
  mocks.Service.DetectText.mockResolvedValue('en')
})

afterEach(() => {
  cleanup()
})

describe('EmptyState', () => {
  it('shows zero-config onboarding card when no services are enabled', () => {
    const onOpenSettings = vi.fn()
    render(
      <EmptyState
        cfg={makeConfig({ translate: [], dict: [] })}
        onPickQuery={vi.fn()}
        onOpenSettings={onOpenSettings}
      />,
    )

    expect(screen.getByText('尚未启用翻译服务')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '去配置服务' }))
    expect(onOpenSettings).toHaveBeenCalledTimes(1)
  })

  it('loads and deduplicates recent/favorite queries and triggers lookup on click', async () => {
    const history: HistoryEntry[] = [
      { id: '1', kind: 'text', context: 'main', source: 'serendipity', favorite: true, createdAt: 100 },
      { id: '2', kind: 'text', context: 'main', source: 'serendipity', favorite: false, createdAt: 99 },
      { id: '3', kind: 'text', context: 'main', source: 'ubiquitous', favorite: false, createdAt: 98 },
    ]
    mocks.Service.History.mockResolvedValue(history)
    const onPickQuery = vi.fn()

    render(
      <EmptyState
        cfg={makeConfig()}
        onPickQuery={onPickQuery}
        onOpenSettings={vi.fn()}
      />,
    )

    expect(await screen.findByRole('button', { name: 'serendipity' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'serendipity' })).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'ubiquitous' }))
    expect(onPickQuery).toHaveBeenCalledWith('ubiquitous')
  })
})

describe('Panel', () => {
  it('renders EmptyState initially and exposes explicit Settings button in TitleBar', async () => {
    render(<Panel />)

    expect(await screen.findByText('输入文字开始查词或翻译')).toBeInTheDocument()
    const settingsBtn = screen.getByRole('button', { name: '设置' })
    fireEvent.click(settingsBtn)
    expect(mocks.Service.OpenSettings).toHaveBeenCalledTimes(1)
  })

  it('P0-2 fix: toggling Quick Actions popover does NOT re-subscribe Wails listeners or reset state', async () => {
    render(<Panel />)
    await waitFor(() => expect(mocks.Service.PanelLast).toHaveBeenCalledTimes(1))
    expect(mocks.onResultCount).toBe(1)

    const textarea = screen.getByPlaceholderText('输入内容，Enter 查询，Shift + Enter 换行') as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: 'ephemeral' } })
    expect(textarea.value).toBe('ephemeral')

    // Emit a live result into the panel
    act(() => {
      for (const fn of mocks.resultHandlers) {
        fn({
          id: 'q-1',
          context: 'main',
          mode: 'input',
          sourceText: 'ephemeral',
          detected: 'en',
          targetLang: 'zh-CN',
          elapsedMs: 120,
          translate: [
            { provider: 'openai-1', label: 'OpenAI', text: '短暂的', elapsedMs: 120 },
          ],
        })
      }
    })
    expect(screen.getByText('短暂的')).toBeInTheDocument()

    // Open and close Quick Actions popover multiple times
    const quickBtn = screen.getByRole('button', { name: '快捷动作' })
    fireEvent.click(quickBtn)
    expect(screen.getByRole('menu', { name: '快捷动作' })).toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('menu', { name: '快捷动作' })).not.toBeInTheDocument()
    // Escape dismissed popover, must NOT close panel
    expect(mocks.Service.ClosePanel).not.toHaveBeenCalled()

    // Listeners and bootstrap must NOT have torn down or re-run, and state stays intact
    expect(mocks.onResultCount).toBe(1)
    expect(mocks.Service.PanelLast).toHaveBeenCalledTimes(1)
    expect(textarea.value).toBe('ephemeral')
    expect(screen.getByText('短暂的')).toBeInTheDocument()
  })

  it('keeps AI prompt drawer collapsed by default and opens presets + custom prompt on toggle', async () => {
    render(<Panel />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'AI 改写' })).toBeInTheDocument())

    expect(screen.queryByRole('button', { name: '润色' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'AI 改写' }))
    expect(screen.getByRole('button', { name: '润色' })).toBeInTheDocument()

    const textarea = screen.getByPlaceholderText('输入内容，Enter 查询，Shift + Enter 换行')
    fireEvent.change(textarea, { target: { value: 'hello world' } })
    fireEvent.click(screen.getByRole('button', { name: '润色' }))

    expect(mocks.Service.Prompt).toHaveBeenCalledWith(
      'hello world',
      '在不改变原意的前提下润色下面的文字，使其更地道、通顺：',
    )
  })

  it('handles RPC failures cleanly via safeCall with zero unhandled rejections', async () => {
    mocks.Service.PanelLast.mockRejectedValue(new Error('backend offline'))
    mocks.Service.Ask.mockRejectedValue(new Error('网络不可用'))

    render(<Panel />)
    await waitFor(() => expect(mocks.Service.PanelLast).toHaveBeenCalledTimes(1))

    const textarea = screen.getByPlaceholderText('输入内容，Enter 查询，Shift + Enter 换行')
    fireEvent.change(textarea, { target: { value: 'resilience' } })
    fireEvent.click(screen.getByRole('button', { name: '翻译' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('网络不可用')
  })

  it('uses fresh state in keyboard shortcuts and Go menu actions (no stale closures)', async () => {
    render(<Panel />)
    await waitFor(() => expect(mocks.SettingsService.Get).toHaveBeenCalledTimes(1))

    const textarea = screen.getByPlaceholderText('输入内容，Enter 查询，Shift + Enter 换行')
    fireEvent.change(textarea, { target: { value: 'closure-free' } })

    // Trigger copy via Go menu action -> must copy the freshly typed text
    act(() => {
      for (const fn of mocks.menuHandlers) fn('copy')
    })
    expect(mocks.Service.CopyText).toHaveBeenCalledWith('closure-free')
  })
})
