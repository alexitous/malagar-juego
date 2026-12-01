import { describe, expect, it } from 'vitest';
import { CHAMBERS, FLOOR, getCave } from './cave';
import { RARITY_NAME, makeItem, rollRarity } from './loot';
import { mulberry32 as mulberry, STREET, HYDRA_LIFE, METEOR_COUNT, METEOR_RADIUS, POISON_DPS, POISON_SLOW, POISON_TIME, SPELLS, Sim, makePillars, tri } from './sim';

const DT = 1 / 60;
function mk(): Sim {
  const s = new Sim(7);
  s.autoSpawn = false;
  s.pillars = [];
  s.bounds = { x: 44, z: 44 }; // campo abierto: los hechizos se prueban sin paredes
  return s;
}
function run(s: Sim, seconds: number, each?: () => void): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) { s.step(DT); each?.(); }
}

describe('bola de fuego', () => {
  it('impacta en la zona elegida, daña y deja un cráter ardiendo', () => {
    const s = mk();
    const e = s.spawnEnemy(1, 0, 10, 1000);
    expect(s.cast(0, 0, 10)).toBe(true);
    run(s, 1.5);
    const ev = s.drainEvents().filter((x) => x.type === 'explosion');
    expect(ev).toHaveLength(1);
    expect(Math.hypot((ev[0] as any).x - 0, (ev[0] as any).z - 10)).toBeLessThan(0.01);
    const crater = s.zones.find((z) => z.kind === 'crater');
    expect(crater).toBeTruthy();
    expect(Math.hypot(crater!.ax, crater!.az - 10)).toBeLessThan(0.01);
    const afterBlast = e.hp;
    expect(afterBlast).toBeLessThan(1000);
    e.x = 0; e.z = 10; // lo mantenemos dentro del cráter
    run(s, 1, () => { e.x = 0; e.z = 10; });
    expect(e.hp).toBeLessThan(afterBlast - 5);
    run(s, 8);
    expect(s.zones.find((z) => z.kind === 'crater')).toBeUndefined();
  });
});

describe('muro de fuego', () => {
  it('avanza en la dirección de lanzamiento y deja rastro de llamas', () => {
    const s = mk();
    const e = s.spawnEnemy(1, 0, 8, 1000);
    expect(s.cast(1, 0, 5)).toBe(true);
    const w = s.walls[0];
    expect(w.dx).toBeCloseTo(0); expect(w.dz).toBeCloseTo(1);
    let last = w.z, trailMid = 0;
    run(s, 1, () => { expect(w.z).toBeGreaterThanOrEqual(last); last = w.z; e.x = 0; e.z = 8; });
    trailMid = s.zones.filter((z) => z.kind === 'trail').length;
    expect(trailMid).toBeGreaterThan(3);
    run(s, 0.8, () => { e.x = 0; e.z = 8; });
    const trail = s.zones.filter((z) => z.kind === 'trail');
    expect(trail.length).toBeGreaterThan(trailMid);
    // el rastro queda detrás del muro, a lo ancho
    for (const z of trail) { expect(z.az).toBeLessThanOrEqual(last + 7); expect(Math.abs(z.ax - z.bx)).toBeCloseTo(6.4); }
    expect(e.hp).toBeLessThan(1000);
    run(s, 2);
    expect(s.walls).toHaveLength(0);
  });
});

describe('tornado de fuego', () => {
  it('avanza haciendo zigzag', () => {
    expect(tri(0)).toBeCloseTo(0); expect(tri(0.25)).toBeCloseTo(1); expect(tri(0.75)).toBeCloseTo(-1);
    const s = mk();
    expect(s.cast(2, 0, 5)).toBe(true);
    const t = s.tornados[0];
    let minX = 0, maxX = 0, lastZ = t.z, flips = 0, prevSign = 0;
    let prevX = t.x;
    run(s, 6, () => {
      if (!s.tornados.length) return;
      minX = Math.min(minX, t.x); maxX = Math.max(maxX, t.x);
      expect(t.z).toBeGreaterThanOrEqual(lastZ); lastZ = t.z;
      const sign = Math.sign(t.x - prevX);
      if (sign !== 0 && prevSign !== 0 && sign !== prevSign) flips++;
      if (sign !== 0) prevSign = sign;
      prevX = t.x;
    });
    expect(maxX).toBeGreaterThan(2.5);
    expect(minX).toBeLessThan(-2.5);
    expect(flips).toBeGreaterThanOrEqual(5);
    run(s, 1);
    expect(s.tornados).toHaveLength(0);
  });
});

