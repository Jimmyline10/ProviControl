-- Rol SEGURIDAD (personal de portería): solo puede VER la Agenda, para dejar pasar
-- únicamente a los proveedores programados. No puede crear, editar ni borrar nada,
-- y no puede leer los demás módulos (bitácora, rótulos, pallets, rechazos).
-- Ejecutar en Supabase: SQL Editor > New query > pegar todo > Run
-- (requiere haber ejecutado antes rol_invitado.sql)

-- 1) Seguridad tampoco puede escribir: se suma a la función que ya bloquea al invitado.
--    Todas las políticas "escribir_*" usan es_invitado(), así que quedan bloqueadas para ambos.
create or replace function public.es_invitado() returns boolean
language sql stable as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') in ('invitado', 'seguridad')
$$;

create or replace function public.es_seguridad() returns boolean
language sql stable as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'seguridad'
$$;

-- 2) Lectura: seguridad solo ve las citas (appointments) y los ajustes (espacios por hora).
--    El resto de tablas quedan ocultas para ese rol.
do $$
declare t text;
begin
  foreach t in array array['walkins', 'productos', 'pallet_loans', 'rejections'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists "leer_%1$s" on public.%1$I', t);
      execute format('create policy "leer_%1$s" on public.%1$I for select to authenticated using (not public.es_seguridad())', t);
    end if;
  end loop;
end $$;

-- ============================================================================
-- CÓMO CREAR UN USUARIO DE SEGURIDAD
-- 1) Authentication > Users > Add user: cree el usuario con su correo y contraseña.
-- 2) Ejecute (cambiando el correo):
--
--    update auth.users
--       set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"seguridad"}'
--     where email = 'seguridad@empresa.com';
--
-- Para quitarle el rol (volver a usuario normal):
--
--    update auth.users
--       set raw_app_meta_data = raw_app_meta_data - 'role'
--     where email = 'seguridad@empresa.com';
--
-- El cambio se aplica cuando el usuario vuelve a iniciar sesión.
-- ============================================================================
