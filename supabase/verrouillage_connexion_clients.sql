-- Verrouillage temporaire des comptes clients après 5 échecs de connexion (10 min).
-- À coller dans Supabase → SQL Editor → Run (projet vkamubvlbezhpbunvdai).
-- Comptes admin jamais verrouillés. Compteur alimenté par le portail (RPC),
-- verrou appliqué côté Supabase par le hook « Custom Access Token » (à activer ensuite
-- dans Authentication → Hooks → Custom Access Token → public.custom_access_token_hook).

create table if not exists public.login_lockouts (
  email text primary key,
  user_id uuid,                 -- renseigné seulement pour un compte client (client / supervisor)
  failures int not null default 0,
  first_failure_at timestamptz,
  last_failure_at timestamptz,
  locked_until timestamptz,
  last_ip text,
  locked_count int not null default 0
);
create index if not exists login_lockouts_user_id_idx on public.login_lockouts(user_id);
alter table public.login_lockouts enable row level security;
revoke all on public.login_lockouts from anon, authenticated, public;

-- Vérifie si une adresse est verrouillée (appelé avant la connexion).
create or replace function public.login_guard_check(p_email text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_until timestamptz; v_email text := lower(trim(coalesce(p_email,'')));
begin
  if length(v_email) = 0 or length(v_email) > 254 then return jsonb_build_object('locked', false); end if;
  select locked_until into v_until from public.login_lockouts where email = v_email;
  if v_until is not null and v_until > now() then
    return jsonb_build_object('locked', true, 'minutes', greatest(1, ceil(extract(epoch from (v_until - now())) / 60)::int));
  end if;
  return jsonb_build_object('locked', false);
end $$;

-- Enregistre un échec (appelé par le portail après un refus de Supabase).
create or replace function public.login_guard_fail(p_email text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(trim(coalesce(p_email,'')));
  v_row public.login_lockouts%rowtype;
  v_uid uuid; v_role text; v_ip text;
  c_max constant int := 5;
  c_window constant interval := interval '15 minutes';
  c_lock constant interval := interval '10 minutes';
begin
  if length(v_email) = 0 or length(v_email) > 254 then return jsonb_build_object('locked', false); end if;

  -- ménage : lignes anciennes non verrouillées
  delete from public.login_lockouts
   where last_failure_at < now() - interval '1 day' and (locked_until is null or locked_until < now());

  -- comptes admin : jamais verrouillés
  select u.id, p.role into v_uid, v_role
    from auth.users u left join public.profiles p on p.id = u.id
   where lower(u.email) = v_email limit 1;
  if v_role = 'admin' then return jsonb_build_object('locked', false); end if;

  begin
    v_ip := split_part(coalesce(current_setting('request.headers', true)::jsonb ->> 'cf-connecting-ip',
                                current_setting('request.headers', true)::jsonb ->> 'x-forwarded-for', ''), ',', 1);
  exception when others then v_ip := null; end;

  select * into v_row from public.login_lockouts where email = v_email for update;

  if found and v_row.locked_until is not null and v_row.locked_until > now() then
    -- déjà verrouillé : on ne prolonge pas
    return jsonb_build_object('locked', true, 'minutes', greatest(1, ceil(extract(epoch from (v_row.locked_until - now())) / 60)::int));
  end if;

  if not found then
    insert into public.login_lockouts(email, user_id, failures, first_failure_at, last_failure_at, last_ip)
    values (v_email, v_uid, 1, now(), now(), v_ip)
    returning * into v_row;
  else
    update public.login_lockouts
       set user_id = v_uid,
           failures = case when last_failure_at < now() - c_window then 1 else failures + 1 end,
           first_failure_at = case when last_failure_at < now() - c_window then now() else first_failure_at end,
           last_failure_at = now(),
           last_ip = v_ip,
           locked_until = null
     where email = v_email
     returning * into v_row;
  end if;

  if v_row.failures >= c_max then
    update public.login_lockouts
       set locked_until = now() + c_lock, failures = 0, locked_count = locked_count + 1
     where email = v_email;
    return jsonb_build_object('locked', true, 'minutes', 10);
  end if;

  return jsonb_build_object('locked', false, 'remaining', c_max - v_row.failures);
end $$;

revoke all on function public.login_guard_check(text) from public;
revoke all on function public.login_guard_fail(text) from public;
grant execute on function public.login_guard_check(text) to anon, authenticated;
grant execute on function public.login_guard_fail(text) to anon, authenticated;

-- Hook « Custom Access Token » : refuse toute connexion par mot de passe d'un compte client verrouillé,
-- même si l'appel contourne le portail. Remet le compteur à zéro après une connexion réussie.
-- En cas d'erreur interne, laisse passer (ne bloque jamais tout le monde).
create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb language plpgsql as $$
declare v_uid uuid; v_until timestamptz; v_min int;
begin
  begin
    v_uid := (event->>'user_id')::uuid;
    if coalesce(event->>'authentication_method','') = 'password' then
      select locked_until into v_until from public.login_lockouts where user_id = v_uid order by locked_until desc nulls last limit 1;
      if v_until is not null and v_until > now() then
        v_min := greatest(1, ceil(extract(epoch from (v_until - now())) / 60)::int);
        return jsonb_build_object('error', jsonb_build_object(
          'http_code', 403,
          'message', 'Compte temporairement bloqué : 5 tentatives de connexion échouées. Réessayez dans ' || v_min || ' minute(s) ou contactez support@dsihotel.com.'));
      end if;
      delete from public.login_lockouts where user_id = v_uid and (locked_until is null or locked_until <= now());
    end if;
  exception when others then
    null;
  end;
  return jsonb_build_object('claims', event->'claims');
end $$;

grant usage on schema public to supabase_auth_admin;
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;
revoke execute on function public.custom_access_token_hook(jsonb) from authenticated, anon, public;
grant select, delete on public.login_lockouts to supabase_auth_admin;
drop policy if exists "auth_admin_lit_verrous" on public.login_lockouts;
create policy "auth_admin_lit_verrous" on public.login_lockouts for select to supabase_auth_admin using (true);
drop policy if exists "auth_admin_efface_verrous" on public.login_lockouts;
create policy "auth_admin_efface_verrous" on public.login_lockouts for delete to supabase_auth_admin using (true);
