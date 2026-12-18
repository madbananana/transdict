import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UpdateInfo } from '../../services/api'
import { resetLocaleForTest } from '../../services/i18n'

const mocks = vi.hoisted(() => {
  let updateListener: ((info: UpdateInfo) => void) | null = null
  return {
    updateInfo: vi.fn(),
    startUpdate: vi.fn(),
    cancelUpdate: vi.fn(),
    hideUpdate: vi.fn(),
    skipUpdate: vi.fn(),
    openUpdatePage: vi.fn(),
    onUpdateChanged: vi.fn((cb: (info: UpdateInfo) => void) => {
      updateListener = cb
      return () => {
        updateListener = null
      }
    }),
    emitUpdate: (info: UpdateInfo) => updateListener?.(info),
  }
})

vi.mock('../../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/api')>()
  return {
    ...actual,
    Service: {
      ...actual.Service,
      UpdateInfo: mocks.updateInfo,
      StartUpdate: mocks.startUpdate,
      CancelUpdate: mocks.cancelUpdate,
      HideUpdate: mocks.hideUpdate,
      SkipUpdate: mocks.skipUpdate,
      OpenUpdatePage: mocks.openUpdatePage,
    },
    onUpdateChanged: mocks.onUpdateChanged,
  }
})

import UpdateWindow from './UpdateWindow'

describe('UpdateWindow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetLocaleForTest('zh-CN')
    mocks.updateInfo.mockResolvedValue({
      current: '0.2.0',
      version: '0.3.0',
      url: 'https://example.com/release',
      notes: '## Highlights\n- Faster OCR\n<script>window.__xss=1</script>',
      state: 'idle',
      percent: 0,
      received: 0,
      total: 0,
      message: '',
    })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('computes and displays live MB/s download speed across two downloading events 500ms apart (P0-4)', async () => {
    const nowSpy = vi.spyOn(Date, 'now')
    nowSpy.mockReturnValue(10_000)

    render(<UpdateWindow />)
    await screen.findByText('新版本 0.3.0')

    act(() => {
      mocks.emitUpdate({
        current: '0.2.0',
        version: '0.3.0',
        url: 'https://example.com/release',
        notes: 'Notes',
        state: 'downloading',
        percent: 10,
        received: 1024 * 1024, // 1 MB
        total: 10 * 1024 * 1024, // 10 MB
        message: '',
      })
    })

    // Advance 500ms and deliver another 1 MB -> instant speed is 2.0 MB/s.
    nowSpy.mockReturnValue(10_500)
    act(() => {
      mocks.emitUpdate({
        current: '0.2.0',
        version: '0.3.0',
        url: 'https://example.com/release',
        notes: 'Notes',
        state: 'downloading',
        percent: 20,
        received: 2 * 1024 * 1024, // 2 MB
        total: 10 * 1024 * 1024, // 10 MB
        message: '',
      })
    })

    expect(screen.getByText(/2\.0 MB\/s/)).toBeInTheDocument()
    expect(screen.getByText(/2\.0 MB \/ 10\.0 MB/)).toBeInTheDocument()
  })

  it('sanitizes markdown release notes and renders indeterminate progress bar when total is 0', async () => {
    const { container } = render(<UpdateWindow />)
    await screen.findByText('Highlights')
    expect(container.querySelector('script')).toBeNull()

    act(() => {
      mocks.emitUpdate({
        current: '0.2.0',
        version: '0.3.0',
        url: '',
        notes: '',
        state: 'downloading',
        percent: 0,
        received: 512 * 1024,
        total: 0,
        message: '',
      })
    })

    const bar = screen.getByRole('progressbar')
    expect(bar).toHaveClass('is-indeterminate')
  })
})
