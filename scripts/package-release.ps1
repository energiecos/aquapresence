# Build the deployment source archive from an explicit list. Never recurse into databases or dependencies.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$version = (Get-Content -LiteralPath (Join-Path $root 'apps/api/package.json') -Raw | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Invalid version' }
Push-Location -LiteralPath $root
try { node scripts/sbom.mjs; if ($LASTEXITCODE) { throw 'SBOM failed' } } finally { Pop-Location }
$target = Join-Path $root 'livraison'
New-Item -Path $target -ItemType Directory -Force | Out-Null
$out = Join-Path $target "AquaPresence-$version.zip"
$files = @(
  'LICENSE',
  'apps/web/public/push.js',
  'Dockerfile', '.dockerignore', 'docker-compose.yml', 'docker-compose.synology.yml', 'docker-compose.vps.yml', 'deploy/Caddyfile', 'deploy/env.example',
  'package.json', 'pnpm-workspace.yaml', 'pnpm-lock.yaml', 'tsconfig.base.json',
  'apps/api/package.json', 'apps/api/tsconfig.json', 'apps/api/tsconfig.build.json',
  'apps/api/scripts/copy-migrations.mjs',
  'apps/web/package.json', 'apps/web/tsconfig.json', 'apps/web/vite.config.ts', 'apps/web/index.html',
  'packages/shared/package.json', 'packages/shared/tsconfig.json', 'packages/shared/tsconfig.build.json',
  'scripts/check-production.mjs',
  'docs/SECURITE-2.19.md', 'docs/chantier/DROITS-2.19.md', 'docs/chantier/ACCES-2.19.md', 'docs/ETAT-RECETTE.md', 'docs/DEPLOIEMENT.md', 'docs/MAINTENANCE.md', 'docs/FUTUR-NOTATION.md', 'docs/RECETTE/RECETTE-2.3.md', 'docs/RECETTE/RECETTE-2.4.md', 'docs/RECETTE/RECETTE-2.5.md', 'docs/RECETTE/RECETTE-2.6.md', 'docs/RECETTE/RECETTE-2.7.md', 'docs/RECETTE/RECETTE-2.8.md', 'docs/RECETTE/RECETTE-2.9.md', 'docs/RECETTE/RECETTE-2.10.md', 'docs/RECETTE/RECETTE-2.11.md', 'docs/RECETTE/RECETTE-2.12.md', 'docs/RECETTE/RECETTE-2.13.md', 'docs/RECETTE/RECETTE-2.14.md', 'docs/RECETTE/RECETTE-2.15.md', 'docs/RECETTE/RECETTE-2.16.md', 'docs/RECETTE/RECETTE-2.17.md', 'docs/RECETTE/RECETTE-2.18.md', 'docs/RECETTE/RECETTE-2.19.md', 'docs/RECETTE/RECETTE-2.20.md', 'docs/RECETTE/RECETTE-2.20.1.md', 'docs/RECETTE/RECETTE-2.20.2.md', 'docs/RECETTE/RECETTE-2.20.3.md', 'docs/RECETTE/RECETTE-2.20.4.md', 'docs/RECETTE/RECETTE-2.21.0.md', 'docs/RECETTE/RECETTE-2.22.0.md', 'docs/RECETTE/RECETTE-2.23.0.md', 'docs/RECETTE/RECETTE-2.24.0.md', 'docs/RECETTE/RECETTE-2.25.0.md', 'docs/RECETTE/RECETTE-2.26.0.md', 'docs/RECETTE/RECETTE-2.26.1.md', 'docs/RECETTE/RECETTE-2.27.0.md', 'docs/RECETTE/RECETTE-2.28.0.md', 'docs/RECETTE/RECETTE-2.29.0.md', 'docs/RECETTE/RECETTE-2.30.0.md', 'docs/RECETTE/RECETTE-2.31.0.md', 'docs/RECETTE/RECETTE-2.32.0.md', 'docs/RECETTE/RECETTE-2.33.0.md', 'docs/RECETTE/RECETTE-2.34.0.md', 'docs/RECETTE/RECETTE-2.35.0.md', 'docs/RECETTE/RECETTE-2.36.0.md', 'docs/RECETTE/RECETTE-2.37.0.md', 'docs/RECETTE/RECETTE-2.38.0.md', 'docs/RECETTE/RECETTE-2.39.0.md', 'docs/RECETTE/RECETTE-2.40.0.md', 'docs/RECETTE/RECETTE-2.41.0.md', 'docs/RECETTE/RECETTE-2.42.0.md', 'docs/AUDIT-SECURITE-2.33.0.md', 'docs/DEVELOPPEUR.md', 'docs/UTILISATION.md', 'docs/AUDIT.md',
  'docs/modele-membres.csv', 'docs/SAUVEGARDES.md', 'docs/CHANGELOG.md', 'docs/SBOM.cdx.json',
  'docs/PRESENTATION.pdf', 'docs/FEUILLE-ESSAI.pdf', 'docs/GUIDE-COACH.pdf', 'docs/GUIDE-RESPONSABLE-SPORTIF.pdf', 'docs/GUIDE-SECRETAIRE.pdf',
  'docs/GUIDE-TRESORIER.pdf', 'docs/GUIDE-PRESIDENT.pdf', 'docs/GUIDE-ADMIN.pdf',
  'docs/CAHIER-DES-CHARGES.md', 'docs/CAHIER-DES-CHARGES.pdf'
)
foreach ($tree in @('apps/api/src', 'apps/web/src', 'apps/web/public/icons', 'packages/shared/src')) {
  foreach ($item in Get-ChildItem -LiteralPath (Join-Path $root $tree) -Recurse -File) {
    $relative = $item.FullName.Substring($root.Length + 1).Replace('\','/')
    if ($relative -match '(^|/)(node_modules|data|secrets|dist)(/|$)|(^|/)\.' -or
        $relative -match '(\.test\.tsx?$|/(seed|test-utils)\.ts$)' -or
        $relative -notmatch '(\.tsx?$|\.css$|\.sql$|/help/guides/[^/]+\.md$|/meta/_journal\.json$|/icons/[^/]+\.(svg|png)$)') { continue }
    $files += $relative
  }
}
$staging = "$out.$([guid]::NewGuid().ToString('N')).tmp"
$archive = [System.IO.Compression.ZipFile]::Open($staging,'Create')
try {
  foreach ($name in $files) {
    $source = Join-Path $root $name
    if ((Get-Item -Force -LiteralPath $source).LinkType) { throw "Unexpected link $name" }
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$source,$name) | Out-Null
  }
  [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,(Join-Path $root 'deploy/README.md'),'README.md') | Out-Null
} finally {
  $archive.Dispose()
}
Move-Item -LiteralPath $staging -Destination $out -Force
$hash = (Get-FileHash -LiteralPath $out -Algorithm SHA256).Hash.ToLowerInvariant()
# LF line ending: `sha256sum -c` on the NAS rejects CRLF.
[IO.File]::WriteAllText("$out.sha256", "$hash  $([IO.Path]::GetFileName($out))`n")
Write-Output "$out  $hash"
