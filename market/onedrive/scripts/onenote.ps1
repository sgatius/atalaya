# Lee OneNote de escritorio por su interfaz de automatizacion (solo lectura: este guion no escribe nada en OneNote).
#   -Accion arbol                      cuadernos, secciones y paginas (JSON)
#   -Accion pagina -Id <id>            contenido de una pagina en Markdown (JSON)
#   -Accion convertir -Fichero <xml>   convierte un XML de pagina (para las pruebas; no abre OneNote)
# ONENOTE_CUADERNOS (nombres separados por ; o ,) limita lo que se puede leer; vacio = todos los abiertos.
# El fichero es ASCII a proposito: Windows PowerShell 5.1 lee los .ps1 sin BOM con la pagina de codigos local.
param([Parameter(Mandatory = $true)][ValidateSet('arbol', 'pagina', 'convertir')][string]$Accion, [string]$Id, [string]$Fichero)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

function Write-Json($v) { [Console]::Out.Write((ConvertTo-Json -InputObject $v -Depth 40 -Compress)) }

function Get-Texto([string]$Html) {
  if (-not $Html) { return '' }
  $t = $Html -replace '(?i)<br\s*/?>', ' ' -replace '<[^>]+>', ''
  return ([System.Net.WebUtility]::HtmlDecode($t) -replace '\s+', ' ').Trim()
}

function Get-Lineas($Contenedor, $Etiquetas, $Ns, [int]$Nivel) {
  foreach ($oe in $Contenedor.SelectNodes('one:OE', $Ns)) {
    $sangria = '  ' * $Nivel
    $texto = (($oe.SelectNodes('one:T', $Ns) | ForEach-Object { Get-Texto $_.InnerText }) -join ' ').Trim()
    $marca = $null
    foreach ($tag in $oe.SelectNodes('one:Tag', $Ns)) {
      $def = $Etiquetas[$tag.GetAttribute('index')]
      if ($def -and $def.tarea) { $marca = if ($tag.GetAttribute('completed') -eq 'true') { '- [x] ' } else { '- [ ] ' } }
      elseif ($def -and $texto) { $texto = "$texto [$($def.nombre)]" }
    }
    if (-not $marca -and $oe.SelectSingleNode('one:List', $Ns)) { $marca = '- ' }
    if ($texto) { "$sangria$marca$texto" }
    foreach ($tabla in $oe.SelectNodes('one:Table', $Ns)) {
      $filas = @($tabla.SelectNodes('one:Row', $Ns))
      for ($i = 0; $i -lt $filas.Count; $i++) {
        $celdas = @($filas[$i].SelectNodes('one:Cell', $Ns) | ForEach-Object { (($_.SelectNodes('.//one:T', $Ns) | ForEach-Object { Get-Texto $_.InnerText }) -join ' ') -replace '\|', '/' })
        "$sangria| $($celdas -join ' | ') |"
        if ($i -eq 0) { "$sangria|$(' --- |' * $celdas.Count)" }
      }
    }
    if ($oe.SelectSingleNode('one:Image', $Ns)) { "$sangria[imagen]" }
    if ($oe.SelectSingleNode('one:InkDrawing', $Ns)) { "$sangria[dibujo]" }
    foreach ($f in $oe.SelectNodes('one:InsertedFile', $Ns)) { "$sangria[fichero: $($f.GetAttribute('preferredName'))]" }
    foreach ($hijos in $oe.SelectNodes('one:OEChildren', $Ns)) { Get-Lineas $hijos $Etiquetas $Ns ($Nivel + 1) }
  }
}

