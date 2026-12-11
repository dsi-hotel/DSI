-- =====================================================================
--  Page « Veille et sécurité » (déc. 2026)
--  - veille_articles     : articles collectés sur le web par la fonction Edge « veille »
--                          (CERT-FR, CISA KEV, IT-Connect, BleepingComputer, ZATAZ…)
--  - veille_logiciels    : logiciels surveillés (mots-clés) — modifiable depuis la page
--  - veille_installations: journal des mises à jour lancées via NinjaOne depuis la page
--  Lecture / écriture : administrateurs DSI Hotel avec double authentification.
-- =====================================================================

create table if not exists public.veille_articles (
  id          uuid primary key default gen_random_uuid(),
  url         text not null unique,
  titre       text not null,
  resume      text,
  source      text not null,
  publie_le   timestamptz,
  collecte_le timestamptz not null default now(),
  cats        text[] not null default '{}',     -- failles | maj | hotel | plateformes
  logiciels   text[] not null default '{}',     -- clés de veille_logiciels
  cves        text[] not null default '{}',
  exploitee   boolean not null default false,   -- au catalogue CISA KEV ou « activement exploitée »
  urgent      text,                             -- EXPLOITÉE | SANS CORRECTIF | ZERO-DAY | CRITIQUE (null = pas urgent)
  gravite     numeric,                          -- score CVSS si connu
  traite_par  text,
  traite_le   timestamptz,
  ticket_ref  text,
  prevenus    int
);
create index if not exists veille_articles_publie on public.veille_articles (publie_le desc);

create table if not exists public.veille_logiciels (
  cle      text primary key,
  nom      text not null,
  groupe   text not null default 'Autres',
  motcles  text[] not null default '{}',   -- recherchés (sans casse) dans le titre et le résumé
  ordre    int not null default 100,
  actif    boolean not null default true
);

create table if not exists public.veille_installations (
  id          uuid primary key default gen_random_uuid(),
  cree_le     timestamptz not null default now(),
  cree_par    text,
  objet       text,          -- ex. « CVE-2026-142748 · .NET NemesIIS »
  type        text,          -- os | software
  ninja_ids   bigint[] not null default '{}',
  acceptes    int,
  refuses     int,
  detail      jsonb
);

alter table public.veille_articles enable row level security;
alter table public.veille_logiciels enable row level security;
alter table public.veille_installations enable row level security;

do $$ declare t text; begin
  foreach t in array array['veille_articles','veille_logiciels','veille_installations'] loop
    execute format('drop policy if exists %I on public.%I', t || '_admin', t);
    execute format('create policy %I on public.%I for all using (dsi_est_admin()) with check (dsi_est_admin())', t || '_admin', t);
    execute format('drop policy if exists zz_mfa_admin_obligatoire on public.%I', t);
    execute format('create policy zz_mfa_admin_obligatoire on public.%I as restrictive for all using ((select mfa_admin_ok())) with check ((select mfa_admin_ok()))', t);
  end loop;
end $$;

insert into public.veille_logiciels (cle, nom, groupe, motcles, ordre) values
  ('opera',      'Oracle Opera PMS',                     'Hôtellerie', '{opera pms,oracle hospitality,opera cloud,oracle opera}', 10),
  ('simphony',   'Oracle Simphony (Micros)',             'Hôtellerie', '{simphony,micros}', 11),
  ('protel',     'Protel',                               'Hôtellerie', '{protel}', 12),
  ('medialog',   'Medialog',                             'Hôtellerie', '{medialog}', 13),
  ('serrures',   'Serrures Vingcard / Salto',            'Hôtellerie', '{vingcard,visionline,salto,assa abloy,dormakaba,saflok}', 14),
  ('chm',        'Channel managers (D-Edge, SiteMinder)', 'Hôtellerie', '{d-edge,siteminder,availpro,channel manager}', 15),
  ('booking',    'Booking.com',                          'Plateformes de réservation', '{booking.com,booking com}', 20),
  ('airbnb',     'Airbnb',                               'Plateformes de réservation', '{airbnb}', 21),
  ('expedia',    'Expedia / Hotels.com',                 'Plateformes de réservation', '{expedia,hotels.com,vrbo}', 22),
  ('tripadvisor','Tripadvisor',                          'Plateformes de réservation', '{tripadvisor}', 23),
  ('win',        'Windows / .NET / IIS',                 'Serveurs et virtualisation', '{windows,.net framework,.net,iis,patch tuesday,microsoft windows,active directory,rdp}', 30),
  ('exch',       'Exchange / Microsoft 365',             'Serveurs et virtualisation', '{exchange server,microsoft exchange,exchange online,microsoft 365,office 365,outlook,entra id}', 31),
  ('vmware',     'VMware ESXi / vCenter',                'Serveurs et virtualisation', '{vmware,esxi,vcenter,vsphere}', 32),
  ('proxmox',    'Proxmox',                              'Serveurs et virtualisation', '{proxmox}', 33),
  ('s1',         'SentinelOne',                          'Sécurité, sauvegarde, supervision', '{sentinelone,sentinel one}', 40),
  ('sophos',     'Sophos',                               'Sécurité, sauvegarde, supervision', '{sophos}', 41),
  ('fortinet',   'Fortinet',                             'Sécurité, sauvegarde, supervision', '{fortinet,fortigate,fortios,forticlient,fortiweb,fortimanager}', 42),
  ('veeam',      'Veeam',                                'Sécurité, sauvegarde, supervision', '{veeam}', 43),
  ('ninja',      'NinjaOne',                             'Sécurité, sauvegarde, supervision', '{ninjaone,ninjarmm}', 44),
  ('teamviewer', 'TeamViewer',                           'Postes', '{teamviewer}', 50),
  ('adobe',      'Adobe (Reader, Acrobat)',              'Postes', '{adobe,acrobat}', 51),
  ('java',       'Java',                                 'Postes', '{java,oracle java,jdk,jre}', 52),
  ('navig',      'Navigateurs (Chrome, Edge, Firefox)',  'Postes', '{chrome,microsoft edge,firefox}', 53)
on conflict (cle) do nothing;
