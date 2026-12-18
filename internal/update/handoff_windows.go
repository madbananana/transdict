//go:build windows

package update

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"syscall"
	"time"
)

// Launch stages a small PowerShell script that waits for this process to exit,
// runs the NSIS installer, and reopens the app. Passing the paths as -File
// arguments avoids the quoting and newline problems of -Command, and the ready
// file proves the helper really started: a script that never runs must not be
// allowed to quit the app into a broken update.
//
// version is the release being installed. The helper waits until the exe on
// disk reports it before starting the app: an elevated installer can outlive
// the process Start-Process waited for, and starting the old build is what
// makes the app come back and ask for the same update again.
func Launch(path, version string) (bool, string, error) {
	exe, err := os.Executable()
	if err != nil {
		return false, "", fmt.Errorf("无法定位当前程序：%w", err)
	}
	dir := filepath.Dir(path)
	scriptPath := filepath.Join(dir, "install.ps1")
	logPath := filepath.Join(dir, "install.log")
	readyPath := logPath + ".ready"
	_ = os.Remove(readyPath)
	if err := os.WriteFile(scriptPath, []byte(installScript), 0o600); err != nil {
		return false, "", fmt.Errorf("无法写入更新脚本：%w", err)
	}

	cmd := exec.Command(powershell(),
		"-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
		"-File", scriptPath,
		"-AppPid", strconv.Itoa(os.Getpid()),
		"-Installer", path,
		"-Exe", exe,
		"-Log", logPath,
		"-Version", version,
	)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	if err := cmd.Start(); err != nil {
		return false, "", fmt.Errorf("无法启动更新程序：%w", err)
	}

	// PowerShell's cold start can take a few seconds; if the marker never
	// appears, the helper failed to parse or launch, and the app stays open.
	deadline := time.Now().Add(8 * time.Second)
	for time.Now().Before(deadline) {
		if _, err := os.Stat(readyPath); err == nil {
			_ = cmd.Process.Release()
			return true, "正在安装新版本，应用即将退出；安装完成后会自动重新打开。", nil
		}
		time.Sleep(100 * time.Millisecond)
	}
	_ = cmd.Process.Kill()
	_ = cmd.Process.Release()
	return false, "", errors.New("更新程序没有启动，请稍后重试")
}

