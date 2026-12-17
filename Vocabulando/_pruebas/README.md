# Pruebas automáticas de Vocabulando

Abren la app en un Chromium real (con [Playwright](https://playwright.dev)) y la usan como tú: pulsan, escriben, cambian la hora, desconectan el servidor…

## Qué cubren

- **Mazo y Crear:** la lista por tramos, el buscador sin acentos, los filtros, el orden, editar o borrar desde la lista y las últimas añadidas de Crear.
- **Pestañas:** Estudiar es la primera, con una insignia que dice cuántas tarjetas tocan; caben en el móvil; la ayuda explica las novedades y el aviso de iPad (sin carpeta, la barra de datos ofrece cargar mazos y guardar una copia; el consejo de «Añadir a pantalla de inicio» vive en la ayuda).
- **Selector de idiomas:** cada idioma reparte sus datos por filas (lo que toca repasar o «al día», y el total de palabras), la racha (la llama con los días, el aro de «Hoy» y el calendario del mes), la meta diaria con el día de gracia, y el desplegable del botón del idioma con los **10 idiomas** (Aweruk va entre el alemán y el griego).
- **Ajustes de estudio** (tras el engranaje de Estudiar): palabras y frases nuevas por día, tarjeta inversa, escribir la respuesta, valoración automática, frases con hueco, dictado y audio automático.
- **Escribir la respuesta:** la corrección con tolerancia (acentos, mayúsculas, artículo, apóstrofo tipográfico `’`), que Intro con el campo vacío haga lo mismo que «No lo sé» (en Palabras, Hueco y Dictado, con valoración automática y a mano, y sin saltar la tarjeta siguiente si se mantiene pulsado), las frases con hueco y el dictado.
- **Valoración de lo escrito:** con la valoración automática, la nota sale sola (fallo o sin respuesta: Otra vez; casi: Difícil; acierto: Fácil, Bien o Difícil según el tiempo que tardes), se puede cambiar sin salir de la tarjeta (botones o J K L Ñ) y «Siguiente» pasa a la que sigue. Con la valoración a mano, la app solo sugiere la nota y la eliges tú.
- **Repasos:** doble pulsación, tope diario de nuevas, deshacer, pausar entradas y las difíciles, el día de estudio de las 4:00 en tres zonas horarias y con el cambio de hora, y la tarjeta inversa.
- **Datos:** el guardado y la carpeta de datos (con una carpeta simulada), la importación (JSON y listas), la exportación, las estadísticas, «En tus otros idiomas» y la sección «Hoy» de Actividad.
- **Importar a otro idioma («+»):** el menú ofrece los idiomas donde la palabra aún no está (Aweruk no recibe entradas: su mazo es de solo lectura), con el formulario rellenado sin guardar y con servicios simulados, y la vuelta al punto de partida.
- **Compatibilidad con Mac y Safari:** que el código no use nada posterior a Safari 15.4, que Cmd o Ctrl con 0-3, J, K, L y el punto no valoren la tarjeta, la copia del portapapeles cuando el moderno la rechaza y una traducción que llega tras salir del idioma. **No se prueba en un Safari real**: eso solo lo puede confirmar un Mac.
- **Pronunciación:** solo con voces de acento europeo, **con voces simuladas** del navegador: lo que se comprueba es qué voz elige la app, no cómo suena.
- **Botón «IPA»:** la transcripción fonética con acento europeo (en inglés, convertida a SSB, el sistema de Geoff Lindsey), **con páginas del Wiktionary simuladas**, escritas a mano a partir de su marcado: no son respuestas reales del servicio.
- **«Modificar lenguas»** (el botón de la pantalla de idiomas): quitar una lengua de toda la suite y recuperarla (la lista, el asistente de tres pasos y que su mazo vuelva tal cual); borrar el mazo con sus salvaguardas (escribir el nombre, marcar la casilla, descargar una copia y la espera de 5 s); la carpeta de datos (cuenta lo del archivo, pide permiso y, si el archivo no se puede borrar, no se quita ni se borra nada); añadir una lengua propia (validación del código y de los nombres, bandera automática y borrado de sus fichas en las otras salas); Aweruk (se quita sin borrar nada); que otra pestaña se entere al instante; y el reparto de las tarjetas en filas.
- **Portada** (el `index.html` de la raíz, abierto desde el disco): no tiene selector de lengua, las cuatro webs se abren sin `#idioma` y cada una pregunta la suya; el botón «Ver lenguas» va abajo del todo (debajo del pie), abre la lista de toda la suite (quitar, recuperar y añadir) y el cambio lo notan Declinario y Mundario; y que cabe en 360 px, también en modo oscuro.
- **Aweruk:** las aprobaciones, las correcciones y los perfiles de Gonzalo y María, también sin conexión, con la API de GitHub simulada.
- **Funcionamiento sin conexión** y el manifiesto de la web.
- **Desplegable de webs** con el logo de cada app (Vocabulando, Conjugario, Declinario y Mundario): solo aparece al abrir los archivos del disco, así que esas pruebas abren `file://` (les basta la carpeta `Vocabulando`: solo comprueban que el menú enlaza con las otras tres webs).

## Cómo ejecutarlas

Hace falta [Node.js](https://nodejs.org) 18 o más. La primera vez:

```bash
cd Vocabulando/_pruebas
npm install
npx playwright install chromium
```

Después, siempre:

```bash
npm test
```

Tardan en torno a minuto y medio. Si todo va bien termina con `TODO OK`; cada fallo sale como `FALLA` con lo que se obtuvo y lo que se esperaba.
Para ejecutar solo las pruebas cuyo nombre contenga un texto: `node run.js deshacer`.

## Qué tocan y qué no

- **Tus datos están a salvo:** usan mazos inventados en el almacenamiento temporal del navegador de pruebas. El servidor propio ni siquiera sirve archivos `.json`.
- **Sin internet:** bloquean todo lo que no sea el servidor local (Wikcionario, Tatoeba, fuentes), así que dan el mismo resultado con o sin conexión.
- `VOC_ROOT=ruta node run.js` prueba otra copia de la carpeta `Vocabulando` (sirve para comprobar que las pruebas detectan un fallo: rompe algo a propósito y deben saltar).

## Añadir una prueba

En `run.js` cada prueba es `test("nombre", async () => { ... })`. `open({...})` abre la app con los mazos y preferencias que le pases
(`seed`, `prefs`, `now` para fijar la hora, `speech` para simular voces, `picker` para simular la carpeta de datos…) y `eq`/`ok` comprueban.
`gen.js` fabrica los mazos de prueba.

Ayudantes que conviene conocer, porque la app cambia de sitio las cosas y las pruebas deben seguirla:

- `open` deja la app en Crear (la app, desde el selector, abre Estudiar): al cambiar de idioma se conserva la pestaña.
- `enterLang(p, "de", "actividad")` entra en un idioma desde las tarjetas del selector y, si quieres, pasa a una pestaña.
- `ajustes(p)` despliega los ajustes de estudio (el engranaje de Estudiar), donde están `#newWords`, `#newSents`, `#typeSw`, `#autoRateSw`, `#clozeSw`, `#dictSw`, `#revSw` y `#autoSpeakSw`.
- `siguiente(p)` espera a que se guarde la respuesta escrita (valorada sola) y pasa a la tarjeta siguiente.
- `at(p, "2026-03-05 12:00:12")` mueve el reloj simulado (hace falta `now` en `open`).
- `await p.clock.install()` justo después de `open` y `await p.clock.runFor(5000)` adelantan los temporizadores de la página sin esperar de verdad: así se prueba la espera de 5 s del último paso de «Modificar lenguas». No se combina con `now`, que simula la hora a su manera.

Cuando cambies la app, cambia la prueba **solo si lo que hace la app ahora es lo correcto**: no cambies una aserción para que pase. Si la prueba tiene razón, lo que hay que arreglar es la app.