describe('hidra de fuego', () => {
  it('dura 30 s y sus tres cabezas disparan bolas de fuego', () => {
    expect(HYDRA_LIFE).toBe(30);
    const s = mk();
    const e = s.spawnEnemy(1, 6, 10, 1e6);
    expect(s.cast(3, 0, 10)).toBe(true);
    const h = s.hydras[0];
    expect(h.cds).toHaveLength(3);
    let bolts = 0;
    const seen = new Set<number>();
    run(s, 29.5, () => {
      e.x = 6; e.z = 10;
      for (const q of s.projectiles) if (q.kind === 'hydrabolt' && !seen.has(q.id)) { seen.add(q.id); bolts++; }
    });
    expect(s.hydras).toHaveLength(1);
    expect(bolts).toBeGreaterThan(45);
    expect(h.shots).toBe(bolts);
    expect(e.hp).toBeLessThan(1e6 - 500);
    run(s, 1);
    expect(s.hydras).toHaveLength(0);
  });
  it('no dispara sin enemigos al alcance', () => {
    const s = mk();
    s.spawnEnemy(0, 40, -30, 1e6).speed = 0;
    s.cast(3, 0, 10);
    run(s, 5);
    expect(s.hydras[0].shots).toBe(0);
  });
});

describe('hidra de veneno', () => {
  it('escupe veneno: envenena, frena y deja charcos', () => {
    const s = mk();
    const e = s.spawnEnemy(1, 6, 10, 1e6);
    e.speed = 0;
    expect(s.cast(5, 0, 10)).toBe(true);
    expect(s.hydras[0].venom).toBe(true);
    let bolts = 0, puddles = 0, poisoned = false;
    const seen = new Set<number>();
    run(s, 10, () => {
      for (const q of s.projectiles) if (q.kind === 'venombolt' && !seen.has(q.id)) { seen.add(q.id); bolts++; }
      for (const z of s.zones) if (z.kind === 'poison' && !seen.has(z.id)) { seen.add(z.id); puddles++; }
      if (e.poison > 0) poisoned = true;
      expect(s.projectiles.some((q) => q.kind === 'hydrabolt')).toBe(false);
    });
    expect(bolts).toBeGreaterThan(10);
    expect(puddles).toBeGreaterThan(5);
    expect(poisoned).toBe(true);
  });
  it('el veneno hace daño con el tiempo y frena', () => {
    const s = mk();
    const e = s.spawnEnemy(0, 0, 14, 1000);
    s.player.hp = 1e9; s.player.maxHp = 1e9;
    run(s, 0.5);
    const z0 = e.z, hp0 = e.hp;
    e.poison = POISON_TIME;
    run(s, 1);
    expect(hp0 - e.hp).toBeCloseTo(POISON_DPS, 0);
    expect(z0 - e.z).toBeLessThan(e.speed * 1.0 * POISON_SLOW + 0.05);
    run(s, POISON_TIME);
    expect(e.poison).toBe(0);
  });
});

describe('lluvia de meteoritos', () => {
  it('hace caer los meteoritos dentro de la zona elegida', () => {
    const s = mk();
    const e = s.spawnEnemy(1, 5, 12, 1e6);
    expect(s.cast(4, 5, 12)).toBe(true);
    const hits: { x: number; z: number; t: number }[] = [];
    run(s, 6, () => {
      e.x = 5; e.z = 12;
      for (const ev of s.drainEvents()) if (ev.type === 'explosion' && ev.kind === 'meteor') hits.push({ x: ev.x, z: ev.z, t: s.time });
    });
    expect(hits).toHaveLength(METEOR_COUNT);
    for (const h of hits) expect(Math.hypot(h.x - 5, h.z - 12)).toBeLessThanOrEqual(METEOR_RADIUS);
    expect(hits[hits.length - 1].t - hits[0].t).toBeGreaterThan(3);
    expect(e.hp).toBeLessThan(1e6);
    expect(s.storms).toHaveLength(0);
  });
});

