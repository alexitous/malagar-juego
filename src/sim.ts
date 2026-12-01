// Simulación pura del juego: sin three ni DOM, para poder probarla con vitest.

export function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

import calle from './calle.json';

/** Zona jugable de la calle: |x| <= STREET.x y |z| <= STREET.z (la calle corre a lo largo de x). */
export const STREET: { x: number; z: number } = calle.bounds;

export interface SpellDef { id: string; name: string; mana: number; cd: number; range: number }
export const SPELLS: SpellDef[] = [
  { id: 'fireball', name: 'Bola de fuego', mana: 6, cd: 0.45, range: 22 },
  { id: 'wall', name: 'Muro de fuego', mana: 18, cd: 3.5, range: 0 },
  { id: 'tornado', name: 'Tornado de fuego', mana: 22, cd: 4.5, range: 0 },
  { id: 'hydra', name: 'Hidra de fuego', mana: 30, cd: 8, range: 20 },
  { id: 'meteors', name: 'Lluvia de meteoritos', mana: 35, cd: 9, range: 24 },
  { id: 'venom', name: 'Hidra de veneno', mana: 30, cd: 8, range: 20 },
];

export const HYDRA_LIFE = 30;
export const HYDRA_INTERVAL = 1.4;
/** Hidra de veneno: escupe más despacio, pero envenena y deja charcos. */
export const VENOM_INTERVAL = 1.7;
/** Veneno: daño por segundo mientras dura, segundos que dura y cuánto frena (multiplica la velocidad). */
export const POISON_DPS = 9, POISON_TIME = 5, POISON_SLOW = 0.6;
export const METEOR_COUNT = 14;
export const METEOR_RADIUS = 6.5;

export interface Pillar { x: number; z: number; r: number; h: number }

/** Obstáculos fijos de la calle (farolas, linternas de piedra, barriles, torii); los genera el script del escenario. */
export function makePillars(): Pillar[] {
  return calle.obstacles.map((o) => ({ x: o.x, z: o.z, r: o.r, h: 1 }));
}

export interface Enemy {
  id: number; kind: 0 | 1; x: number; z: number; yaw: number; radius: number;
  hp: number; maxHp: number; speed: number; dmg: number;
  atkT: number; flash: number; walk: number; dead: boolean; deathT: number;
  /** En este paso: cuerpo a cuerpo con el jugador / avanzando (para elegir animación). */
  atk: boolean; moving: boolean;
  /** Segundos de veneno que le quedan. */
  poison: number;
}
/** Segundos que el cadáver sigue en escena (animación de muerte). */
export const DEATH_TIME = 2.6;
export type ProjKind = 'fireball' | 'hydrabolt' | 'venombolt' | 'meteor';
export interface Projectile {
  id: number; kind: ProjKind; sx: number; sy: number; sz: number; tx: number; tz: number;
  t: number; dur: number; arc: number; r: number; dmg: number; x: number; y: number; z: number;
}
export type ZoneKind = 'crater' | 'trail' | 'meteor' | 'poison';
export interface Zone {
  id: number; kind: ZoneKind; ax: number; az: number; bx: number; bz: number;
  r: number; t: number; life: number; dps: number; seed: number;
}
export interface Wall {
  id: number; x: number; z: number; dx: number; dz: number; dist: number; maxDist: number;
  halfW: number; speed: number; nextTrail: number;
}
export interface Tornado {
  id: number; ox: number; oz: number; dx: number; dz: number; s: number; lat: number;
  t: number; life: number; x: number; z: number;
}
export interface Hydra {
  id: number; x: number; z: number; yaw: number; t: number; life: number; cds: number[]; aims: number[]; shots: number;
  hasTarget: boolean;
  /** Hidra de veneno en vez de fuego. */
  venom: boolean;
}
/** Posición de reposo de la cabeza k de una hidra (la vista le añade balanceo). */
export function hydraHead(h: Hydra, k: number): { x: number; y: number; z: number } {
  // las tres cabezas forman un abanico de cara al objetivo; la central va más alta
  const a = h.aims[k], side = (k - 1) * 1.55;
  return {
    x: h.x + Math.sin(a) * (k === 1 ? 1.7 : 1.2) + Math.cos(a) * side,
    y: k === 1 ? 3.8 : 2.8,
    z: h.z + Math.cos(a) * (k === 1 ? 1.7 : 1.2) - Math.sin(a) * side,
  };
}
export interface Storm { id: number; x: number; z: number; r: number; t: number; dur: number; spawned: number }

