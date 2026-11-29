-- Módulo "Control de rechazos": productos faltantes, dañados o no conformes rechazados a proveedores.
-- Ejecutar UNA vez en Supabase: SQL Editor > New query > pegar todo > Run

create table if not exists public.rejections (
  id            uuid primary key default gen_random_uuid(),
  date          date not null,
  provider      text not null,
  guide         text not null default '',          -- N° de guía / factura
  product       text not null,
  qty_ordered   integer check (qty_ordered  >= 0), -- cantidad pedida (puede quedar vacía)
  qty_received  integer check (qty_received >= 0), -- cantidad recibida (puede quedar vacía)
  qty_rejected  integer not null check (qty_rejected > 0),
  reason        text not null default '',          -- motivo del rechazo
  unit          text not null default '',          -- factor: UNIDAD, CAJA, ...
  responsible   text not null default '',
  notes         text not null default '',
  created_at    timestamptz not null default now()
);
create index if not exists rejections_date_idx     on public.rejections (date);
create index if not exists rejections_provider_idx on public.rejections (provider);

alter table public.rejections enable row level security;

-- Todos los usuarios con sesión pueden ver; el rol invitado no puede modificar.
drop policy if exists "leer_rejections"     on public.rejections;
drop policy if exists "escribir_rejections" on public.rejections;
create policy "leer_rejections"     on public.rejections for select to authenticated using (true);
create policy "escribir_rejections" on public.rejections for all    to authenticated using (not public.es_invitado()) with check (not public.es_invitado());
