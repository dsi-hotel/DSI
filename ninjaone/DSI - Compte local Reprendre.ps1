<#
  DSI - Compte local Reprendre
  ---------------------------------------------------------------------------
  Script NinjaOne lancé par le Worker dsi-hotel-agent UNIQUEMENT après le « Oui » d'un technicien DSI Hotel
  (session MFA) dans le portail, sur une demande de reprise de session validée par le RH / la direction.
  Un nouveau collaborateur reprend la session LOCALE d'un ancien sur ce PC : le MÊME compte est renommé.
    - nom du compte, nom complet, description ;
    - nouveau mot de passe provisoire, à changer à la prochaine ouverture de session ;
    - compte réactivé s'il était désactivé.
  Le dossier C:\Users\<ancien nom> et les fichiers sont conservés (Windows ne renomme pas le dossier du profil).
  Garde-fous : jamais un compte système (RID < 1000) ni un administrateur du PC, jamais un nom déjà pris ;
  le mot de passe n'est PAS un paramètre : il est lu une seule fois auprès du Worker avec le jeton de la tâche.

  NinjaOne : Windows PowerShell, exécuter en tant que System.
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

function Envoyer([hashtable]$resultat) {
  $resultat['jeton'] = $Token
  $json = $resultat | ConvertTo-Json -Depth 6 -Compress
  $octets = [Text.Encoding]::UTF8.GetBytes($json)
  Invoke-RestMethod -Uri $Callback -Method Post -Headers @{ 'X-Job-Token' = $Token } `
    -ContentType 'application/json; charset=utf-8' -Body $octets -TimeoutSec 60 | Out-Null
}
function Couper([string]$v, [int]$n) { $v = "$v".Trim(); if ($v.Length -gt $n) { return $v.Substring(0, $n) } else { return $v } }
function Rid($sid) { if ("$sid" -match '-(\d+)$') { return [int]$Matches[1] } else { return 0 } }
# Membres du groupe local Administrateurs (SID S-1-5-32-544, quel que soit le nom du groupe dans la langue du PC)
function AdminsLocaux {
  $noms = @()
  try {
    $g = Get-LocalGroup -SID 'S-1-5-32-544'
    $noms = @(Get-LocalGroupMember -Group $g -ErrorAction Stop | ForEach-Object { ("$($_.Name)" -split '\\')[-1].ToLower() })
  } catch {
    try { $noms = @(([ADSI]"WinNT://./$((Get-LocalGroup -SID 'S-1-5-32-544').Name),group").psbase.Invoke('Members') | ForEach-Object { $_.GetType().InvokeMember('Name', 'GetProperty', $null, $_, $null).ToLower() }) } catch { }
  }
  return $noms
}

$UrlSecret = $Callback -replace '/callback$', '/provisioning/secret'
$mdp = $null
try {
  $p = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($ParamsB64)) | ConvertFrom-Json
  $cible = "$($p.cible)".Trim()
  $nom = "$($p.nom)".Trim()
  $nomComplet = Couper $p.nomComplet 64
  if ($cible -notmatch '^[A-Za-z0-9][A-Za-z0-9._ -]{0,19}$') { throw "Compte à reprendre invalide : $cible" }
  if ($nom -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$') { throw "Nouveau nom de compte invalide : $nom" }
  if ($nom -match '(?i)admin|^adm[-_.]|^svc[-_.]|^guest$|^invit|^defaultaccount$|^wdag') { throw "Nom réservé : $nom" }

  $u = Get-LocalUser -Name $cible
  if ((Rid $u.SID) -lt 1000) { throw "Le compte $cible est un compte système du PC : refusé." }
  if ((AdminsLocaux) -contains $cible.ToLower()) { throw "Le compte $cible est administrateur du PC : reprise automatique refusée." }
  if ($nom -ne $cible) {
    $autre = Get-LocalUser -Name $nom -ErrorAction SilentlyContinue
    if ($autre -and "$($autre.SID)" -ne "$($u.SID)") { throw "Le nom $nom est déjà utilisé sur ce PC : rien n'a été modifié." }
  }
  $avant = @{ sam = "$($u.Name)"; nom = "$($u.FullName)"; actif = [bool]$u.Enabled }

  # Mot de passe provisoire : lu une seule fois auprès du Worker (avant toute modification)
  $s = Invoke-RestMethod -Uri $UrlSecret -Method Get -Headers @{ 'X-Job-Token' = $Token } -TimeoutSec 60
  $mdp = "$($s.motDePasse)"
  if ($mdp.Length -lt 10) { throw "Mot de passe provisoire indisponible (déjà lu ou expiré) : rien n'a été modifié." }

  $etapes = @()
  if ($nom -ne $u.Name) { Rename-LocalUser -SID $u.SID -NewName $nom; $etapes += @{ etape = "Compte renommé : $($avant.sam) -> $nom"; ok = $true } }
  $desc = Couper $p.description 48
  Set-LocalUser -SID $u.SID -FullName $nomComplet -Description $desc -Password (ConvertTo-SecureString $mdp -AsPlainText -Force) -PasswordNeverExpires $false
  $mdp = $null
  $etapes += @{ etape = "Nom complet : $nomComplet ; nouveau mot de passe provisoire"; ok = $true }
  if (-not $u.Enabled) { Enable-LocalUser -SID $u.SID; $etapes += @{ etape = 'Compte réactivé'; ok = $true } }
  try {
    $w = [ADSI]"WinNT://./$nom,user"
    $w.PasswordExpired = 1
    $w.SetInfo()
    $etapes += @{ etape = 'Mot de passe à changer à la prochaine ouverture de session'; ok = $true }
  } catch { $etapes += @{ etape = 'Changement de mot de passe obligatoire'; ok = $false; erreur = (Couper $_.Exception.Message 200) } }
  $profil = ''
  try { $profil = (Get-CimInstance Win32_UserProfile | Where-Object { "$($_.SID)" -eq "$($u.SID)" }).LocalPath } catch { }

  Envoyer @{
    ok = $true
    serveur = $env:COMPUTERNAME
    netbios = $env:COMPUTERNAME
    sam = $nom
    dn = "$env:COMPUTERNAME\$nom" + $(if ($profil) { " (dossier $profil conservé)" } else { '' })
    avant = $avant
    etapes = $etapes
    groupes = @()
  }
  Write-Output "Compte local $($avant.sam) repris : $nom ($nomComplet) sur $env:COMPUTERNAME."
}
catch {
  $mdp = $null
  $msg = "$($_.Exception.Message)"
  Write-Output "Erreur : $msg"
  try { Envoyer @{ ok = $false; erreur = (Couper $msg 400) } } catch { Write-Output "Retour impossible : $($_.Exception.Message)" }
  exit 1
}
