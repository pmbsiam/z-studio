param([string]$SourceDirectory="",[string]$OutputPath="",[string]$Version="",[string]$PackageName="PMBSIAM.ZStudio",[string]$Publisher="CN=PMB SIAM",[string]$DisplayName="Z Studio",[string]$Description="IntelliJ-inspired IDE for the Z programming language",[string]$ExecutableName="Z Studio.exe")
$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$unpacked = if ($SourceDirectory) { (Resolve-Path $SourceDirectory).Path } else { Join-Path $repoRoot "release/win-unpacked" }
$release = if ($OutputPath) { Split-Path -Parent $OutputPath } else { Join-Path $repoRoot "release" }
$layout = Join-Path $release "msix-layout"
$verify = Join-Path $release "msix-verify"
if (-not (Test-Path (Join-Path $unpacked $ExecutableName))) { throw "Windows app bundle is missing its expected executable: $ExecutableName" }
$packagePath = Join-Path $repoRoot "package.json"
$package = if (Test-Path $packagePath) { Get-Content $packagePath -Raw | ConvertFrom-Json } else { $null }
$packageVersion = if ($Version) { $Version } elseif ($package) { $package.version } else { "1.0.0" }
$versionParts = @($packageVersion.Split("."))
while ($versionParts.Count -lt 4) { $versionParts += "0" }
$version = ($versionParts[0..3] -join ".")
$makeAppx = Get-ChildItem (Join-Path ${env:ProgramFiles(x86)} "Windows Kits/10/bin") -Filter "MakeAppx.exe" -Recurse -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1
if (-not $makeAppx) { throw "Windows SDK MakeAppx.exe was not found on this build host." }
if (Test-Path $layout) { Remove-Item $layout -Recurse -Force }
if (Test-Path $verify) { Remove-Item $verify -Recurse -Force }
New-Item -ItemType Directory -Path $layout -Force | Out-Null
Copy-Item (Join-Path $unpacked "*") $layout -Recurse -Force
$assets = Join-Path $layout "Assets"
New-Item -ItemType Directory -Path $assets -Force | Out-Null
Add-Type -AssemblyName System.Drawing
function New-ZStudioPng([string]$Path,[int]$Width,[int]$Height) {
  $bitmap = New-Object System.Drawing.Bitmap($Width,$Height)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.Clear([System.Drawing.Color]::FromArgb(23,25,35))
  $fontSize = [Math]::Max(16,[Math]::Min($Width,$Height) * 0.58)
  $font = New-Object System.Drawing.Font("Segoe UI",$fontSize,[System.Drawing.FontStyle]::Bold,[System.Drawing.GraphicsUnit]::Pixel)
  $brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(169,151,255))
  $format = New-Object System.Drawing.StringFormat
  $format.Alignment = [System.Drawing.StringAlignment]::Center
  $format.LineAlignment = [System.Drawing.StringAlignment]::Center
  $graphics.DrawString("Z",$font,$brush,(New-Object System.Drawing.RectangleF(0,0,$Width,$Height)),$format)
  $bitmap.Save($Path,[System.Drawing.Imaging.ImageFormat]::Png)
  $format.Dispose();$brush.Dispose();$font.Dispose();$graphics.Dispose();$bitmap.Dispose()
}
New-ZStudioPng (Join-Path $assets "StoreLogo.png") 50 50
New-ZStudioPng (Join-Path $assets "Square44x44Logo.png") 44 44
New-ZStudioPng (Join-Path $assets "Square150x150Logo.png") 150 150
New-ZStudioPng (Join-Path $assets "Wide310x150Logo.png") 310 150
$manifest = @"
<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10" xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10" xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities" IgnorableNamespaces="uap rescap">
  <Identity Name="$PackageName" Publisher="$Publisher" Version="$version" ProcessorArchitecture="x64" />
  <Properties><DisplayName>$DisplayName</DisplayName><PublisherDisplayName>PMB SIAM</PublisherDisplayName><Logo>Assets\StoreLogo.png</Logo></Properties>
  <Dependencies><TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.17763.0" MaxVersionTested="10.0.26100.0" /></Dependencies>
  <Resources><Resource Language="en-us" /></Resources>
  <Applications>
    <Application Id="ZStudio" Executable="$ExecutableName" EntryPoint="Windows.FullTrustApplication">
      <uap:VisualElements DisplayName="$DisplayName" Description="$Description" BackgroundColor="#171923" Square150x150Logo="Assets\Square150x150Logo.png" Square44x44Logo="Assets\Square44x44Logo.png">
        <uap:DefaultTile Wide310x150Logo="Assets\Wide310x150Logo.png" />
      </uap:VisualElements>
    </Application>
  </Applications>
  <Capabilities><rescap:Capability Name="runFullTrust" /></Capabilities>
</Package>
"@
Set-Content -Path (Join-Path $layout "AppxManifest.xml") -Value $manifest -Encoding UTF8
$output = if ($OutputPath) { $OutputPath } else { Join-Path $release ("Z-Studio-" + $packageVersion + "-x64.msix") }
if (Test-Path $output) { Remove-Item $output -Force }
& $makeAppx.FullName pack /d $layout /p $output /o
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $output)) { throw "MakeAppx failed to create the MSIX package." }
New-Item -ItemType Directory -Path $verify -Force | Out-Null
& $makeAppx.FullName unpack /p $output /d $verify
if ($LASTEXITCODE -ne 0) { throw "MakeAppx could not unpack the generated MSIX for verification." }
if (-not (Test-Path (Join-Path $verify "AppxManifest.xml")) -or -not (Test-Path (Join-Path $verify $ExecutableName))) { throw "MSIX verification failed: manifest or application executable is missing." }
Remove-Item $verify -Recurse -Force
Write-Host ("Created and unpack-verified unsigned MSIX: " + $output)
Write-Host "MSIX is unsigned. Install/deployment requires a trusted signing certificate."
