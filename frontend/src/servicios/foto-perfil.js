// Panel de foto de perfil (carga, vista previa, subir y quitar) de las islas de ficha: Profesional (RF-15) y Tecnicos (RF-07 B).
// La isla aporta el formulario `[data-formulario="foto"]`, su `<template data-plantilla="aviso-exito">`, `cargado` (el registro) y `enviar` (de IslaGestion).
import { ponerAvatar } from './avatar.js';
import { ponerError, enfocarAviso, llenarAviso } from './formulario.js';

export class FotoPerfil {
  // `mostrado()`: nombre del avatar; `id()`: del registro; `subir(id, archivo)` -> registro; `quitar(id)`; `propio`: textos en segunda persona.
  constructor(isla, { mostrado, id, subir, quitar, propio }) {
    Object.assign(this, { isla, mostrado, id, subir, quitar, propio });
    this.actual = propio ? 'Tu foto actual' : 'Foto actual';
  }

  pintar(p) {
    const form = (this.form = this.isla.querySelector('[data-formulario="foto"]'));
    ponerAvatar(form.querySelector('.avatar'), this.mostrado(), p.foto_url, this.actual);
    form.querySelector('[data-quitar-foto]').hidden = !p.foto_url;
    form.querySelector('bugalu-carga-archivos').setAttribute('texto-boton', p.foto_url ? 'Cambiar foto' : 'Elegir foto');
  }

  alCambiar(carga) {
    const f = carga.archivo;
    this.form.querySelector('[data-subir-foto]').hidden = !f;
    URL.revokeObjectURL(this.vistaPrevia ?? '');
    this.vistaPrevia = f ? URL.createObjectURL(f) : null;
    ponerAvatar(this.form.querySelector('.avatar'), this.mostrado(), this.vistaPrevia ?? this.isla.cargado.foto_url, f ? 'Vista previa de la foto elegida' : this.actual);
  }

  subirLaFoto(formulario) {
    const carga = formulario.querySelector('bugalu-carga-archivos');
    const f = carga.archivo;
    if (!f || this.isla.ocupado) return;
    this.isla.enviar(formulario.querySelector('[data-subir-foto]'), 'Subiendo…', () => this.subir(this.id(), f), (p) => {
      this.isla.cargado = { ...this.isla.cargado, ...p };
      this.pintar(this.isla.cargado);
      carga.reiniciar();
      formulario.querySelector('[data-subir-foto]').hidden = true;
      this.aviso('Foto actualizada.');
    });
  }

  quitarLaFoto(boton) {
    this.isla.enviar(boton, 'Quitando…', () => this.quitar(this.id()), () => {
      this.isla.cargado = { ...this.isla.cargado, foto_url: null };
      this.pintar(this.isla.cargado);
      this.aviso(this.propio ? 'Foto quitada. Se mostrarán tus iniciales.' : 'Foto quitada. Se mostrarán sus iniciales.');
    });
  }

  aviso(titulo) {
    const zona = this.isla.querySelector('[data-foto-aviso]');
    const nodo = this.isla.querySelector('template[data-plantilla="aviso-exito"]').content.cloneNode(true);
    llenarAviso(nodo.querySelector('.aviso'), titulo);
    zona.replaceChildren(nodo);
    enfocarAviso(zona.querySelector('.aviso'));
  }

  // 413 y 422 del servidor: el mismo texto que la validacion del navegador; la foto anterior sigue.
  error(error) {
    const carga = this.isla.querySelector('bugalu-carga-archivos');
    carga.reiniciar();
    this.form.querySelector('[data-subir-foto]').hidden = true;
    ponerError(this.isla, carga.entrada, error.estado === 413 ? 'La foto pesa más de 2 MB. Elige una más liviana.' : 'Elige una foto JPG, PNG o WebP.');
    carga.entrada.focus();
  }
}
