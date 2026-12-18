import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetLocaleForTest } from '../../services/i18n'

const mocks = vi.hoisted(() => ({
  frameDataURL: vi.fn(),
  lastCaptureArea: vi.fn(),
  captureReady: vi.fn(),
  cancel: vi.fn(),
  commit: vi.fn(),
  settingsGet: vi.fn(),
}))

vi.mock('../../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/api')>()
  return {
    ...actual,
    Service: {
      ...actual.Service,
      FrameDataURL: mocks.frameDataURL,
      LastCaptureArea: mocks.lastCaptureArea,
      CaptureReady: mocks.captureReady,
      Cancel: mocks.cancel,
      Commit: mocks.commit,
    },
    SettingsService: {
      ...actual.SettingsService,
      Get: mocks.settingsGet,
    },
  }
})

import CaptureOverlay from './CaptureOverlay'

describe('CaptureOverlay', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetLocaleForTest('zh-CN')
  })

  afterEach(() => cleanup())

  it('produces zero unhandled promise rejections when startup RPCs reject (#8 P0)', async () => {
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason)
    }
    const onWindowUnhandled = (ev: PromiseRejectionEvent) => {
      unhandled.push(ev.reason)
    }
    const nodeProc = (
      globalThis as unknown as {
        process?: {
          on: (event: string, fn: (reason: unknown) => void) => void
          off: (event: string, fn: (reason: unknown) => void) => void
        }
      }
    ).process
    nodeProc?.on('unhandledRejection', onUnhandled)
    window.addEventListener('unhandledrejection', onWindowUnhandled)

    mocks.frameDataURL.mockRejectedValue(new Error('permission denied'))
    mocks.lastCaptureArea.mockRejectedValue(new Error('no area'))
    mocks.settingsGet.mockRejectedValue(new Error('config unavailable'))
    mocks.captureReady.mockRejectedValue(new Error('window closed'))

    try {
      render(<CaptureOverlay frame={0} live={false} />)
      expect(
        await screen.findByText('无法读取截图，请在系统设置中授予屏幕录制权限后重试。'),
      ).toBeInTheDocument()

      await waitFor(() => {
        expect(mocks.captureReady).toHaveBeenCalledWith(0)
      })
      // Allow microtasks to flush so any unhandled rejection would surface.
      await new Promise((r) => setTimeout(r, 20))
      expect(unhandled).toHaveLength(0)
    } finally {
      nodeProc?.off('unhandledRejection', onUnhandled)
      window.removeEventListener('unhandledrejection', onWindowUnhandled)
    }
  })
})
