//go:build windows

package update

import (
	"strings"
	"testing"
)

func TestWindowsInstallScriptGuards(t *testing.T) {
	for _, want := range []string{
		`$installDir = (Split-Path -Parent $Exe).TrimEnd('\')`,
		`$silentArgs = "/S /D=" + $installDir`,
		`$interactiveArgs = "/D=" + $installDir`,
		`if ($null -ne $code -and $code -ne 0)`,
		`Get-FileHash -LiteralPath $Path -Algorithm SHA256`,
		`[System.Diagnostics.FileVersionInfo]::GetVersionInfo($Path)`,
		`Wait-AppProcesses $AppPid $Exe 20`,
		`if (-not (Wait-Installed $Exe $Version $beforeHash 120))`,
		`Start-Process -FilePath $Exe -WorkingDirectory $installDir`,
	} {
		if !strings.Contains(installScript, want) {
			t.Errorf("windows installScript missing %q", want)
		}
	}
	if strings.Contains(installScript, `if ($before -and -not (Wait-Installed`) {
		t.Error("windows installScript must never skip Wait-Installed when $before is empty")
	}
	if strings.Contains(installScript, "if ($code -ne 0)") {
		t.Error("windows installScript must guard against $null ExitCode on elevated UAC child")
	}
}
