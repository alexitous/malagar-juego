# Malagar — juego de acción tipo Diablo (three.js)

Juego: https://alexitous.github.io/malagar-juego/

Controlas a Malagar con vista cenital, llegan oleadas de enemigos y tienes cinco hechizos de fuego y uno de veneno.

## Hechizos
1. **Bola de fuego**: impacta en el punto elegido y deja un cráter ardiendo.
2. **Muro de fuego**: avanza en la dirección de lanzamiento y deja un rastro de llamas.
3. **Tornado de fuego**: avanza en zigzag y atrae a los enemigos cercanos.
4. **Hidra de fuego**: aparece en el punto elegido, dura 30 s y sus tres cabezas disparan bolas de fuego.
5. **Lluvia de meteoritos**: 14 meteoritos caen sobre la zona elegida.
6. **Hidra de veneno**: como la de fuego (30 s, tres cabezas), pero escupe veneno en parábola: envenena a los que alcanza (9 de daño por segundo durante 5 s y van al 60 % de velocidad) y deja charcos que envenenan a quien los pisa. Prefiere apuntar a los que aún no están envenenados.

### Mapa de la cueva
El botón **Mapa** cambia entre la calle y la cueva (también con `?mapa=cueva`). La última elección se recuerda.
- **Trazado** (`src/cave.ts`), diseñado a mano: seis cámaras unidas por diez túneles con varios bucles, para poder rodear a los enemigos.
  - **Boca de la cueva**: donde empiezas, con un rayo de luna que entra por una grieta del techo.
  - **Gruta de cristal**: cristales azules y morados.
  - **Río de lava**: se cruza por dos puentes de roca.
  - **Lago negro**: setas luminosas en la orilla.
  - **Osario**: huesos, calaveras y braseros de fuego verde.
  - **Gran caverna**: columnas y braseros.
- **Colisión**: los bordes salen irregulares a partir de una rejilla de 0,5 m. Un campo de distancias impide pisar la roca, la lava y el agua.
- **Enemigos**: siguen un campo de flujo (Dijkstra sobre la rejilla, recalculado como mucho 4 veces por segundo) que los lleva por el centro de los túneles. Salen de madrigueras a entre 16 y 48 m de camino del jugador, fuera de la vista.
- **Vista** (`src/caveview.ts`): todo se genera al cargar.
  - El relieve es un campo de alturas con textura de roca y suelo proyectada en tres ejes.
  - Las paredes y rocas sueltas llevan la luz de antorchas, cristales, setas, lava y luna horneada por vértice, con sombras contra el relieve.
  - El techo con estalactitas solo se ve en tercera persona. Desde arriba, lo que tapa al personaje se deshace en un tramado.
  - La lava y el lago son sombreadores animados.
  - La cámara de tercera persona no se mete en la roca.
- Hay un minimapa con niebla de guerra y un rótulo con el nombre de la zona al entrar en cada cámara (`src/minimap.ts`).
- Texturas de Poly Haven (CC0): `cliff_side` para las paredes y `rock_ground_02` para el suelo. `tools/cueva.mjs` saca capturas de cada zona y comprueba el presupuesto de dibujo.

### Botín y equipo
- Los enemigos sueltan objetos al morir: el necrófago un 20 % de las veces y el bruto un 70 %, y el bruto da mejor rareza. Cada objeto cae con una columna de luz del color de su rareza: gris común, azul mágico, amarillo raro, naranja legendario.
- Se recogen al pasar por encima. Si el hueco está vacío, el objeto se equipa solo; si no, va a la mochila (20 plazas).
- **Equipo (I)** abre la ventana con los 5 huecos (arma, casco, pechera, guantes, botas) y la mochila. Al tocar un objeto se ven sus atributos y la comparación con lo que llevas; desde ahí se equipa, se quita o se tira. El juego se detiene mientras la ventana está abierta.
- Atributos: daño de hechizos, vida, maná, maná por segundo, recarga, velocidad y daño recibido. El nivel de los objetos sube con el tiempo de partida.
- El equipo se guarda en el navegador y se conserva al volver a empezar. La hoja de la espada brilla con el color de la rareza del arma.
- **Armas legendarias**: cada una cambia un hechizo:
  - Espada de las Ascuas Gemelas: la bola de fuego se parte en tres al explotar.
  - Colmillo de la Tormenta: los disparos de las hidras rebotan hasta dos veces.
  - Hoja de la Víbora: todo el fuego envenena.
  - Filo del Fénix: cada hechizo suelta una onda de fuego alrededor.
  - Sable del Eco: dos tornados en espejo y un muro el doble de ancho.
  - Espadón del Cometa: la lluvia de meteoritos acaba con un cometa gigante.
- Código: `src/loot.ts` (objetos y tiradas), `src/icons.ts` (dibujos), `src/lootview.ts` (objetos en el suelo), `src/inventory.ts` (ventana, avisos y nombres). `tools/botin.mjs` saca capturas.

## Controles
Dos vistas, que se cambian con el botón **Vista** o la tecla V: tercera persona (por defecto) y cenital.
- **Tercera persona, móvil**: joystick abajo a la izquierda; arrastra por la pantalla para girar la cámara; toca un hechizo para lanzarlo al enemigo más cercano o toca el suelo para elegir el punto.
- **Tercera persona, PC**: WASD para moverte respecto a la cámara, arrastra con el botón derecho para girarla, rueda para acercar; teclas 1–6 lanzan hacia el cursor; clic derecho o Espacio lanza el hechizo seleccionado.
- **Cenital**: joystick o clic izquierdo para moverte; elige hechizo y toca el suelo (móvil) o teclas 1–6 hacia el cursor (PC).

