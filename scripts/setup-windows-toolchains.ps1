# Z Studio Windows toolchain bootstrap
# Run from an elevated PowerShell:
#   Set-ExecutionPolicy -Scope Process Bypass
#   .\scripts\setup-windows-toolchains.ps1 -All
[CmdletBinding()]
param(
  [switch]$Android,
  [switch]$LinuxTerminal,
  [switch]$All
)
$ErrorActionPreference = "Stop"

if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
  throw "Windows Package Manager (winget) is required. Update App Installer from Microsoft Store, then rerun."
}

if ($All) { $Android = $true; $LinuxTerminal = $true }

Write-Host "Installing shared Z Studio development prerequisites..." -ForegroundColor Cyan
winget install --id EclipseAdoptium.Temurin.17.JDK --exact --accept-package-agreements --accept-source-agreements --silent
winget install --id Git.Git --exact --accept-package-agreements --accept-source-agreements --silent

if ($Android) {
  Write-Host "Installing Android Studio (includes Android SDK Manager)..." -ForegroundColor Cyan
  winget install --id Google.AndroidStudio --exact --accept-package-agreements --accept-source-agreements --silent
  Write-Host "After installation, open Android Studio > SDK Manager and install Android 15/API 35, Build Tools 35.0.0 and Platform Tools. Accept the Android SDK licenses." -ForegroundColor Yellow
  Write-Host "Gradle 8.9 is resolved through the project's Gradle Wrapper; do not install a conflicting global Gradle." -ForegroundColor Yellow
}

if ($LinuxTerminal) {
  Write-Host "Enabling WSL2 and installing Kali Linux..." -ForegroundColor Cyan
  wsl --install --no-launch
  Write-Host "Restart Windows when prompted, then run: wsl --install -d kali-linux" -ForegroundColor Yellow
  Write-Host "Launch Kali once to create its Linux username/password. WSL2/Kali requires a Windows restart and may require virtualization enabled in BIOS." -ForegroundColor Yellow
}

Write-Host ""
Write-Host "Bootstrap commands submitted. Close and reopen PowerShell, then verify:" -ForegroundColor Green
Write-Host "  java -version"
Write-Host "  git --version"
if ($LinuxTerminal) { Write-Host "  wsl --status" }
if ($Android) { Write-Host "  Open Android Studio > SDK Manager to finish API 35 setup." }
