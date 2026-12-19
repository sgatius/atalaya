# Instalador de Atalaya para Windows. Lo lanza «Instalar Atalaya.cmd» (doble clic), sin administrador.
# Hace todo:
#   1. Comprueba Node.js (si falta o es antiguo, lo instala con winget solo para tu usuario) y Claude Desktop.
#   2. Copia Atalaya a la carpeta de destino (por defecto %USERPROFILE%\Atalaya) conservando tus datos
#      (cartera, cambios, documentos, config, .pm, .atalaya, .env y plugins instalados). Si ya estás en esa carpeta, no
#      copia nada. Nunca copia los datos personales de la carpeta de origen.
#   3. Instala las dependencias y prepara la web.
#   4. Instala (o actualiza) los plugins básicos.
#   5. Conecta Atalaya con Claude Desktop: lo registra como servidor MCP en su configuración (con copia de
#      seguridad; -SinRegistrarClaude para no hacerlo) y genera además la extensión (dist\atalaya.mcpb) como alternativa.
#   6. Crea el acceso «Atalaya» en el Escritorio y en el menú Inicio.
#   7. Abre Atalaya. Si no se pudo registrar, muestra la extensión para instalarla desde Claude Desktop.
# Sale con 0 si ha terminado, con 2 si queda algo pendiente (lo explica al final) y con 3 si ha fallado (con la ruta
# del registro). El 1 lo da PowerShell cuando no llega a ejecutar este guion (lo explica el .cmd).
param(
  [string]$Destino = (Join-Path $env:USERPROFILE 'Atalaya'),
  [string]$Plugins = 'jira,atalaya-notes',
  [int]$Puerto = 4810,
  [switch]$NoInstalarHerramientas,
  [switch]$SinAccesoDirecto,
  [switch]$NoAbrir,
  [switch]$SoloComprobar,
  [switch]$SinRegistrarClaude
)

$ErrorActionPreference = 'Stop'
$NodeMinimo = [version]'22.13.0'
$Origen = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Pendientes = New-Object System.Collections.Generic.List[string]
$Hechos = New-Object System.Collections.Generic.List[string]
$DirRegistro = Join-Path $env:LOCALAPPDATA 'Atalaya\instalador'
$null = New-Item -ItemType Directory -Force -Path $DirRegistro
$script:Registro = Join-Path $DirRegistro ('instalar-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.log')

function Write-Registro([string]$Texto) {
  Add-Content -LiteralPath $script:Registro -Value ((Get-Date -Format 'HH:mm:ss') + ' ' + $Texto) -Encoding UTF8
}
function Write-Paso([int]$N, [int]$Total, [string]$Texto) {
  Write-Host ''
  Write-Host ('[' + $N + '/' + $Total + '] ' + $Texto) -ForegroundColor Cyan
  Write-Registro ('== ' + $Texto)
}
function Write-Bien([string]$Texto) { Write-Host ('    OK  ' + $Texto) -ForegroundColor Green; Write-Registro ('OK ' + $Texto); $Hechos.Add($Texto) }
function Write-Aviso([string]$Texto) { Write-Host ('    !!  ' + $Texto) -ForegroundColor Yellow; Write-Registro ('PENDIENTE ' + $Texto); $Pendientes.Add($Texto) }

function Update-RutaProceso {
  $rutas = @($env:Path -split ';') + @([string][Environment]::GetEnvironmentVariable('Path', 'Machine') -split ';') + @([string][Environment]::GetEnvironmentVariable('Path', 'User') -split ';')
  $env:Path = (@($rutas | Where-Object { $_ } | Select-Object -Unique) -join ';')
}

