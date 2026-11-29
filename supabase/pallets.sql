-- Agrega "pallets aproximados" y "categoría" a las citas.
-- Ejecutar UNA vez en Supabase: SQL Editor > New query > Run
alter table public.appointments add column if not exists pallets  integer not null default 0 check (pallets >= 0);
alter table public.appointments add column if not exists category text    not null default '';
