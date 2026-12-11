-- Tickets « En cours » avec une date : le jour J à 07h00 (heure de Paris),
-- ils reviennent automatiquement dans les tickets ouverts.
-- À lancer une fois dans l'éditeur SQL de Supabase.

create or replace function public.liberer_tickets_en_cours()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare n integer;
begin
  -- Rien avant 07h00 heure de Paris (heure d'été / d'hiver gérée automatiquement)
  if (now() at time zone 'Europe/Paris')::time < time '07:00' then
    return 0;
  end if;
  update tickets
     set en_attente = false,
         date_attente = null
   where en_attente = true
     and status <> 'closed'
     and date_attente is not null
     and date_attente <= (now() at time zone 'Europe/Paris')::date;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.liberer_tickets_en_cours() from public, anon, authenticated;

-- Toutes les heures à la minute 0 : le premier passage après 07h00 (Paris)
-- remet les tickets du jour dans les ouverts.
select cron.schedule('tickets-en-cours-retour-7h', '0 * * * *',
  $$select public.liberer_tickets_en_cours();$$);
