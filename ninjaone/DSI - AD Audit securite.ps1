<#
  DSI - AD Audit securite
  ---------------------------------------------------------------------------
  Script NinjaOne lancé par Oscar (Worker dsi-hotel-agent) sur le contrôleur de domaine de l'hôtel,
  chaque jour vers 6 h et à la demande (bouton « Actualiser » de la page Audit sécurité, côté admin).

  LECTURE SEULE : aucune modification de l'Active Directory.
  Renvoie au Worker (POST -Callback, en-tête X-Job-Token) l'état affiché au superviseur (RSSI) :
    - domaine, niveaux fonctionnels, stratégie de mots de passe (et stratégies affinées) ;
    - comptes utilisateurs : actif, dernière connexion, dernier changement de mot de passe,
      « n'expire jamais », « mot de passe non requis », verrouillé, créé / modifié le, synchronisé Entra Connect ;
    - groupes privilégiés et leurs membres (Admins du domaine, Administrateurs, Opérateurs…) ;
    - comptes et groupes créés ou modifiés depuis 30 jours ;
    - ordinateurs inactifs depuis plus de 90 jours, systèmes d'exploitation ;
    - âge du mot de passe du compte krbtgt et du compte Administrateur intégré.
  Aucun mot de passe, hash ou secret n'est lu ni renvoyé.

  NinjaOne : Windows PowerShell, exécuter en tant que System.
  Paramètres (envoyés par le Worker) : -Callback <url> -Token <jeton> [-ParamsB64 <json base64>]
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
    -ContentType 'application/json; charset=utf-8' -Body $octets -TimeoutSec 90 | Out-Null
  return $octets.Length
}

function Parent([string]$dn) { return ($dn -replace '^(?:CN|OU)=(?:\\,|[^,])+,', '') }
function J($d) { if ($d) { return ([DateTime]$d).ToString('yyyy-MM-dd') } else { return $null } }
function JFt($ft) { if ($ft -and [Int64]$ft -gt 0) { return [DateTime]::FromFileTime([Int64]$ft).ToString('yyyy-MM-dd') } else { return $null } }
function Rid($sid) { if ("$sid" -match '-(\d+)$') { return [int]$Matches[1] } else { return 0 } }