## Mapa de archivos
- `src/sim.ts`: simulación pura (jugador, enemigos, hechizos, daño). Sin three ni DOM.
- `src/sim.test.ts`: pruebas de cada hechizo y de las reglas.
- `src/view.ts`: escena, personaje con animación por huesos, enemigos y efectos.
- `src/fx.ts`: partículas de fuego y humo, calcos del suelo, halos, lenguas de fuego, explosiones y materiales.
- `src/hydra.ts`: hidra (cuellos en tubo sobre una curva, cabeza esculpida con mandíbula aparte, púas).
- `public/hidra/`: cabeza y mandíbula (`hidra.glb`, 6.900 triángulos) con mapas horneados de color, normales y máscara (AO, lava, incandescente).
- `tools/hidra/`: `sdf.py` esculpe la cabeza como campo de distancias, `bl_bake.py` hornea alta sobre baja en Blender, `tex.py` monta las texturas; `cuello.py` genera la piel repetible de los cuellos; `tools/hidra.mjs` saca capturas de cerca. La hidra de veneno usa las mismas mallas con otra paleta en el sombreador; `tools/veneno.mjs` saca sus capturas.
- `src/hud.ts`, `src/main.ts`: interfaz, entrada, bucle y ganchos de prueba.
- Gesto al lanzar: cada hechizo mueve el brazo libre (`GESTURES` en `src/view.ts`): empuje para la bola de fuego, barrido para muro y tornado, brazo en alto y golpe al suelo para las hidras, brazo al cielo para los meteoritos; la palma brilla mientras dura. `tools/brazo.mjs` saca tiras de capturas de cada gesto.
- `tools/shot.mjs`: prueba de humo con Chromium sin GPU; guarda capturas en `shots/`.
- `public/malagar.glb`, `public/sword.glb`: modelo y espada.
- `public/croc.glb`: enemigos (Crocodile): 12.000 triángulos, textura de color de 2048, esqueleto de 22 huesos y 6 animaciones (`idle`, `walk`, `jog`, `attack`, `hit`, `death`). Los dos tipos lo usan: el necrófago a 1,95 m trotando y el bruto a 2,73 m caminando, más rojizo.
- `src/crowd.ts`: al cargar reproduce las animaciones en la CPU y guarda posiciones y normales por fotograma en texturas; todos los enemigos son una sola malla instanciada que elige fotograma en el sombreador (una llamada de dibujo para todos).
- `tools/enemigo/`: cómo se hace `croc.glb` a partir del modelo de TRELLIS.2: `bl_low.py ... voxel` (engrosado + remallado por vóxeles) → `reduce_ml.py` (reducción con pymeshlab) → `bl_low.py` (UV nuevas y color tomado del punto VISIBLE del modelo alto) → `bl_rig.py` (esqueleto, pesos por distancia con el abrigo colgando del tronco, y animaciones reorientadas desde la biblioteca de Quaternius). `tools/enemigo.mjs` saca capturas de cerca.
- `public/calle/`: escenario (calle de poblado japonés de noche): `calle.glb` (solo geometría, 2 juegos de UV),
  texturas repetidas por material y `luz.webp` (mapa de luz horneado con la luna y los farolillos).
- `src/calle.json`: límites jugables, obstáculos y posiciones de los faroles; lo escribe el script del escenario y lo leen `sim.ts` y `view.ts`.
- `tools/escenario/bl_calle.py`: genera el escenario en Blender (`blender -b -P bl_calle.py -- 2048 64` = tamaño del mapa de luz y muestras);
  `atlas.py` pinta los atlas de rótulos y faroles (hay que ejecutarlo antes: escribe `atlas.json`); `lm.py` convierte el horneado a `luz.webp`; `get.py` baja las texturas de Poly Haven.
- `tools/calle.mjs`: capturas rápidas del escenario sin comprobaciones.

## Créditos
Animaciones de los enemigos: Universal Animation Library de [Quaternius](https://quaternius.com) (CC0).
Texturas de madera, yeso, piedra, losa, tierra, teja y bambú: [Poly Haven](https://polyhaven.com) (CC0).
Caligrafía de rótulos, cortinas, estandartes y farolillos: fuentes Yuji Boku y Shippori Mincho (licencia OFL), dibujadas a textura con `tools/escenario/atlas.py`.

## Desarrollo
```
npm ci
npm test          # lógica
npm run build
npm run shot      # prueba de humo sobre dist/ (o `node tools/shot.mjs https://…/` contra la web)
```

## Para agentes
- `?capture` detiene el reloj y desactiva las oleadas; `?shot` oculta la interfaz; `?seed=N` fija la semilla.
- `window.lab`: `ready`, `step(dt, n, render)`, `cast(i, x, z)`, `move(x, z)`, `spawn(kind, x, z, hp)`,
  `reset(seed, oleadas)`, `select(i)`, `camera(modo, yaw, pitch, dist)`, `zoom(k, x, z)` (solo cenital), `screen(x, z)`, `ground(cx, cy)`, `state()`.
- Presupuestos: 5000 partículas de fuego y 700 de humo, 320 calcos, 128 halos, 400 llamas, 48 enemigos por tipo, menos de 40 llamadas de dibujo.
  No subirlos sin medir en un móvil real.
- Los valores de daño, coste y duración están en `SPELLS` y en `Sim.cast` (`src/sim.ts`).
