---
id: legal-propuesta-politica-privacidad-1-1-0
titulo: Propuesta de cambios a la política de privacidad (versión 1.1.0)
estado: borrador
depende_de: [legal-politica-de-privacidad, RF-13, RF-17]
---

# Propuesta de cambios a la política de privacidad (1.1.0)

> **Para el abogado. No está publicada.** La pide [RF-13](../03-requerimientos/RF-13.md): la encuesta de satisfacción, la conformidad al cierre del proyecto y los testimonios con permiso. Es una versión **menor** ([RF-17](../03-requerimientos/RF-17.md) CA-02): se publica con al menos 15 días de aviso por correo a todos los clientes. Mientras no se publique, la plataforma no ofrece la casilla de testimonio. La encuesta y la conformidad funcionan igual. Criterio del equipo: la opción más favorable al titular y legítima. La última columna dice qué hay que verificar.

## Cambios sobre la versión 1.0.0

| Sección | Cambio propuesto | Verificar |
|---|---|---|
| Qué datos tratamos | Nueva fila **Evaluaciones**: «Tu conformidad al cierre del proyecto (o que no respondiste), tus notas de la encuesta de satisfacción, tu comentario y si autorizas publicarlo» | — |
| Para qué los usamos, sin consentimiento | La finalidad 2 queda: «Gestionar reservas, asesorías, cotizaciones, proyectos y entregables, y registrar la conformidad al cerrar un proyecto.» | Que la conformidad entre en la ejecución del contrato (art. 14.5 de la Ley 29733) |
| Para qué los usamos, nueva frase tras la lista | «Si respondes la encuesta de satisfacción, que es opcional, usamos tus respuestas solo para medir y mejorar nuestro servicio. No se publican sin tu permiso.» | Si responder una encuesta opcional basta como consentimiento para esa finalidad, o si hace falta una casilla |
| Para qué los usamos, con consentimiento aparte | Nueva finalidad 10: «Publicar tu comentario de la encuesta como testimonio en nuestra web y redes, con tu nombre artístico (o tu nombre de pila y la inicial de tu apellido). Nunca publicamos tus notas, tu contacto ni tus datos del proyecto.» | Consentimiento previo, informado, expreso e inequívoco (art. 13.5 de la ley y art. 7 del reglamento) |
| Nueva sección **Testimonios** (tras Promociones) | «La casilla de testimonio es opcional, nunca viene marcada y no cambia nada del servicio. La retiras cuando quieras desde tu proyecto o tu perfil: la quitamos de la plataforma al momento y de las redes en un máximo de 10 días hábiles. Una vez retirada, no vuelve a publicarse.» | El plazo de las redes y la irrevocabilidad del retiro |
| Cuánto tiempo los guardamos | Nueva fila **Evaluaciones y conformidad**: «Lo mismo que el proyecto; el comentario publicado, hasta que retires el permiso» | Plazo coherente con ADR-015 |

## Textos de pantalla relacionados (también para el abogado)

- Resumen y casilla de testimonio: [resúmenes para pantallas](resumenes-para-pantallas.md#testimonios).
- Texto de la conformidad del cliente: está en la spec [RF-13-cierre](../07-diseno/pantallas/RF-13-cierre.md). Debe decir que la conformidad no limita sus derechos como consumidor (garantía legal, art. 20 de la Ley 29571).
- Correos de cierre y encuesta: en [avisos](../07-diseno/correos/avisos.md), filas de RF-13.
