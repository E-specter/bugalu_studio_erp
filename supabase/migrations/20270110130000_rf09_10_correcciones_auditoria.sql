-- Auditoria RF-09/10: pedir_cambios no debe chocar con confirmar (FOR NO KEY UPDATE) y service_role no ejecuta las funciones internas.

create or replace function public.pedir_cambios(p_id_version uuid)
returns table (o_tipo text, o_pactadas integer, o_consumidas integer, o_ronda integer, o_observaciones integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.version_audio%rowtype;
  p public.proyecto_musical%rowtype;
  v_tema text;
  v_n integer;
  v_pactadas integer;
  v_consumidas integer;
begin
  v := public.version_del_cliente(p_id_version, false);
  select * into p from public.proyecto_musical where id = v.id_proyecto for no key update;
  select * into v from public.version_audio where id = p_id_version for update;
  if v.estado <> 'en_revision' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  select count(*) into v_n from public.observacion_tecnica where id_version = v.id and estado = 'borrador';
  if v_n = 0 then
    perform public.falla_proyecto('sin_observaciones');
  end if;
  v_pactadas := case v.tipo when 'mezcla' then p.rondas_mezcla else p.rondas_master end;
  v_consumidas := case v.tipo when 'mezcla' then p.rondas_mezcla_consumidas else p.rondas_master_consumidas end;
  if v_consumidas >= v_pactadas then
    perform public.falla_proyecto('rondas_agotadas');
  end if;
  v_consumidas := v_consumidas + 1;
  if v.tipo = 'mezcla' then
    update public.proyecto_musical set rondas_mezcla_consumidas = v_consumidas where id = p.id;
  else
    update public.proyecto_musical set rondas_master_consumidas = v_consumidas where id = p.id;
  end if;
  update public.observacion_tecnica set estado = 'enviada', ronda = v_consumidas, enviada_en = now()
    where id_version = v.id and estado = 'borrador';
  update public.version_audio set estado = 'cambios_pedidos' where id = v.id;
  select nombre into v_tema from public.tema_proyecto where id = v.id_tema;
  perform public.aviso_equipo_proyecto('cambios_pedidos', v.id_proyecto, jsonb_build_object(
    'id_version', v.id, 'tema', v_tema, 'tipo', v.tipo, 'version', 'v' || v.mayor || '.' || v.menor,
    'observaciones', v_n, 'ronda', v_consumidas, 'pactadas', v_pactadas));
  return query select v.tipo, v_pactadas, v_consumidas, v_consumidas, v_n;
end;
$$;

revoke execute on function public.reclamar_escucha() from service_role;
revoke execute on function public.terminar_escucha(uuid, boolean, text, jsonb, text) from service_role;
revoke execute on function public.subidas_vencidas() from service_role;
revoke execute on function public.cerrar_subida_vencida(uuid) from service_role;
