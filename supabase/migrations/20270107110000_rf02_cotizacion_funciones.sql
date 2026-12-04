-- RF-02: operaciones de dominio de la cotizacion a medida. Todas `security definer` con `search_path` vacio.
-- Errores de dominio (mapa de RF-08): SQLSTATE P0001 con MESSAGE = codigo del contrato y DETAIL = jsonb {campo, indice?}
-- (se reusa `falla_proyecto`); 42501 = sin permiso (403); P0002 = no existe o no es visible (404).
-- Orden de comprobaciones (precision 18): no la ve -> P0002; la ve pero no puede actuar -> 42501; el estado no lo
-- permite -> `estado_no_valido` (409).

-- 1. Ayudas internas (sin acceso para la API).
-- Numero desde un jsonb string o number con p_enteros cifras enteras y hasta p_decimales decimales, sin signo.
create function public.numero_valido(p_valor jsonb, p_campo text, p_indice integer, p_enteros integer, p_decimales integer)
returns numeric
language plpgsql
set search_path = ''
as $$
declare
  v text;
begin
  if p_valor is null or jsonb_typeof(p_valor) not in ('string', 'number') then
    perform public.falla_proyecto('datos_invalidos', p_campo, p_indice);
  end if;
  v := btrim(p_valor #>> '{}');
  if v !~ ('^[0-9]{1,' || p_enteros || '}(\.[0-9]{1,' || p_decimales || '})?$') then
    perform public.falla_proyecto('datos_invalidos', p_campo, p_indice);
  end if;
  return v::numeric;
end;
$$;

-- Rol de quien llama frente a la cotizacion: administrador, profesional (el de la asesoria), cliente (desde que se
-- emitio), o nulo si no existe o no la ve.
create function public.acceso_a_cotizacion(p_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when public.es_administrador() then 'administrador'
              when k.id_profesional = (select auth.uid()) then 'profesional'
              when k.id_cliente = (select auth.uid()) and k.emitida_en is not null then 'cliente' end
  from public.cotizacion k where k.id = p_id;
$$;

-- Datos completos para el correo. Nunca el desglose de componentes (`detalle`).
create function public.datos_aviso_cotizacion(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id_cotizacion', k.id, 'folio', k.folio, 'titulo', k.titulo, 'estado', k.estado, 'nota', k.nota,
    'subtotal', k.subtotal, 'impuesto', k.impuesto, 'total', k.total,
    'emitida_en', k.emitida_en, 'fecha_vigencia', k.fecha_vigencia, 'vigencia_dias', k.vigencia_dias,
    'cliente', nullif(c.nombre, ''), 'cliente_artistico', nullif(c.nombre_artistico, ''),
    'profesional', nullif(pr.nombre, ''),
    'motivo_rechazo', k.motivo_rechazo, 'motivo_anulacion', k.motivo_anulacion,
    'horas_habilitadas_en', k.horas_habilitadas_en, 'horas_vencen', k.horas_vencen,
    'lineas', coalesce((select jsonb_agg(jsonb_build_object(
                          'tipo', l.tipo, 'concepto', l.concepto, 'cantidad', l.cantidad, 'unidad', l.unidad,
                          'precio_unitario', l.precio_unitario, 'monto', l.monto,
                          'horas_restantes', case when l.tipo = 'catalogo' then l.horas_restantes end)
                        order by l.orden)
                       from public.linea_cotizacion l where l.id_cotizacion = k.id), '[]'::jsonb),
    'cuotas', k.plan_cuotas,
    'proyecto', (select jsonb_build_object('id_proyecto', p.id, 'folio', p.folio, 'nombre', p.nombre)
                 from public.proyecto_musical p where p.id_cotizacion = k.id))
  from public.cotizacion k
  join public.usuario c on c.id = k.id_cliente
  left join public.usuario pr on pr.id = k.id_profesional
  where k.id = p_id;
$$;

create function public.aviso_cotizacion(p_tipo text, p_id_destino uuid, p_id uuid, p_extra jsonb default '{}')
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notificacion (tipo, destinatario, datos)
  select p_tipo, u.email, public.datos_aviso_cotizacion(p_id) || p_extra
  from auth.users u
  where u.id = p_id_destino and u.email is not null
    and exists (select 1 from public.cotizacion where id = p_id);
$$;

-- A los Administradores y, si se pide, al profesional de la asesoria (sin repetir).
create function public.aviso_cotizacion_al_estudio(p_tipo text, p_id uuid, p_con_profesional boolean,
                                                   p_extra jsonb default '{}')
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notificacion (tipo, destinatario, datos)
  select p_tipo, u.email, public.datos_aviso_cotizacion(p_id) || p_extra
  from (select a.id from public.usuario a where a.rol = 'administrador'
        union
        select k.id_profesional from public.cotizacion k
        where p_con_profesional and k.id = p_id and k.id_profesional is not null) d
  join auth.users u on u.id = d.id and u.email is not null
  where exists (select 1 from public.cotizacion where id = p_id);
$$;

-- Lineas, totales e impuesto, y plan de cuotas ya validados (sin escribir nada). Los montos de las lineas `catalogo`
-- vienen calculados del backend con el cotizador; los de las `libre` los fija esta funcion (cantidad x precio).
-- Devuelve {lineas, subtotal, impuesto, total, plan}. Los 422 llevan {campo, indice?} de la fila.
create function public.normalizar_cotizacion(p_lineas jsonb, p_cuotas jsonb, p_vigencia_dias integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hoy date := (now() at time zone 'America/Lima')::date;
  i integer;
  e jsonb;
  v_tipo text;
  v_concepto text;
  v_cant numeric;
  v_precio numeric;
  v_monto numeric;
  v_sala uuid;
  v_id_servicio uuid;
  s public.servicio%rowtype;
  v_esp uuid[];
  v_x jsonb;
  v_uuid uuid;
  v_lineas jsonb := '[]'::jsonb;
  v_obj jsonb;
  v_suma numeric := 0;
  cfg public.configuracion_impuestos%rowtype;
  v_base numeric;
  v_igv numeric;
  v_total numeric;
  v_plan jsonb := '[]'::jsonb;
  v_mitad numeric;
  v_suma_plan numeric := 0;
  v_vence date;
  v_max date;
  v_hito text;
begin
  if p_vigencia_dias is not null and p_vigencia_dias not between 1 and 60 then
    perform public.falla_proyecto('datos_invalidos', 'vigencia_dias');
  end if;
  if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) not between 1 and 30 then
    perform public.falla_proyecto('datos_invalidos', 'lineas');
  end if;
  for i in 0 .. jsonb_array_length(p_lineas) - 1 loop
    e := p_lineas -> i;
    if jsonb_typeof(e) <> 'object' then
      perform public.falla_proyecto('datos_invalidos', 'lineas', i);
    end if;
    v_tipo := e ->> 'tipo';
    if v_tipo is null or v_tipo not in ('catalogo', 'libre') then
      perform public.falla_proyecto('datos_invalidos', 'tipo', i);
    end if;
    v_concepto := public.texto_valido(e -> 'concepto', 1, 120, 'concepto', i);
    if v_tipo = 'libre' then
      v_cant := public.numero_valido(e -> 'cantidad', 'cantidad', i, 3, 2);
      if v_cant < 1 or v_cant > 999 or v_cant <> trunc(v_cant) then
        perform public.falla_proyecto('datos_invalidos', 'cantidad', i);
      end if;
      v_precio := public.numero_valido(e -> 'precio_unitario', 'precio_unitario', i, 5, 2);
      if v_precio < 0.01 then
        perform public.falla_proyecto('datos_invalidos', 'precio_unitario', i);
      end if;
      v_monto := round(v_cant * v_precio, 2);
      v_obj := jsonb_build_object('tipo', 'libre', 'concepto', v_concepto, 'cantidad', v_cant, 'unidad', 'unidad',
                                  'precio_unitario', v_precio, 'monto', v_monto, 'especialistas', '[]'::jsonb);
    else
      v_sala := public.uuid_valido(e -> 'id_sala', 'id_sala', i);
      if v_sala is null or not exists (select 1 from public.sala_tecnica where id = v_sala and activa) then
        perform public.falla_proyecto('datos_invalidos', 'id_sala', i);
      end if;
      v_id_servicio := public.uuid_valido(e -> 'id_servicio', 'id_servicio', i);
      select * into s from public.servicio where id = v_id_servicio;
      if v_id_servicio is null or not found then
        perform public.falla_proyecto('datos_invalidos', 'id_servicio', i);
      end if;
      if not (s.ocupa_sala and s.activo) then
        perform public.falla_proyecto('servicio_no_reservable', 'id_servicio', i);
      end if;
      v_cant := public.numero_valido(e -> 'cantidad', 'cantidad', i, 3, 2);
      if v_cant < 0.5 or v_cant > 200 or v_cant * 2 <> trunc(v_cant * 2) then
        perform public.falla_proyecto('datos_invalidos', 'cantidad', i);
      end if;
      v_esp := '{}';
      if e -> 'especialistas' is not null and jsonb_typeof(e -> 'especialistas') <> 'null' then
        if jsonb_typeof(e -> 'especialistas') <> 'array' then
          perform public.falla_proyecto('datos_invalidos', 'especialistas', i);
        end if;
        for v_x in select * from jsonb_array_elements(e -> 'especialistas') loop
          v_uuid := public.uuid_valido(v_x, 'especialistas', i);
          if v_uuid is null or not exists (select 1 from public.especialista where id = v_uuid and activo) then
            perform public.falla_proyecto('datos_invalidos', 'especialistas', i);
          end if;
          if v_uuid <> all (v_esp) then
            v_esp := v_esp || v_uuid;
          end if;
        end loop;
      end if;
      v_monto := public.numero_valido(e -> 'monto', 'monto', i, 8, 2);
      v_obj := jsonb_build_object('tipo', 'catalogo', 'concepto', v_concepto, 'cantidad', v_cant, 'unidad', 'hora',
                                  'precio_unitario', round(v_monto / v_cant, 2), 'monto', v_monto,
                                  'id_sala', v_sala, 'id_servicio', v_id_servicio, 'especialistas', to_jsonb(v_esp));
      if e -> 'detalle' is not null and jsonb_typeof(e -> 'detalle') <> 'null' then
        v_obj := v_obj || jsonb_build_object('detalle', e -> 'detalle');
      end if;
    end if;
    v_suma := v_suma + v_monto;
    v_lineas := v_lineas || jsonb_build_array(v_obj);
  end loop;
  if v_suma <= 0 then
    perform public.falla_proyecto('datos_invalidos', 'lineas');
  end if;

  -- Impuesto: el mismo tratamiento que `Reserva.precio` (precios con IGV incluido o no).
  select * into cfg from public.configuracion_impuestos;
  if cfg.precios_incluyen_igv then
    v_base := round(v_suma / (1 + cfg.porcentaje_igv / 100), 2);
    v_igv := v_suma - v_base;
    v_total := v_suma;
  else
    v_base := v_suma;
    v_igv := round(v_suma * cfg.porcentaje_igv / 100, 2);
    v_total := v_suma + v_igv;
  end if;

  -- Plan de cuotas: sin `cuotas`, la plantilla 50/50 (la primera = total / 2 redondeado hacia arriba, la ultima el resto).
  if p_cuotas is null or jsonb_typeof(p_cuotas) = 'null' then
    v_mitad := round(v_total / 2, 2);
    v_plan := jsonb_build_array(jsonb_build_object('orden', 1, 'monto', v_mitad, 'hito', 'al_aceptar'));
    if v_total - v_mitad > 0 then
      v_plan := v_plan || jsonb_build_array(
        jsonb_build_object('orden', 2, 'monto', v_total - v_mitad, 'hito', 'al_aprobar_version'));
    end if;
  else
    if jsonb_typeof(p_cuotas) <> 'array' or jsonb_array_length(p_cuotas) not between 1 and 6 then
      perform public.falla_proyecto('datos_invalidos', 'cuotas');
    end if;
    -- Una fecha va de hoy (Lima) en adelante y no despues de la vigencia + 12 meses.
    v_max := (v_hoy + coalesce(p_vigencia_dias, 15) + interval '12 months')::date;
    for i in 0 .. jsonb_array_length(p_cuotas) - 1 loop
      e := p_cuotas -> i;
      if jsonb_typeof(e) <> 'object' then
        perform public.falla_proyecto('datos_invalidos', 'cuotas', i);
      end if;
      v_monto := public.numero_valido(e -> 'monto', 'monto', i, 10, 2);
      if v_monto <= 0 then
        perform public.falla_proyecto('datos_invalidos', 'monto', i);
      end if;
      if (coalesce(jsonb_typeof(e -> 'hito'), 'null') <> 'null') = (coalesce(jsonb_typeof(e -> 'vence'), 'null') <> 'null') then
        perform public.falla_proyecto('datos_invalidos', 'cuotas', i); -- exactamente uno de hito o vence
      end if;
      if coalesce(jsonb_typeof(e -> 'hito'), 'null') <> 'null' then
        v_hito := e ->> 'hito';
        if jsonb_typeof(e -> 'hito') <> 'string' or v_hito not in ('al_aceptar', 'al_aprobar_version') then
          perform public.falla_proyecto('datos_invalidos', 'hito', i);
        end if;
        v_obj := jsonb_build_object('orden', i + 1, 'monto', v_monto, 'hito', v_hito);
      else
        v_vence := public.fecha_valida(e -> 'vence', 'vence', i);
        if v_vence < v_hoy or v_vence > v_max then
          perform public.falla_proyecto('datos_invalidos', 'vence', i);
        end if;
        v_obj := jsonb_build_object('orden', i + 1, 'monto', v_monto, 'vence', v_vence);
      end if;
      v_suma_plan := v_suma_plan + v_monto;
      v_plan := v_plan || jsonb_build_array(v_obj);
    end loop;
    if v_suma_plan <> v_total then
      perform public.falla_proyecto('cuotas_no_suman', 'cuotas');
    end if;
  end if;

  return jsonb_build_object(
    'lineas', v_lineas, 'subtotal', v_base,
    'impuesto', jsonb_build_object('nombre', 'IGV', 'porcentaje', cfg.porcentaje_igv,
                                   'incluido', cfg.precios_incluyen_igv, 'base', v_base, 'monto', v_igv),
    'total', v_total, 'plan', v_plan);
end;
$$;

-- Reemplaza las lineas de la cotizacion por las ya normalizadas.
create function public.poner_lineas_cotizacion(p_id uuid, p_lineas jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e jsonb;
  o bigint;
  v_id uuid;
begin
  delete from public.linea_cotizacion where id_cotizacion = p_id;
  for e, o in select t.e, t.o from jsonb_array_elements(p_lineas) with ordinality as t(e, o) loop
    insert into public.linea_cotizacion (id_cotizacion, orden, tipo, id_sala, id_servicio, id_especialistas, concepto,
                                         cantidad, unidad, precio_unitario, monto)
    values (p_id, o::smallint, e ->> 'tipo', (e ->> 'id_sala')::uuid, (e ->> 'id_servicio')::uuid,
            coalesce(array(select jsonb_array_elements_text(e -> 'especialistas')::uuid), '{}'),
            e ->> 'concepto', (e ->> 'cantidad')::numeric, e ->> 'unidad', (e ->> 'precio_unitario')::numeric,
            (e ->> 'monto')::numeric)
    returning id into v_id;
    if e ? 'detalle' then
      insert into public.linea_cotizacion_detalle (id_linea, detalle) values (v_id, e -> 'detalle');
    end if;
  end loop;
end;
$$;

revoke all on function public.numero_valido(jsonb, text, integer, integer, integer) from public, anon, authenticated;
revoke all on function public.acceso_a_cotizacion(uuid) from public, anon, authenticated;
revoke all on function public.datos_aviso_cotizacion(uuid) from public, anon, authenticated;
revoke all on function public.aviso_cotizacion(text, uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.aviso_cotizacion_al_estudio(text, uuid, boolean, jsonb) from public, anon, authenticated;
revoke all on function public.normalizar_cotizacion(jsonb, jsonb, integer) from public, anon, authenticated;
revoke all on function public.poner_lineas_cotizacion(uuid, jsonb) from public, anon, authenticated;

-- 2. Crear (borrador). El Administrador, con o sin asesoria; el profesional solo desde una asesoria suya `realizada`
-- (el cliente es el de la asesoria). Devuelve el id.
create function public.crear_cotizacion(p_id_cliente uuid, p_id_asesoria uuid, p_titulo text, p_nota text,
                                        p_lineas jsonb, p_cuotas jsonb default null, p_vigencia_dias integer default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_admin boolean := public.es_administrador();
  a public.reserva%rowtype;
  v_cliente uuid;
  v_prof uuid;
  v_titulo text;
  v_nota text;
  v_n jsonb;
  v_id uuid;
begin
  if v_uid is null or not (v_admin or public.es_profesional()) then
    raise exception 'Solo un administrador o un profesional.' using errcode = '42501';
  end if;
  if not v_admin and p_id_asesoria is null then
    raise exception 'El profesional cotiza desde una asesoria.' using errcode = '42501';
  end if;
  if p_id_asesoria is not null then
    select * into a from public.reserva where id = p_id_asesoria and tipo = 'asesoria';
    if not found then
      raise exception 'asesoria_no_encontrada' using errcode = 'P0002';
    end if;
    if a.estado <> 'realizada' or (not v_admin and a.id_profesional is distinct from v_uid) then
      perform public.falla_proyecto('asesoria_no_valida', 'id_asesoria');
    end if;
    if p_id_cliente is not null and p_id_cliente <> a.id_cliente then
      perform public.falla_proyecto('asesoria_no_valida', 'id_cliente');
    end if;
    v_cliente := a.id_cliente;
    v_prof := a.id_profesional;
  else
    if p_id_cliente is null then
      perform public.falla_proyecto('datos_invalidos', 'id_cliente');
    end if;
    v_cliente := p_id_cliente;
  end if;
  if not exists (select 1 from public.usuario where id = v_cliente and rol = 'cliente') then
    raise exception 'cliente_no_encontrado' using errcode = 'P0002';
  end if;
  v_titulo := public.texto_valido(to_jsonb(p_titulo), 1, 120, 'titulo');
  v_nota := public.texto_valido(to_jsonb(coalesce(p_nota, '')), 0, 2000, 'nota', null, true);
  v_n := public.normalizar_cotizacion(p_lineas, p_cuotas, p_vigencia_dias);
  insert into public.cotizacion (id_cliente, id_asesoria, id_profesional, id_autor, titulo, nota, vigencia_dias,
                                 subtotal, impuesto, total, plan_cuotas)
  values (v_cliente, p_id_asesoria, v_prof, v_uid, v_titulo, v_nota, coalesce(p_vigencia_dias, 15),
          (v_n ->> 'subtotal')::numeric, v_n -> 'impuesto', (v_n ->> 'total')::numeric, v_n -> 'plan')
  returning id into v_id;
  perform public.poner_lineas_cotizacion(v_id, v_n -> 'lineas');
  return v_id;
end;
$$;

-- 3. Guardar: reemplaza titulo, nota, lineas, cuotas y vigencia (sin cuotas vuelve a la plantilla). El cliente y la
-- asesoria no cambian. Borrador: su autor o el Administrador; en_revision: el Administrador.
create function public.guardar_cotizacion(p_id uuid, p_titulo text, p_nota text, p_lineas jsonb,
                                          p_cuotas jsonb default null, p_vigencia_dias integer default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rol text := public.acceso_a_cotizacion(p_id);
  k public.cotizacion%rowtype;
  v_titulo text;
  v_nota text;
  v_n jsonb;
begin
  if v_rol is null then
    raise exception 'cotizacion_no_encontrada' using errcode = 'P0002';
  end if;
  select * into k from public.cotizacion where id = p_id for update;
  if v_rol = 'cliente' or (v_rol = 'profesional' and (k.id_autor is distinct from (select auth.uid()) or k.estado <> 'borrador')) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  if k.estado not in ('borrador', 'en_revision') then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  v_titulo := public.texto_valido(to_jsonb(p_titulo), 1, 120, 'titulo');
  v_nota := public.texto_valido(to_jsonb(coalesce(p_nota, '')), 0, 2000, 'nota', null, true);
  v_n := public.normalizar_cotizacion(p_lineas, p_cuotas, p_vigencia_dias);
  update public.cotizacion
     set titulo = v_titulo, nota = v_nota, vigencia_dias = coalesce(p_vigencia_dias, 15),
         subtotal = (v_n ->> 'subtotal')::numeric, impuesto = v_n -> 'impuesto', total = (v_n ->> 'total')::numeric,
         plan_cuotas = v_n -> 'plan', actualizada_en = now()
   where id = p_id;
  perform public.poner_lineas_cotizacion(p_id, v_n -> 'lineas');
end;
$$;

-- 4. Enviar a revision: solo el profesional autor, desde `borrador`.
create function public.enviar_cotizacion(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rol text := public.acceso_a_cotizacion(p_id);
  k public.cotizacion%rowtype;
begin
  if v_rol is null then
    raise exception 'cotizacion_no_encontrada' using errcode = 'P0002';
  end if;
  select * into k from public.cotizacion where id = p_id for update;
  if v_rol <> 'profesional' or k.id_autor is distinct from (select auth.uid()) then
    raise exception 'Solo el profesional autor.' using errcode = '42501';
  end if;
  if k.estado <> 'borrador' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  update public.cotizacion set estado = 'en_revision', actualizada_en = now() where id = p_id;
  perform public.aviso_cotizacion_al_estudio('cotizacion_en_revision', p_id, false);
end;
$$;

-- 5. Emitir: solo el Administrador, desde `borrador` o `en_revision`. Fija la vigencia (dias de la cotizacion).
create function public.emitir_cotizacion(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rol text := public.acceso_a_cotizacion(p_id);
  k public.cotizacion%rowtype;
begin
  if v_rol is null then
    raise exception 'cotizacion_no_encontrada' using errcode = 'P0002';
  end if;
  if v_rol <> 'administrador' then
    raise exception 'Solo un administrador.' using errcode = '42501';
  end if;
  select * into k from public.cotizacion where id = p_id for update;
  if k.estado not in ('borrador', 'en_revision') then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  update public.cotizacion
     set estado = 'emitida', emitida_en = now(),
         fecha_vigencia = (now() at time zone 'America/Lima')::date + k.vigencia_dias, actualizada_en = now()
   where id = p_id;
  perform public.aviso_cotizacion('cotizacion_emitida', k.id_cliente, p_id);
end;
$$;

-- 6. Anular: solo el Administrador, antes de aceptarla (borrador, en_revision o emitida), con motivo de 1 a 300.
-- Avisa al cliente solo si ya la tenia emitida (precision 11).
create function public.anular_cotizacion(p_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rol text := public.acceso_a_cotizacion(p_id);
  k public.cotizacion%rowtype;
  v_motivo text;
begin
  if v_rol is null then
    raise exception 'cotizacion_no_encontrada' using errcode = 'P0002';
  end if;
  if v_rol <> 'administrador' then
    raise exception 'Solo un administrador.' using errcode = '42501';
  end if;
  select * into k from public.cotizacion where id = p_id for update;
  if k.estado not in ('borrador', 'en_revision', 'emitida') then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  v_motivo := public.texto_valido(to_jsonb(p_motivo), 1, 300, 'motivo');
  update public.cotizacion
     set estado = 'anulada', motivo_anulacion = v_motivo, anulada_en = now(), actualizada_en = now()
   where id = p_id;
  if k.emitida_en is not null then
    perform public.aviso_cotizacion('cotizacion_anulada', k.id_cliente, p_id);
  end if;
end;
$$;

-- 7. Rechazar: solo el cliente dueno, desde `emitida`, con motivo opcional de hasta 300.
create function public.rechazar_cotizacion(p_id uuid, p_motivo text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rol text := public.acceso_a_cotizacion(p_id);
  k public.cotizacion%rowtype;
  v_motivo text;
begin
  if v_rol is null then
    raise exception 'cotizacion_no_encontrada' using errcode = 'P0002';
  end if;
  if v_rol <> 'cliente' then
    raise exception 'Solo el cliente.' using errcode = '42501';
  end if;
  select * into k from public.cotizacion where id = p_id for update;
  if k.estado <> 'emitida' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  v_motivo := nullif(public.texto_valido(to_jsonb(coalesce(p_motivo, '')), 0, 300, 'motivo'), '');
  update public.cotizacion
     set estado = 'rechazada', motivo_rechazo = v_motivo, rechazada_en = now(), actualizada_en = now()
   where id = p_id;
  perform public.aviso_cotizacion_al_estudio('cotizacion_rechazada', p_id, true);
end;
$$;

-- 8. Aceptar (CA-09): solo el cliente dueno, desde `emitida` y dentro de la vigencia. En una sola operacion nace el
-- proyecto `activo` de RF-08 ligado a la cotizacion (con las fases de la plantilla) y las cuotas del plan. La primera
-- cuota vence en el plazo de pago (dias_limite_pago) y, si caduca sin pagarse, `procesar_cotizaciones()` la cierra.
-- Una cuota con hito `al_aceptar` vence igual; `a_fecha` al terminar ese dia (Lima); `al_aprobar_version` no vence.
-- Devuelve el id del proyecto.
create function public.aceptar_cotizacion(p_id uuid, p_nombre_proyecto text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rol text := public.acceso_a_cotizacion(p_id);
  k public.cotizacion%rowtype;
  v_nombre text;
  v_id_proyecto uuid;
  v_plazo timestamptz;
  e jsonb;
  o bigint;
  v_vence timestamptz;
begin
  if v_rol is null then
    raise exception 'cotizacion_no_encontrada' using errcode = 'P0002';
  end if;
  if v_rol <> 'cliente' then
    raise exception 'Solo el cliente.' using errcode = '42501';
  end if;
  select * into k from public.cotizacion where id = p_id for update;
  if k.estado = 'vencida' or (k.estado = 'emitida' and k.fecha_vigencia < (now() at time zone 'America/Lima')::date) then
    perform public.falla_proyecto('cotizacion_vencida');
  end if;
  if k.estado <> 'emitida' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  v_nombre := public.texto_valido(to_jsonb(coalesce(p_nombre_proyecto, k.titulo)), 1, 120, 'nombre_proyecto');
  insert into public.proyecto_musical (estado, nombre, genero, id_cliente, id_cotizacion)
    values ('activo', v_nombre, 'Por definir', k.id_cliente, k.id)
    returning id into v_id_proyecto;
  perform public.reemplazar_fases(v_id_proyecto, public.plantilla_fases_proyecto(), null);
  v_plazo := now() + make_interval(days => (select valor from public.parametro where clave = 'dias_limite_pago'));
  for e, o in select t.e, t.o from jsonb_array_elements(k.plan_cuotas) with ordinality as t(e, o) loop
    v_vence := case
      when e ->> 'hito' = 'al_aprobar_version' then null
      when e ? 'vence' then (((e ->> 'vence')::date + 1)::timestamp at time zone 'America/Lima')
      else v_plazo end;
    if o = 1 then
      v_vence := greatest(coalesce(v_vence, v_plazo), v_plazo); -- la primera siempre da el plazo de pago completo
    end if;
    insert into public.cuota (id_cotizacion, orden, hito, monto, vence)
      values (k.id, o::smallint, coalesce(e ->> 'hito', 'a_fecha'), (e ->> 'monto')::numeric, v_vence);
  end loop;
  update public.cotizacion set estado = 'aceptada', aceptada_en = now(), actualizada_en = now() where id = p_id;
  perform public.aviso_cotizacion_al_estudio('cotizacion_aceptada', p_id, true);
  return v_id_proyecto;
end;
$$;

revoke all on function public.crear_cotizacion(uuid, uuid, text, text, jsonb, jsonb, integer) from public, anon;
revoke all on function public.guardar_cotizacion(uuid, text, text, jsonb, jsonb, integer) from public, anon;
revoke all on function public.enviar_cotizacion(uuid) from public, anon;
revoke all on function public.emitir_cotizacion(uuid) from public, anon;
revoke all on function public.anular_cotizacion(uuid, text) from public, anon;
revoke all on function public.rechazar_cotizacion(uuid, text) from public, anon;
revoke all on function public.aceptar_cotizacion(uuid, text) from public, anon;
grant execute on function public.crear_cotizacion(uuid, uuid, text, text, jsonb, jsonb, integer) to authenticated;
grant execute on function public.guardar_cotizacion(uuid, text, text, jsonb, jsonb, integer) to authenticated;
grant execute on function public.enviar_cotizacion(uuid) to authenticated;
grant execute on function public.emitir_cotizacion(uuid) to authenticated;
grant execute on function public.anular_cotizacion(uuid, text) to authenticated;
grant execute on function public.rechazar_cotizacion(uuid, text) to authenticated;
grant execute on function public.aceptar_cotizacion(uuid, text) to authenticated;
