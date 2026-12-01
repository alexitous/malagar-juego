// Mapa de la cueva: trazado diseñado a mano (cámaras unidas por túneles) sobre una rejilla.
// De la rejilla salen la colisión (campo de distancias), la navegación de los enemigos (campo de flujo hacia el jugador)
// y el relieve que dibuja la vista. Sin three.js: lo usan la simulación y las pruebas.

export const CELL = 0.5;
export const X0 = -54, Z0 = -40, GW = 216, GH = 160;   // x de -54 a 54, z de -40 a 40

/** Tipos de celda. */
export const ROCK = 0, FLOOR = 1, LAVA = 2, WATER = 3, BRIDGE = 4;

export type Theme = 'entrada' | 'cristal' | 'lava' | 'lago' | 'osario' | 'caverna';
export interface Chamber { name: string; theme: Theme; x: number; z: number; rx: number; rz: number }
interface Tunnel { pts: [number, number][]; w: number }
interface Hole { kind: number; pts: [number, number][]; w: number; rx?: number; rz?: number }

/** Cámaras: nombre, tema, centro y radios (m). */
export const CHAMBERS: Chamber[] = [
  { name: 'Boca de la cueva', theme: 'entrada', x: 0, z: 4, rx: 10, rz: 8 },
  { name: 'Gruta de cristal', theme: 'cristal', x: -30, z: -14, rx: 12, rz: 9 },
  { name: 'Río de lava', theme: 'lava', x: 30, z: -12, rx: 14, rz: 10 },
  { name: 'Lago negro', theme: 'lago', x: -32, z: 19, rx: 13, rz: 9 },
  { name: 'Osario', theme: 'osario', x: 28, z: 20, rx: 11, rz: 8 },
  { name: 'Gran caverna', theme: 'caverna', x: 0, z: -25, rx: 15, rz: 9.5 },
];
const TUNNELS: Tunnel[] = [
  { pts: [[-6, 1], [-14, -5], [-22, -10]], w: 2.7 },          // boca → cristal
  { pts: [[7, 1], [15, -4], [19, -9]], w: 2.7 },              // boca → lava
  { pts: [[-6, 8], [-15, 14], [-22, 17]], w: 2.5 },           // boca → lago
  { pts: [[8, 8], [14, 13], [19, 17]], w: 2.5 },              // boca → osario
  { pts: [[0, -3], [1.5, -10], [0, -16]], w: 3 },             // boca → gran caverna
  { pts: [[-21, -20], [-15, -24], [-12, -25]], w: 2.3 },      // cristal → gran caverna
  { pts: [[19, -19], [15, -24], [12, -26]], w: 2.3 },         // lava → gran caverna
  { pts: [[-37, -6], [-40, 2], [-38, 8], [-36, 11]], w: 2.1 }, // cristal → lago (serpentea)
  { pts: [[38, -3], [41, 5], [37, 12], [34, 15]], w: 2.1 },   // lava → osario
  { pts: [[-24, 25], [-12, 32], [0, 33], [12, 32], [21, 26]], w: 2.3 }, // lago → osario por el sur
];
/** Huecos no transitables: río de lava, lago y columnas de roca. */
const HOLES: Hole[] = [
  { kind: LAVA, pts: [[24, -26], [29, -18], [31, -11], [28, -4], [30, 2]], w: 2.8 },
  { kind: WATER, pts: [[-35, 21]], w: 0, rx: 7.5, rz: 4.5 },
  { kind: ROCK, pts: [[-6, -24]], w: 1.4 }, { kind: ROCK, pts: [[6, -24]], w: 1.4 },
  { kind: ROCK, pts: [[0, -30]], w: 1.1 }, { kind: ROCK, pts: [[-10, -20]], w: 0.9 }, { kind: ROCK, pts: [[10, -29]], w: 1 },
  { kind: ROCK, pts: [[-4, 8]], w: 0.8 }, { kind: ROCK, pts: [[-27, -11]], w: 1 }, { kind: ROCK, pts: [[25, 21]], w: 0.9 },
];
/** Puentes de roca sobre la lava. */
const BRIDGES: Tunnel[] = [
  { pts: [[22, -16], [38, -16]], w: 1.6 },
  { pts: [[21, -5], [38, -6]], w: 1.4 },
];
export const PLAYER_START = { x: 0, z: 5 };

