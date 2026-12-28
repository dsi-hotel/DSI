<#
  DSI - AD Reinitialiser mot de passe
  ---------------------------------------------------------------------------
  Script NinjaOne lancé par le Worker dsi-hotel-agent UNIQUEMENT après le « Oui » d'un technicien
  DSI Hotel (session MFA) dans le portail, sur un ticket « Modification Compte et Password »
  (« Mot de passe du compte Windows ») validé par le RH / la direction de l'hôtel.

  Réinitialise le mot de passe d'UN compte AD existant et/ou change son nom affiché :
    - nouveau mot de passe provisoire (lu UNE seule fois auprès du Worker avec le jeton de la tâche,
      jamais passé en paramètre) ;
    - « changer à la prochaine ouverture de session » coché (sauf changerALaConnexion = false) ;
    - compte déverrouillé s'il l'était. Un compte DÉSACTIVÉ n'est PAS réactivé.
    - nomAffiche (facultatif) : nouveau nom affiché (DisplayName + nom de l'objet AD) ; l'identifiant
      de connexion, l'UPN, l'adresse mail et les groupes ne changent pas. mdp = false : nom seul.
  Rien d'autre n'est modifié (identifiant, groupes, adresse mail).
  Garde-fous : jamais un compte protégé (adminCount = 1) ou réservé (admin, svc, krbtgt…).

  NinjaOne : Windows PowerShell, exécuter en tant que System, sur le contrôleur de domaine.
  Paramètres (envoyés par le Worker) : -Callback <url> -Token <jeton> -ParamsB64 <json base64>
#>
param(
  [string]$Callback,
  [string]$Token,
  [string]$ParamsB64
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

if ($Callback -notmatch '^https://[A-Za-z0-9.-]+\.workers\.dev/callback$' -or $Token -notmatch '^[A-Za-z0-9]{8,80}$') {
  Write-Output 'Paramètres -Callback / -Token invalides : arrêt.'
  exit 1
}
$UrlSecret = $Callback -replace '/callback$', '/provisioning/secret'

function Envoyer([hashtable]$resultat) {
  $resultat['jeton'] = $Token
  $json = $resultat | ConvertTo-Json -Depth 6 -Compress
  $octets = [Text.Encoding]::UTF8.GetBytes($json)
  Invoke-RestMethod -Uri $Callback -Method Post -Headers @{ 'X-Job-Token' = $Token } `
    -ContentType 'application/json; charset=utf-8' -Body $octets -TimeoutSec 60 | Out-Null
}
function Q([string]$v) { return ($v -replace "'", "''") }
function Rid($sid) { if ("$sid" -match '-(\d+)$') { return [int]$Matches[1] } else { return 0 } }
function Couper([string]$v, [int]$n) { $v = "$v".Trim(); if ($v.Length -gt $n) { return $v.Substring(0, $n) } else { return $v } }

$mdp = $null
try {
  Import-Module ActiveDirectory -ErrorAction Stop
  $p = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($ParamsB64)) | ConvertFrom-Json

  $cibleSam = "$($p.cibleSam)".Trim()
  if ($cibleSam -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$') { throw "Compte invalide : $cibleSam" }
  if ($cibleSam -match '(?i)admin|^adm[-_.]|^svc[-_.]|krbtgt|^guest$|^invit') { throw "Compte réservé : $cibleSam" }

  $faireMdp = ($p.mdp -ne $false)
  $nouveauNom = (Couper ("$($p.nomAffiche)" -replace '\s+', ' ') 64)
  if ($nouveauNom -match '[<>"\\/\[\]:;|=,+*?@]') { throw "Nom affiché invalide : $nouveauNom" }
  if (-not $faireMdp -and -not $nouveauNom) { throw "Rien à faire (ni mot de passe ni nom affiché)." }

  $dom = Get-ADDomain
  $u = Get-ADUser -Identity $cibleSam -Properties adminCount, LockedOut, 'mS-DS-ConsistencyGuid', DisplayName
  if ($u.adminCount -eq 1) { throw "Le compte $cibleSam est un compte protégé (administration) : refusé." }
  $etapes = @()

  if ($faireMdp) {
  # Mot de passe provisoire : lu une seule fois auprès du Worker (avant toute modification)
  $s = Invoke-RestMethod -Uri $UrlSecret -Method Get -Headers @{ 'X-Job-Token' = $Token } -TimeoutSec 60
  $mdp = "$($s.motDePasse)"
  if ($mdp.Length -lt 10) { throw "Mot de passe provisoire indisponible (déjà lu ou expiré) : rien n'a été modifié." }

  Set-ADAccountPassword -Identity $u -Reset -NewPassword (ConvertTo-SecureString $mdp -AsPlainText -Force)
  $mdp = $null
  $etapes += @{ etape = 'Nouveau mot de passe provisoire'; ok = $true }
  if ($p.changerALaConnexion -ne $false) {
    Set-ADUser -Identity $u -ChangePasswordAtLogon $true
    $etapes += @{ etape = 'Changement du mot de passe demandé à la prochaine ouverture de session'; ok = $true }
  }
  }

  if ($nouveauNom) {
    $ancien = "$($u.DisplayName)"
    Set-ADUser -Identity $u -DisplayName $nouveauNom
    $etapes += @{ etape = "Nom affiché : $ancien -> $nouveauNom (identifiant inchangé)"; ok = $true }
    $ou = ($u.DistinguishedName -replace '^CN=(?:\\,|[^,])+,', '')
    $cn = $nouveauNom
    $doublon = Get-ADObject -Filter "Name -eq '$(Q $cn)'" -SearchBase $ou -SearchScope OneLevel
    if ($doublon -and $doublon.ObjectGUID -ne $u.ObjectGUID) { $cn = Couper "$nouveauNom ($($u.SamAccountName))" 64 }
    try { Rename-ADObject -Identity $u.DistinguishedName -NewName $cn; $etapes += @{ etape = "Objet AD renommé : $cn"; ok = $true } }
    catch { $etapes += @{ etape = "Renommage de l'objet dans l'annuaire (DisplayName déjà changé)"; ok = $false; erreur = (Couper $_.Exception.Message 200) } }
    $u = Get-ADUser -Identity $u.SID -Properties adminCount, LockedOut, 'mS-DS-ConsistencyGuid', DisplayName
  }
  if ($u.LockedOut -and $faireMdp) {
    Unlock-ADAccount -Identity $u
    $etapes += @{ etape = 'Compte déverrouillé'; ok = $true }
  }
  if (-not $u.Enabled) { $etapes += @{ etape = 'Compte désactivé : NON réactivé (à voir avec l''hôtel)'; ok = $false } }

  Envoyer @{
    ok = $true
    serveur = $env:COMPUTERNAME
    sam = $u.SamAccountName
    upn = $u.UserPrincipalName
    dn = $u.DistinguishedName
    netbios = $dom.NetBIOSName
    synchro = [bool]$u.'mS-DS-ConsistencyGuid'
    actif = $u.Enabled
    etapes = $etapes
    groupes = @()
  }
  Write-Output "Compte $($u.SamAccountName) : $(($etapes | ForEach-Object { $_.etape }) -join ' ; ')"
}
catch {
  $mdp = $null
  $msg = "$($_.Exception.Message)"
  Write-Output "Erreur : $msg"
  try { Envoyer @{ ok = $false; erreur = (Couper $msg 400) } } catch { Write-Output "Retour impossible : $($_.Exception.Message)" }
  exit 1
}