function Find-NodeExe {
  Update-RutaProceso
  $c = Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($c) { return $c.Source }
  foreach ($p in @((Join-Path $env:ProgramFiles 'nodejs\node.exe'), (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe'))) {
    if (Test-Path -LiteralPath $p) { return $p }
  }
  return $null
}

function Get-VersionDe([string]$Exe) {
  try {
    $v = [string](& $Exe --version 2>$null)
    if ($v -match '(\d+)\.(\d+)\.(\d+)') { return [version]($Matches[1] + '.' + $Matches[2] + '.' + $Matches[3]) }
  } catch { }
  return $null
}

# Ejecuta un programa externo mostrando su salida atenuada y guardándola en el registro. Devuelve su código de salida.
function Invoke-Programa([string]$Exe, [string[]]$Argumentos, [string]$Carpeta) {
  Write-Registro ('$ ' + $Exe + ' ' + ($Argumentos -join ' ') + '   (en ' + $Carpeta + ')')
  $previa = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  Push-Location -LiteralPath $Carpeta
  try {
    $lineas = & $Exe @Argumentos 2>&1 | ForEach-Object { $l = [string]$_; Write-Host ('      ' + $l) -ForegroundColor DarkGray; $l }
    $codigo = $LASTEXITCODE
    if ($lineas) { Add-Content -LiteralPath $script:Registro -Value $lineas -Encoding UTF8 }
    Write-Registro ('(código ' + $codigo + ')')
    return $codigo
  } finally {
    Pop-Location
    $ErrorActionPreference = $previa
  }
}

function Find-ClaudeDesktop {
  try { if (Get-AppxPackage -Name 'Claude' -ErrorAction SilentlyContinue) { return $true } } catch { }
  foreach ($p in @((Join-Path $env:LOCALAPPDATA 'AnthropicClaude'), (Join-Path $env:LOCALAPPDATA 'Programs\Claude'))) {
    if (Test-Path -LiteralPath $p) { return $true }
  }
  return $false
}

function Test-EsAtalaya([string]$Carpeta) {
  $pj = Join-Path $Carpeta 'package.json'
  if (-not (Test-Path -LiteralPath $pj)) { return $false }
  try { return ((Get-Content -LiteralPath $pj -Raw -Encoding UTF8 | ConvertFrom-Json).name -eq 'atalaya') } catch { return $false }
}

function New-Acceso([string]$Ruta, [string]$NodeExe) {
  $shell = New-Object -ComObject WScript.Shell
  $acceso = $shell.CreateShortcut($Ruta)
  $acceso.TargetPath = $NodeExe
  $acceso.Arguments = '--no-warnings "' + (Join-Path $Destino 'bin\pm') + '" app --abrir --port ' + $Puerto
  $acceso.WorkingDirectory = $Destino
  $acceso.WindowStyle = 7
  $acceso.IconLocation = (Join-Path $Destino 'installer\icon\atalaya.ico') + ',0'
  $acceso.Description = 'Atalaya: abre el panel en el navegador. Para pararlo, cierra su ventana.'
  $null = $acceso.Save()
}

$total = 7
try {
  Write-Host ''
  Write-Host '  Atalaya · instalador' -ForegroundColor White
  Write-Host ('  Origen:  ' + $Origen)
  Write-Host ('  Destino: ' + $Destino)
  Write-Host ('  Registro: ' + $script:Registro) -ForegroundColor DarkGray
  Write-Registro ('Origen ' + $Origen + ' · Destino ' + $Destino + ' · Plugins ' + $Plugins)
  if (-not (Test-EsAtalaya $Origen)) { throw ('Este instalador no está dentro de una copia de Atalaya (' + $Origen + ').') }

  # ---------- 1. requisitos ----------
  Write-Paso 1 $total 'Comprobando requisitos'
  $node = Find-NodeExe
  $version = $null
  if ($node) { $version = Get-VersionDe $node }
  if (-not $version -or $version -lt $NodeMinimo) {
    $motivo = if ($version) { 'Node.js ' + $version + ' es antiguo (hace falta ' + $NodeMinimo + ' o más)' } else { 'No está Node.js' }
    if ($SoloComprobar -or $NoInstalarHerramientas) {
      Write-Aviso ($motivo + '. Instálalo desde https://nodejs.org (versión LTS) o con: winget install OpenJS.NodeJS.LTS --scope user')
    } elseif ($version) {
      Write-Aviso ($motivo + '. Actualízalo (p. ej. winget upgrade OpenJS.NodeJS.LTS) y vuelve a lanzar el instalador: no se instala otro al lado.')
    } else {
      Write-Host ('    ' + $motivo + ': se instala con winget, solo para tu usuario…')
      $winget = Get-Command winget.exe -ErrorAction SilentlyContinue
      if (-not $winget) { throw 'No está Node.js y tampoco winget para instalarlo. Instala Node.js LTS desde https://nodejs.org y vuelve a lanzar el instalador.' }
      $null = Invoke-Programa $winget.Source @('install', '--id', 'OpenJS.NodeJS.LTS', '-e', '--scope', 'user', '--silent', '--accept-package-agreements', '--accept-source-agreements') $env:TEMP
      $node = Find-NodeExe
      if ($node) { $version = Get-VersionDe $node }
      if (-not $version -or $version -lt $NodeMinimo) { throw 'No se ha podido instalar Node.js. Instálalo desde https://nodejs.org (LTS) y vuelve a lanzar el instalador.' }
    }
  }
  if ($version -and $version -ge $NodeMinimo) { Write-Bien ('Node.js ' + $version + ' (' + $node + ')') }
  $npm = if ($node) { Join-Path (Split-Path -Parent $node) 'npm.cmd' } else { $null }
  if ($npm -and -not (Test-Path -LiteralPath $npm)) { $c = Get-Command npm.cmd -ErrorAction SilentlyContinue; $npm = if ($c) { $c.Source } else { $null } }
  if (-not $npm -and $version) { throw 'Node.js está, pero no se encuentra npm. Reinstala Node.js LTS.' }
  if (Find-ClaudeDesktop) { Write-Bien 'Claude Desktop instalado' } else { Write-Aviso 'No se encuentra Claude Desktop. Instálalo (claude.ai/download o el Portal de empresa) y entra con tu cuenta corporativa.' }

  if ($SoloComprobar) {
    Write-Paso 2 $total 'Comprobando la carpeta de destino'
    if (Test-EsAtalaya $Destino) { Write-Bien ('Atalaya ya está en ' + $Destino) } elseif (Test-Path -LiteralPath $Destino) { Write-Aviso ('La carpeta ' + $Destino + ' existe y no es Atalaya') } else { Write-Bien ('Se instalará en ' + $Destino) }
    throw [System.OperationCanceledException]::new('solo-comprobar')
  }
  if (-not $version -or $version -lt $NodeMinimo) { throw [System.OperationCanceledException]::new('falta-node') }

  # ---------- 2. copiar ----------
  Write-Paso 2 $total 'Copiando Atalaya a la carpeta de destino'
  $mismo = ([IO.Path]::GetFullPath($Origen).TrimEnd('\') -ieq [IO.Path]::GetFullPath($Destino).TrimEnd('\'))
  if ($mismo) {
    Write-Bien 'Se instala en la misma carpeta (no hay nada que copiar)'
  } else {
    if ((Test-Path -LiteralPath $Destino) -and @(Get-ChildItem -LiteralPath $Destino -Force).Count -gt 0 -and -not (Test-EsAtalaya $Destino)) {
      throw ('La carpeta ' + $Destino + ' ya tiene otras cosas y no es Atalaya: no se toca. Elige otra con -Destino.')
    }
    $actualizar = Test-EsAtalaya $Destino
    # Si la web de esa instalación está en marcha, se para: si no, seguiría sirviendo la versión anterior.
    if ($actualizar) {
      $marca = Join-Path $Destino 'bin\pm'
      Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -and $_.CommandLine.IndexOf($marca, [StringComparison]::OrdinalIgnoreCase) -ge 0 -and $_.CommandLine -match '\bapp\b' } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; Write-Registro ('web parada, proceso ' + $_.ProcessId) }
    }
    # Nunca se copian los datos de quien preparó el paquete: cartera, cambios, documentos, sesiones, secretos ni plugins instalados.
    $excluir = @('.git', '.idea', '.pm', '.atalaya', 'plugins', 'cartera', 'conocimiento', 'changes', 'sources', 'config', 'dist') | ForEach-Object { Join-Path $Origen $_ }
    $argumentos = @($Origen, $Destino, '/E', '/R:2', '/W:1', '/NFL', '/NDL', '/NP', '/NJH', '/NJS', '/XD') + $excluir + @('node_modules', 'plugin-*', '/XF', '.env', '.env.local', '*.log', 'settings.local.json', 'atalaya.settings.json')
    $codigo = Invoke-Programa 'robocopy.exe' $argumentos $env:TEMP
    if ($codigo -ge 8) { throw ('No se ha podido copiar Atalaya (robocopy, código ' + $codigo + ').') }
    # En las carpetas de código se retiran además los ficheros que la versión nueva ya no trae.
    if ($actualizar) {
      foreach ($c in @('app', 'bin', 'gateway', 'tools', 'market', 'extension', 'installer', 'docs')) {
        $codigo = Invoke-Programa 'robocopy.exe' @((Join-Path $Origen $c), (Join-Path $Destino $c), '/MIR', '/R:2', '/W:1', '/NFL', '/NDL', '/NP', '/NJH', '/NJS', '/XD', 'node_modules', 'dist') $env:TEMP
        if ($codigo -ge 8) { throw ('No se ha podido actualizar la carpeta ' + $c + ' (robocopy, código ' + $codigo + ').') }
      }
    }
    # La configuración (conexiones y catálogos de campos) es del PM: solo se añade lo que no tenga.
    $configOrigen = Join-Path $Origen 'config'
    if (Test-Path -LiteralPath $configOrigen) {
      $codigo = Invoke-Programa 'robocopy.exe' @($configOrigen, (Join-Path $Destino 'config'), '/E', '/XC', '/XN', '/XO', '/R:2', '/W:1', '/NFL', '/NDL', '/NP', '/NJH', '/NJS') $env:TEMP
      if ($codigo -ge 8) { throw ('No se ha podido copiar la configuración (robocopy, código ' + $codigo + ').') }
    }
    $webOrigen = Join-Path $Origen 'app\web\dist'
    if (Test-Path -LiteralPath (Join-Path $webOrigen 'index.html')) {
      $null = Invoke-Programa 'robocopy.exe' @($webOrigen, (Join-Path $Destino 'app\web\dist'), '/E', '/NFL', '/NDL', '/NP', '/NJH', '/NJS') $env:TEMP
    }
    $null = New-Item -ItemType Directory -Force -Path (Join-Path $Destino 'plugins')
    Copy-Item -LiteralPath (Join-Path $Origen 'plugins\README.md') -Destination (Join-Path $Destino 'plugins\README.md') -Force -ErrorAction SilentlyContinue
    if ($actualizar) { Write-Bien ('Atalaya actualizado en ' + $Destino + ' (tus datos se conservan)') } else { Write-Bien ('Atalaya copiado en ' + $Destino) }
  }

  # ---------- 3. dependencias y web ----------
  Write-Paso 3 $total 'Instalando dependencias y preparando la web (puede tardar un par de minutos)'
  $orden = if (Test-Path -LiteralPath (Join-Path $Destino 'package-lock.json')) { 'ci' } else { 'install' }
  if ((Invoke-Programa $npm @($orden, '--no-audit', '--no-fund') $Destino) -ne 0) { throw 'Falló la instalación de dependencias (npm). Revisa la conexión o el proxy de npm y vuelve a lanzar el instalador.' }
  Write-Bien 'Dependencias instaladas'
  $web = Join-Path $Destino 'app\web'
  $compilada = Join-Path $web 'dist\index.html'
  $caducada = $true
  if (Test-Path -LiteralPath $compilada) {
    $fecha = (Get-Item -LiteralPath $compilada).LastWriteTimeUtc
    $fuentes = @(Get-ChildItem -LiteralPath (Join-Path $web 'src'), (Join-Path $web 'public') -Recurse -File -ErrorAction SilentlyContinue) + @(Get-Item -LiteralPath (Join-Path $web 'index.html'), (Join-Path $web 'package.json'))
    $caducada = @($fuentes | Where-Object { $_.LastWriteTimeUtc -gt $fecha }).Count -gt 0
  }
  if (-not $caducada) {
    Write-Bien 'Web ya preparada'
  } else {
    $ordenWeb = if (Test-Path -LiteralPath (Join-Path $web 'package-lock.json')) { 'ci' } else { 'install' }
    if ((Invoke-Programa $npm @($ordenWeb, '--no-audit', '--no-fund') $web) -ne 0) { throw 'Falló la instalación de las dependencias de la web (npm).' }
    if ((Invoke-Programa $npm @('run', 'build') $web) -ne 0) { throw 'Falló la preparación de la web (npm run build).' }
    Write-Bien 'Web preparada'
  }
  $null = New-Item -ItemType Directory -Force -Path (Join-Path $Destino 'cartera')

  # ---------- 4. plugins ----------
  Write-Paso 4 $total ('Instalando plugins: ' + $Plugins)
  # Los que ya estuvieran instalados se actualizan también.
  $instalados = @(Get-ChildItem -LiteralPath (Join-Path $Destino 'plugins') -Directory -ErrorAction SilentlyContinue | Where-Object { Test-Path -LiteralPath (Join-Path $Destino ('market\' + $_.Name)) } | ForEach-Object { $_.Name })
  $ids = @(@($Plugins -split '[,; ]+') + $instalados | Where-Object { $_ } | Select-Object -Unique)
  if ($ids.Count) {
    $codigo = Invoke-Programa $node (@('--no-warnings', (Join-Path $Destino 'bin\pm'), 'plugin', 'ensure') + $ids) $Destino
    if ($codigo -eq 0) { Write-Bien ('Plugins listos: ' + ($ids -join ', ')) } else { Write-Aviso 'Algún plugin no se ha podido instalar (ver arriba). Puedes instalarlo después desde Atalaya → Plugins → Market.' }
  }

  # ---------- 5. conexión con Claude Desktop ----------
  # Forma A (recomendada): registrar Atalaya como servidor MCP en la configuración de Claude Desktop (sin extensión).
  # Se genera también la extensión (forma B) por si la organización la prefiere; la forma C (pestaña Code) no necesita nada.
  Write-Paso 5 $total 'Conectando Atalaya con Claude Desktop'
  $registrado = $false
  if ($SinRegistrarClaude) {
    Write-Host '    (sin registrar en Claude Desktop, como pediste)'
  } else {
    $codigo = Invoke-Programa $node @('--no-warnings', (Join-Path $Destino 'bin\pm'), 'claude', 'registrar', '--node', $node) $Destino
    if ($codigo -eq 0) { $registrado = $true; Write-Bien 'Atalaya registrado en la configuración de Claude Desktop (con copia de seguridad del fichero)' }
    else { Write-Aviso 'No se ha podido registrar Atalaya en Claude Desktop (ver arriba). Usa otra forma de conectarlo: manual, apartado 4.' }
  }
  $mcpb = Join-Path $Destino 'dist\atalaya.mcpb'
  if ((Invoke-Programa $node @('--no-warnings', (Join-Path $Destino 'extension\pack.mjs')) $Destino) -eq 0 -and (Test-Path -LiteralPath $mcpb)) { Write-Bien ('Extensión generada (alternativa): ' + $mcpb) } else { Write-Registro 'No se ha podido generar la extensión'; $mcpb = $null }

  # ---------- 6. accesos ----------
  Write-Paso 6 $total 'Creando el acceso «Atalaya»'
  $acceso = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Atalaya.lnk'
  if ($SinAccesoDirecto) {
    Write-Host '    (sin acceso directo, como pediste)'
    $acceso = $null
  } else {
    New-Acceso $acceso $node
    $menu = Join-Path ([Environment]::GetFolderPath('Programs')) 'Atalaya.lnk'
    try { New-Acceso $menu $node } catch { Write-Registro ('menú Inicio: ' + $_.Exception.Message) }
    Write-Bien 'Acceso «Atalaya» en el Escritorio y en el menú Inicio'
  }

  # ---------- 7. abrir ----------
  Write-Paso 7 $total 'Abriendo Atalaya'
  if ($NoAbrir) {
    Write-Host '    (sin abrir, como pediste)'
  } else {
    if ($acceso) { Start-Process -FilePath $acceso } else { Start-Process -FilePath $node -ArgumentList @('--no-warnings', ('"' + (Join-Path $Destino 'bin\pm') + '"'), 'app', '--abrir', '--port', $Puerto) -WorkingDirectory $Destino -WindowStyle Minimized }
    Write-Bien ('Atalaya abierto en http://127.0.0.1:' + $Puerto)
    if (-not $registrado -and $mcpb) {
      # Windows no asocia .mcpb con Claude Desktop: se enseña el fichero para instalarlo desde Ajustes → Extensiones.
      try { Start-Process -FilePath 'explorer.exe' -ArgumentList ('/select,"' + $mcpb + '"') } catch { }
    }
  }

  $claudeAbierto = @(Get-Process -Name 'claude' -ErrorAction SilentlyContinue).Count -gt 0
  Write-Host ''
  Write-Host '  ¡Listo!' -ForegroundColor Green
  Write-Host '  Siguientes pasos:'
  if ($registrado) {
    if ($claudeAbierto) { Write-Host '   1. Cierra Claude Desktop DEL TODO (también desde el área de notificación, junto al reloj) y vuelve a abrirlo: así carga Atalaya.' -ForegroundColor Yellow }
    else { Write-Host '   1. Abre Claude Desktop: ya cargará Atalaya.' }
  } else {
    Write-Host '   1. Conecta Atalaya con Claude Desktop de una de estas formas (manual, apartado 4):'
    Write-Host '      A. En Atalaya → Inicio → «Conectar» (configuración de Claude Desktop).'
    Write-Host ('      B. Extensión: Claude Desktop → Ajustes → Extensiones → Ajustes avanzados → «Instalar extensión…» → ' + $mcpb)
    Write-Host ('      C. Pestaña Code de Claude Desktop abriendo la carpeta ' + $Destino)
  }
  if ($NoAbrir) { Write-Host '   2. Abre Atalaya (acceso «Atalaya» o node bin\pm app --abrir) y sigue «Primeros pasos» o el tutorial.' } else { Write-Host '   2. En Atalaya (se ha abierto en el navegador), sigue «Primeros pasos» o el tutorial.' }
  Write-Host ('   3. El manual completo está en Atalaya → Ayuda, y en ' + (Join-Path $Destino 'docs\MANUAL.md'))
  Write-Host ('  Otro día no tienes que hacer nada: con Claude Desktop abierto, Atalaya está en http://127.0.0.1:' + $Puerto + '.')
  Write-Host '  Sin Claude, ábrelo con el acceso «Atalaya» del Escritorio (cierra su ventana para pararlo).'
} catch [System.OperationCanceledException] {
  # Salida controlada (solo comprobar, o falta Node sin poder instalarlo): los pendientes se explican abajo.
} catch {
  $mensaje = $_.Exception.Message
  Write-Registro ('ERROR ' + $mensaje)
  Write-Host ''
  Write-Host ('  El instalador ha fallado: ' + $mensaje) -ForegroundColor Red
  Write-Host ('  El registro está en ' + $script:Registro)
  exit 3
}

if ($Pendientes.Count) {
  Write-Host ''
  Write-Host '  Queda pendiente:' -ForegroundColor Yellow
  foreach ($p in $Pendientes) { Write-Host ('   - ' + $p) -ForegroundColor Yellow }
  exit 2
}
exit 0
