# Installa Dante (Windows) dal repository o dallo zip di release.
# Uso: powershell -ExecutionPolicy Bypass -File .\installa.ps1 [-Prefisso CARTELLA]
# Prefisso predefinito: $env:DANTE_PREFIX oppure $env:LOCALAPPDATA\Dante
# Richiede Node.js >= 18. NOTA: su Windows sono verificati interprete e
# strumenti; la compilazione nativa e' NOT TESTED (docs/LIMITI.md).
param([string]$Prefisso = $(if ($env:DANTE_PREFIX) { $env:DANTE_PREFIX } else { Join-Path $env:LOCALAPPDATA "Dante" }))
$ErrorActionPreference = "Stop"

$Sorgente = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Error "Node.js non trovato: installa Node.js >= 18 da https://nodejs.org"
  exit 1
}
$VersioneNode = [int]((node --version) -replace '^v(\d+).*', '$1')
if ($VersioneNode -lt 18) {
  Write-Error "Serve Node.js >= 18 (trovato $(node --version))"
  exit 1
}
if (-not (Test-Path (Join-Path $Sorgente "dante.js")) -or
    -not (Test-Path (Join-Path $Sorgente "libreria"))) {
  Write-Error "dante.js/libreria non trovati accanto a installa.ps1 ($Sorgente)"
  exit 1
}

New-Item -ItemType Directory -Force -Path $Prefisso | Out-Null
Copy-Item (Join-Path $Sorgente "dante.js") (Join-Path $Prefisso "dante.js") -Force
$LibreriaDest = Join-Path $Prefisso "libreria"
if (Test-Path $LibreriaDest) { Remove-Item $LibreriaDest -Recurse -Force }
Copy-Item (Join-Path $Sorgente "libreria") $LibreriaDest -Recurse

$Wrapper = Join-Path $Prefisso "dante.cmd"
"@echo off`r`nnode `"%~dp0dante.js`" %*" | Set-Content -Path $Wrapper -Encoding ascii

$Versione = & $Wrapper versione
if ($LASTEXITCODE -ne 0) {
  Write-Error "Installazione non riuscita: $Wrapper versione e' uscito con codice $LASTEXITCODE"
  exit 1
}
Write-Host "Installato: $Versione in $Prefisso"
if (($env:PATH -split ";") -contains $Prefisso) {
  Write-Host "Provalo: dante versione"
} else {
  Write-Host "Aggiungi $Prefisso al PATH utente, poi riapri il terminale: dante versione"
}
