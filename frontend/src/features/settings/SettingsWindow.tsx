import { useCallback } from 'react'
import { SettingsShell } from './SettingsShell'

// SettingsWindow keeps a memoized onSaved callback so switching tabs never
// re-triggers backend config fetches (fixing P0-5 tab-switch re-fetch storm).
export default function SettingsWindow() {
  const handleSaved = useCallback(() => undefined, [])
  return <SettingsShell onSaved={handleSaved} />
}
