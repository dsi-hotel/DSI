-- Politique de mot de passe par compte (déc. 2026)
--  - a_changer   : la personne doit choisir son propre mot de passe à la prochaine connexion
--  - duree_jours : validité du mot de passe (1, 30, 60, 90 jours) ; null = libre (pas d'expiration)
--  - expire_le   : date à laquelle le mot de passe actuel expire (changement imposé à la connexion)
create table if not exists public.mdp_politique (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  a_changer   boolean not null default false,
  duree_jours integer check (duree_jours is null or duree_jours between 1 and 365),
  expire_le   timestamptz,
  change_le   timestamptz,
  maj_le      timestamptz not null default now(),
  maj_par     uuid
);

alter table public.mdp_politique enable row level security;

drop policy if exists mdp_politique_lecture on public.mdp_politique;
create policy mdp_politique_lecture on public.mdp_politique
  for select using (user_id = auth.uid() or public.is_admin());

-- Admin DSI : définit la politique d'un compte (création ou modification)
create or replace function public.mdp_definir(p_user uuid, p_a_changer boolean, p_duree integer)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.is_admin() then raise exception 'Réservé aux administrateurs DSI'; end if;
  if p_duree is not null and (p_duree < 1 or p_duree > 365) then raise exception 'Durée invalide'; end if;
  insert into mdp_politique (user_id, a_changer, duree_jours, expire_le, maj_le, maj_par)
  values (p_user, coalesce(p_a_changer, false), p_duree,
          case when p_duree is null then null else now() + make_interval(days => p_duree) end, now(), auth.uid())
  on conflict (user_id) do update set
    a_changer   = coalesce(p_a_changer, mdp_politique.a_changer),
    duree_jours = p_duree,
    expire_le   = case when p_duree is null then null
                       else coalesce(mdp_politique.change_le, now()) + make_interval(days => p_duree) end,
    maj_le = now(), maj_par = auth.uid();
end $$;

-- La personne connectée vient de changer son mot de passe : lève l'obligation, recalcule l'expiration
create or replace function public.mdp_changement_fait()
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  update mdp_politique set a_changer = false, change_le = now(),
         expire_le = case when duree_jours is null then null else now() + make_interval(days => duree_jours) end,
         maj_le = now()
   where user_id = auth.uid();
end $$;

grant execute on function public.mdp_definir(uuid, boolean, integer) to authenticated;
grant execute on function public.mdp_changement_fait() to authenticated;
