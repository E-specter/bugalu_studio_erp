-- RF-11 CA-07: `proyecto_saldado` tambien sale cuando el saldo ya estaba en cero y lo que falta es lo descargable: el primer
-- master aprobado (parte de la ultima definicion de `aprobar_version`: 20270110120000_rf10_observaciones). Solo el PRIMER
-- descargable lo dispara: si ya habia otro, el aviso salio entonces o saldra con el pago que falta.
create or replace function public.aprobar_version(p_id_version uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.version_audio%rowtype;
  v_tema text;
begin
  v := public.version_del_cliente(p_id_version);
  if v.estado <> 'en_revision' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  delete from public.observacion_tecnica where id_version = v.id and estado = 'borrador';
  update public.version_audio set estado = 'aprobada' where id = v.id;
  select nombre into v_tema from public.tema_proyecto where id = v.id_tema;
  perform public.aviso_equipo_proyecto('version_aprobada', v.id_proyecto, jsonb_build_object(
    'id_version', v.id, 'tema', v_tema, 'tipo', v.tipo, 'version', 'v' || v.mayor || '.' || v.menor));
  if v.tipo = 'master' then
    perform pg_advisory_xact_lock(hashtextextended('saldo:' || v.id_proyecto::text, 0));
    if (select count(*) from public.version_audio x
        where x.id_proyecto = v.id_proyecto and ((x.tipo = 'master' and x.estado = 'aprobada') or x.tipo = 'multipista')) = 1
       and exists (select 1 from public.cuotas_del_proyecto(v.id_proyecto))
       and public.proyecto_saldado(v.id_proyecto) then
      perform public.aviso_proyecto('proyecto_saldado', (select id_cliente from public.proyecto_musical where id = v.id_proyecto),
                                    v.id_proyecto);
    end if;
  end if;
end;
$$;
