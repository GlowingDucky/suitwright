-- Keeps count of AI designs, so one account cannot run up the bill. Words and pictures are not stored.
create table public.ai_turns (
  user_id uuid not null references auth.users on delete cascade,
  day date not null default current_date,
  n int not null default 0,
  primary key (user_id, day)
);
alter table public.ai_turns enable row level security;
revoke all on public.ai_turns from anon, authenticated;

/* Takes one turn for the signed-in person. False when today's are gone. Change 15 to set your own limit. */
create function public.take_ai_turn() returns boolean language plpgsql security definer set search_path = '' as $$
declare used int;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  insert into public.ai_turns as t (user_id, n) values (auth.uid(), 1)
    on conflict (user_id, day) do update set n = t.n + 1 where t.n < 15
    returning n into used;
  return used is not null;
end $$;
revoke all on function public.take_ai_turn() from public, anon;
grant execute on function public.take_ai_turn() to authenticated;
