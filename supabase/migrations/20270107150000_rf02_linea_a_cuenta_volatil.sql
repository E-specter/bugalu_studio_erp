-- RF-02: `linea_a_cuenta` lanza `linea_no_valida` con `falla_proyecto` (volatil): no puede declararse STABLE.
alter function public.linea_a_cuenta(uuid, uuid) volatile;
