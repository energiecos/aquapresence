[CmdletBinding()]
param(
  [ValidateSet('Menu','Install','Demo','RemoveDemo','Clean','Export')]
  [string]$Action = 'Menu',
  [string]$Destination
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).ProviderPath
$demo = Join-Path $root 'data\demo'
$db = Join-Path $demo 'aquapresence.db'
$generated = @('apps\api\dist','apps\web\dist','packages\shared\dist','test-results','playwright-report','e2e\.data','e2e\.auth','e2e\.preview')

# Reject reparse points, including junctions in parent directories.
function Assert-LocalFolder([string]$Path) {
  $full = [IO.Path]::GetFullPath($Path)
  if (!$full.StartsWith($root + '\',[StringComparison]::OrdinalIgnoreCase)) { throw "Chemin externe refusé $full" }
  $current = $full
  while ($current -ne $root) {
    if (Test-Path -LiteralPath $current) {
      $item = Get-Item -LiteralPath $current -Force
      if (!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
          (Resolve-Path -LiteralPath $current).ProviderPath -ne $current) { throw "Chemin inattendu $current" }
    }
    $current = Split-Path -Parent $current
  }
}

function Assert-Tree([string]$Path) {
  Assert-LocalFolder $Path
  foreach ($entry in Get-ChildItem -LiteralPath $Path -Force) {
    if ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Lien refusé $($entry.FullName)" }
    if ($entry.PSIsContainer) { Assert-Tree $entry.FullName }
  }
}

function Assert-Stopped([int[]]$Ports) {
  foreach ($port in $Ports) {
    if ([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port -contains $port) {
      throw "Port $port occupé. Arrêtez la démo ou le service concerné puis réessayez."
    }
  }
}

function Install-Demo {
  Assert-LocalFolder $demo
  if (Test-Path -LiteralPath $demo) { Assert-Tree $demo }
  $env:NODE_ENV = 'development'
  $env:DATABASE_PATH = $db
  $env:DATA_DIR = $demo
  $env:PORT = '3000'
  $env:WEB_DIR = $null
  $env:ADMIN_INITIAL_USERNAME = $null
  $env:ADMIN_INITIAL_PASSWORD = $null
  $env:ADMIN_INITIAL_PASSWORD_FILE = $null
  if (!(Get-Command node.exe -ErrorAction SilentlyContinue) -or !(Get-Command pnpm.cmd -ErrorAction SilentlyContinue)) {
    throw 'Installez Node.js 24.11 ou ultérieur et pnpm 11.5.1. Voir README.md.'
  }
  if (!(Test-Path 'apps\api\node_modules\.bin\tsx.cmd') -or !(Test-Path 'apps\web\node_modules\.bin\vite.cmd')) {
    & pnpm.cmd install --frozen-lockfile
    if ($LASTEXITCODE) { throw 'Installation des dépendances incomplète.' }
  }
  if (Test-Path -LiteralPath $db -PathType Leaf) {
    Write-Host "Démo existante conservée dans $demo"
    return
  }
  if ((Test-Path -LiteralPath $demo) -and (Get-ChildItem -LiteralPath $demo -Force)) {
    throw 'Le dossier de démonstration contient des fichiers sans base. Vérifiez-le avant de continuer.'
  }
  & pnpm.cmd --filter api db:seed
  if ($LASTEXITCODE -or !(Test-Path -LiteralPath $db -PathType Leaf)) { throw 'Création de la démo incomplète.' }
  Write-Host "Démo installée dans $demo"
}

function Remove-DemoData {
  Assert-LocalFolder $demo
  if (!(Test-Path -LiteralPath $demo)) { Write-Host 'Aucune démo installée.'; return }
  Assert-Stopped @(3000,5173)
  Assert-Tree $demo
  foreach ($entry in Get-ChildItem -LiteralPath $demo -Force) {
    if ($entry.Name -notmatch '^(aquapresence\.db(-wal|-shm|-journal)?|archives|backups)$') {
      throw "Fichier inattendu dans la démo. Vérifiez $($entry.FullName)"
    }
  }
  Write-Host "Effacement définitif de $demo et de ses sauvegardes, archives et saisies locales."
  if ((Read-Host 'Tapez SUPPRIMER pour confirmer') -cne 'SUPPRIMER') { Write-Host 'Démo conservée.'; return }
  Assert-Stopped @(3000,5173)
  Assert-Tree $demo
  Remove-Item -LiteralPath $demo -Force -Recurse
  Write-Host 'Démo supprimée. Effacez aussi les données du site localhost:5173 dans votre navigateur.'
}

function Clear-Generated {
  $paths = foreach ($relative in $generated) {
    $path = Join-Path $root $relative
    Assert-LocalFolder $path
    if (Test-Path -LiteralPath $path) { Assert-Tree $path; $path }
  }
  if (!$paths) { Write-Host 'Aucune sortie de compilation ou de test à enlever.'; return }
  Write-Host "Dossiers générés à supprimer :"
  $paths | ForEach-Object { Write-Host $_ }
  if ((Read-Host 'Tapez NETTOYER pour confirmer') -cne 'NETTOYER') { Write-Host 'Dossiers conservés.'; return }
  Assert-Stopped @(3000,5173,3196)
  foreach ($path in $paths) {
    Assert-Tree $path
    Remove-Item -LiteralPath $path -Recurse -Force
  }
  Write-Host 'Nettoyage terminé. Les sources, les dépendances, les bases du club et la démo restent en place.'
}

function Export-Release {
  $target = Join-Path $root 'livraison'
  Assert-LocalFolder $target
  if (Test-Path -LiteralPath $target) { Assert-Tree $target }
  & (Join-Path $PSScriptRoot 'package-release.ps1')
  $version = (Get-Content 'apps/api/package.json' -Raw | ConvertFrom-Json).version
  $name = "AquaPresence-$version.zip"
  $zip = Join-Path $target $name
  $hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
  if ((Get-Content -LiteralPath "$zip.sha256" -Raw).Split(' ')[0] -ne $hash) { throw 'Somme locale incorrecte.' }
  Write-Host "ZIP propre et somme SHA-256 disponibles dans $target"
  $dest = $Destination
  if (!$provided) {
    $dest = Read-Host 'Dossier NAS existant (ex. \\NAS\partage\livraisons) ou Entrée pour rester en local'
  }
  if ([string]::IsNullOrWhiteSpace($dest)) { return }
  $dest = $dest.Trim().Trim('"')
  if ($dest -notmatch '^(\\\\[^\\]+\\[^\\]+|[a-zA-Z]:[\\/])' -or !(Test-Path -LiteralPath $dest -PathType Container)) {
    throw "Dossier inaccessible. Vérifiez le chemin et vos droits Windows. ZIP conservé dans $target"
  }
  $folder = Join-Path (Resolve-Path -LiteralPath $dest).ProviderPath ("AquaPresence-$version-" + (Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
  New-Item -ItemType Directory -Path $folder | Out-Null
  $final = Join-Path $folder $name
  $temp = "$final.partial"
  [IO.File]::Copy($zip,$temp,$false)
  if ((Get-FileHash -LiteralPath $temp -Algorithm SHA256).Hash -ne $hash) { throw "Copie incomplète $temp" }
  [IO.File]::Copy("$zip.sha256","$final.sha256",$false)
  if ((Get-Content -LiteralPath "$final.sha256" -Raw).Split(' ')[0] -ne $hash) { throw 'Somme distante incorrecte.' }
  Rename-Item -LiteralPath $temp -NewName $name
  Write-Host "Copie vérifiée sur $final"
}

$provided = $PSBoundParameters.ContainsKey('Destination')
Push-Location -LiteralPath $root
try {
  if ($Action -eq 'Menu') {
    Write-Host 'AquaPresence'
    Write-Host '1  Installer si nécessaire et lancer la démo'
    Write-Host '2  Installer la démo sans la lancer'
    Write-Host '3  Supprimer la démo et ses sauvegardes'
    Write-Host '4  Préparer le ZIP de production et le copier sur le NAS'
    Write-Host '5  Nettoyer les compilations et les tests'
    Write-Host '0  Quitter'
    $Action = switch (Read-Host 'Votre choix') {
      '1' { 'Demo' }
      '2' { 'Install' }
      '3' { 'RemoveDemo' }
      '4' { 'Export' }
      '5' { 'Clean' }
      default { return }
    }
  }
  switch ($Action) {
    'Demo' {
      Assert-Stopped @(3000,5173)
      Install-Demo
      Write-Host 'http://localhost:5173   admin / camille / julien   Mot de passe : demo-aquapresence'
      Write-Host 'Ctrl+C pour arrêter la démonstration.'
      & pnpm.cmd dev
      if ($LASTEXITCODE) { throw 'Démo arrêtée.' }
    }
    'Install' { Install-Demo }
    'RemoveDemo' { Remove-DemoData }
    'Clean' { Clear-Generated }
    'Export' {
      Export-Release
      Write-Host 'Docker reste à démarrer manuellement. Voir docs\DEPLOIEMENT.md.'
      if (!$provided) { Clear-Generated }
    }
  }
} finally { Pop-Location }
