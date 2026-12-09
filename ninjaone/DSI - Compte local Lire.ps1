<#
  DSI - Compte local Lire
  ---------------------------------------------------------------------------
  Script NinjaOne lancé par le Worker dsi-hotel-agent (Oscar) sur le PC cité dans une demande de
  reprise de session, quand l'hôtel n'a pas d'Active Directory. LECTURE SEULE : rien n'est modifié.
  Renvoie la liste des comptes locaux du PC (nom, nom complet, actif, administrateur, compte système,
  dernière connexion, profil présent, session ouverte) et la règle de longueur minimale des mots de passe.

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

try {
  $admins = AdminsLocaux
  $connecte = ''
  try { $connecte = ("$((Get-CimInstance Win32_ComputerSystem).UserName)" -split '\\')[-1].ToLower() } catch { }
  $profils = @{}
  try { Get-CimInstance Win32_UserProfile | Where-Object { -not $_.Special } | ForEach-Object { $profils["$($_.SID)"] = $_.LocalPath } } catch { }
  $comptes = @()
  foreach ($u in @(Get-LocalUser)) {
    $rid = Rid $u.SID
    $comptes += @{
      sam = "$($u.Name)"
      nomComplet = "$($u.FullName)"
      description = Couper $u.Description 120
      actif = [bool]$u.Enabled
      admin = ($admins -contains "$($u.Name)".ToLower())
      systeme = ($rid -lt 1000)        # Administrateur, Invité, DefaultAccount, WDAGUtilityAccount…
      derniereConnexion = $(if ($u.LastLogon) { $u.LastLogon.ToString('yyyy-MM-dd') } else { $null })
      profil = [bool]$profils["$($u.SID)"]
      connecte = ("$($u.Name)".ToLower() -eq $connecte)
    }
  }
  $longueur = 0
  try { $l = (net accounts) | Select-String -Pattern '(?i)(length|longueur)\D*(\d+)\s*$' | Select-Object -First 1; if ($l) { $longueur = [int]$l.Matches[0].Groups[2].Value } } catch { }
  $cs = Get-CimInstance Win32_ComputerSystem
  Envoyer @{
    ok = $true
    serveur = $env:COMPUTERNAME
    domaine = $(if ($cs.PartOfDomain) { "$($cs.Domain)" } else { '' })
    comptes = $comptes
    mdpLongueurMin = $longueur
  }
  Write-Output "$(@($comptes).Count) compte(s) local(aux) lu(s) sur $env:COMPUTERNAME."
}
catch {
  $msg = "$($_.Exception.Message)"
  Write-Output "Erreur : $msg"
  try { Envoyer @{ ok = $false; erreur = (Couper $msg 400) } } catch { Write-Output "Retour impossible : $($_.Exception.Message)" }
  exit 1
}
