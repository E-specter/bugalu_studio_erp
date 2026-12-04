-- RF-02: `normalizar_cotizacion` lanza errores de dominio con `falla_proyecto` (volatil): no puede declararse STABLE.
alter function public.normalizar_cotizacion(jsonb, jsonb, integer) volatile;
