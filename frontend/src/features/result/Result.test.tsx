import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DictResult, Response, TranslateResult } from '../../services/api'

const mocks = vi.hoisted(() => ({
  Service: {
    Retry: vi.fn(),
    RetryOCR: vi.fn(),
    StopTranslate: vi.fn(),
    CopyText: vi.fn(),
    OpenSettings: vi.fn(),
    StarHistory: vi.fn(),
    ReTranslate: vi.fn(),
    QueryText: vi.fn(),
    AddToAnki: vi.fn(),
    Toast: vi.fn(),
    ReplaceWithText: vi.fn(),
    OpenQuickLink: vi.fn(),
    OpenLink: vi.fn(),
    Ask: vi.fn(),
    MaskAndRecognize: vi.fn(),
  },
  SettingsService: {
    SelectModel: vi.fn(),
  },
  toggleAudioUrl: vi.fn(),
  toggleSpeech: vi.fn(),
  stopSpeech: vi.fn(),
}))

vi.mock('../../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/api')>()
  return {
    ...actual,
    Service: mocks.Service,
    SettingsService: mocks.SettingsService,
    toggleAudioUrl: mocks.toggleAudioUrl,
    toggleSpeech: mocks.toggleSpeech,
    stopSpeech: mocks.stopSpeech,
    usePlayingKey: () => '',
    openQuickLink: vi.fn().mockResolvedValue(true),
    openURL: vi.fn(),
  }
})

import { resetLocaleForTest } from '../../services/i18n'
import { DictCard } from './DictCard'
import { ResultColumns, SkippedHint } from './ResultColumns'
import { TranslateCard } from './TranslateCard'

beforeEach(() => {
  resetLocaleForTest('zh-CN')
  for (const fn of Object.values(mocks.Service)) fn.mockReset()
  mocks.SettingsService.SelectModel.mockReset()
  mocks.toggleAudioUrl.mockReset().mockResolvedValue(undefined)
  mocks.toggleSpeech.mockReset().mockResolvedValue(undefined)
  mocks.stopSpeech.mockReset()
  mocks.Service.CopyText.mockResolvedValue(true)
  mocks.Service.OpenSettings.mockResolvedValue(undefined)
  mocks.Service.StopTranslate.mockResolvedValue(undefined)
  mocks.Service.Retry.mockResolvedValue(undefined)
  mocks.Service.StarHistory.mockResolvedValue(true)
  mocks.Service.AddToAnki.mockResolvedValue(undefined)
  mocks.Service.Toast.mockResolvedValue(undefined)
  mocks.SettingsService.SelectModel.mockResolvedValue(undefined)
})

afterEach(() => {
  cleanup()
})

