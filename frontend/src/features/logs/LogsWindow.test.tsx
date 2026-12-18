import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetLocaleForTest } from '../../services/i18n'

const mocks = vi.hoisted(() => ({
  logFile: vi.fn(),
  logTail: vi.fn(),
  copyText: vi.fn(),
  closeLogs: vi.fn(),
  revealLogs: vi.fn(),
}))

vi.mock('../../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/api')>()
  return {
    ...actual,
    Service: {
      ...actual.Service,
      LogFile: mocks.logFile,
      LogTail: mocks.logTail,
      CopyText: mocks.copyText,
      CloseLogs: mocks.closeLogs,
    },
    SettingsService: {
      ...actual.SettingsService,
      RevealLogs: mocks.revealLogs,
    },
  }
})

import LogsWindow from './LogsWindow'

describe('LogsWindow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetLocaleForTest('zh-CN')
    mocks.logFile.mockResolvedValue('/Users/demo/Library/Logs/transdict.log')
    mocks.logTail.mockResolvedValue(
      'INFO app started\nWARN slow provider openai\nERROR network timeout\n',
    )
    mocks.copyText.mockResolvedValue(true)
    mocks.revealLogs.mockResolvedValue(undefined)
  })

  afterEach(() => cleanup())

  it('filters log lines, toggles pause/resume auto-scroll, copies logs, and reveals log folder', async () => {
    render(<LogsWindow />)

    await screen.findByText(/INFO app started/)
    expect(screen.getByText('3 行')).toBeInTheDocument()

    // Filter down to ERROR lines.
    const filterInput = screen.getByLabelText('筛选日志…')
    fireEvent.change(filterInput, { target: { value: 'error' } })
    expect(screen.getByText('1 行')).toBeInTheDocument()
    expect(screen.getByText('ERROR network timeout')).toBeInTheDocument()

    // Toggle Pause -> Resume auto-scroll.
    const pauseBtn = screen.getByRole('button', { name: '暂停滚动' })
    fireEvent.click(pauseBtn)
    expect(screen.getByRole('button', { name: '恢复滚动' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    // Copy currently filtered logs.
    const copyBtn = screen.getByRole('button', { name: '复制日志' })
    fireEvent.click(copyBtn)
    await waitFor(() => {
      expect(mocks.copyText).toHaveBeenCalledWith('ERROR network timeout')
    })
    expect(await screen.findByRole('button', { name: '已复制' })).toBeInTheDocument()

    // Reveal log folder.
    fireEvent.click(screen.getByRole('button', { name: '打开日志目录' }))
    expect(mocks.revealLogs).toHaveBeenCalledTimes(1)
  })
})