try {
  Import-Module ActiveDirectory -ErrorAction Stop

  $maintenant = Get-Date
  $il30j = $maintenant.AddDays(-30)
  $il90j = $maintenant.AddDays(-90)
  $dom = Get-ADDomain
  $foret = Get-ADForest
  $domSid = "$($dom.DomainSID)"

  # ---- Stratégie de mots de passe ----
  $pol = Get-ADDefaultDomainPasswordPolicy
  $strategie = @{
    longueurMin = $pol.MinPasswordLength
    complexite = $pol.ComplexityEnabled
    historique = $pol.PasswordHistoryCount
    ageMaxJours = [int]$pol.MaxPasswordAge.TotalDays
    ageMinJours = [int]$pol.MinPasswordAge.TotalDays
    verrouillageSeuil = $pol.LockoutThreshold
    verrouillageDureeMin = [int]$pol.LockoutDuration.TotalMinutes
    chiffrementReversible = $pol.ReversibleEncryptionEnabled
  }
  $affinees = @()
  try {
    $affinees = @(Get-ADFineGrainedPasswordPolicy -Filter * | ForEach-Object {
      @{ nom = $_.Name; priorite = $_.Precedence; longueurMin = $_.MinPasswordLength; complexite = $_.ComplexityEnabled
         ageMaxJours = [int]$_.MaxPasswordAge.TotalDays; appliqueeA = @($_.AppliesTo | ForEach-Object { ($_ -split ',')[0] -replace '^CN=' }) }
    })
  } catch { }

  # ---- Groupes privilégiés (par SID : indépendant de la langue du serveur) ----
  $sidsPriv = [ordered]@{
    "$domSid-512" = 'Admins du domaine'
    "$domSid-519" = 'Administrateurs de l''entreprise'
    "$domSid-518" = 'Administrateurs du schéma'
    "$domSid-520" = 'Propriétaires créateurs de la stratégie de groupe'
    'S-1-5-32-544' = 'Administrateurs'
    'S-1-5-32-548' = 'Opérateurs de compte'
    'S-1-5-32-549' = 'Opérateurs de serveur'
    'S-1-5-32-550' = 'Opérateurs d''impression'
    'S-1-5-32-551' = 'Opérateurs de sauvegarde'
  }
  $groupesPriv = @()
  $membresPriv = @{}
  foreach ($sid in $sidsPriv.Keys) {
    try { $g = Get-ADGroup -Identity $sid -Properties whenChanged } catch { continue }
    $membres = @()
    try {
      $membres = @(Get-ADGroupMember -Identity $g -Recursive | ForEach-Object {
        $membresPriv[$_.SamAccountName] = 1
        @{ sam = $_.SamAccountName; nom = $_.Name; type = "$($_.objectClass)" }
      })
    } catch { $membres = @(@{ sam = '?'; nom = 'lecture des membres impossible'; type = '' }) }
    $groupesPriv += @{ nom = $g.Name; libelle = $sidsPriv[$sid]; modifie = (J $g.whenChanged); n = $membres.Count; membres = @($membres | Select-Object -First 60) }
  }
  # Groupe DnsAdmins (pas de SID fixe)
  try {
    $g = Get-ADGroup -Identity 'DnsAdmins' -Properties whenChanged
    $m = @(Get-ADGroupMember -Identity $g -Recursive | ForEach-Object { $membresPriv[$_.SamAccountName] = 1; @{ sam = $_.SamAccountName; nom = $_.Name; type = "$($_.objectClass)" } })
    $groupesPriv += @{ nom = $g.Name; libelle = 'Administrateurs DNS'; modifie = (J $g.whenChanged); n = $m.Count; membres = @($m | Select-Object -First 60) }
  } catch { }

  # ---- Comptes utilisateurs ----
  $props = 'DisplayName', 'lastLogonTimestamp', 'pwdLastSet', 'PasswordNeverExpires', 'PasswordNotRequired', 'LockedOut',
           'whenCreated', 'whenChanged', 'mS-DS-ConsistencyGuid', 'adminCount', 'Description', 'UserPrincipalName', 'AccountExpirationDate'
  $tous = @(Get-ADUser -Filter * -Properties $props)
  $comptes = @()
  foreach ($u in $tous) {
    $sam = $u.SamAccountName
    $c = [ordered]@{
      s = $sam; n = $u.DisplayName; a = [bool]$u.Enabled
      dc = (JFt $u.lastLogonTimestamp); mp = (JFt $u.pwdLastSet)
      cr = (J $u.whenCreated); mo = (J $u.whenChanged); ou = (Parent $u.DistinguishedName)
    }
    if ($u.PasswordNeverExpires) { $c['ne'] = 1 }
    if ($u.PasswordNotRequired) { $c['nr'] = 1 }
    if ($u.LockedOut) { $c['v'] = 1 }
    if ($u.'mS-DS-ConsistencyGuid') { $c['sy'] = 1 }
    if ($membresPriv[$sam] -or $u.adminCount -eq 1) { $c['p'] = 1 }
    if ($u.AccountExpirationDate) { $c['ex'] = (J $u.AccountExpirationDate) }
    if ((Rid $u.SID) -lt 1000) { $c['i'] = 1 }   # compte intégré (Administrateur, Invité, krbtgt…)
    if ($u.Description) { $c['d'] = "$($u.Description)".Substring(0, [Math]::Min(60, "$($u.Description)".Length)) }
    $comptes += $c
  }
  # Ordre : privilégiés, puis actifs, puis désactivés ; 600 comptes au plus (taille du retour)
  $comptes = @($comptes | Sort-Object -Property @{ Expression = { if ($_.p) { 0 } elseif ($_.a) { 1 } else { 2 } } }, @{ Expression = { $_.s } } | Select-Object -First 600)

  $krbtgt = $tous | Where-Object { (Rid $_.SID) -eq 502 } | Select-Object -First 1
  $adminIntegre = $tous | Where-Object { (Rid $_.SID) -eq 500 } | Select-Object -First 1

  # ---- Modifications récentes (30 jours) : groupes ----
  $groupesModifies = @(Get-ADGroup -Filter "whenChanged -ge '$($il30j.ToString('yyyy-MM-dd'))'" -Properties whenChanged, whenCreated |
    Sort-Object whenChanged -Descending | Select-Object -First 80 | ForEach-Object {
      @{ nom = $_.Name; cree = (J $_.whenCreated); modifie = (J $_.whenChanged); ou = (Parent $_.DistinguishedName) }
    })

  # ---- Ordinateurs ----
  $ordis = @(Get-ADComputer -Filter * -Properties lastLogonTimestamp, OperatingSystem, whenCreated, Enabled)
  $ordisInactifs = @($ordis | Where-Object { $_.Enabled -and (-not $_.lastLogonTimestamp -or [DateTime]::FromFileTime($_.lastLogonTimestamp) -lt $il90j) } |
    Sort-Object Name | Select-Object -First 150 | ForEach-Object { @{ nom = $_.Name; os = "$($_.OperatingSystem)"; dc = (JFt $_.lastLogonTimestamp); cree = (J $_.whenCreated) } })
  $parOs = @{}
  foreach ($o in $ordis) { if ($o.Enabled) { $k = if ($o.OperatingSystem) { "$($o.OperatingSystem)" } else { 'Inconnu' }; $parOs[$k] = 1 + [int]$parOs[$k] } }

  $resultat = @{
    ok = $true
    serveur = $env:COMPUTERNAME
    domaine = $dom.DNSRoot
    netbios = $dom.NetBIOSName
    niveauDomaine = "$($dom.DomainMode)"
    niveauForet = "$($foret.ForestMode)"
    controleurs = @($foret.Domains | ForEach-Object { try { (Get-ADDomain $_).ReplicaDirectoryServers } catch { } } | Select-Object -First 10)
    corbeilleAd = [bool](Get-ADOptionalFeature -Filter "Name -like 'Recycle Bin Feature'" | Where-Object { $_.EnabledScopes })
    strategie = $strategie
    strategiesAffinees = $affinees
    groupesPrivilegies = $groupesPriv
    comptes = $comptes
    nbComptesTotal = $tous.Count
    tronque = ($tous.Count -gt 600)
    krbtgtMdp = $(if ($krbtgt) { JFt $krbtgt.pwdLastSet } else { $null })
    adminIntegre = $(if ($adminIntegre) { @{ sam = $adminIntegre.SamAccountName; actif = [bool]$adminIntegre.Enabled; mdp = (JFt $adminIntegre.pwdLastSet); dc = (JFt $adminIntegre.lastLogonTimestamp) } } else { $null })
    groupesModifies = $groupesModifies
    ordinateurs = @{ total = @($ordis | Where-Object { $_.Enabled }).Count; inactifs90 = $ordisInactifs; parOs = $parOs }
    lu = $maintenant.ToString('yyyy-MM-ddTHH:mm:ss')
  }
  $taille = Envoyer $resultat
  Write-Output "Audit AD envoyé : $($comptes.Count) comptes, $($groupesPriv.Count) groupes privilégiés, $taille octets."
}
catch {
  $msg = "$($_.Exception.Message)"
  Write-Output "Erreur : $msg"
  try { Envoyer @{ ok = $false; erreur = $msg.Substring(0, [Math]::Min(400, $msg.Length)) } | Out-Null } catch { Write-Output "Retour impossible : $($_.Exception.Message)" }
  exit 1
}
