-- =====================================================================
--  Stockage « uploads » privé (audit Sergent Garcia du 30/11/2026, point critique n° 2)
-- =====================================================================
--  ÉTAPE 1 (sans effet visible, à faire en premier) : règle qui permet à chaque compte de
--  signer (donc d'ouvrir) les seuls fichiers qu'il a le droit de voir. Tant que le stockage
--  reste public, cela ne change rien pour personne.
--
--  ÉTAPE 2 (bascule, après déploiement du portail et des Workers dsi-hotel-agent /
--  fonction rapport-mensuel) : passer le stockage en privé (bloc en bas, à lancer séparément).
--  Retour arrière immédiat : update storage.buckets set public = true where id = 'uploads';
-- =====================================================================

-- Pièces jointes et images des tickets : même visibilité que les tickets eux-mêmes.
--  Superviseur : tous les fichiers des tickets de son hôtel (comme la règle ticket_fichiers_select).
--  Standard    : seulement les images insérées dans le texte d'un message de son hôtel (ce qu'il voit
--                déjà aujourd'hui), pas la liste des pièces jointes réservée aux superviseurs.
-- SECURITY DEFINER car le compte Standard n'a pas accès à ticket_fichiers ; le contrôle d'hôtel est fait ici.
create or replace function public.fichier_ticket_visible(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.ticket_fichiers tf
    join public.tickets t on t.id = tf.ticket_id
    join public.profiles p on p.id = (select auth.uid())
    where tf.file_url = 'https://vkamubvlbezhpbunvdai.supabase.co/storage/v1/object/public/uploads/' || p_name
      and p.hotel_id is not null and t.hotel_id = p.hotel_id
      and (p.role = 'supervisor'
           or (p.role = 'client' and exists (select 1 from public.ticket_messages m
                                              where m.ticket_id = tf.ticket_id
                                                and position(p_name in coalesce(m.body_html, '')) > 0)))
  );
$$;
revoke all on function public.fichier_ticket_visible(text) from public, anon;
grant execute on function public.fichier_ticket_visible(text) to authenticated;

-- Un fichier est visible si : admin ; déposé par le compte lui-même ; logo ou image de réponse type ;
-- ou référencé dans une ligne que le compte peut déjà lire (les règles RLS de ces tables s'appliquent :
-- un hôtel ne voit que les pièces jointes de SES tickets, les procédures qui le concernent, etc.).
create or replace function public.fichier_uploads_visible(p_name text, p_owner_id text)
returns boolean
language sql
stable
security invoker
set search_path = public
as $$
  select
    coalesce((select public.is_admin()), false)
    or (p_owner_id is not null and p_owner_id = (select auth.uid())::text)
    or split_part(p_name, '/', 1) in ('logos', 'reponses')
    or public.fichier_ticket_visible(p_name)
    or exists (select 1 from public.procedure_files f
               where f.file_url = 'https://vkamubvlbezhpbunvdai.supabase.co/storage/v1/object/public/uploads/' || p_name)
    or exists (select 1 from public.hotel_doc_fichiers f
               where f.file_url = 'https://vkamubvlbezhpbunvdai.supabase.co/storage/v1/object/public/uploads/' || p_name)
    or exists (select 1 from public.hotel_fichiers f
               where f.file_url = 'https://vkamubvlbezhpbunvdai.supabase.co/storage/v1/object/public/uploads/' || p_name)
    or exists (select 1 from public.ninjaone_rapports f
               where f.file_url = 'https://vkamubvlbezhpbunvdai.supabase.co/storage/v1/object/public/uploads/' || p_name)
    or exists (select 1 from public.projet_fichiers f
               where f.file_url = 'https://vkamubvlbezhpbunvdai.supabase.co/storage/v1/object/public/uploads/' || p_name)
    or exists (select 1 from public.capex c
               where c.pieces_jointes::text like '%/object/public/uploads/' || p_name || '"%')
    or exists (select 1 from public.rapport_demandes r
               where r.pieces_jointes::text like '%/object/public/uploads/' || p_name || '"%');
$$;

revoke all on function public.fichier_uploads_visible(text, text) from public, anon;
grant execute on function public.fichier_uploads_visible(text, text) to authenticated;

-- Recherche rapide des pièces jointes par adresse (7 300 lignes)
create index if not exists ticket_fichiers_file_url_idx on public.ticket_fichiers (file_url);

drop policy if exists uploads_select_references on storage.objects;
create policy uploads_select_references on storage.objects
  for select to authenticated
  using (bucket_id = 'uploads' and public.fichier_uploads_visible(name, owner_id));

-- =====================================================================
--  ÉTAPE 2 — BASCULE (à lancer seulement quand le portail et les Workers sont déployés)
-- =====================================================================
-- update storage.buckets set public = false where id = 'uploads';