function ConvertTo-Pagina([string]$Xml) {
  $doc = New-Object System.Xml.XmlDocument
  $doc.LoadXml($Xml)
  $ns = New-Object System.Xml.XmlNamespaceManager($doc.NameTable)
  $ns.AddNamespace('one', $doc.DocumentElement.NamespaceURI)
  $pagina = $doc.DocumentElement
  # Las casillas de "tarea pendiente" tienen el simbolo 3; tambien valen las etiquetas que se llamen asi
  $etiquetas = @{}
  foreach ($d in $pagina.SelectNodes('one:TagDef', $ns)) {
    $nombre = $d.GetAttribute('name')
    $etiquetas[$d.GetAttribute('index')] = @{ nombre = $nombre; tarea = ($d.GetAttribute('symbol') -eq '3' -or $nombre -match '(?i)to ?do|tarea|pendiente|por hacer') }
  }
  $titulo = Get-Texto (($pagina.SelectNodes('one:Title//one:T', $ns) | ForEach-Object { $_.InnerText }) -join ' ')
  if (-not $titulo) { $titulo = $pagina.GetAttribute('name') }
  $bloques = foreach ($o in $pagina.SelectNodes('one:Outline', $ns)) {
    $lineas = foreach ($h in $o.SelectNodes('one:OEChildren', $ns)) { Get-Lineas $h $etiquetas $ns 0 }
    if ($lineas) { ($lineas -join "`n") }
  }
  return @{ titulo = $titulo; modificada = $pagina.GetAttribute('lastModifiedTime'); texto = (@($bloques) -join "`n`n") }
}

function Get-Permitidos {
  return @(($env:ONENOTE_CUADERNOS -split '[;,]') | ForEach-Object { $_.Trim() } | Where-Object { $_ })
}

function Get-Hijos($Nodo) {
  $out = @()
  foreach ($h in $Nodo.ChildNodes) {
    if ($h.GetAttribute('isRecycleBin') -eq 'true' -or $h.GetAttribute('isInRecycleBin') -eq 'true') { continue }
    if ($h.LocalName -eq 'Page') {
      $out += @{ tipo = 'pagina'; id = $h.GetAttribute('ID'); nombre = $h.GetAttribute('name'); nivel = [int]$h.GetAttribute('pageLevel'); modificada = $h.GetAttribute('lastModifiedTime') }
    } elseif ($h.LocalName -eq 'Section' -or $h.LocalName -eq 'SectionGroup') {
      $tipo = if ($h.LocalName -eq 'Section') { 'seccion' } else { 'grupo' }
      $out += @{ tipo = $tipo; id = $h.GetAttribute('ID'); nombre = $h.GetAttribute('name'); protegida = ($h.GetAttribute('locked') -eq 'true'); hijos = @(Get-Hijos $h) }
    }
  }
  return $out
}

function Get-Cuadernos($OneNote) {
  $xml = ''
  $OneNote.GetHierarchy('', 4, [ref]$xml)
  $doc = New-Object System.Xml.XmlDocument
  $doc.LoadXml($xml)
  $permitidos = Get-Permitidos
  return @($doc.DocumentElement.ChildNodes | Where-Object { $_.LocalName -eq 'Notebook' -and (-not $permitidos.Count -or $permitidos -contains $_.GetAttribute('name')) })
}

try {
  if ($Accion -eq 'convertir') { Write-Json (ConvertTo-Pagina (Get-Content -LiteralPath $Fichero -Raw -Encoding UTF8)); exit 0 }
  $onenote = New-Object -ComObject OneNote.Application
  $cuadernos = Get-Cuadernos $onenote
  if ($Accion -eq 'arbol') {
    Write-Json @{ cuadernos = @($cuadernos | ForEach-Object { @{ tipo = 'cuaderno'; id = $_.GetAttribute('ID'); nombre = $_.GetAttribute('name'); hijos = @(Get-Hijos $_) } }); limitado = @(Get-Permitidos) }
  } else {
    # Solo se lee una pagina que este dentro de un cuaderno permitido
    $dentro = $false
    foreach ($c in $cuadernos) { foreach ($p in $c.SelectNodes(".//*[local-name()='Page']")) { if ($p.GetAttribute('ID') -eq $Id) { $dentro = $true } } }
    if (-not $dentro) { throw 'Esa pagina no existe o esta en un cuaderno que Atalaya no puede leer' }
    $xml = ''
    $onenote.GetPageContent($Id, [ref]$xml, 0)
    Write-Json (ConvertTo-Pagina $xml)
  }
} catch {
  [Console]::Error.Write($_.Exception.Message)
  exit 1
}