// installScript stays ASCII: Windows PowerShell 5.1 reads a BOM-less file in
// the ANSI code page, and the log is for diagnosis rather than the interface.
// $PID is a read-only automatic variable, hence $AppPid.
const installScript = `param(
  [Parameter(Mandatory=$true)][int]$AppPid,
  [Parameter(Mandatory=$true)][string]$Installer,
  [Parameter(Mandatory=$true)][string]$Exe,
  [Parameter(Mandatory=$true)][string]$Log,
  [Parameter(Mandatory=$true)][string]$Version
)

$ErrorActionPreference = 'Continue'
function Write-Log([string]$Text) {
  try {
    "$(Get-Date -Format o) $Text" | Out-File -FilePath $Log -Append -Encoding utf8
  } catch {
  }
}

# The version resource and SHA-256 hash prove that the binary on disk was
# genuinely replaced; reading them while the installer is still writing can
# fail briefly, so Wait-Installed polls until both version and content land.
function Get-ExeVersion([string]$Path) {
  try {
    $info = [System.Diagnostics.FileVersionInfo]::GetVersionInfo($Path)
    if ($info.ProductVersion) { return [string]$info.ProductVersion }
    if ($info.FileVersion) { return [string]$info.FileVersion }
    return ''
  } catch {
    return ''
  }
}

function Get-FileSha256([string]$Path) {
  try {
    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash
  } catch {
    return ''
  }
}

function Parse-VersionParts([string]$Raw) {
  $clean = ($Raw -replace '^[^0-9]*', '') -replace '[^0-9.].*$', ''
  if (-not $clean) { return $null }
  $parts = $clean.Split('.')
  $out = @(0, 0, 0, 0)
  for ($i = 0; $i -lt 4 -and $i -lt $parts.Length; $i++) {
    $n = 0
    if (-not [int]::TryParse($parts[$i], [ref]$n)) { return $null }
    $out[$i] = $n
  }
  return ,$out
}

function Test-VersionAtLeast([string]$Have, [string]$Want) {
  $a = Parse-VersionParts $Have
  $b = Parse-VersionParts $Want
  if ($null -eq $a -or $null -eq $b) { return $false }
  for ($i = 0; $i -lt 4; $i++) {
    if ($a[$i] -gt $b[$i]) { return $true }
    if ($a[$i] -lt $b[$i]) { return $false }
  }
  return $true
}

function Wait-Installed([string]$Path, [string]$Want, [string]$BeforeHash, [int]$Seconds) {
  $deadline = (Get-Date).AddSeconds($Seconds)
  while ((Get-Date) -lt $deadline) {
    $ver = Get-ExeVersion $Path
    $hash = Get-FileSha256 $Path
    $verOk = (-not $Want) -or (Test-VersionAtLeast $ver $Want)
    $changed = (-not $BeforeHash) -or ($hash -and ($hash -ne $BeforeHash))
    if ($verOk -and $changed) { return $true }
    Start-Sleep -Milliseconds 500
  }
  return $false
}

function Wait-AppProcesses([int]$TargetPid, [string]$ExePath, [int]$Seconds) {
  $deadline = (Get-Date).AddSeconds($Seconds)
  $targetNorm = $ExePath.ToLowerInvariant()
  $procName = [IO.Path]::GetFileNameWithoutExtension($ExePath)
  while ((Get-Date) -lt $deadline) {
    $alive = $false
    if (Get-Process -Id $TargetPid -ErrorAction SilentlyContinue) {
      $alive = $true
    } else {
      try {
        foreach ($proc in (Get-Process -Name $procName -ErrorAction SilentlyContinue)) {
          try {
            if ($proc.Path -and ($proc.Path.ToLowerInvariant() -eq $targetNorm)) {
              $alive = $true
              break
            }
          } catch {}
        }
      } catch {}
    }
    if (-not $alive) { return }
    Start-Sleep -Milliseconds 200
  }
  try {
    foreach ($proc in (Get-Process -Name $procName -ErrorAction SilentlyContinue)) {
      try {
        if ($proc.Id -eq $TargetPid -or ($proc.Path -and ($proc.Path.ToLowerInvariant() -eq $targetNorm))) {
          Write-Log ("stopping lingering process " + $proc.Id)
          Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
        }
      } catch {}
    }
  } catch {}
  Start-Sleep -Milliseconds 500
}

$installDir = (Split-Path -Parent $Exe).TrimEnd('\')
Write-Log "waiting for process $AppPid (installDir=$installDir)"
try {
  [IO.File]::WriteAllText(($Log + '.ready'), '1')
} catch {
  Write-Log ("could not write the ready marker: " + $_.Exception.Message)
}

Wait-AppProcesses $AppPid $Exe 20
Start-Sleep -Milliseconds 400
$before = Get-ExeVersion $Exe
$beforeHash = Get-FileSha256 $Exe
Write-Log ("application exited; version on disk is " + $before + " hash=" + $beforeHash)

# NSIS requires /D= to be the final parameter without quotes, even when the
# path contains spaces; passing it ensures custom install dirs get updated.
$silentArgs = "/S /D=" + $installDir
$interactiveArgs = "/D=" + $installDir

$ErrorActionPreference = 'Stop'
try {
  Write-Log ("running installer silently: " + $silentArgs)
  $p = Start-Process -FilePath $Installer -ArgumentList $silentArgs -Wait -PassThru
  # Reading ExitCode from an elevated UAC child in Windows PowerShell 5.1 can
  # return $null (or throw); treat unreadable exit code as unknown instead of
  # falsely failing ($null -ne 0 is true in PowerShell) into a duplicate run.
  $code = $null
  try { $code = $p.ExitCode } catch { Write-Log ("could not read the installer exit code: " + $_.Exception.Message) }
  Write-Log ("installer exit code: " + $code)
  if ($null -ne $code -and $code -ne 0) {
    throw ("the installer returned " + $code)
  }
} catch {
  Write-Log ("silent install failed: " + $_.Exception.Message)
  try {
    Write-Log ("opening the installer interactively: " + $interactiveArgs)
    Start-Process -FilePath $Installer -ArgumentList $interactiveArgs -Wait
    Write-Log "interactive installer finished"
  } catch {
    Write-Log ("interactive install failed: " + $_.Exception.Message)
  }
}

$ErrorActionPreference = 'Continue'
# The exit code says the installer was started, not that it finished: an
# elevated copy can still be copying when Start-Process returns. Starting the
# app before the replacement lands brings the old build back, which then
# offers the very update that was just installed.
if (-not (Wait-Installed $Exe $Version $beforeHash 120)) {
  Write-Log ("version on disk is still " + (Get-ExeVersion $Exe) + " hash=" + (Get-FileSha256 $Exe) + ", wanted " + $Version)
  try {
    Write-Log ("re-running the installer interactively: " + $interactiveArgs)
    Start-Process -FilePath $Installer -ArgumentList $interactiveArgs -Wait
  } catch {
    Write-Log ("interactive re-run failed: " + $_.Exception.Message)
  }
  if (-not (Wait-Installed $Exe $Version $beforeHash 60)) {
    Write-Log ("still not installed: " + (Get-ExeVersion $Exe) + " hash=" + (Get-FileSha256 $Exe))
  }
}

Start-Sleep -Milliseconds 300
Write-Log ("starting $Exe (" + (Get-ExeVersion $Exe) + ")")
try {
  Start-Process -FilePath $Exe -WorkingDirectory $installDir
} catch {
  Write-Log ("could not start the application: " + $_.Exception.Message)
}
try {
  Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue
} catch {}
`

// powershell resolves the executable that ships with every supported Windows,
// because a GUI launch can inherit a PATH without System32.
func powershell() string {
	if _, err := exec.LookPath("powershell.exe"); err == nil {
		return "powershell.exe"
	}
	root := os.Getenv("SystemRoot")
	if root == "" {
		root = `C:\Windows`
	}
	return filepath.Join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
}
