# Serves only the files the app needs. Everything else, including server/,
# its database, tests, tools and dotfiles, gets 404.
$port = 8002
if ($env:ORNATE_PAGES_PORT) { $port = [int]$env:ORNATE_PAGES_PORT }
$root = [System.IO.Path]::GetFullPath((Split-Path -Parent $MyInvocation.MyCommand.Path))
$rootPrefix = $root.TrimEnd([System.IO.Path]::DirectorySeparatorChar) + [System.IO.Path]::DirectorySeparatorChar
$topFiles = @("index.html", "sw.js", "manifest.webmanifest", "LICENSE")
$topDirs = @("src", "assets")
$types = @{ ".html"="text/html"; ".js"="text/javascript"; ".mjs"="text/javascript"; ".css"="text/css"; ".svg"="image/svg+xml"; ".json"="application/json"; ".png"="image/png"; ".webp"="image/webp"; ".ico"="image/x-icon"; ".wasm"="application/wasm"; ".webmanifest"="application/manifest+json"; ".txt"="text/plain" }

function Resolve-AppFile([string]$urlPath) {
  if ($urlPath -eq "/") { $urlPath = "/index.html" }
  $parts = $urlPath.TrimStart("/").Split("/")
  foreach ($part in $parts) {
    if ($part -eq "" -or $part.StartsWith(".") -or $part.Contains("\") -or $part.Contains(":")) { return $null }
  }
  if ($parts.Length -eq 1) {
    if ($topFiles -notcontains $parts[0]) { return $null }
  } elseif ($topDirs -notcontains $parts[0]) { return $null }
  $file = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine([string[]](@($root) + $parts)))
  if (-not $file.StartsWith($rootPrefix)) { return $null }
  if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { return $null }
  return $file
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$port/")
$listener.Start()
Write-Host "Ornate Chess is running at http://localhost:$port/ (press Ctrl+C to stop)"
if (-not $env:ORNATE_NO_BROWSER) { Start-Process "http://localhost:$port/" }
while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  try {
    $file = Resolve-AppFile $ctx.Request.Url.LocalPath
    if ($file) {
      $ext = [System.IO.Path]::GetExtension($file).ToLower()
      $ctx.Response.ContentType = $(if ($types.ContainsKey($ext)) { $types[$ext] } else { "application/octet-stream" })
      $bytes = [System.IO.File]::ReadAllBytes($file)
      $ctx.Response.ContentLength64 = $bytes.Length
      $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    } else { $ctx.Response.StatusCode = 404 }
  } catch {
    Write-Host "Request failed: $($_.Exception.Message)"
    try { $ctx.Response.StatusCode = 500 } catch { }
  } finally {
    try { $ctx.Response.Close() } catch { }
  }
}
