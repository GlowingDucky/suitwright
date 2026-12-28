-- Suitwright community: suits, likes, builds, remixes, print shops and print requests.
-- Body scans, photos and private measurements are never stored here.

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  handle text not null unique check (handle ~ '^[[:alnum:]][[:alnum:] ._-]{1,38}$'),
  created_at timestamptz not null default now()
);

create table public.designs (
  id uuid primary key default gen_random_uuid(),
  author uuid not null references public.profiles on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  story text not null default '' check (char_length(story) <= 600),
  tags text[] not null default '{}' check (cardinality(tags) <= 6),
  style text not null,
  recipe jsonb not null check (pg_column_size(recipe) < 120000 and recipe ->> 'v' = '1'),
  remix_of uuid references public.designs on delete set null,
  maker_height int not null check (maker_height between 1200 and 2200),
  maker_body jsonb check (maker_body is null or pg_column_size(maker_body) < 4000), -- only when the maker ticks the box
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.designs (created_at desc);
create index on public.designs (remix_of);

create table public.likes (
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  design uuid not null references public.designs on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, design)
);
create index on public.likes (design, created_at);

create table public.builds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  design uuid not null references public.designs on delete cascade,
  note text not null default '' check (char_length(note) <= 600),
  photo text,
  created_at timestamptz not null default now(),
  unique (user_id, design)
);
create index on public.builds (design, created_at);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  design uuid not null references public.designs on delete cascade,
  reason text not null check (char_length(reason) between 3 and 600),
  created_at timestamptz not null default now(),
  unique (user_id, design)
);

create table public.partners (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references public.profiles on delete cascade,
  name text not null check (char_length(name) between 2 and 50),
  place text not null, country char(2) not null, about text not null default '' check (char_length(about) <= 160),
  bed int[] not null check (cardinality(bed) = 3 and 80 <= all (bed)),
  machines int not null check (machines between 1 and 500),
  materials text[] not null check (cardinality(materials) > 0),
  per_gram numeric not null check (per_gram >= 0), per_hour numeric not null check (per_hour >= 0), per_piece numeric not null check (per_piece >= 0),
  minimum numeric not null check (minimum >= 0), shipping numeric not null check (shipping >= 0),
  finish jsonb not null default '{"raw": 0}', queue_days int not null default 3 check (queue_days between 0 and 120),
  approved boolean not null default false,
  created_at timestamptz not null default now()
);

create type public.order_status as enum ('requested', 'quoted', 'accepted', 'printing', 'shipped', 'done', 'cancelled');
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  customer uuid not null default auth.uid() references public.profiles on delete cascade,
  partner uuid not null references public.partners on delete restrict,
  title text not null check (char_length(title) between 1 and 80),
  parts text[] not null check (cardinality(parts) > 0), codes text[] not null check (cardinality(codes) between 1 and 400),
  quote jsonb not null, note text not null default '' check (char_length(note) <= 1000),
  agreed_total numeric check (agreed_total >= 0),
  status public.order_status not null default 'requested',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

-- A profile appears with the account. The handle can be changed afterwards.
create function public.on_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, handle) values (new.id, 'maker-' || left(replace(new.id::text, '-', ''), 10));
  return new;
end $$;
create trigger new_user after insert on auth.users for each row execute function public.on_new_user();

-- Who may move an order to which state. Nobody can skip the other side.
create function public.order_rules() returns trigger language plpgsql security definer set search_path = '' as $$
declare shop boolean := exists (select 1 from public.partners p where p.id = old.partner and p.owner = auth.uid());
begin
  if (new.customer, new.partner, new.title, new.parts, new.codes, new.quote, new.created_at) is distinct from (old.customer, old.partner, old.title, old.parts, old.codes, old.quote, old.created_at) then
    raise exception 'An order cannot be rewritten. Cancel it and make a new one.';
  end if;
  if new.agreed_total is distinct from old.agreed_total and not (shop and new.status = 'quoted') then raise exception 'Only the shop can set the price, while quoting.'; end if;
  if new.status is distinct from old.status and not (
    (shop and (old.status, new.status) in (('requested', 'quoted'), ('accepted', 'printing'), ('printing', 'shipped'), ('requested', 'cancelled'), ('quoted', 'cancelled')))
    or (auth.uid() = old.customer and (old.status, new.status) in (('quoted', 'accepted'), ('shipped', 'done'), ('requested', 'cancelled'), ('quoted', 'cancelled')))
  ) then raise exception 'This order cannot go from % to %.', old.status, new.status; end if;
  if new.status = 'quoted' and new.agreed_total is null then raise exception 'Set a price to quote.'; end if;
  new.updated_at := now();
  return new;
