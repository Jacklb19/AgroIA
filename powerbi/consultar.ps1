# Consulta en DAX el modelo que esta abierto en Power BI Desktop. Lee la consulta de la entrada estandar.
#   "EVALUATE ROW ( ""n"", [Casos por revisar] )" | powershell -File consultar.ps1 [-Json]
param([switch]$Json, [switch]$Tablas, [int]$Max = 200)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$consulta = (New-Object IO.StreamReader([Console]::OpenStandardInput(), [Text.Encoding]::UTF8)).ReadToEnd()
$paquete = Get-AppxPackage Microsoft.MicrosoftPowerBIDesktop
$bin = if ($paquete) { "$($paquete.InstallLocation)\bin" } else { "$env:ProgramFiles\Microsoft Power BI Desktop\bin" }
[void][Reflection.Assembly]::LoadFrom("$bin\Microsoft.PowerBI.AdomdClient.dll")

# Solo los motores que estan corriendo ahora; las carpetas de sesiones viejas quedan en el disco.
$modelo = $null
foreach ($p in Get-CimInstance Win32_Process -Filter "Name='msmdsrv.exe'" | Sort-Object CreationDate -Descending) {
  if ($p.CommandLine -notmatch '-s "([^"]+)"') { continue }
  $puerto = (Get-Content (Join-Path $Matches[1] 'msmdsrv.port.txt') -Encoding Unicode).Trim()
  $con = New-Object Microsoft.AnalysisServices.AdomdClient.AdomdConnection "Data Source=127.0.0.1:$puerto"
  $con.Open(); $cmd = $con.CreateCommand()
  $cmd.CommandText = "SELECT [Name] FROM `$SYSTEM.TMSCHEMA_TABLES WHERE [Name] = 'Medidas'"
  try { $r = $cmd.ExecuteReader(); $hay = $r.Read(); $r.Close() } catch { $hay = $false }
  if ($hay) { $modelo = $con; break }
  $con.Close()
}
if (-not $modelo) { 'Abre powerbi/Alpa.pbip en Power BI Desktop y actualiza los datos.'; exit 1 }
if ($Tablas) { $consulta = "SELECT [Name], [State], [ErrorMessage] FROM `$SYSTEM.TMSCHEMA_PARTITIONS" }
$cmd.CommandText = $consulta
try { $r = $cmd.ExecuteReader() } catch { $e = $_.Exception; while ($e.InnerException) { $e = $e.InnerException }; $e.Message; exit 1 }
$filas = @(); $n = 0
while ($r.Read() -and $n -lt $Max) {
  $f = [ordered]@{}
  for ($i = 0; $i -lt $r.FieldCount; $i++) { $f[$r.GetName($i)] = if ($r.IsDBNull($i)) { $null } else { $r.GetValue($i) } }
  $filas += [pscustomobject]$f; $n++
}
$r.Close(); $modelo.Close()
if ($Json) { ConvertTo-Json -InputObject @($filas) -Compress -Depth 3 } else { $filas | Format-Table -AutoSize | Out-String -Width 220 }
