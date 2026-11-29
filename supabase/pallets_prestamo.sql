-- Módulo "Pallets pendientes": pallets prestados por proveedores.
-- Se registra el ingreso con la guía del proveedor y se cierra cuando el proveedor se los lleva.
-- Ejecutar UNA vez en Supabase: SQL Editor > New query > pegar todo > Run

create table if not exists public.pallet_loans (
  id           uuid primary key default gen_random_uuid(),
  date         date not null,                       -- fecha de ingreso
  time         text not null default '',            -- hora de ingreso (HH:MM)
  provider     text not null,
  guide        text not null,                       -- N° de guía del proveedor
  qty          integer not null check (qty > 0),    -- pallets que ingresaron
  pallet_type  text not null default '',            -- CHEP, PALLET PERÚ, ...
  responsible  text not null default '',
  notes        text not null default '',
  -- devoluciones (pueden ser parciales): [{ "date": "2026-11-28", "time": "15:30", "qty": 5, "by": "JUAN", "notes": "" }]
  returns      jsonb not null default '[]'::jsonb,
  created_at   timestamptz not null default now()
);
create index if not exists pallet_loans_date_idx     on public.pallet_loans (date);
create index if not exists pallet_loans_provider_idx on public.pallet_loans (provider);

alter table public.pallet_loans enable row level security;

-- Todos los usuarios con sesión pueden ver; el rol invitado no puede modificar.
-- (Si todavía no ejecutó rol_invitado.sql, cree antes la función es_invitado() de ese archivo.)
drop policy if exists "leer_pallet_loans"     on public.pallet_loans;
drop policy if exists "escribir_pallet_loans" on public.pallet_loans;
create policy "leer_pallet_loans"     on public.pallet_loans for select to authenticated using (true);
create policy "escribir_pallet_loans" on public.pallet_loans for all    to authenticated using (not public.es_invitado()) with check (not public.es_invitado());
