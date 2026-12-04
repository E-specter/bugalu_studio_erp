# ruff: noqa: E501, F811 - cuerpos JSON de prueba y fixtures compartidas
"""RF-15 F5: `Profesional.requisitos` (precision 10), la misma regla que `perfil_publicado` de SQL."""

from collections.abc import Callable
from typing import Any
from uuid import UUID

import pytest
from httpx import AsyncClient

from tests.conftest import UsuarioDePrueba
from tests.modulos.asesorias.infraestructura.conftest import Ejecutar, con
from tests.modulos.asesorias.infraestructura.test_api_asesorias import (
    ESP,
    JPEG,
    PROF,
    crear_especialidad,
    fijar_precios,
    publicar,
)

pytestmark = pytest.mark.integracion

CLAVES = {"activo", "rol", "especialidad_activa", "precio"}


def _verificar(cuerpo: dict[str, Any], sql: Ejecutar, id_: UUID, esperado: dict[str, bool]) -> None:
    """Los cuatro booleanos exactos; `publicado` es su conjuncion y coincide con perfil_publicado."""
    requisitos = cuerpo["requisitos"]
    assert set(requisitos) == CLAVES and all(isinstance(v, bool) for v in requisitos.values())
    assert requisitos == esperado, requisitos
    conjuncion = all(esperado.values())
    assert cuerpo["publicado"] is conjuncion
    assert sql("select public.perfil_publicado(%s)", id_) == [(conjuncion,)]


async def _leer(c: AsyncClient, quien: UsuarioDePrueba, id_: UUID) -> dict[str, Any]:
    r = await c.get(f"{PROF}/{id_}", headers=con(quien))
    assert r.status_code == 200, r.text
    cuerpo: dict[str, Any] = r.json()
    return cuerpo


def _todo(**falsos: bool) -> dict[str, bool]:
    return {k: falsos.get(k, True) for k in CLAVES}


async def _armar(
    c: AsyncClient,
    admin: UsuarioDePrueba,
    prof: UsuarioDePrueba,
    nombre: str,
    *,
    especialidad: bool = True,
    precio: bool = True,
    activo: bool = True,
) -> str:
    """Un perfil con solo los pasos pedidos; devuelve el id de la especialidad."""
    esp = await crear_especialidad(c, admin, nombre)
    if especialidad:
        r = await c.patch(f"{PROF}/{prof.id}", headers=con(prof), json={"especialidades": [esp]})
        assert r.status_code == 200, r.text
    if precio:
        await fijar_precios(c, admin, prof, {"30": "50.00"})
    if activo:
        r = await c.patch(f"{PROF}/{prof.id}", headers=con(admin), json={"activo": True})
        assert r.status_code == 200, r.text
    return esp


async def test_los_cuatro_requisitos_en_verdadero_publican_el_perfil(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    profesional: UsuarioDePrueba,
    nombre_especialidad: Callable[[], str],
    sql: Ejecutar,
) -> None:
    antes = await _leer(cliente, administrador, profesional.id)  # recien asignado el rol
    _verificar(
        antes, sql, profesional.id, _todo(activo=False, especialidad_activa=False, precio=False)
    )
    await _armar(cliente, administrador, profesional, nombre_especialidad())
    for quien in (administrador, profesional):
        _verificar(await _leer(cliente, quien, profesional.id), sql, profesional.id, _todo())


@pytest.mark.parametrize("falta", ["activo", "rol", "especialidad_activa", "precio"])
async def test_cada_requisito_en_falso_por_separado_deja_el_perfil_sin_publicar(
    falta: str,
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    profesional: UsuarioDePrueba,
    nombre_especialidad: Callable[[], str],
    poner_rol: Callable[[UsuarioDePrueba, str, str | None], None],
    sql: Ejecutar,
) -> None:
    if falta == "rol":
        # Con el perfil completo, la cuenta pierde el rol por SQL: el perfil sigue activo.
        await _armar(cliente, administrador, profesional, nombre_especialidad())
        poner_rol(profesional, "cliente", None)
    else:
        await _armar(
            cliente,
            administrador,
            profesional,
            nombre_especialidad(),
            activo=falta != "activo",
            especialidad=falta != "especialidad_activa",
            precio=falta != "precio",
        )
    esperado = _todo(**{falta: False})
    _verificar(await _leer(cliente, administrador, profesional.id), sql, profesional.id, esperado)
    if falta != "rol":  # sin el rol, la vista del propio profesional da 403
        _verificar(await _leer(cliente, profesional, profesional.id), sql, profesional.id, esperado)
    assert (
        await cliente.get(f"{PROF}/{profesional.id}")
    ).status_code == 404  # y no esta en el directorio


async def test_una_especialidad_elegida_pero_desactivada_no_cuenta(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    profesional: UsuarioDePrueba,
    nombre_especialidad: Callable[[], str],
    sql: Ejecutar,
) -> None:
    primera = await _armar(cliente, administrador, profesional, nombre_especialidad())
    segunda = await crear_especialidad(cliente, administrador, nombre_especialidad())
    r = await cliente.patch(
        f"{PROF}/{profesional.id}",
        headers=con(profesional),
        json={"especialidades": [primera, segunda]},
    )
    assert r.status_code == 200, r.text
    # Con una activa que queda, el requisito se mantiene.
    await cliente.patch(f"{ESP}/{primera}", headers=con(administrador), json={"activa": False})
    _verificar(await _leer(cliente, administrador, profesional.id), sql, profesional.id, _todo())
    # Todas inactivas: especialidad_activa pasa a falso y el perfil deja de publicarse.
    await cliente.patch(f"{ESP}/{segunda}", headers=con(administrador), json={"activa": False})
    for quien in (administrador, profesional):
        cuerpo = await _leer(cliente, quien, profesional.id)
        _verificar(cuerpo, sql, profesional.id, _todo(especialidad_activa=False))
    # Reactivar una la devuelve.
    await cliente.patch(f"{ESP}/{segunda}", headers=con(administrador), json={"activa": True})
    _verificar(await _leer(cliente, administrador, profesional.id), sql, profesional.id, _todo())