/** Ruido de valor 2D suave (determinista). */
function hash(x: number, z: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
export function noise(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x: number, z: number, oct = 3): number {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += a * noise(x * f, z * f); f *= 2.03; a *= 0.5; }
  return s / (1 - Math.pow(0.5, oct));
}

function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const abx = bx - ax, abz = bz - az, l2 = abx * abx + abz * abz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / l2)) : 0;
  return Math.hypot(px - ax - abx * t, pz - az - abz * t);
}
function lineDist(px: number, pz: number, pts: [number, number][]): number {
  if (pts.length === 1) return Math.hypot(px - pts[0][0], pz - pts[0][1]);
  let d = 1e9;
  for (let i = 0; i < pts.length - 1; i++) d = Math.min(d, segDist(px, pz, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]));
  return d;
}

/** Transformada de distancia euclídea exacta (Felzenszwalb) de una rejilla: 0 en las celdas objetivo, INF en las demás. */
function edt(f: Float64Array, w: number, h: number): Float64Array {
  const INF = 1e20, out = new Float64Array(w * h);
  const n = Math.max(w, h), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1), g = new Float64Array(n);
  const pass = (len: number, get: (i: number) => number, set: (i: number, x: number) => void) => {
    for (let i = 0; i < len; i++) g[i] = get(i);
    let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < len; q++) {
      let s = ((g[q] + q * q) - (g[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) { k--; s = ((g[q] + q * q) - (g[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) * (q - v[k]) + g[v[k]]; }
    for (let i = 0; i < len; i++) set(i, d[i]);
  };
  const tmp = new Float64Array(w * h);
  for (let x = 0; x < w; x++) pass(h, (i) => f[i * w + x], (i, val) => { tmp[i * w + x] = val; });
  for (let y = 0; y < h; y++) pass(w, (i) => tmp[y * w + i], (i, val) => { out[y * w + i] = Math.sqrt(val); });
  return out;
}

export interface Light { x: number; y: number; z: number; r: number; g: number; b: number; power: number; range: number; kind: 'torch' | 'crystal' | 'lava' | 'mushroom' | 'ghost' | 'moon' | 'brazier' }
export interface Prop { kind: 'stalagmite' | 'crystal' | 'boulder' | 'mushroom' | 'bones' | 'skull' | 'torch' | 'brazier' | 'column'; x: number; z: number; s: number; rot: number; y?: number }

export class Cave {
  readonly type = new Uint8Array(GW * GH);
  /** Distancia con signo al borde transitable (m): >0 dentro de lo transitable, <0 en roca/lava/agua. */
  readonly sdf = new Float32Array(GW * GH);
  /** Campo de flujo: distancia de camino (m) desde cada celda hasta el jugador. */
  readonly flow = new Float32Array(GW * GH).fill(Infinity);
  private flowCell = -1;
  private heap = new Int32Array(GW * GH * 4);
  private heapKey = new Float32Array(GW * GH * 4);
  lights: Light[] = [];
  props: Prop[] = [];
  /** Madrigueras: puntos de los que salen los enemigos. */
  burrows: { x: number; z: number }[] = [];
  readonly bounds = { x: -X0, z: -Z0 };

  constructor() {
    const walkF = new Float64Array(GW * GH), rockF = new Float64Array(GW * GH);
    for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
      const x = X0 + (i + 0.5) * CELL, z = Z0 + (j + 0.5) * CELL;
      // campo de "dentro": cámaras (elipses) y túneles (tubos), con bordes irregulares
      let f = -1e9;
      for (const c of CHAMBERS) {
        const e = Math.hypot((x - c.x) / c.rx, (z - c.z) / c.rz);
        f = Math.max(f, (1 - e) * Math.min(c.rx, c.rz));
      }
      for (const t of TUNNELS) f = Math.max(f, t.w - lineDist(x, z, t.pts));
      const wob = (fbm(x * 0.18, z * 0.18) - 0.5) * 3.2 + (noise(x * 0.7, z * 0.7) - 0.5) * 0.8;
      let ty = f + wob > 0 ? FLOOR : ROCK;
      if (ty === FLOOR) {
        for (const h of HOLES) {
          const d = h.rx ? (1 - Math.hypot((x - h.pts[0][0]) / h.rx, (z - h.pts[0][1]) / h.rz!)) * Math.min(h.rx, h.rz!) : h.w - lineDist(x, z, h.pts);
          const hw = (noise(x * 0.9 + 7, z * 0.9) - 0.5) * (h.kind === ROCK ? 0.5 : 1.4);
          if (d + hw > 0) ty = h.kind;
        }
        for (const b of BRIDGES) if (b.w - lineDist(x, z, b.pts) + (noise(x * 1.3, z * 1.3) - 0.5) * 0.4 > 0 && ty === LAVA) ty = BRIDGE;
      }
      const k = j * GW + i;
      this.type[k] = ty;
    }
    // quita islas sueltas: solo vale lo conectado con la entrada
    const keep = this.flood(this.cellOf(PLAYER_START.x, PLAYER_START.z));
    for (let k = 0; k < GW * GH; k++) if (this.walk(k) && !keep[k]) this.type[k] = ROCK;
    for (let k = 0; k < GW * GH; k++) { const w = this.walk(k); walkF[k] = w ? 1e20 : 0; rockF[k] = w ? 0 : 1e20; }
    const dOut = edt(walkF, GW, GH), dIn = edt(rockF, GW, GH);
    for (let k = 0; k < GW * GH; k++) this.sdf[k] = (this.walk(k) ? dOut[k] - 0.5 : -(dIn[k] - 0.5)) * CELL;
    this.dress();
  }

  walk(k: number): boolean { const t = this.type[k]; return t === FLOOR || t === BRIDGE; }
  cellOf(x: number, z: number): number {
    const i = Math.max(0, Math.min(GW - 1, Math.floor((x - X0) / CELL))), j = Math.max(0, Math.min(GH - 1, Math.floor((z - Z0) / CELL)));
    return j * GW + i;
  }
  cellX(k: number): number { return X0 + ((k % GW) + 0.5) * CELL; }
  cellZ(k: number): number { return Z0 + (Math.floor(k / GW) + 0.5) * CELL; }
  typeAt(x: number, z: number): number { return this.type[this.cellOf(x, z)]; }

  private flood(start: number): Uint8Array {
    const seen = new Uint8Array(GW * GH), st = [start];
    seen[start] = 1;
    while (st.length) {
      const k = st.pop()!, i = k % GW, j = (k - i) / GW;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a >= GW || b >= GH) continue;
        const n = b * GW + a;
        if (!seen[n] && this.walk(n)) { seen[n] = 1; st.push(n); }
      }
    }
    return seen;
  }

  /** Distancia con signo interpolada (m). */
  dist(x: number, z: number): number {
    const fx = (x - X0) / CELL - 0.5, fz = (z - Z0) / CELL - 0.5;
    const i = Math.max(0, Math.min(GW - 2, Math.floor(fx))), j = Math.max(0, Math.min(GH - 2, Math.floor(fz)));
    const u = Math.max(0, Math.min(1, fx - i)), v = Math.max(0, Math.min(1, fz - j)), k = j * GW + i, s = this.sdf;
    return (s[k] * (1 - u) + s[k + 1] * u) * (1 - v) + (s[k + GW] * (1 - u) + s[k + GW + 1] * u) * v;
  }

  /** Empuja un círculo fuera de la roca (o de la lava y el agua). */
  collide(o: { x: number; z: number }, r: number): void {
    for (let it = 0; it < 3; it++) {
      const d = this.dist(o.x, o.z);
      if (d >= r) return;
      const e = 0.15, gx = this.dist(o.x + e, o.z) - this.dist(o.x - e, o.z), gz = this.dist(o.x, o.z + e) - this.dist(o.x, o.z - e);
      const gl = Math.hypot(gx, gz) || 1;
      o.x += (gx / gl) * (r - d); o.z += (gz / gl) * (r - d);
    }
  }

  /** ¿Se ve (y se puede ir en línea recta) de a a b con un cuerpo de radio r? */
  clear(ax: number, az: number, bx: number, bz: number, r: number): boolean {
    const L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L / 0.4);
    for (let s = 1; s < n; s++) { const t = s / n; if (this.dist(ax + (bx - ax) * t, az + (bz - az) * t) < r) return false; }
    return true;
  }

  /** Rehace el campo de flujo hacia (x, z) si el jugador cambió de celda (Dijkstra con 8 vecinos). */
  updateFlow(x: number, z: number): void {
    const start = this.cellOf(x, z);
    if (start === this.flowCell) return;
    this.flowCell = start;
    const F = this.flow; F.fill(Infinity);
    // montículo binario (arrays tipados, sin cierres: esto corre varias veces por segundo)
    const H = this.heap, HK = this.heapKey; let n = 0;
    const sdf = this.sdf, type = this.type;
    const ok = (m: number) => { const t = type[m]; return t === FLOOR || t === BRIDGE; };
    F[start] = 0; H[0] = start; HK[0] = 0; n = 1;
    const DI = [1, -1, 0, 0, 1, 1, -1, -1], DJ = [0, 0, 1, -1, 1, -1, 1, -1], DC = [1, 1, 1, 1, 1.4142, 1.4142, 1.4142, 1.4142];
    while (n > 0) {
      const k = H[0], fk = HK[0];
      n--;
      if (n > 0) { // baja el último desde la raíz
        const lk = H[n], lv = HK[n]; let i = 0;
        for (;;) { const l = 2 * i + 1; if (l >= n) break; const r = l + 1; const m = r < n && HK[r] < HK[l] ? r : l; if (HK[m] >= lv) break; H[i] = H[m]; HK[i] = HK[m]; i = m; }
        H[i] = lk; HK[i] = lv;
      }
      if (fk > F[k]) continue; // entrada vieja
      const i = k % GW, j = (k - i) / GW;
      for (let q = 0; q < 8; q++) {
        const a = i + DI[q], b = j + DJ[q];
        if (a < 0 || b < 0 || a >= GW || b >= GH) continue;
        const m = b * GW + a;
        if (!ok(m)) continue;
        if (q >= 4 && (!ok(j * GW + a) || !ok(b * GW + i))) continue; // sin cortar esquinas
        // cerca de la pared cuesta más: los enemigos van por el centro de los túneles
        const sd = sdf[m];
        const nd = fk + DC[q] * CELL * (sd < 1 ? 3 - 2 * sd : 1);
        if (nd < F[m] && n < H.length) {
          F[m] = nd;
          let c = n++; // sube
          while (c > 0) { const p = (c - 1) >> 1; if (HK[p] <= nd) break; H[c] = H[p]; HK[c] = HK[p]; c = p; }
          H[c] = m; HK[c] = nd;
        }
      }
    }
  }

  /** Dirección (normalizada) por la que un enemigo en (x, z) debe ir hacia el jugador (tx, tz). */
  steer(x: number, z: number, tx: number, tz: number, r: number): [number, number] {
    if (this.clear(x, z, tx, tz, r * 0.9)) { const d = Math.hypot(tx - x, tz - z) || 1; return [(tx - x) / d, (tz - z) / d]; }
    // mira un poco por delante en el campo de flujo: la celda vecina (radio 2) con menor distancia
    const k = this.cellOf(x, z), i = k % GW, j = (k - i) / GW;
    let best = k, bv = this.flow[k];
    for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= GW || b >= GH) continue;
      const m = b * GW + a;
      if (this.flow[m] < bv) { bv = this.flow[m]; best = m; }
    }
    if (best === k) { const d = Math.hypot(tx - x, tz - z) || 1; return [(tx - x) / d, (tz - z) / d]; }
    const dx = this.cellX(best) - x, dz = this.cellZ(best) - z, d = Math.hypot(dx, dz) || 1;
    return [dx / d, dz / d];
  }

  /** Punto transitable más cercano a (x, z) (para colocar hechizos que caen dentro de la roca). */
  nearestWalkable(x: number, z: number, fromX: number, fromZ: number): { x: number; z: number } {
    if (this.dist(x, z) > 0.6) return { x, z };
    const L = Math.hypot(x - fromX, z - fromZ), n = Math.ceil(L / 0.3);
    for (let s = 1; s <= n; s++) {
      const t = 1 - s / n, px = fromX + (x - fromX) * t, pz = fromZ + (z - fromZ) * t;
      if (this.dist(px, pz) > 0.6) return { x: px, z: pz };
    }
    return { x: fromX, z: fromZ };
  }

  /** Altura del relieve (m): 0 en el suelo; las paredes suben y la lava y el lago quedan hundidos. */
  height(x: number, z: number): number {
    const d = this.dist(x, z);
    if (d >= 0) return (noise(x * 1.7, z * 1.7) - 0.5) * 0.06 - Math.max(0, 0.25 - d) * 0;
    const t = this.typeAt(x, z);
    const n1 = fbm(x * 0.35 + 11, z * 0.35, 3), n2 = noise(x * 1.6, z * 1.6);
    if (t === LAVA) return -0.3 * Math.min(1, -d / 1.4) - 0.02;
    if (t === WATER) return -0.4 - Math.min(1.2, -d * 0.5);
    // pared: sube redondeada y con salientes, hasta 4–7 m
    const top = 4.2 + n1 * 3;
    const k = 1 - Math.exp(-(-d) / (0.9 + n1 * 0.9));
    return top * k + (n2 - 0.5) * 0.45 * Math.min(1, -d);
  }

  // ---------------- decoración (determinista) ----------------
  private dress(): void {
    let seed = 12345;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const L = this.lights, P = this.props;
    const chamberOf = (x: number, z: number) => CHAMBERS.find((c) => Math.hypot((x - c.x) / c.rx, (z - c.z) / c.rz) < 1.15);
    // punto pegado a la pared desde (x, z) en dirección a
    const wallFrom = (x: number, z: number, a: number, inset = 0.35) => {
      const dx = Math.cos(a), dz = Math.sin(a);
      for (let s = 0; s < 30; s += 0.25) {
        const px = x + dx * s, pz = z + dz * s;
        if (this.dist(px, pz) < inset) return { x: px, z: pz };
      }
      return null;
    };
    // celdas transitables cerca de la pared, para repartir cosas
    const edge: number[] = [], open: number[] = [];
    for (let k = 0; k < GW * GH; k++) {
      if (!this.walk(k)) continue;
      if (this.sdf[k] < 1.0) edge.push(k); else if (this.sdf[k] > 2.5) open.push(k);
    }
    const pick = (arr: number[]) => arr[Math.floor(rnd() * arr.length)];

    // luz de luna por una grieta del techo en la boca de la cueva
    L.push({ x: 1.5, y: 9, z: 2.5, r: 0.55, g: 0.7, b: 1, power: 16, range: 13, kind: 'moon' });
    for (const c of CHAMBERS) {
      if (c.theme === 'entrada' || c.theme === 'caverna') {
        // antorchas en las paredes
        const n = c.theme === 'caverna' ? 7 : 6;
        for (let i = 0; i < n; i++) {
          const w = wallFrom(c.x, c.z, (i / n) * Math.PI * 2 + 0.3, 0.1);
          if (!w) continue;
          P.push({ kind: 'torch', x: w.x, z: w.z, s: 1, rot: Math.atan2(c.z - w.z, c.x - w.x), y: 2.1 });
          L.push({ x: w.x, y: 2.4, z: w.z, r: 1, g: 0.5, b: 0.18, power: 9, range: 10, kind: 'torch' });
        }
      }
      if (c.theme === 'caverna') {
        for (const [x, z] of [[-6, -20.5], [6, -20.5], [-3.5, -30], [3.5, -30]]) {
          P.push({ kind: 'brazier', x, z, s: 1, rot: 0 });
          L.push({ x, y: 1.6, z, r: 1, g: 0.45, b: 0.12, power: 14, range: 12, kind: 'brazier' });
        }
      }
      if (c.theme === 'cristal') {
        for (let i = 0; i < 16; i++) {
          const w = wallFrom(c.x + (rnd() - 0.5) * 6, c.z + (rnd() - 0.5) * 6, rnd() * Math.PI * 2, -0.2);
          if (!w) continue;
          const s = 0.8 + rnd() * 1.1;
          P.push({ kind: 'crystal', x: w.x, z: w.z, s, rot: rnd() * 6.28 });
          const pur = rnd() < 0.35;
          if (i % 2 === 0) L.push({ x: w.x, y: 1.3 * s, z: w.z, r: pur ? 0.7 : 0.25, g: pur ? 0.3 : 0.6, b: 1, power: 7 * s, range: 9, kind: 'crystal' });
        }
        for (let i = 0; i < 6; i++) { // cristales sueltos en el suelo
          const a = rnd() * 6.28, d = 3 + rnd() * 5, x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d * 0.7;
          if (this.dist(x, z) > 1.5) P.push({ kind: 'crystal', x, z, s: 0.35 + rnd() * 0.35, rot: rnd() * 6.28 });
        }
      }
      if (c.theme === 'lago') {
        for (let i = 0; i < 44; i++) {
          const w = wallFrom(c.x + (rnd() - 0.5) * 14, c.z + (rnd() - 0.5) * 8, rnd() * Math.PI * 2, 0.45);
          if (!w || this.typeAt(w.x, w.z) !== FLOOR) continue;
          P.push({ kind: 'mushroom', x: w.x, z: w.z, s: 0.5 + rnd() * 0.8, rot: rnd() * 6.28 });
          if (i % 3 === 0) L.push({ x: w.x, y: 0.8, z: w.z, r: 0.2, g: 0.9, b: 0.8, power: 4, range: 7, kind: 'mushroom' });
        }
      }
      if (c.theme === 'osario') {
        for (let i = 0; i < 22; i++) {
          const a = rnd() * 6.28, d = rnd() * 0.85, x = c.x + Math.cos(a) * c.rx * d, z = c.z + Math.sin(a) * c.rz * d;
          if (this.dist(x, z) < 0.5) continue;
          P.push({ kind: rnd() < 0.3 ? 'skull' : 'bones', x, z, s: 0.7 + rnd() * 0.6, rot: rnd() * 6.28 });
        }
        for (const [x, z] of [[24, 17], [32, 23], [30, 15]]) {
          P.push({ kind: 'brazier', x, z, s: 0.9, rot: 0 });
          L.push({ x, y: 1.5, z, r: 0.35, g: 1, b: 0.4, power: 11, range: 11, kind: 'ghost' });
        }
      }
    }
    // la lava ilumina sus orillas
    for (let k = 0; k < GW * GH; k += 7) {
      if (this.type[k] !== LAVA || this.sdf[k] < -1.2) continue;
      if (rnd() < 0.5) L.push({ x: this.cellX(k), y: 0.6, z: this.cellZ(k), r: 1, g: 0.35, b: 0.06, power: 3.2, range: 7, kind: 'lava' });
    }
    // antorchas sueltas por los túneles
    for (const t of TUNNELS) {
      const [a, b] = [t.pts[0], t.pts[t.pts.length - 1]];
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      const w = wallFrom(mx, mz, Math.atan2(b[1] - a[1], b[0] - a[0]) + Math.PI / 2, 0.1);
      if (w && !chamberOf(w.x, w.z)) {
        P.push({ kind: 'torch', x: w.x, z: w.z, s: 1, rot: Math.atan2(mz - w.z, mx - w.x), y: 2.1 });
        L.push({ x: w.x, y: 2.4, z: w.z, r: 1, g: 0.5, b: 0.18, power: 8, range: 9, kind: 'torch' });
      }
    }
    // estalagmitas y rocas a lo largo de las paredes, alguna en el centro de las cámaras grandes
    for (let i = 0; i < 260; i++) {
      const k = pick(edge), x = this.cellX(k) + (rnd() - 0.5) * 0.4, z = this.cellZ(k) + (rnd() - 0.5) * 0.4;
      if (Math.hypot(x - PLAYER_START.x, z - PLAYER_START.z) < 3 || this.typeAt(x, z) === BRIDGE) continue;
      const c = chamberOf(x, z);
      if (rnd() < 0.55) P.push({ kind: 'boulder', x, z, s: 0.4 + rnd() * 0.9, rot: rnd() * 6.28 });
      else P.push({ kind: 'stalagmite', x, z, s: 0.5 + rnd() * (c ? 1.4 : 0.8), rot: rnd() * 6.28 });
    }
    for (let i = 0; i < 18; i++) {
      const k = pick(open), x = this.cellX(k), z = this.cellZ(k);
      if (Math.hypot(x - PLAYER_START.x, z - PLAYER_START.z) < 5) continue;
      P.push({ kind: 'stalagmite', x, z, s: 0.35 + rnd() * 0.4, rot: rnd() * 6.28 });
    }
    // columnas de roca (los huecos ROCK sueltos)
    for (const h of HOLES) if (h.kind === ROCK) P.push({ kind: 'column', x: h.pts[0][0], z: h.pts[0][1], s: h.w, rot: rnd() * 6.28 });
    // madrigueras: en el fondo de cada cámara y en los extremos de los túneles largos
    for (const c of CHAMBERS) for (let i = 0; i < 3; i++) {
      const w = wallFrom(c.x, c.z, (i / 3) * Math.PI * 2 + 1, 1.2);
      if (w) this.burrows.push(w);
    }
  }
}

let shared: Cave | null = null;
/** La cueva se genera una sola vez (tarda unos cientos de ms). */
export function getCave(): Cave { return (shared ??= new Cave()); }
/** Cámara en la que está un punto (o null si está en un túnel). */
export function chamberAt(x: number, z: number): Chamber | null {
  return CHAMBERS.find((c) => Math.hypot((x - c.x) / c.rx, (z - c.z) / c.rz) < 1) ?? null;
}
