-- ============================================================================
-- Audit sécurité en LECTURE SEULE pour le superviseur d'un établissement (déc. 2026)
-- Demande RSSI VOCO - Clichy : Active Directory + Microsoft 365 (+ lien vers les Sauvegardes Veeam).
-- Aucun accès direct n'est donné au client : les données sont collectées par Oscar (dsi-hotel-agent)
--   - AD   : script NinjaOne « DSI - AD Audit securite » (lecture seule) lancé sur le DC de l'hôtel ;
--   - M365 : app Entra « DSI Hotel Lecture (Oscar) » (Graph, GET uniquement).
-- Actualisation : tous les jours vers 6 h (heure de Paris) + bouton « Actualiser » côté admin.
-- Script additif : aucune donnée existante n'est modifiée (sauf l'activation de VOCO - Clichy, étape 4).
-- ============================================================================

-- 1) Activation par établissement (désactivé par défaut)
alter table public.hotels add column if not exists audit_securite boolean not null default false;

-- 2) Dernier état collecté, un par hôtel et par domaine ('ad' | 'm365')
create table if not exists public.audit_securite (
  hotel_id    uuid not null references public.hotels(id) on delete cascade,
  domaine     text not null check (domaine in ('ad', 'm365')),
  statut      text not null default 'en_cours',   -- en_cours | ok | erreur
  donnees     jsonb,                              -- dernier état complet reçu (conservé si la collecte suivante échoue)
  erreur      text,
  jeton       text,                               -- jeton du script NinjaOne en cours (AD)
  serveur     text,                               -- DC interrogé (AD)
  demande_le  timestamptz,
  genere_le   timestamptz,                        -- date des données affichées
  primary key (hotel_id, domaine)
);
create index if not exists audit_securite_jeton on public.audit_securite(jeton);
alter table public.audit_securite enable row level security;

drop policy if exists audit_securite_admin on public.audit_securite;
create policy audit_securite_admin on public.audit_securite for select to authenticated
  using ((select public."current_role"()) = 'admin' and coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2');

-- Superviseur : uniquement son établissement actif, et seulement si l'audit y est activé. Lecture seule.
drop policy if exists audit_securite_superviseur on public.audit_securite;
create policy audit_securite_superviseur on public.audit_securite for select to authenticated
  using (
    (select public."current_role"()) = 'supervisor'
    -- (01/12/2026) double authentification exigée : la page contient comptes AD, comptes privilégiés et IP de connexion
    and coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
    and hotel_id = (select public.current_hotel_id())
    and exists (select 1 from public.hotels h where h.id = audit_securite.hotel_id and h.audit_securite)
  );
-- Aucune règle insert/update/delete : seul le Worker (clé service) écrit.

-- 3) Script NinjaOne (ninja_script_id = 0 : retrouvé par son nom ; lecture seule, jamais lancé par les procédures d'Oscar)
insert into public.agent_scripts (cle, libelle, description, ninja_script_id, ninja_script_nom, run_as, lecture_seule, auto_autorise, actif, convention, serveur_cible, attente_min)
values ('audit_ad', 'Audit sécurité Active Directory (lecture seule)',
  'Lecture seule : comptes, mots de passe, groupes privilégiés, modifications récentes, ordinateurs inactifs. Page « Audit sécurité » du superviseur.',
  0, 'DSI - AD Audit securite', 'system', true, false, true, 'ia', '@DC', 10)
on conflict (cle) do nothing;

-- 4) Activation pour VOCO - Clichy
update public.hotels set audit_securite = true where id = 'c1e4b815-e842-41fc-ab8b-e57d00d7705b';

-- 21/12/2026 : liste des comptes Active Directory pour tous les hôtels avec AD, en lecture seule et INTERNE DSI Hotel.
-- audit_securite = audit complet (AD + Microsoft 365), visible aussi du superviseur de l'hôtel ;
-- audit_ad = Active Directory seul (sans Microsoft 365), visible des administrateurs et, depuis le 21/12, du superviseur de l'hôtel.
alter table public.hotels add column if not exists audit_ad boolean not null default false;

-- 21/12/2026 (suite) : le superviseur voit aussi l'AD des hôtels en « AD seul » (audit_ad), jamais leur Microsoft 365.
drop policy if exists audit_securite_superviseur on public.audit_securite;
create policy audit_securite_superviseur on public.audit_securite for select to authenticated
  using (
    (select public."current_role"()) = 'supervisor'
    and coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
    and hotel_id = (select public.current_hotel_id())
    and exists (select 1 from public.hotels h where h.id = audit_securite.hotel_id
                and (h.audit_securite or (h.audit_ad and audit_securite.domaine = 'ad')))
  );

-- 22/12/2026 : compte d'aperçu personnel d'un admin DSI (apercu.<nom>@dsihotel.fr, bouton « Espace Client »), connecté sans MFA
-- par jeton à usage unique obtenu après la double authentification de l'admin : accepté comme un superviseur avec MFA.
drop policy if exists audit_securite_superviseur on public.audit_securite;
create policy audit_securite_superviseur on public.audit_securite for select to authenticated
  using (
    (select public."current_role"()) = 'supervisor'
    and (coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
         or coalesce((select auth.jwt() -> 'app_metadata' ->> 'apercu_admin_id'), '') <> '')
    and hotel_id = (select public.current_hotel_id())
    and exists (select 1 from public.hotels h where h.id = audit_securite.hotel_id
                and (h.audit_securite or (h.audit_ad and audit_securite.domaine = 'ad')))
  );
