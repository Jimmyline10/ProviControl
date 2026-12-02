-- Agrega "pallets aproximados" y "categoría" a los ingresos SIN CITA (Bitácora > + Sin cita).
-- Ejecutar en Supabase: SQL Editor > New query > Run (se puede ejecutar más de una vez)
alter table public.walkins add column if not exists pallets  integer not null default 0 check (pallets >= 0);
alter table public.walkins add column if not exists category text    not null default '';
