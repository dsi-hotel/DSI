<#
  DSI - Deverrouiller compte AD
  ------------------------------------------------------------------
  Script de la bibliothèque d'automatisation NinjaOne, lancé par le portail
  DSI Hotel (Worker dsi-hotel-sophos, route /ad-deverrouiller) sur le
  contrôleur de domaine de l'hôtel, en SYSTEM.

  Paramètres (envoyés par le Worker) :
    -Compte  sAMAccountName du compte (ex. guestrelation)
    -CompteB64  le même, encodé en base64 UTF-8 (envoyé par Oscar quand le nom
             contient un caractère spécial, ex. « f&b » : un & en clair couperait la commande)
    -Mode    "diagnostic" (lecture seule) ou "deverrouiller"
    -Jeton   identifiant de la demande (renvoyé tel quel au portail)
    -Champ   nom du champ personnalisé NinjaOne où écrire le résultat (défaut dsiAdUnlock)

  Garde-fous :
    - refuse les comptes à privilèges (adminCount = 1, Admins du domaine,
      Administrateurs de l'entreprise, Administrateurs, Opérateurs de compte…)
    - refuse les comptes désactivés (on ne réactive jamais un compte ici)
    - ne modifie jamais le mot de passe
#>
param(
  [string]$Compte = "",
  [string]$CompteB64 = "",
  [string]$Mode = "diagnostic",
  [string]$Jeton = "",
  [string]$Champ = "dsiAdUnlock"
)

$ErrorActionPreference = "Stop"
# Compte transmis en base64 (noms avec & …) : il remplace -Compte
if ($CompteB64) {
  try { $Compte = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($CompteB64)).Trim() } catch { $Compte = "" }
}
$r = [ordered]@{
  jeton = $Jeton; compte = $Compte; mode = $Mode; serveur = $env:COMPUTERNAME
  ok = $false; deverrouille = $false; verrouille_avant = $null; verrouille_apres = $null
  nom = $null; desactive = $null; echecs = $null; dernier_echec = $null
  dernier_mdp = $null; expire = $null; mdp_expire = $null
  heure_verrouillage = $null; source_verrouillage = @(); message = ""
}

function Ecrire-Resultat {
  $json = ($r | ConvertTo-Json -Compress -Depth 4)
  if ($json.Length -gt 9000) { $r.source_verrouillage = @($r.source_verrouillage | Select-Object -First 3); $json = ($r | ConvertTo-Json -Compress -Depth 4) }
  try { Ninja-Property-Set $Champ $json } catch { Write-Output "Champ $Champ non écrit : $($_.Exception.Message)" }
  Write-Output $json
}

try {
  if ($Compte -notmatch '^[A-Za-z0-9._&-]{1,64}$') { throw "Identifiant de compte invalide." }
  Import-Module ActiveDirectory -ErrorAction Stop

  $dom = Get-ADDomain
  $pdc = $dom.PDCEmulator
  $u = Get-ADUser -Identity $Compte -Server $pdc -Properties LockedOut, Enabled, adminCount, badPwdCount, `
        LastBadPasswordAttempt, PasswordLastSet, AccountExpirationDate, PasswordExpired, DisplayName, MemberOf, AccountLockoutTime

  $r.nom = $u.DisplayName
  $r.desactive = -not $u.Enabled
  $r.verrouille_avant = [bool]$u.LockedOut
  $r.echecs = $u.badPwdCount
  if ($u.LastBadPasswordAttempt) { $r.dernier_echec = $u.LastBadPasswordAttempt.ToString("s") }
  if ($u.PasswordLastSet)        { $r.dernier_mdp   = $u.PasswordLastSet.ToString("s") }
  if ($u.AccountExpirationDate)  { $r.expire        = $u.AccountExpirationDate.ToString("s") }
  if ($u.AccountLockoutTime)     { $r.heure_verrouillage = $u.AccountLockoutTime.ToString("s") }
  $r.mdp_expire = [bool]$u.PasswordExpired

  # --- Garde-fou : comptes à privilèges ---
  $sensibles = @("Domain Admins", "Enterprise Admins", "Schema Admins", "Administrators", "Account Operators",
                 "Server Operators", "Backup Operators", "Admins du domaine", "Administrateurs de l'entreprise",
                 "Administrateurs du schéma", "Administrateurs", "Opérateurs de compte", "Opérateurs de serveur",
                 "Opérateurs de sauvegarde")
  $groupes = @(Get-ADPrincipalGroupMembership -Identity $u -Server $pdc -ErrorAction SilentlyContinue | ForEach-Object { $_.Name })
  if ($u.adminCount -eq 1 -or ($groupes | Where-Object { $sensibles -contains $_ })) {
    throw "Compte à privilèges (administrateur) : déverrouillage automatique refusé, à traiter manuellement."
  }

  # --- Origine du verrouillage (événement 4740 sur le PDC, dernières 24 h) ---
  try {
    $evts = Get-WinEvent -ComputerName $pdc -FilterHashtable @{ LogName = "Security"; Id = 4740; StartTime = (Get-Date).AddHours(-24) } -MaxEvents 200 -ErrorAction Stop |
      Where-Object { $_.Properties[0].Value -eq $u.SamAccountName } | Select-Object -First 5
    $r.source_verrouillage = @($evts | ForEach-Object { [ordered]@{ heure = $_.TimeCreated.ToString("s"); poste = [string]$_.Properties[1].Value } })
  } catch { $r.source_verrouillage = @() }

  if ($Mode -eq "deverrouiller") {
    if ($r.desactive) { throw "Compte désactivé dans l'AD : il n'est pas verrouillé, il faut le réactiver manuellement (vérifier d'abord pourquoi)." }
    if ($u.LockedOut) {
      Unlock-ADAccount -Identity $u -Server $pdc
      $r.deverrouille = $true
      $r.message = "Compte déverrouillé."
    } else {
      $r.message = "Le compte n'était pas verrouillé : le problème vient d'ailleurs (mot de passe erroné, expiré, ou poste)."
    }
  } else {
    $r.message = "Diagnostic uniquement, aucune modification."
  }

  $apres = Get-ADUser -Identity $u -Server $pdc -Properties LockedOut
  $r.verrouille_apres = [bool]$apres.LockedOut
  $r.ok = $true
}
catch {
  $r.ok = $false
  $r.message = $_.Exception.Message
}
Ecrire-Resultat