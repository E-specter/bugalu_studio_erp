---
id: operacion-autorizar-calendario-google
titulo: Autorizar la cuenta del estudio para el calendario de Google y Meet
estado: aprobado
depende_de: [RF-19, operacion-calendario-google]
---

# Autorizar la cuenta del estudio para el calendario de Google y Meet

Paso a paso para encender [RF-19](../03-requerimientos/RF-19.md). Se hace una sola vez (unos 10 minutos) y lo hace el dueño de la cuenta de Gmail del estudio. El porqué de cada decisión está en [calendario-google](calendario-google.md). Mientras no se termine, la plataforma funciona igual que antes: correos con `.ics` y enlace de Meet pegado a mano.

**Estado (2026-12-06):** la parte A está hecha. La parte B espera a que Google termine de verificar la cuenta del estudio. Retoma desde el paso 7.

Usa un navegador donde solo esté abierta la cuenta del estudio. La plataforma solo crea y edita su propio calendario; el resto de la cuenta no se toca. Los menús de la consola están en inglés.

## A. Crear la app en Google Cloud

1. Entra a <https://console.cloud.google.com> con la cuenta del estudio. En el selector de proyectos, pulsa **New project**, ponle de nombre `bugalu-calendario` y pulsa **Create**. Comprueba que quede seleccionado.
2. Ve a **APIs & Services → Library**, busca **Google Calendar API** y pulsa **Enable**.
3. Ve a **Google Auth Platform → Get started**:
   - App name: `Bugalú Plataforma`, sin la palabra «Google».
   - User support email: la cuenta del estudio.
   - Audience: **External**.
   - Contact information: la cuenta del estudio.
   - Acepta la política y pulsa **Create**.
4. Ve a **Data Access → Add or remove scopes**. Pega `https://www.googleapis.com/auth/calendar.app.created` (en el buscador o en «Manually add scopes»), márcalo, pulsa **Update** y luego **Save**.
5. Ve a **Audience → Publish app → Confirm**. Debe quedar «In production». **No** la envíes a verificación: el uso propio, con menos de 100 usuarios, no la necesita.
6. Ve a **Clients → Create client**:
   - Application type: **Desktop app**.
   - Name: `bugalu-calendario-servidor`.
   - Pulsa **Create** y luego **Download JSON**.
   - Guarda el archivo **fuera del repositorio**, por ejemplo en `C:\Users\ASUS 2\Documents\bugalu-calendario.json`.

## B. Autorizar y crear el calendario

7. En una terminal:

   ```bash
   cd "C:/Users/ASUS 2/Documents/projects/bugalu_studio_erp/backend"
   uv run python -m bugalu.herramientas.autorizar_calendario --cliente "C:/Users/ASUS 2/Documents/bugalu-calendario.json"
   ```

   - Se abre el navegador. Si no se abre, copia la dirección que muestra la terminal.
   - Elige la cuenta del estudio.
   - En «Google no ha verificado esta app», pulsa **Advanced** y luego **Go to Bugalú Plataforma (unsafe)**. Es lo esperado en una app propia.
   - Marca el permiso del calendario y pulsa **Continue**.
   - Si pregunta por cuánto tiempo, elige **acceso sin plazo**.
   - Vuelve a la terminal. Debe mostrar 4 líneas `GOOGLE_CALENDARIO_*`.
8. Abre `backend/.env` y reemplaza las 4 líneas vacías `GOOGLE_CALENDARIO_*` por las que mostró la terminal. Guarda el archivo.
   - **Nunca las pegues en un chat, un correo ni git.** El token abre el calendario del estudio, y la herramienta no lo vuelve a mostrar ni lo guarda.
   - Si lo pierdes, repite el paso 7 con `--calendario <ID del calendario>` para no crear otro calendario.
9. En Google Calendar, con la cuenta del estudio, debe aparecer el calendario **«Bugalú · Plataforma»** en la lista de la izquierda.

## C. Encender y comprobar

10. Reinicia la API. La sincronización se enciende sola cuando están las 4 variables.
11. Entra como Administrador a `/app/agenda#calendario-google`: el bloque «Calendario de Google» debe decir que está al día.
12. Confirma una reserva y una asesoría virtual de prueba. Las dos deben aparecer en «Bugalú · Plataforma», y la asesoría con su enlace de Meet. El correo con el enlace llega a los dos invitados. Después cancélalas: los eventos deben desaparecer.
13. Comprueba que la app aparece en la cuenta de Google → **Seguridad → Conexiones con apps y servicios de terceros**.

Si el Meet no se crea en el calendario aparte, repite desde el paso 4 con el permiso `calendar.events.owned` y el calendario `primary` (ver [calendario-google](calendario-google.md#6-procedimiento)).

## Si algo falla

| Síntoma | Causa y arreglo |
|---|---|
| «Access blocked» o «app en pruebas» | Falta el paso 5: publicar la app. |
| `redirect_uri_mismatch` | El cliente no es **Desktop app**: repite el paso 6. |
| La terminal dice que no llegó la autorización a tiempo | Vuelve a correr el paso 7. |
| El bloque de la agenda dice «Pausado» | Se revocó el acceso o caducó el token: repite los pasos 7 y 8 con `--calendario <ID>`. |
| El bloque dice «Apagado» | Falta alguna de las 4 variables en `backend/.env`, o la API no se reinició. |

**Revocar el acceso:** en la cuenta de Google del estudio, **Seguridad → Conexiones con apps y servicios de terceros → Bugalú Plataforma → Quitar acceso**. La plataforma lo detecta, pausa la sincronización y avisa al Administrador.