describe('reglas', () => {
  it('el enfriamiento y el maná impiden relanzar', () => {
    const s = mk();
    expect(s.cast(4, 0, 5)).toBe(true);
    expect(s.cast(4, 0, 5)).toBe(false);
    s.cds[4] = 0; s.player.mana = SPELLS[4].mana - 1;
    expect(s.cast(4, 0, 5)).toBe(false);
  });
  it('los enemigos matan al jugador y muerto no lanza', () => {
    const s = mk();
    for (let i = 0; i < 6; i++) s.spawnEnemy(1, 1 + i * 0.1, 1);
    run(s, 20);
    expect(s.player.dead).toBe(true);
    s.cds.fill(0);
    expect(s.cast(0, 0, 5)).toBe(false);
  });
  it('el jugador camina hasta el punto y no sale de la calle', () => {
    const s = mk();
    s.player.target = { x: 3, z: 4 };
    run(s, 2);
    expect(Math.hypot(s.player.x - 3, s.player.z - 4)).toBeLessThan(0.3);
    s.bounds = { ...STREET };
    s.player.moveX = 1; s.player.moveZ = 1;
    run(s, 20);
    expect(s.player.x).toBeLessThanOrEqual(STREET.x + 0.01);
    expect(s.player.z).toBeLessThanOrEqual(STREET.z + 0.01);
  });
  it('la calle: los obstáculos dejan libre el inicio y caen dentro o al borde de la zona jugable', () => {
    const a = makePillars();
    expect(a.length).toBeGreaterThan(5);
    for (const p of a) {
      expect(Math.hypot(p.x, p.z)).toBeGreaterThan(3);
      expect(Math.abs(p.z)).toBeLessThan(STREET.z + 1);
    }
  });
  it('la calle: los enemigos aparecen dentro de la zona jugable', () => {
    const s = new Sim(5);
    for (let i = 0; i < 60 * 30; i++) { s.step(DT); s.player.hp = 100; }
    expect(s.enemies.length).toBeGreaterThan(5);
    for (const e of s.enemies) { expect(Math.abs(e.x)).toBeLessThanOrEqual(STREET.x + 0.01); expect(Math.abs(e.z)).toBeLessThanOrEqual(STREET.z + 0.01); }
  });
});

describe('botín', () => {
  it('los enemigos sueltan objetos y se recogen al pasar', () => {
    const s = mk();
    for (let i = 0; i < 40; i++) { const e = s.spawnEnemy(1, 5 + (i % 5), 5, 1); s.damage(e, 10); }
    expect(s.drops.length).toBeGreaterThan(15); // los brutos sueltan ~70 %
    const d = s.drops[0];
    run(s, 0.7);
    s.player.x = d.x; s.player.z = d.z;
    run(s, 0.05);
    expect(s.bag.length + Object.values(s.gear).filter(Boolean).length).toBeGreaterThan(0);
    expect(s.drops.includes(d)).toBe(false);
  });
  it('la rareza sale con las probabilidades esperadas', () => {
    const r = mulberry(3), n = [0, 0, 0, 0];
    for (let i = 0; i < 20000; i++) n[rollRarity(r, false)]++;
    expect(n[3] / 20000).toBeGreaterThan(0.008); expect(n[3] / 20000).toBeLessThan(0.025);
    expect(n[0]).toBeGreaterThan(n[1]); expect(n[1]).toBeGreaterThan(n[2]);
    expect(RARITY_NAME[3]).toBe('Legendario');
  });
  it('equipar suma atributos y cambia el daño, la vida y la recarga', () => {
    const s = mk();
    const it = makeItem(s.rnd, 1, 2, 'weapon');
    it.stats = { power: 50, life: 40, haste: 20 };
    s.bag.push(it);
    expect(s.equip(it.id)).toBe(true);
    expect(s.player.maxHp).toBe(140);
    const e = s.spawnEnemy(0, 10, 0, 1000);
    s.damage(e, 100);
    expect(e.hp).toBeCloseTo(850);
    s.cast(0, 10, 0);
    expect(s.cds[0]).toBeCloseTo(SPELLS[0].cd * 0.8);
    expect(s.unequip('weapon')).toBe(true);
    expect(s.player.maxHp).toBe(100);
  });
  it('las armas legendarias tienen poder y las demás no', () => {
    const s = mk();
    for (let i = 0; i < 30; i++) {
      const it = makeItem(s.rnd, 3, 3);
      expect(it.slot).toBe('weapon'); expect(it.power).toBeTruthy();
      expect(makeItem(s.rnd, 3, 2).power).toBeUndefined();
    }
  });
});