describe('TranslateCard', () => {
  it('renders opaque Popover ModelMenu and calls SelectModel on selection', () => {
    const item: TranslateResult = {
      provider: 'openai-1',
      label: 'OpenAI',
      text: '你好，世界',
      elapsedMs: 420,
      model: 'gpt-4o-mini',
      models: ['gpt-4o-mini', 'gpt-4.1'],
    }
    render(<TranslateCard item={item} resetKey="r1" />)

    expect(screen.getByText('420ms')).toBeInTheDocument()
    const chip = screen.getByRole('button', { name: '切换模型: gpt-4o-mini' })
    fireEvent.click(chip)

    const listbox = screen.getByRole('listbox', { name: '切换模型' })
    expect(listbox).toHaveClass('td-popover')
    expect(listbox).toHaveClass('td-model-popover')

    fireEvent.click(screen.getByRole('option', { name: 'gpt-4.1' }))
    expect(mocks.SettingsService.SelectModel).toHaveBeenCalledWith('openai-1', 'gpt-4.1')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('renders clean semantic error state without legacy emoji/English-comma prefix', () => {
    const item: TranslateResult = {
      provider: 'openai-1',
      label: 'OpenAI',
      text: '',
      elapsedMs: 120,
      error: 'API Key 无效',
    }
    render(<TranslateCard item={item} resetKey="r2" />)

    const alert = screen.getByRole('alert')
    expect(alert).toHaveClass('td-result-error')
    expect(alert).toHaveTextContent('失败')
    expect(alert).toHaveTextContent('API Key 无效')
    expect(alert.textContent).not.toContain('💥')
    expect(alert.textContent).not.toContain('失败,')
  })

  it('shows live streaming pulse badge, elapsed latency, and Stop button while streaming', () => {
    const item: TranslateResult = {
      provider: 'claude-1',
      label: 'Claude',
      text: '正在翻译',
      elapsedMs: 1350,
      streaming: true,
    }
    render(<TranslateCard item={item} resetKey="r3" context="main" />)

    expect(screen.getByText('生成中…')).toBeInTheDocument()
    expect(screen.getByText('1.4s')).toBeInTheDocument()

    const stopBtn = screen.getByRole('button', { name: '停止生成' })
    fireEvent.click(stopBtn)
    expect(mocks.Service.StopTranslate).toHaveBeenCalledWith('main', 'claude-1')
  })

  it('sanitizes rendered Markdown and strips unsafe scripts', () => {
    const item: TranslateResult = {
      provider: 'openai-1',
      label: 'OpenAI',
      text: '**bold** <script>alert(1)</script>',
      elapsedMs: 200,
      markdown: true,
    }
    const { container } = render(<TranslateCard item={item} resetKey="r4" markdown />)
    expect(container.querySelector('strong')).toHaveTextContent('bold')
    expect(container.querySelector('script')).toBeNull()
  })
})

describe('DictCard & EntryView', () => {
  it('does NOT duplicate definitions[0], splits space-separated exchange, and renders etymology without colon', () => {
    const onEdit = vi.fn()
    const item: DictResult = {
      provider: 'youdao-dict',
      label: '有道词典',
      elapsedMs: 85,
      entries: [
        {
          word: 'run',
          phonetics: [
            { lang: 'US', symbol: '[rʌn]', audio: 'https://example.com/run-us.mp3' },
            { lang: 'UK', symbol: '[rɒn]', audio: 'https://example.com/run-uk.mp3' },
          ],
          definitions: [
            { pos: 'v.', meanings: ['跑，奔跑', '经营'] },
            { pos: 'n.', meanings: ['奔跑'] },
          ],
          exchange: ['复数：runs', '过去式 ran'],
          etymology: 'Old English rinnan',
        },
      ],
    }

    render(<DictCard item={item} resetKey="d1" onEdit={onEdit} anki translation="跑" />)

    // First definition meaning must appear exactly ONCE (no duplicate primaryGloss above definitions!)
    expect(screen.getAllByText(/跑，奔跑/)).toHaveLength(1)

    // Both colon-separated and space-separated exchange entries render clickable word buttons
    fireEvent.click(screen.getByRole('button', { name: 'runs' }))
    expect(onEdit).toHaveBeenCalledWith('runs')
    fireEvent.click(screen.getByRole('button', { name: 'ran' }))
    expect(onEdit).toHaveBeenCalledWith('ran')

    // Etymology heading has NO trailing colon
    expect(screen.getByText('词源')).toBeInTheDocument()
    expect(screen.queryByText('词源：')).not.toBeInTheDocument()

    // Phonetic click uses unified toggleAudioUrl
    fireEvent.click(screen.getByRole('button', { name: '播放音频 美' }))
    expect(mocks.toggleAudioUrl).toHaveBeenCalledWith(
      'https://example.com/run-us.mp3',
      expect.stringContaining('https://example.com/run-us.mp3'),
      undefined,
    )

    // Anki button passes etymology cleanly
    fireEvent.click(screen.getByRole('button', { name: '添加到 Anki' }))
    expect(mocks.Service.AddToAnki).toHaveBeenCalledWith(
      expect.objectContaining({ word: 'run', etymology: 'Old English rinnan' }),
    )
  })

  it('sanitizes HTML MDX entries via DOM allowlist sanitizer', () => {
    const item: DictResult = {
      provider: 'mdx',
      label: 'MDict',
      elapsedMs: 12,
      entries: [
        {
          word: 'safe',
          text: '<p>Safe <b>word</b></p><svg onload="alert(1)"></svg><img src="x" onerror="alert(2)">',
        },
      ],
    }
    const { container } = render(<DictCard item={item} resetKey="d2" />)
    const mdx = container.querySelector('.td-entry__mdx') as HTMLElement
    expect(mdx).toBeInTheDocument()
    expect(mdx.querySelector('b')).toHaveTextContent('word')
    expect(mdx.querySelector('svg')).toBeNull()
    expect(mdx.querySelector('img')).toBeNull()
  })
})

describe('ResultColumns & SkippedHint', () => {
  it('SkippedHint opens Settings when clicking 去配置 →', () => {
    render(<SkippedHint names={['OpenAI', 'DeepL']} />)
    expect(screen.getByText('尚未配置：OpenAI、DeepL')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '去配置 →' }))
    expect(mocks.Service.OpenSettings).toHaveBeenCalledTimes(1)
  })

  it('toggles Favorite state accurately via StarHistory', async () => {
    const res: Response = {
      id: 'res-42',
      context: 'main',
      mode: 'input',
      sourceText: 'hello',
      detected: 'en',
      targetLang: 'zh-CN',
      elapsedMs: 150,
      translate: [
        { provider: 'google', label: 'Google', text: '你好', elapsedMs: 150 },
      ],
    }
    render(<ResultColumns res={res} busy="" />)

    const favBtn = screen.getByRole('button', { name: '收藏' })
    expect(favBtn).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(favBtn)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '已收藏' })).toHaveAttribute('aria-pressed', 'true')
    })
  })
})
