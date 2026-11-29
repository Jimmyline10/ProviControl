-- Registros iniciales de "Pallets pendientes" (pasados desde el Control de Pallets anterior).
-- Ejecutar en Supabase: SQL Editor > New query > pegar todo > Run
-- Si se ejecuta dos veces no duplica: omite las guías que ya existen para ese proveedor.

insert into public.pallet_loans (date, time, provider, guide, qty, pallet_type, responsible, notes)
select v.date::date, '', v.provider, v.guide, v.qty, 'DEL PROVEEDOR', v.responsible, ''
from (values
  ('2026-10-30', 'GLORIA',  'T305-0023747',  23, 'KEVIN'),
  ('2026-11-23', 'GLORIA',  'T081-5005865',  20, 'ANGELI'),
  ('2026-11-23', 'GLORIA',  'T305-0027116',  22, 'JIMMY'),
  ('2026-11-21', 'GLORIA',  'T305-0026999',  25, 'JIMMY'),
  ('2026-11-12', 'GLORIA',  'T081-5002799',  24, 'JIMMY'),
  ('2026-11-12', 'GLORIA',  'T081-5002796',  26, 'JIMMY'),
  ('2026-11-12', 'GLORIA',  'T081-5002797',  24, 'JIMMY'),
  ('2026-11-12', 'GLORIA',  'T081-5002798',  24, 'JIMMY'),
  ('2026-11-02', 'GLORIA',  'T305-0024286',  24, 'JIMMY'),
  ('2026-10-30', 'GLORIA',  'T305-0023952',  23, 'KEVIN'),
  ('2026-10-29', 'GLORIA',  'T305-0023752',  24, 'JIMMY'),
  ('2026-10-28', 'ALICORP', 'TA32-00000177', 55, 'JIMMY'),
  ('2026-10-24', 'GLORIA',  'T305-0023100',  22, 'JIMMY'),
  ('2026-10-19', 'GLORIA',  'T081-4995764',  24, 'JIMMY')
) as v(date, provider, guide, qty, responsible)
where not exists (
  select 1 from public.pallet_loans p
  where upper(p.provider) = v.provider and upper(p.guide) = v.guide
);

-- Comprobación: debe mostrar 14 guías y 360 pallets pendientes
select count(*) as guias, sum(qty) as pallets from public.pallet_loans;