async def test_el_rol_administrador_cumple_el_requisito_de_rol(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    nombre_especialidad: Callable[[], str],
    sql: Ejecutar,
) -> None:
    r = await cliente.post(
        PROF, headers=con(administrador), json={"id_usuario": str(administrador.id)}
    )
    assert r.status_code == 201, r.text
    _verificar(
        r.json(),
        sql,
        administrador.id,
        _todo(activo=False, especialidad_activa=False, precio=False),
    )
    esp = await crear_especialidad(cliente, administrador, nombre_especialidad())
    r = await cliente.patch(
        f"{PROF}/{administrador.id}", headers=con(administrador), json={"especialidades": [esp]}
    )
    assert r.status_code == 200, r.text
    await fijar_precios(cliente, administrador, administrador, {"60": "90.00"})
    r = await cliente.patch(
        f"{PROF}/{administrador.id}", headers=con(administrador), json={"activo": True}
    )
    assert r.status_code == 200, r.text
    _verificar(r.json(), sql, administrador.id, _todo())
    _verificar(
        await _leer(cliente, administrador, administrador.id), sql, administrador.id, _todo()
    )


async def test_sin_ningun_precio_el_requisito_de_precio_es_falso_y_con_uno_basta(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    profesional: UsuarioDePrueba,
    nombre_especialidad: Callable[[], str],
    sql: Ejecutar,
) -> None:
    await _armar(cliente, administrador, profesional, nombre_especialidad(), precio=False)
    # Activar sin precio no es error: queda sin publicar y dice que falta el precio.
    _verificar(
        await _leer(cliente, administrador, profesional.id),
        sql,
        profesional.id,
        _todo(precio=False),
    )
    # Solo la duracion de 1 h: un precio basta.
    await fijar_precios(cliente, administrador, profesional, {"60": "90.00"})
    _verificar(await _leer(cliente, administrador, profesional.id), sql, profesional.id, _todo())


async def test_el_publico_no_recibe_requisitos(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    profesional: UsuarioDePrueba,
    otro_profesional: UsuarioDePrueba,
    crear_usuario: Callable[[], UsuarioDePrueba],
    nombre_especialidad: Callable[[], str],
    sql: Ejecutar,
) -> None:
    esp = await crear_especialidad(cliente, administrador, nombre_especialidad())
    await publicar(cliente, administrador, profesional, esp)
    ruta = f"{PROF}/{profesional.id}"
    lectores: list[dict[str, str]] = [
        {},  # anonimo
        con(crear_usuario()),  # un cliente
        con(otro_profesional),  # otro profesional: para este perfil tambien es publico
    ]
    for cabeceras in lectores:
        r = await cliente.get(ruta, headers=cabeceras)
        assert r.status_code == 200, r.text
        assert "requisitos" not in r.json(), cabeceras
        lista = await cliente.get(PROF, headers=cabeceras)
        assert lista.status_code == 200
        assert all("requisitos" not in p for p in lista.json())
    # Quien si lo recibe: el propio y el Administrador.
    for quien in (profesional, administrador):
        _verificar(await _leer(cliente, quien, profesional.id), sql, profesional.id, _todo())


async def test_requisitos_esta_en_get_patch_y_foto_y_se_repinta_con_cada_respuesta(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    profesional: UsuarioDePrueba,
    nombre_especialidad: Callable[[], str],
    sql: Ejecutar,
) -> None:
    ruta = f"{PROF}/{profesional.id}"
    esp = await crear_especialidad(cliente, administrador, nombre_especialidad())
    # PATCH del profesional: la respuesta ya trae el requisito recien cumplido.
    r = await cliente.patch(ruta, headers=con(profesional), json={"especialidades": [esp]})
    assert r.status_code == 200, r.text
    _verificar(r.json(), sql, profesional.id, _todo(activo=False, precio=False))
    await fijar_precios(cliente, administrador, profesional, {"30": "50.00"})
    # PATCH del Administrador.
    r = await cliente.patch(ruta, headers=con(administrador), json={"activo": True})
    assert r.status_code == 200, r.text
    _verificar(r.json(), sql, profesional.id, _todo())
    r = await cliente.patch(ruta, headers=con(administrador), json={"activo": False})
    _verificar(r.json(), sql, profesional.id, _todo(activo=False))
    r = await cliente.patch(ruta, headers=con(administrador), json={"activo": True})
    assert r.status_code == 200, r.text
    # Foto: la respuesta del PUT es un Profesional completo, con los requisitos, tambien del Administrador.
    r = await cliente.put(
        f"{ruta}/foto", headers=con(profesional), files={"archivo": ("f.jpg", JPEG, "image/jpeg")}
    )
    assert r.status_code == 200, r.text
    _verificar(r.json(), sql, profesional.id, _todo())
    r = await cliente.put(
        f"{ruta}/foto", headers=con(administrador), files={"archivo": ("g.jpg", JPEG, "image/jpeg")}
    )
    assert r.status_code == 200, r.text
    _verificar(r.json(), sql, profesional.id, _todo())
    # La foto no cambia los requisitos; la lectura posterior coincide con lo que respondio cada operacion.
    assert (await _leer(cliente, profesional, profesional.id))["requisitos"] == _todo()
