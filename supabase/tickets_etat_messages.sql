-- =====================================================================
--  État « Nouveau / Nouvelle réponse » stocké sur le ticket (incident du 02/12/2026)
-- =====================================================================
--  Avant : à chaque chargement de la liste, le portail relisait TOUS les messages
--  de tous les tickets affichés (par lots de 200, avec la RLS sur chaque ligne),
--  pour savoir qui avait écrit en dernier. Avec plusieurs admins connectés, cela
--  a saturé la base le 02/12 (coupure de 11h44 à 14h25).
--
--  Après : trois colonnes sur tickets, tenues à jour par un trigger à chaque
--  message ajouté ou supprimé. Le portail lit ces colonnes avec la liste des
--  tickets : plus aucune lecture de ticket_messages pour calculer l'état.
--
--  Le portail fonctionne AVANT et APRÈS ce script : tant que les colonnes
--  n'existent pas, il garde l'ancienne méthode (plus lente).
--
--  Retour arrière :
--    drop trigger if exists trg_ticket_messages_etat on public.ticket_messages;
--    drop function if exists public.ticket_messages_maj_etat();
--    alter table public.tickets drop column if exists msg_admin_existe,
--      drop column if exists msg_dernier_role, drop column if exists msg_dernier_at;
-- =====================================================================

alter table public.tickets
  add column if not exists msg_admin_existe boolean not null default false,  -- le support a déjà répondu au moins une fois
  add column if not exists msg_dernier_role text,                            -- 'admin' | 'client' (auteur du dernier message)
  add column if not exists msg_dernier_at  timestamptz;                      -- date du dernier message

-- Recalcule l'état d'un ticket à partir de ses messages (sert au trigger et au remplissage initial).
-- SECURITY DEFINER : un compte client qui ajoute un message n'a pas le droit de modifier tickets ;
-- la fonction ne touche que les trois colonnes d'état du ticket concerné.
create or replace function public.ticket_messages_maj_etat()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ticket uuid := coalesce(new.ticket_id, old.ticket_id);
begin
  if v_ticket is null then
    return null;
  end if;

  if tg_op = 'INSERT' then
    -- Cas courant : un seul ticket mis à jour, sans relire ses messages.
    update public.tickets t
       set msg_admin_existe = t.msg_admin_existe or (new.sender_role = 'admin'),
           msg_dernier_role = case when t.msg_dernier_at is null or new.created_at >= t.msg_dernier_at
                                   then new.sender_role else t.msg_dernier_role end,
           msg_dernier_at   = greatest(t.msg_dernier_at, new.created_at)
     where t.id = v_ticket;
  else
    -- Suppression ou modification : recalcul complet pour ce seul ticket.
    update public.tickets t
       set msg_admin_existe = coalesce(e.admin_existe, false),
           msg_dernier_role = e.dernier_role,
           msg_dernier_at   = e.dernier_at
      from (
        select bool_or(m.sender_role = 'admin') as admin_existe,
               (array_agg(m.sender_role order by m.created_at desc))[1] as dernier_role,
               max(m.created_at) as dernier_at
          from public.ticket_messages m
         where m.ticket_id = v_ticket
      ) e
     where t.id = v_ticket;
  end if;
  return null;
end;
$$;

revoke all on function public.ticket_messages_maj_etat() from public, anon, authenticated;

drop trigger if exists trg_ticket_messages_etat on public.ticket_messages;
create trigger trg_ticket_messages_etat
  after insert or delete or update of sender_role, created_at, ticket_id
  on public.ticket_messages
  for each row execute function public.ticket_messages_maj_etat();

-- Remplissage initial (une seule fois, ~6 400 tickets / ~10 700 messages : quelques secondes).
-- À lancer de préférence hors des heures de pointe.
update public.tickets t
   set msg_admin_existe = coalesce(e.admin_existe, false),
       msg_dernier_role = e.dernier_role,
       msg_dernier_at   = e.dernier_at
  from (
    select m.ticket_id,
           bool_or(m.sender_role = 'admin') as admin_existe,
           (array_agg(m.sender_role order by m.created_at desc))[1] as dernier_role,
           max(m.created_at) as dernier_at
      from public.ticket_messages m
     group by m.ticket_id
  ) e
 where e.ticket_id = t.id;

-- Contrôle : doit renvoyer 0.
-- select count(*) from public.tickets t
--  where t.msg_dernier_at is distinct from (select max(created_at) from public.ticket_messages m where m.ticket_id = t.id);
