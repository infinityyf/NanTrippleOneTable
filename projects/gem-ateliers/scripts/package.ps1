# Run in PowerShell 7. Only package explicitly selected files under this game.
param([ValidateSet('local','play','platform')][string]$Mode='local')
$ErrorActionPreference='Stop'
$root=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$manifest=Get-Content -Raw -Encoding utf8 -LiteralPath (Join-Path $root 'game.json')|ConvertFrom-Json
if($manifest.id -ne 'gem-ateliers' -or $manifest.version -notmatch '^[0-9]+\.[0-9]+\.[0-9]+$'){throw 'Wrong game or version'}
$base=@(
  'AGENTS.md','README.md','VERIFICATION.md','.gitignore','.gitattributes','play.cmd',
  'prepare-media.js','sdk/resource-pack.mjs','sdk/resources.js','sdk/resources.d.ts','scripts/network.js','scripts/check-assets.js',
  'game.json','compatibility.json','package.json','package-lock.json','preview.json','board.js','build.js','client.js',
  'collection.js','catalogue.js','gallery.html','gallery.css','gallery.js','game.css','gestures.js','host.js','icons.js','index.html','lab.css','lab.html','lab.js',
  'local.css','model.js','panels.js','preview.js','rules.js','rules.test.js','runtime.js','sign.js','ui.js','worker.js',
  'sdk/client.js','sdk/client.d.ts','sdk/driver.d.ts','scripts/browser.js','scripts/gallery-test.js','scripts/full-game.js','scripts/turn.mjs','scripts/touch.js','scripts/check-worker.js',
  'scripts/play.mjs','scripts/package.ps1','scripts/check.mjs','scripts/unpack.ps1',
  'dist/contract.json','dist/gallery.mjs','dist/local.mjs','dist/release.json','licenses/zod-LICENSE.txt','licenses/lucide-LICENSE.txt',
  'media/CREDITS.md','media/PAINTINGS.md','media/SHA256SUMS','media/mapping.json','media/wood.jpg',
  'output/playwright/quality.json','output/playwright/network.json','output/playwright/report.json','output/playwright/touch.json','output/playwright/gallery.json','output/playwright/full-game.json'
)
foreach($f in @('desktop','in-play','scoreboard','phone','four','four-phone','draw-preview','payment','identity','select','exchange','insufficient','compact','gallery-0','gallery-1','gallery-2','gallery-3','gallery-mobile','gallery-inspect','touch-deck','drag','turnover')){
  $base+='output/playwright/'+$f+'.png'
}
foreach($d in @('downloads','gallery','paintings','pieces','sounds')){
  $files=Get-ChildItem -File -LiteralPath (Join-Path $root "media/$d")|Sort-Object Name
  foreach($file in $files){
    if($file.Name -notmatch '^[a-z0-9_\-]+\.(jpg|svg|png|json|ogg|zip)$'){throw ('Unexpected asset '+$file.Name)}
    $base+='media/'+$d+'/'+$file.Name
  }
}
$packet=Get-Content -Raw -LiteralPath (Join-Path $root 'dist/release.json')|ConvertFrom-Json
if($packet.manifest.version -ne $manifest.version -or $packet.manifest.id -ne $manifest.id -or $packet.resources.format -ne 1){throw 'Rebuild required'}
$public=@('dist/release.json','dist/contract.json','licenses/zod-LICENSE.txt','licenses/lucide-LICENSE.txt','media/CREDITS.md')
if($Mode -eq 'play'){
  $base=$public+@('play.cmd','scripts/play.mjs','dist/local.mjs','dist/gallery.mjs','preview.json','lab.html','lab.js','lab.css','local.css','gallery.html','gallery.css','README.md')
}elseif($Mode -eq 'platform'){
  $base=$public+@('VERIFICATION.md')
}
$seen=[System.Collections.Generic.HashSet[string]]::new()
foreach($e in $packet.resources.entries){
  $key=$e.sha256+[IO.Path]::GetExtension($e.path)
  if($key -cnotmatch '^[a-f0-9]{64}\.(webp|jpg|ogg)$'){throw 'Unexpected resource'}
  $file='dist/resources/'+$key
  if((Get-FileHash -LiteralPath (Join-Path $root $file)).Hash -ne $e.sha256){throw $file}
  if($seen.Add($key)){$base+=$file}
}
foreach($file in $base){
  $path=[IO.Path]::GetFullPath((Join-Path $root $file))
  if(!$path.StartsWith($root+[IO.Path]::DirectorySeparatorChar)){throw 'Outside project'}
  $obj=Get-Item -Force -LiteralPath $path
  while($null -ne $obj -and $obj.FullName -ne $root){
    if($obj.Attributes -band [IO.FileAttributes]::ReparsePoint){throw ('Unexpected link '+$file)}
    if($obj.PSIsContainer){$obj=$obj.Parent}else{$obj=$obj.Directory}
  }
}
$dest=Join-Path $root ('dist/gem-ateliers-'+$manifest.version+'-'+$Mode+'.zip')
$stream=[IO.File]::Open($dest,[IO.FileMode]::Create)
try{
  $archive=[IO.Compression.ZipArchive]::new($stream,[IO.Compression.ZipArchiveMode]::Create,$true)
  try{
    foreach($file in $base){
      $level=if($file -match '\.(png|jpg|ogg|zip|webp)$'){[IO.Compression.CompressionLevel]::NoCompression}else{[IO.Compression.CompressionLevel]::Optimal}
      [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,(Join-Path $root $file),('gem-ateliers/'+$file),$level)
    }
  }finally{$archive.Dispose()}
}finally{$stream.Dispose()}
Write-Host $base.Count 'files' (Get-Item $dest).Length 'bytes'
Get-FileHash -LiteralPath $dest|Format-List Hash,Path
