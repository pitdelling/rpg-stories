-- Crónicas da Party — schema completo
-- Execute todo este ficheiro no SQL Editor do Supabase.

begin;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique,
  created_at timestamptz not null default now(),
  constraint username_format check (username ~ '^[a-z0-9_-]{3,24}$')
);

create table if not exists public.stories (
  id bigint generated always as identity primary key,
  author_id uuid not null references public.profiles(id) on delete cascade,
  title varchar(100) not null check (char_length(btrim(title)) between 1 and 100),
  content varchar(1500) not null check (char_length(btrim(content)) between 1 and 1500),
  created_at timestamptz not null default now()
);

create table if not exists public.votes (
  story_id bigint not null references public.stories(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (story_id, user_id)
);

create index if not exists stories_author_created_idx on public.stories(author_id, created_at desc);
create index if not exists stories_created_idx on public.stories(created_at desc);
create index if not exists votes_user_created_idx on public.votes(user_id, created_at desc);
create index if not exists votes_story_idx on public.votes(story_id);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  chosen_username text;
begin
  chosen_username := lower(btrim(coalesce(new.raw_user_meta_data ->> 'username', split_part(new.email, '@', 1))));

  if chosen_username !~ '^[a-z0-9_-]{3,24}$' then
    raise exception 'ID inválido. Use 3 a 24 letras, números, _ ou -.';
  end if;

  insert into public.profiles (id, username)
  values (new.id, chosen_username);

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

create or replace function public.get_story_feed()
returns table (
  id bigint,
  author_id uuid,
  username text,
  title text,
  content text,
  created_at timestamptz,
  votes_count bigint,
  has_voted boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    s.id,
    s.author_id,
    p.username,
    s.title::text,
    s.content::text,
    s.created_at,
    count(v.user_id)::bigint as votes_count,
    coalesce(bool_or(v.user_id = auth.uid()), false) as has_voted
  from public.stories s
  join public.profiles p on p.id = s.author_id
  left join public.votes v on v.story_id = s.id
  where auth.uid() is not null
  group by s.id, s.author_id, p.username, s.title, s.content, s.created_at
  order by count(v.user_id) desc, s.created_at desc;
$$;

create or replace function public.get_vote_status()
returns table (used_today integer, remaining_today integer)
language sql
stable
security definer
set search_path = public
as $$
  with daily as (
    select count(*)::integer as used
    from public.votes
    where user_id = auth.uid()
      and created_at >= (date_trunc('day', now() at time zone 'UTC') at time zone 'UTC')
      and created_at <  (date_trunc('day', now() at time zone 'UTC') at time zone 'UTC') + interval '1 day'
  )
  select used, greatest(0, 2 - used)::integer
  from daily
  where auth.uid() is not null;
$$;

create or replace function public.cast_vote(p_story_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  story_author_id uuid;
  used_votes integer;
  utc_day_start timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
begin
  if current_user_id is null then
    raise exception 'É necessário entrar para votar.' using errcode = '42501';
  end if;

  -- Evita que dois cliques simultâneos ultrapassem o limite diário.
  perform pg_advisory_xact_lock(hashtextextended(current_user_id::text || ':' || utc_day_start::date::text, 0));

  select author_id into story_author_id
  from public.stories
  where id = p_story_id;

  if not found then
    raise exception 'História não encontrada.';
  end if;

  if story_author_id = current_user_id then
    raise exception 'Não é permitido votar na própria história.';
  end if;

  if exists (
    select 1 from public.votes
    where story_id = p_story_id and user_id = current_user_id
  ) then
    raise exception 'Você já votou nesta história.';
  end if;

  select count(*)::integer into used_votes
  from public.votes
  where user_id = current_user_id
    and created_at >= utc_day_start
    and created_at < utc_day_start + interval '1 day';

  if used_votes >= 2 then
    raise exception 'Você já usou os 2 votos de hoje.';
  end if;

  insert into public.votes (story_id, user_id)
  values (p_story_id, current_user_id);

  return jsonb_build_object('ok', true, 'remaining_today', 1 - used_votes);
end;
$$;

create or replace function public.remove_vote(p_story_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  removed integer;
begin
  if current_user_id is null then
    raise exception 'É necessário entrar para remover um voto.' using errcode = '42501';
  end if;

  delete from public.votes
  where story_id = p_story_id and user_id = current_user_id;

  get diagnostics removed = row_count;

  if removed = 0 then
    raise exception 'Nenhum voto seu foi encontrado nesta história.';
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

alter table public.profiles enable row level security;
alter table public.stories enable row level security;
alter table public.votes enable row level security;

drop policy if exists "authenticated users read profiles" on public.profiles;
create policy "authenticated users read profiles"
on public.profiles for select
to authenticated
using (true);

drop policy if exists "users update own profile" on public.profiles;
create policy "users update own profile"
on public.profiles for update
to authenticated
using (auth.uid() = id)
with check (auth.uid() = id);

drop policy if exists "authenticated users read stories" on public.stories;
create policy "authenticated users read stories"
on public.stories for select
to authenticated
using (true);

drop policy if exists "users insert own stories" on public.stories;
create policy "users insert own stories"
on public.stories for insert
to authenticated
with check (auth.uid() = author_id);

drop policy if exists "authors update own stories" on public.stories;
create policy "authors update own stories"
on public.stories for update
to authenticated
using (auth.uid() = author_id)
with check (auth.uid() = author_id);

drop policy if exists "authors delete own stories" on public.stories;
create policy "authors delete own stories"
on public.stories for delete
to authenticated
using (auth.uid() = author_id);

drop policy if exists "users read own votes" on public.votes;
create policy "users read own votes"
on public.votes for select
to authenticated
using (auth.uid() = user_id);

drop policy if exists "users delete own votes" on public.votes;
create policy "users delete own votes"
on public.votes for delete
to authenticated
using (auth.uid() = user_id);

revoke all on public.profiles, public.stories, public.votes from anon;
grant select on public.profiles to authenticated;
grant select, insert, update, delete on public.stories to authenticated;
grant select, delete on public.votes to authenticated;
grant usage, select on sequence public.stories_id_seq to authenticated;

revoke all on function public.get_story_feed() from public, anon;
revoke all on function public.get_vote_status() from public, anon;
revoke all on function public.cast_vote(bigint) from public, anon;
revoke all on function public.remove_vote(bigint) from public, anon;
grant execute on function public.get_story_feed() to authenticated;
grant execute on function public.get_vote_status() to authenticated;
grant execute on function public.cast_vote(bigint) to authenticated;
grant execute on function public.remove_vote(bigint) to authenticated;

commit;
