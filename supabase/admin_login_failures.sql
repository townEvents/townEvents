-- Wrong-password log for the private /admin page. The sign-in route
-- (app/api/admin/login) writes one row per wrong guess, holding only a one-way
-- hash of the visitor's address (never the address itself), and uses the rows
-- to lock sign-in for 15 minutes after too many misses. Rows older than a day
-- are deleted automatically on the next wrong guess.
--
-- No public access at all - only the server-side route, using the service
-- role key.

create table public.admin_login_failures (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  ip_hash text not null check (char_length(ip_hash) <= 64)
);

create index admin_login_failures_created_at_idx on public.admin_login_failures (created_at);

alter table public.admin_login_failures enable row level security;
revoke all on public.admin_login_failures from anon, authenticated;
grant select, insert, delete on public.admin_login_failures to service_role;