end $$;
create trigger order_rules before update on public.orders for each row execute function public.order_rules();

-- A shop goes live after a person has looked at it.
create function public.partner_rules() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then new.approved := case when tg_op = 'INSERT' then false else old.approved end; end if;
  return new;
end $$;
create trigger partner_rules before insert or update on public.partners for each row execute function public.partner_rules();

-- The feed. Counts are worked out here, so nobody can write their own popularity.
create view public.design_feed with (security_invoker = false) as
select d.id, d.author, p.handle, d.story, d.tags, d.recipe, d.remix_of, d.maker_height, d.maker_body, d.created_at,
  l.n as likes, l.week as week_likes, r.n as remixes, r.week as week_remixes, b.n as builds, b.week as week_builds,
  (l.week + 4 * r.week + 10 * b.week) / power(extract(epoch from now() - d.created_at) / 86400 + 5, 0.55) as trend
from public.designs d join public.profiles p on p.id = d.author
cross join lateral (select count(*)::int n, count(*) filter (where created_at > now() - interval '7 days')::int week from public.likes where design = d.id) l
cross join lateral (select count(*)::int n, count(*) filter (where created_at > now() - interval '7 days')::int week from public.designs x where x.remix_of = d.id and x.author <> d.author and not x.hidden) r
cross join lateral (select count(*)::int n, count(*) filter (where created_at > now() - interval '7 days')::int week from public.builds where design = d.id and user_id <> d.author) b
where not d.hidden
order by trend desc, d.created_at desc;

alter table public.profiles enable row level security;
alter table public.designs enable row level security;
alter table public.likes enable row level security;
alter table public.builds enable row level security;
alter table public.reports enable row level security;
alter table public.partners enable row level security;
alter table public.orders enable row level security;

create policy "names are public" on public.profiles for select using (true);
create policy "change your own name" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "see suits" on public.designs for select using (not hidden or author = (select auth.uid()));
create policy "share as yourself" on public.designs for insert to authenticated with check (author = (select auth.uid()) and not hidden);
create policy "remove your own suit" on public.designs for delete to authenticated using (author = (select auth.uid()));

create policy "see your likes" on public.likes for select to authenticated using (user_id = (select auth.uid()));
create policy "like as yourself" on public.likes for insert to authenticated with check (user_id = (select auth.uid()));
create policy "unlike" on public.likes for delete to authenticated using (user_id = (select auth.uid()));

create policy "see builds" on public.builds for select using (true);
create policy "post your build" on public.builds for insert to authenticated with check (user_id = (select auth.uid()));
create policy "remove your build" on public.builds for delete to authenticated using (user_id = (select auth.uid()));

create policy "report a suit" on public.reports for insert to authenticated with check (user_id = (select auth.uid()));

create policy "see approved shops" on public.partners for select using (approved or owner = (select auth.uid()));
create policy "add your shop" on public.partners for insert to authenticated with check (owner = (select auth.uid()));
create policy "edit your shop" on public.partners for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()));

create policy "both sides see an order" on public.orders for select to authenticated using (customer = (select auth.uid()) or exists (select 1 from public.partners p where p.id = partner and p.owner = (select auth.uid())));
create policy "ask an approved shop" on public.orders for insert to authenticated with check (customer = (select auth.uid()) and status = 'requested' and agreed_total is null and exists (select 1 from public.partners p where p.id = partner and p.approved));
create policy "both sides move an order" on public.orders for update to authenticated using (customer = (select auth.uid()) or exists (select 1 from public.partners p where p.id = partner and p.owner = (select auth.uid())));

revoke all on all tables in schema public from anon, authenticated;
grant select on public.profiles, public.designs, public.builds, public.partners, public.design_feed to anon, authenticated;
grant update (handle) on public.profiles to authenticated;
grant insert, delete on public.designs, public.builds to authenticated;
grant select, insert, update, delete on public.likes to authenticated;
grant insert on public.reports to authenticated;
grant insert, update on public.partners to authenticated;
grant select, insert, update on public.orders to authenticated;
revoke execute on function public.on_new_user(), public.order_rules(), public.partner_rules() from public, anon, authenticated;
