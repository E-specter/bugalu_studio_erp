// Consulta de GET /equipos/disponibles, sin dependencias para probarla en Node. `id_reserva` solo lo respeta el servidor con el token del dueño o de un Administrador:
// con `idReserva` no se repite en anonimo tras un 401 (se ignoraria en silencio); sin el, la consulta es publica.
export const consultaEquiposDisponibles = (sala, inicio, fin, { idReserva, tipo } = {}) => [
  `/api/v1/equipos/disponibles?${new URLSearchParams({ id_sala: sala, inicio, fin, ...(idReserva && { id_reserva: idReserva }), ...(tipo && { tipo }) })}`,
  { sinToken: !idReserva },
];
