-- Agrega "pallets aproximados" a los ingresos SIN CITA (Bitácora > + Sin cita).
-- Ejecutar UNA vez en Supabase: SQL Editor > New query > Run
alter table public.walkins add column if not exists pallets integer not null default 0 check (pallets >= 0);