describe('poderes legendarios', () => {
  const armed = (power: any) => { const s = mk(); const it = makeItem(s.rnd, 1, 3, 'weapon', power); s.bag.push(it); s.equip(it.id); s.player.mana = 1e9; s.player.maxMana = 1e9; return s; };
  it('Ascuas Gemelas: la bola de fuego se parte en tres', () => {
    const s = armed('split');
    s.cast(0, 10, 0);
    let frags = 0;
    run(s, 1.2, () => { frags = Math.max(frags, s.projectiles.filter((q) => q.gen === 1).length); });
    expect(frags).toBe(3);
  });
  it('Colmillo de la Tormenta: los disparos de la hidra rebotan', () => {
    const s = armed('chain');
    for (let i = 0; i < 4; i++) { const e = s.spawnEnemy(1, 10 + i * 3, i * 2, 1e6); e.speed = 0; }
    s.cast(3, 4, 0);
    let bounced = false;
    run(s, 5, () => { if (s.projectiles.some((q) => (q.gen ?? 0) > 0)) bounced = true; });
    expect(bounced).toBe(true);
  });
  it('Hoja de la Víbora: el fuego envenena', () => {
    const s = armed('toxic');
    const e = s.spawnEnemy(0, 10, 0, 1e6); e.speed = 0;
    s.cast(0, 10, 0);
    run(s, 1.2);
    expect(e.poison).toBeGreaterThan(0);
  });
  it('Corona del Fénix: onda de fuego al lanzar', () => {
    const s = armed('nova');
    const e = s.spawnEnemy(0, 2, 0, 1000); e.speed = 0;
    s.cast(1, -10, 0); // el muro sale hacia el otro lado
    expect(e.hp).toBeLessThan(1000);
  });
  it('Báculo del Eco: dos tornados en espejo', () => {
    const s = armed('twin');
    s.cast(2, 10, 0);
    expect(s.tornados.length).toBe(2);
    run(s, 0.5);
    expect(s.tornados[0].lat).toBeCloseTo(-s.tornados[1].lat);
  });
  it('Martillo del Cometa: cometa gigante al final de la lluvia', () => {
    const s = armed('comet');
    s.cast(4, 10, 0);
    let big = false;
    run(s, 6, () => { if (s.projectiles.some((q) => q.big)) big = true; });
    expect(big).toBe(true);
  });
});

describe('cueva', () => {
  const cave = getCave();
  it('todas las cámaras son transitables y están conectadas con la entrada', () => {
    cave.updateFlow(0, 5);
    for (const c of CHAMBERS) {
      const k = cave.cellOf(c.x + (c.theme === 'lava' ? -8 : c.theme === 'lago' ? 7 : 0), c.z);
      expect(cave.walk(k), c.name).toBe(true);
      expect(Number.isFinite(cave.flow[k]), c.name).toBe(true);
    }
    expect(cave.typeAt(30, -11)).not.toBe(FLOOR); // el río de lava no se pisa
  });
  it('un enemigo encuentra el camino desde la cámara más lejana rodeando las paredes', () => {
    const s = new Sim(3, cave); s.autoSpawn = false;
    s.player.hp = 1e9; s.player.maxHp = 1e9;
    const e = s.spawnEnemy(0, 28, 21, 1e6); // osario
    let t = 0;
    while (t < 40 && Math.hypot(e.x - s.player.x, e.z - s.player.z) > 2) { s.step(DT); t += DT; expect(cave.dist(e.x, e.z)).toBeGreaterThan(-0.05); }
    expect(t).toBeLessThan(40);
  });
  it('el jugador no atraviesa la roca ni cruza la lava', () => {
    const s = new Sim(1, cave); s.autoSpawn = false;
    s.player.target = { x: 0, z: 40 }; // hacia la pared sur
    run(s, 4);
    expect(cave.dist(s.player.x, s.player.z)).toBeGreaterThan(0.3);
    s.player.x = 22; s.player.z = -11; s.player.target = { x: 40, z: -11 };
    run(s, 4);
    expect(s.player.x).toBeLessThan(30);
  });
  it('los enemigos salen de madrigueras lejos del jugador', () => {
    const s = new Sim(2, cave);
    run(s, 8);
    expect(s.enemies.length).toBeGreaterThan(3);
    for (const e of s.enemies) expect(cave.dist(e.x, e.z)).toBeGreaterThan(0);
  });
});
