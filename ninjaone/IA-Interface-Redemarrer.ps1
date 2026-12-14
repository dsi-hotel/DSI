# --- En-tête Oscar (résultat renvoyé à l'agent) ---
param([string]$Callback, [string]$Token)
$ErrorActionPreference = 'Continue'
$R = [ordered]@{ script = 'IA-Interface-Redemarrer'; computer = $env:COMPUTERNAME; actions = @(); problems = @(); services = @() }
function Send {
    if ($Callback -match '^https://') {
        try {
            # TLS 1.2 obligatoire (anciens Windows Server : sinon l'envoi à Oscar échoue)
            [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
            Invoke-RestMethod -Uri $Callback -Method Post -ContentType 'application/json; charset=utf-8' -ErrorAction Stop `
                -Headers @{ 'X-Job-Token' = $Token } -Body ([Text.Encoding]::UTF8.GetBytes(($R | ConvertTo-Json -Compress -Depth 5))) | Out-Null
            $R.callback = 'envoyé'
        } catch { $R.callback = "échec : $($_.Exception.Message)" }
    }
    $R | ConvertTo-Json -Depth 5
    # Copie compacte avec le jeton : si l'envoi direct échoue, Oscar la retrouve dans les activités NinjaOne
    if ($Token) { $c = [ordered]@{ jeton = ($Token -replace '[^A-Za-z0-9]', '') }; foreach ($k in $R.Keys) { $c[$k] = $R[$k] }; ($c | ConvertTo-Json -Compress -Depth 5) }
}
# --- Fin en-tête ---
<#
Redémarre les services d'interface d'un serveur (Opera : TPE / encodeurs, IHGWS ; Sage : WebServices100 pour Yooz).
La liste des services dépend du serveur : seuls les serveurs déclarés ci-dessous sont acceptés, tout autre est refusé.
Ordre : arrêt dans l'ordre de la liste, démarrage dans l'ordre inverse, puis contrôle 30 s plus tard.
Exécuter en SYSTEM. Aucune fenêtre.
status : ok | echec | refuse
#>
$Serveurs = @{
    # Hyatt FN Toulouse - résidence : TPE (Oracle Payment Interface)
    'TLSJA-OPI' = @('OPI Service', 'OPI Config Service')
    # Hyatt FN Toulouse - hôtel : TPE (interface IFC8 Opera <-> OPI/EFT)
    'TLSJT-IFC' = @('IFC8.NET-SERVICE (TLSJT-OPI-EFT)')
    # VOCO Paris Porte de Clichy : serveur Opera (nom NinjaOne VOCO-SRV-OPERA, nom Windows WIN-JDJ43LET1HD)
    # message Opera « Upload processor for IHGWS interface is not running »
    'VOCO-SRV-OPERA'  = @('Opera Interface for IHGWS')
    'WIN-JDJ43LET1HD' = @('Opera Interface for IHGWS')
    # VOCO Paris Porte de Clichy : serveur Sage (nom NinjaOne VOCO-SRV-SAGE) — API Yooz <-> Sage
    'VOCO-SRV-SAGE'   = @('WebServices100')
}
# Serveur Sage dont le nom Windows diffère du nom NinjaOne : reconnu par la présence du service WebServices100
$SignatureServices = @('WebServices100')
$TimeoutSec = 60

$liste = $Serveurs[$env:COMPUTERNAME.ToUpper()]
if (-not $liste) { foreach ($n in $SignatureServices) { if (Get-Service -Name $n -ErrorAction SilentlyContinue) { $liste = @($n); break } } }
if (-not $liste) { $R.status = 'refuse'; $R.problems += "Machine $env:COMPUTERNAME non prévue dans ce script : rien n'a été fait"; Send; exit 0 }

# Services présents ?
$svcs = @(foreach ($n in $liste) {
    $s = Get-Service -DisplayName $n -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $s) { $s = Get-Service -Name $n -ErrorAction SilentlyContinue }
    if (-not $s) { $R.problems += "Service « $n » introuvable" } else { $s }
})
if ($R.problems.Count) { $R.status = 'echec'; Send; exit 0 }
$avant = @{}; $svcs | ForEach-Object { $avant[$_.Name] = "$($_.Status)" }

# --- Arrêt (dans l'ordre) ---
foreach ($s in $svcs) {
    if ($s.Status -eq 'Stopped') { continue }
    try { Stop-Service -Name $s.Name -Force -ErrorAction Stop } catch { $R.problems += "Arrêt de $($s.DisplayName) : $($_.Exception.Message)" }
    try { $s.WaitForStatus('Stopped', [TimeSpan]::FromSeconds($TimeoutSec)) } catch {
        $wmi = Get-CimInstance Win32_Service -Filter "Name='$($s.Name)'"
        if ($wmi.ProcessId -gt 0) { Stop-Process -Id $wmi.ProcessId -Force -ErrorAction SilentlyContinue; $R.actions += "$($s.DisplayName) bloqué : processus $($wmi.ProcessId) arrêté de force"; Start-Sleep 5 }
    }
    $s.Refresh()
    if ($s.Status -ne 'Stopped') { $R.status = 'echec'; $R.problems += "$($s.DisplayName) ne s'arrête pas (état : $($s.Status))"; Send; exit 0 }
    $R.actions += "$($s.DisplayName) arrêté"
}
Start-Sleep -Seconds 3

# --- Démarrage (ordre inverse) ---
[array]::Reverse($svcs)
foreach ($s in $svcs) {
    try { Start-Service -Name $s.Name -ErrorAction Stop; $s.WaitForStatus('Running', [TimeSpan]::FromSeconds($TimeoutSec)); $R.actions += "$($s.DisplayName) démarré" }
    catch { $R.problems += "Démarrage de $($s.DisplayName) : $($_.Exception.Message)" }
}

# --- Contrôle 30 s plus tard ---
Start-Sleep -Seconds 30
foreach ($s in $svcs) {
    $s.Refresh()
    $R.services += [ordered]@{ service = $s.DisplayName; avant = $avant[$s.Name]; apres = "$($s.Status)" }
    if ($s.Status -ne 'Running') { $R.problems += "$($s.DisplayName) n'est pas en marche 30 s après le redémarrage (état : $($s.Status))" }
}
$R.status = $(if ($R.problems.Count) { 'echec' } else { 'ok' })
Send
