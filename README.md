# Malagar — juego de acción tipo Diablo (three.js)

Juego: https://alexitous.github.io/malagar-juego/

Controlas a Malagar con vista cenital, llegan oleadas de enemigos y tienes cinco hechizos de fuego.

## Hechizos
1. **Bola de fuego**: impacta en el punto elegido y deja un cráter ardiendo.
2. **Muro de fuego**: avanza en la dirección de lanzamiento y deja un rastro de llamas.
3. **Tornado de fuego**: avanza en zigzag y atrae a los enemigos cercanos.
4. **Hidra de fuego**: aparece en el punto elegido, dura 30 s y sus tres cabezas disparan bolas de fuego.
5. **Lluvia de meteoritos**: 14 meteoritos caen sobre la zona elegida.

## Controles
Dos vistas, que se cambian con el botón **Vista** o la tecla V: tercera persona (por defecto) y cenital.
- **Tercera persona, móvil**: joystick abajo a la izquierda; arrastra por la pantalla para girar la cámara; toca un hechizo para lanzarlo al enemigo más cercano o toca el suelo para elegir el punto.
- **Tercera persona, PC**: WASD para moverte respecto a la cámara, arrastra con el botón derecho para girarla, rueda para acercar; teclas 1–5 lanzan hacia el cursor; clic derecho o Espacio lanza el hechizo seleccionado.
- **Cenital**: joystick o clic izquierdo para moverte; elige hechizo y toca el suelo (móvil) o teclas 1–5 hacia el cursor (PC).

## Mapa de archivos
- `src/sim.ts`: simulación pura (jugador, enemigos, hechizos, daño). Sin three ni DOM.
- `src/sim.test.ts`: pruebas de cada hechizo y de las reglas.
- `src/view.ts`: escena, personaje con animación por huesos, enemigos y efectos.
- `src/fx.ts`: partículas de fuego y humo, calcos del suelo, halos, lenguas de fuego, explosiones y materiales.
- `src/hydra.ts`: hidra (cuellos en tubo sobre una curva, cabeza esculpida con mandíbula aparte, púas).
- `public/hidra/`: cabeza y mandíbula (`hidra.glb`, 6.900 triángulos) con mapas horneados de color, normales y máscara (AO, lava, incandescente).
- `tools/hidra/`: `sdf.py` esculpe la cabeza como campo de distancias, `bl_bake.py` hornea alta sobre baja en Blender, `tex.py` monta las texturas; `cuello.py` genera la piel repetible de los cuellos; `tools/hidra.mjs` saca capturas de cerca.
- `src/hud.ts`, `src/main.ts`: interfaz, entrada, bucle y ganchos de prueba.
- `tools/shot.mjs`: prueba de humo con Chromium sin GPU; guarda capturas en `shots/`.
- `public/malagar.glb`, `public/sword.glb`: modelo y espada.
- `public/croc.glb`: modelo de los enemigos (Crocodile, 12.000 triángulos, color y normales horneados a 1024). Los dos tipos lo usan: el necrófago a 1,95 m y el bruto a 2,75 m. Se genera con `tools/enemigo/bl_enemy.py` (remallado por vóxeles + reducción + horneado desde el modelo de TRELLIS.2).
- `public/calle/`: escenario (calle de poblado japonés de noche): `calle.glb` (solo geometría, 2 juegos de UV),
  texturas repetidas por material y `luz.webp` (mapa de luz horneado con la luna y los farolillos).
- `src/calle.json`: límites jugables, obstáculos y posiciones de los faroles; lo escribe el script del escenario y lo leen `sim.ts` y `view.ts`.
- `tools/escenario/bl_calle.py`: genera el escenario en Blender (`blender -b -P bl_calle.py -- 2048 64` = tamaño del mapa de luz y muestras);
  `atlas.py` pinta los atlas de rótulos y faroles (hay que ejecutarlo antes: escribe `atlas.json`); `lm.py` convierte el horneado a `luz.webp`; `get.py` baja las texturas de Poly Haven.
- `tools/calle.mjs`: capturas rápidas del escenario sin comprobaciones.

## Créditos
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