export type SimEvent =
  | { type: 'explosion'; x: number; z: number; r: number; kind: ProjKind }
  | { type: 'cast'; spell: number }
  | { type: 'death'; x: number; z: number; kind: number }
  | { type: 'playerHit' };

// Onda triangular con signo: 0 en p=0, +1 en p=0.25, -1 en p=0.75 (periodo 1).
export function tri(p: number): number {
  const q = p + 0.25;
  return 2 * Math.abs(2 * (q - Math.floor(q + 0.5))) - 1;
}

function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const abx = bx - ax, abz = bz - az;
  const l2 = abx * abx + abz * abz;
  let t = l2 > 0 ? ((px - ax) * abx + (pz - az) * abz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

export class Sim {
  rnd: () => number;
  time = 0;
  nextId = 1;
  kills = 0;
  autoSpawn = true;
  spawnT = 1.5;
  pillars: Pillar[];
  bounds = { x: STREET.x, z: STREET.z };
  player = {
    x: 0, z: 0, yaw: 0, hp: 100, maxHp: 100, mana: 100, maxMana: 100,
    moveX: 0, moveZ: 0, target: null as { x: number; z: number } | null,
    moving: false, castT: 0, castDur: 0.4, dead: false, hurt: 0, walk: 0,
  };
  cds = SPELLS.map(() => 0);
  enemies: Enemy[] = [];
  projectiles: Projectile[] = [];
  zones: Zone[] = [];
  walls: Wall[] = [];
  tornados: Tornado[] = [];
  hydras: Hydra[] = [];
  storms: Storm[] = [];
  events: SimEvent[] = [];

  constructor(public seed = 1) {
    this.rnd = mulberry32(seed);
    this.pillars = makePillars();
  }

  drainEvents(): SimEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  spawnEnemy(kind: 0 | 1, x: number, z: number, hp?: number): Enemy {
    const base = kind === 0
      ? { radius: 0.45, hp: 60, speed: 2.7, dmg: 7 }
      : { radius: 0.75, hp: 190, speed: 1.8, dmg: 16 };
    const e: Enemy = {
      id: this.nextId++, kind, x, z, yaw: 0, radius: base.radius, hp: hp ?? base.hp, maxHp: hp ?? base.hp,
      speed: base.speed, dmg: base.dmg, atkT: 0.6, flash: 0, walk: this.rnd() * 6, dead: false, deathT: 0, atk: false, moving: false, poison: 0,
    };
    this.enemies.push(e);
    return e;
  }

  damage(e: Enemy, dmg: number, flash = true): void {
    if (e.dead) return;
    e.hp -= dmg;
    if (flash) e.flash = 0.15;
    if (e.hp <= 0) {
      e.dead = true;
      e.deathT = 0;
      this.kills++;
      this.events.push({ type: 'death', x: e.x, z: e.z, kind: e.kind });
    }
  }

  explode(x: number, z: number, r: number, dmg: number, kind: ProjKind): void {
    for (const e of this.enemies) {
      const d = Math.hypot(e.x - x, e.z - z) - e.radius;
      if (d < r) this.damage(e, dmg * (1 - 0.5 * Math.max(0, d) / r));
    }
    this.events.push({ type: 'explosion', x, z, r, kind });
  }

  addZone(kind: ZoneKind, ax: number, az: number, bx: number, bz: number, r: number, life: number, dps: number): void {
    this.zones.push({ id: this.nextId++, kind, ax, az, bx, bz, r, t: 0, life, dps, seed: this.rnd() });
    if (this.zones.length > 90) this.zones.shift();
  }

  /** Lanza el hechizo i hacia el punto (tx, tz) del suelo. Devuelve false si no se puede. */
  cast(i: number, tx: number, tz: number): boolean {
    const p = this.player;
    const def = SPELLS[i];
    if (!def || p.dead || this.cds[i] > 0 || p.mana < def.mana) return false;
    let dx = tx - p.x, dz = tz - p.z;
    let d = Math.hypot(dx, dz);
    if (d < 0.001) { dx = Math.sin(p.yaw); dz = Math.cos(p.yaw); d = 1; } else { dx /= d; dz /= d; }
    const dist = Math.hypot(tx - p.x, tz - p.z);
    const reach = def.range > 0 ? Math.min(dist, def.range) : dist;
    const px = p.x + dx * reach, pz = p.z + dz * reach;
    p.mana -= def.mana;
    this.cds[i] = def.cd;
    p.yaw = Math.atan2(dx, dz);
    p.castT = p.castDur;
    p.target = null;
    this.events.push({ type: 'cast', spell: i });
    switch (def.id) {
      case 'fireball': {
        const sx = p.x + dx * 0.8, sz = p.z + dz * 0.8;
        const len = Math.max(0.5, Math.hypot(px - sx, pz - sz));
        this.projectiles.push({
          id: this.nextId++, kind: 'fireball', sx, sy: 1.6, sz, tx: px, tz: pz, t: 0, dur: len / 17,
          arc: Math.min(2.2, len * 0.12), r: 3, dmg: 42, x: sx, y: 1.6, z: sz,
        });
        break;
      }
      case 'wall':
        this.walls.push({
          id: this.nextId++, x: p.x + dx * 1.5, z: p.z + dz * 1.5, dx, dz, dist: 0, maxDist: 16,
          halfW: 3.2, speed: 7, nextTrail: 0,
        });
        break;
      case 'tornado':
        this.tornados.push({
          id: this.nextId++, ox: p.x + dx * 1.5, oz: p.z + dz * 1.5, dx, dz, s: 0, lat: 0, t: 0, life: 6.5,
          x: p.x + dx * 1.5, z: p.z + dz * 1.5,
        });
        break;
      case 'hydra':
      case 'venom':
        this.hydras.push({
          id: this.nextId++, x: px, z: pz, yaw: p.yaw + Math.PI, t: 0, life: HYDRA_LIFE, cds: [0.2, 0.65, 1.1],
          aims: [p.yaw + Math.PI, p.yaw + Math.PI, p.yaw + Math.PI], shots: 0, hasTarget: false, venom: def.id === 'venom',
        });
        break;
      case 'meteors':
        this.storms.push({ id: this.nextId++, x: px, z: pz, r: METEOR_RADIUS, t: 0, dur: 4, spawned: 0 });
        break;
    }
    return true;
  }

  private collide(o: { x: number; z: number }, radius: number): void {
    for (const c of this.pillars) {
      const dx = o.x - c.x, dz = o.z - c.z;
      const min = c.r + radius;
      const d2 = dx * dx + dz * dz;
      if (d2 < min * min && d2 > 1e-9) {
        const d = Math.sqrt(d2);
        o.x = c.x + (dx / d) * min;
        o.z = c.z + (dz / d) * min;
      }
    }
    const b = this.bounds;
    o.x = Math.max(-b.x, Math.min(b.x, o.x));
    o.z = Math.max(-b.z, Math.min(b.z, o.z));
  }

  step(dt: number): void {
    this.time += dt;
    const p = this.player;
    for (let i = 0; i < this.cds.length; i++) this.cds[i] = Math.max(0, this.cds[i] - dt);

    // --- jugador ---
    p.moving = false;
    p.hurt = Math.max(0, p.hurt - dt);
    if (!p.dead) {
      p.mana = Math.min(p.maxMana, p.mana + 6 * dt);
      p.hp = Math.min(p.maxHp, p.hp + 1 * dt);
      p.castT = Math.max(0, p.castT - dt);
      let vx = 0, vz = 0;
      const jm = Math.hypot(p.moveX, p.moveZ);
      if (jm > 0.12) {
        vx = p.moveX / Math.max(1, jm); vz = p.moveZ / Math.max(1, jm);
        p.target = null;
      } else if (p.target) {
        const dx = p.target.x - p.x, dz = p.target.z - p.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.15) p.target = null; else { vx = dx / d; vz = dz / d; }
      }
      const sp = Math.hypot(vx, vz);
      if (sp > 0.01 && p.castT <= 0) {
        const speed = 5.5;
        p.x += vx * speed * dt; p.z += vz * speed * dt;
        p.moving = true;
        p.walk += sp * speed * dt;
        let diff = Math.atan2(vx, vz) - p.yaw;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        p.yaw += diff * Math.min(1, dt * 14);
        this.collide(p, 0.5);
      }
    }

    // --- aparición de enemigos ---
    if (this.autoSpawn && !p.dead) {
      this.spawnT -= dt;
      const alive = this.enemies.reduce((n, e) => n + (e.dead ? 0 : 1), 0);
      const want = Math.min(40, 6 + Math.floor(this.time / 10));
      if (this.spawnT <= 0 && alive < want) {
        this.spawnT = 0.7;
        // llegan por la calle, desde uno de los dos extremos, fuera de la vista
        const bd = this.bounds;
        const d = 19 + this.rnd() * 6;
        let x = p.x + (this.rnd() < 0.5 ? -d : d);
        if (Math.abs(x) > bd.x - 1) x = p.x - (x - p.x);
        x = Math.max(-bd.x + 1, Math.min(bd.x - 1, x));
        const z = (this.rnd() * 2 - 1) * (bd.z - 0.8);
        this.spawnEnemy(this.rnd() < 0.2 ? 1 : 0, x, z);
      }
    }

    // --- enemigos ---
    for (const e of this.enemies) {
      e.flash = Math.max(0, e.flash - dt);
      if (e.dead) { e.deathT += dt; e.atk = e.moving = false; continue; }
      if (e.poison > 0) {
        e.poison = Math.max(0, e.poison - dt);
        this.damage(e, POISON_DPS * dt, false);
        if (e.dead) continue;
      }
      const dx = p.x - e.x, dz = p.z - e.z;
      const d = Math.hypot(dx, dz) || 1;
      e.yaw = Math.atan2(dx, dz);
      const reach = e.radius + 1.0;
      e.atk = !p.dead && d <= reach; e.moving = !p.dead && d > reach;
      if (!p.dead && d > reach) {
        const sp = e.speed * (e.poison > 0 ? POISON_SLOW : 1);
        e.x += (dx / d) * sp * dt; e.z += (dz / d) * sp * dt;
        e.walk += sp * dt;
      } else if (!p.dead) {
        e.atkT -= dt;
        if (e.atkT <= 0) {
          e.atkT = 1.0;
          p.hp -= e.dmg; p.hurt = 0.25;
          this.events.push({ type: 'playerHit' });
          if (p.hp <= 0) { p.hp = 0; p.dead = true; p.target = null; }
        }
      }
    }
    for (let i = 0; i < this.enemies.length; i++) {
      const a = this.enemies[i];
      if (a.dead) continue;
      for (let j = i + 1; j < this.enemies.length; j++) {
        const b = this.enemies[j];
        if (b.dead) continue;
        const dx = b.x - a.x, dz = b.z - a.z;
        const min = a.radius + b.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 < min * min && d2 > 1e-9) {
          const d = Math.sqrt(d2), push = (min - d) * 0.5;
          a.x -= (dx / d) * push; a.z -= (dz / d) * push;
          b.x += (dx / d) * push; b.z += (dz / d) * push;
        }
      }
      this.collide(a, a.radius);
    }

    // --- muros de fuego: avanzan y dejan un rastro de llamas ---
    for (const w of this.walls) {
      const adv = w.speed * dt;
      w.x += w.dx * adv; w.z += w.dz * adv; w.dist += adv;
      const px = -w.dz, pz = w.dx;
      for (const e of this.enemies) {
        if (e.dead) continue;
        const rx = e.x - w.x, rz = e.z - w.z;
        const along = rx * w.dx + rz * w.dz, lat = rx * px + rz * pz;
        if (Math.abs(along) < 0.9 + e.radius && Math.abs(lat) < w.halfW + e.radius) this.damage(e, 70 * dt, false);
      }
      while (w.dist >= w.nextTrail) {
        const back = w.dist - w.nextTrail;
        const cx = w.x - w.dx * back, cz = w.z - w.dz * back;
        this.addZone('trail', cx - px * w.halfW, cz - pz * w.halfW, cx + px * w.halfW, cz + pz * w.halfW, 0.8, 4.5, 14);
        w.nextTrail += 1.2;
      }
    }
    this.walls = this.walls.filter((w) => w.dist < w.maxDist && Math.abs(w.x) < this.bounds.x + 6 && Math.abs(w.z) < this.bounds.z + 8);

    // --- tornados: avanzan en zigzag ---
    for (const t of this.tornados) {
      t.t += dt;
      t.s += 5.5 * dt;
      t.lat = 3.2 * tri(t.s / 9);
      t.x = t.ox + t.dx * t.s - t.dz * t.lat;
      t.z = t.oz + t.dz * t.s + t.dx * t.lat;
      for (const e of this.enemies) {
        if (e.dead) continue;
        const dx = t.x - e.x, dz = t.z - e.z;
        const d = Math.hypot(dx, dz);
        if (d < 2.4 + e.radius) this.damage(e, 55 * dt, false);
        else if (d < 5.5) { e.x += (dx / d) * 2.2 * dt; e.z += (dz / d) * 2.2 * dt; }
      }
    }
    this.tornados = this.tornados.filter((t) => t.t < t.life);

    // --- hidras: 3 cabezas que disparan bolas de fuego ---
    for (const h of this.hydras) {
      h.t += dt;
      let best: Enemy | null = null, bd = 17;
      for (const e of this.enemies) {
        if (e.dead) continue;
        // la de veneno prefiere a los que aún no están envenenados (reparte el veneno)
        const d = Math.hypot(e.x - h.x, e.z - h.z) + (h.venom && e.poison > 1.5 ? 6 : 0);
        if (d < bd) { bd = d; best = e; }
      }
      h.hasTarget = !!best;
      if (best) {
        // las cabezas giran hacia el objetivo, no saltan
        const want = Math.atan2(best.x - h.x, best.z - h.z);
        for (let k = 0; k < 3; k++) {
          let d = want - h.aims[k];
          d = Math.atan2(Math.sin(d), Math.cos(d));
          h.aims[k] += Math.max(-7 * dt, Math.min(7 * dt, d));
        }
      }
      if (h.t < 0.8 || h.t > h.life - 0.6) continue;
      for (let k = 0; k < 3; k++) {
        h.cds[k] -= dt;
        if (h.cds[k] > 0) continue;
        if (!best) { h.cds[k] = 0.25; continue; }
        h.cds[k] = h.venom ? VENOM_INTERVAL : HYDRA_INTERVAL;
        h.shots++;
        const m = hydraHead(h, k);
        const len = Math.hypot(best.x - m.x, best.z - m.z);
        this.projectiles.push(h.venom ? {
          // escupitajo: más lento y en parábola, adelantado a donde va el objetivo
          id: this.nextId++, kind: 'venombolt', sx: m.x, sy: m.y, sz: m.z, tx: best.x, tz: best.z, t: 0,
          dur: Math.max(0.2, len / 14), arc: 1.4, r: 1.9, dmg: 8, x: m.x, y: m.y, z: m.z,
        } : {
          id: this.nextId++, kind: 'hydrabolt', sx: m.x, sy: m.y, sz: m.z, tx: best.x, tz: best.z, t: 0,
          dur: Math.max(0.12, len / 20), arc: 0.4, r: 1.6, dmg: 20, x: m.x, y: m.y, z: m.z,
        });
      }
    }
    this.hydras = this.hydras.filter((h) => h.t < h.life);

    // --- lluvias de meteoritos ---
    for (const s of this.storms) {
      s.t += dt;
      while (s.spawned < METEOR_COUNT && s.t >= (s.spawned * s.dur) / METEOR_COUNT) {
        s.spawned++;
        const a = this.rnd() * Math.PI * 2, d = Math.sqrt(this.rnd()) * (s.r - 1);
        const tx = s.x + Math.cos(a) * d, tz = s.z + Math.sin(a) * d;
        this.projectiles.push({
          id: this.nextId++, kind: 'meteor', sx: tx + 7, sy: 26, sz: tz - 5, tx, tz, t: 0, dur: 0.85, arc: 0,
          r: 2.6, dmg: 48, x: tx + 7, y: 26, z: tz - 5,
        });
      }
    }
    this.storms = this.storms.filter((s) => s.t < s.dur + 1);

    // --- proyectiles ---
    for (const q of this.projectiles) {
      q.t += dt;
      const u = Math.min(1, q.t / q.dur);
      q.x = q.sx + (q.tx - q.sx) * u;
      q.z = q.sz + (q.tz - q.sz) * u;
      q.y = q.sy * (1 - u) + q.arc * 4 * u * (1 - u);
      if (u >= 1) {
        this.explode(q.tx, q.tz, q.r, q.dmg, q.kind);
        if (q.kind === 'fireball') this.addZone('crater', q.tx, q.tz, q.tx, q.tz, 2.6, 7, 12);
        else if (q.kind === 'meteor') this.addZone('meteor', q.tx, q.tz, q.tx, q.tz, 1.7, 3.5, 10);
        else if (q.kind === 'venombolt') {
          for (const e of this.enemies) if (!e.dead && Math.hypot(e.x - q.tx, e.z - q.tz) < q.r + e.radius) e.poison = POISON_TIME;
          this.addZone('poison', q.tx, q.tz, q.tx, q.tz, 1.5, 6, 6);
        }
      }
    }
    this.projectiles = this.projectiles.filter((q) => q.t < q.dur);

    // --- zonas ardiendo ---
    for (const z of this.zones) {
      z.t += dt;
      for (const e of this.enemies) {
        if (e.dead) continue;
        if (segDist(e.x, e.z, z.ax, z.az, z.bx, z.bz) < z.r + e.radius * 0.5) {
          this.damage(e, z.dps * dt, false);
          if (z.kind === 'poison') e.poison = Math.max(e.poison, 2); // pisar el charco envenena
        }
      }
    }
    this.zones = this.zones.filter((z) => z.t < z.life);
    this.enemies = this.enemies.filter((e) => !e.dead || e.deathT < DEATH_TIME);
  }
}
