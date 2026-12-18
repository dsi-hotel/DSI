# --- En-tête Oscar (résultat renvoyé à l'agent) ---
param([string]$Callback, [string]$Token)
$ErrorActionPreference = 'Continue'
$R = [ordered]@{ script = 'IA-iQuery-Installer'; computer = $env:COMPUTERNAME; actions = @(); problems = @() }
function Send {
    if ($Callback -match '^https://') {
        try {
            [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
            Invoke-RestMethod -Uri $Callback -Method Post -ContentType 'application/json; charset=utf-8' -ErrorAction Stop `
                -Headers @{ 'X-Job-Token' = $Token } -Body ([Text.Encoding]::UTF8.GetBytes(($R | ConvertTo-Json -Compress -Depth 5))) | Out-Null
            $R.callback = 'envoyé'
        } catch { $R.callback = "échec : $($_.Exception.Message)" }
    }
    $R | ConvertTo-Json -Depth 5
    if ($Token) { $c = [ordered]@{ jeton = ($Token -replace '[^A-Za-z0-9]', '') }; foreach ($k in $R.Keys) { $c[$k] = $R[$k] }; ($c | ConvertTo-Json -Compress -Depth 5) }
}
# --- Fin en-tête ---
<#
Installe le complément Excel iQuery (Oracle Hospitality / Micros) pour tous les utilisateurs du PC.
1. Télécharge l'installeur Oracle depuis le stockage DSI Hotel, vérifie son empreinte SHA-256 ET sa signature « Oracle America, Inc. ».
2. Extrait le MSI et l'installe en silence (ALLUSERS=1), sans redémarrage.
3. Déclare le complément pour Excel 64 bits si besoin (le MSI Oracle est 32 bits) et vérifie le runtime VSTO.
Exécuter en SYSTEM. Aucune fenêtre. Excel doit être fermé puis rouvert par l'utilisateur.
status : ok | deja_installe | vsto_manquant | echec | refuse
#>
$Url    = 'https://vkamubvlbezhpbunvdai.supabase.co/storage/v1/object/public/Logiciels/iQuerySetup-20.4.00007.exe'
$Sha256 = '48C681256E6C55DF2B5D0723720CAFCECEC53D5A4331ED0BECC2468B7EB5F903'
$ProductCode = '{B4E2EEB9-DFB5-43DE-B719-748C43C7EF0A}'
$Travail = Join-Path $env:ProgramData 'DSI\iQuery'

function Get-IQueryDossier { @("${env:ProgramFiles(x86)}\Micros\iQuery", "$env:ProgramFiles\Micros\iQuery") | Where-Object { $_ -and (Test-Path "$_\iQueryPlugin2007.vsto") } | Select-Object -First 1 }

# --- 1) Déjà installé ? ---
$dejaLa = Get-IQueryDossier
$R.etait_installe = [bool]$dejaLa
if (-not $dejaLa) {
    try {
        New-Item -ItemType Directory -Path $Travail -Force | Out-Null
        $exe = Join-Path $Travail 'iQuerySetup.exe'
        [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
        $ProgressPreference = 'SilentlyContinue'
        Invoke-WebRequest -Uri $Url -OutFile $exe -UseBasicParsing -ErrorAction Stop
        $R.actions += 'Installeur iQuery téléchargé'
    } catch { $R.status = 'echec'; $R.problems += "Téléchargement de l'installeur : $($_.Exception.Message)"; Send; exit 0 }

    # Contrôles d'intégrité : empreinte exacte + signature Oracle valide
    $h = (Get-FileHash $exe -Algorithm SHA256).Hash
    if ($h -ne $Sha256) { Remove-Item $exe -Force -ErrorAction SilentlyContinue; $R.status = 'refuse'; $R.problems += "Empreinte du fichier inattendue ($h) : installation refusée"; Send; exit 0 }
    $sig = Get-AuthenticodeSignature $exe
    # Le sujet du certificat s'écrit avec des guillemets : CN="Oracle America, Inc.", O="Oracle America, Inc.", …
    $signataire = "$($sig.SignerCertificate.Subject)"
    if ($sig.Status -ne 'Valid' -or $signataire -notmatch 'O="?Oracle America') {
        Remove-Item $exe -Force -ErrorAction SilentlyContinue; $R.status = 'refuse'; $R.problems += "Signature Oracle absente ou invalide (statut $($sig.Status), signataire : $signataire) : installation refusée"; Send; exit 0
    }
    $R.actions += 'Fichier vérifié (empreinte et signature Oracle America)'

    # Extraction du MSI (archive IExpress : /Q silencieux, /T dossier, /C extraction seule)
    $ext = Join-Path $Travail 'x'
    Remove-Item $ext -Recurse -Force -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Path $ext -Force | Out-Null
    $p = Start-Process -FilePath $exe -ArgumentList "/Q /T:`"$ext`" /C" -Wait -PassThru -WindowStyle Hidden
    $msi = Join-Path $ext 'InstallPlugin.msi'
    if (-not (Test-Path $msi)) { $R.status = 'echec'; $R.problems += "Extraction du MSI impossible (code $($p.ExitCode))"; Send; exit 0 }

    # Installation silencieuse pour tous les utilisateurs
    $log = Join-Path $Travail 'install.log'
    $p = Start-Process -FilePath "$env:SystemRoot\System32\msiexec.exe" -ArgumentList "/i `"$msi`" ALLUSERS=1 /qn /norestart /l*v `"$log`"" -Wait -PassThru -WindowStyle Hidden
    $R.code_msi = $p.ExitCode
    if ($p.ExitCode -notin 0, 3010, 1641) { $R.status = 'echec'; $R.problems += "Installation MSI en échec (code $($p.ExitCode), journal $log)"; Send; exit 0 }
    $R.actions += 'iQuery installé pour tous les utilisateurs'
    Remove-Item $exe -Force -ErrorAction SilentlyContinue
}
$dossier = Get-IQueryDossier
if (-not $dossier) { $R.status = 'echec'; $R.problems += "iQuery introuvable après l'installation"; Send; exit 0 }
$R.dossier = $dossier
$manifest = 'file:///' + ($dossier -replace '\\', '/') + '/iQueryPlugin2007.vsto|vstolocal'

# --- 2) Office 32 ou 64 bits ---
$bitness = $null
try { $bitness = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Office\ClickToRun\Configuration' -ErrorAction Stop).Platform } catch {}
if (-not $bitness) { foreach ($v in '16.0', '15.0') { try { $b = (Get-ItemProperty "HKLM:\SOFTWARE\Microsoft\Office\$v\Outlook" -ErrorAction Stop).Bitness; if ($b) { $bitness = $b; break } } catch {} } }
if (-not $bitness) { $bitness = $(if (Test-Path "$env:ProgramFiles\Microsoft Office\root\Office16\EXCEL.EXE") { 'x64' } elseif (Test-Path "${env:ProgramFiles(x86)}\Microsoft Office\root\Office16\EXCEL.EXE") { 'x86' } else { 'inconnu' }) }
$R.office = "$bitness"

# --- 3) Déclaration du complément dans Excel (32 et, si besoin, 64 bits) ---
function Declarer([Microsoft.Win32.RegistryView]$vue) {
    $base = [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine, $vue)
    $k = $base.CreateSubKey('SOFTWARE\Microsoft\Office\Excel\Addins\iQuery.ExcelAddin')
    $k.SetValue('Description', 'iQuery Plugin for Office 2007+', [Microsoft.Win32.RegistryValueKind]::String)
    $k.SetValue('FriendlyName', 'iQuery Plugin', [Microsoft.Win32.RegistryValueKind]::String)
    $k.SetValue('LoadBehavior', 3, [Microsoft.Win32.RegistryValueKind]::DWord)
    $k.SetValue('Manifest', $manifest, [Microsoft.Win32.RegistryValueKind]::String)
    $k.Close(); $base.Close()
}
try {
    Declarer ([Microsoft.Win32.RegistryView]::Registry32)
    if ("$bitness" -match '64') { Declarer ([Microsoft.Win32.RegistryView]::Registry64); $R.actions += 'Complément déclaré pour Excel 64 bits' }
    else { $R.actions += 'Complément déclaré pour Excel 32 bits' }
} catch { $R.problems += "Déclaration du complément : $($_.Exception.Message)" }

# --- 4) Runtime VSTO (requis par iQuery) ---
$vsto = $null
foreach ($vue in [Microsoft.Win32.RegistryView]::Registry64, [Microsoft.Win32.RegistryView]::Registry32) {
    try {
        $base = [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine, $vue)
        $k = $base.OpenSubKey('SOFTWARE\Microsoft\VSTO Runtime Setup\v4R'); if ($k) { $vsto = $k.GetValue('Version'); $k.Close() }
        $base.Close(); if ($vsto) { break }
    } catch {}
}
$R.vsto = $(if ($vsto) { "$vsto" } else { 'absent' })

# Utilisateur connecté (pour la réponse au client)
try { $R.utilisateur = (Get-CimInstance Win32_ComputerSystem).UserName } catch {}

if ($R.problems.Count) { $R.status = 'echec' }
elseif (-not $vsto) { $R.status = 'vsto_manquant'; $R.problems += 'Runtime VSTO (Visual Studio 2010 Tools for Office Runtime) absent : iQuery ne se chargera pas dans Excel' }
elseif ($dejaLa) { $R.status = 'deja_installe' }
else { $R.status = 'ok' }
Send
