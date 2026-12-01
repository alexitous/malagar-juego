// Botín: objetos que sueltan los enemigos, con rareza, atributos y (las armas legendarias) poderes que cambian los hechizos.

export type Slot = 'weapon' | 'head' | 'chest' | 'hands' | 'feet';
export const SLOTS: Slot[] = ['weapon', 'head', 'chest', 'hands', 'feet'];
export const SLOT_NAME: Record<Slot, string> = { weapon: 'Arma', head: 'Casco', chest: 'Pechera', hands: 'Guantes', feet: 'Botas' };

export type Rarity = 0 | 1 | 2 | 3;
export const RARITY_NAME = ['Común', 'Mágico', 'Raro', 'Legendario'];
export const RARITY_COLOR = ['#c8c8c8', '#5b8cff', '#ffd23a', '#ff8a1a'];

/** Atributos que dan los objetos (todos suman). */
export interface Stats {
  /** % de daño de los hechizos. */ power: number;
  /** Vida máxima. */ life: number;
  /** Maná máximo. */ mana: number;
  /** Maná por segundo. */ regen: number;
  /** % menos de tiempo de recarga. */ haste: number;
  /** % de velocidad al andar. */ speed: number;
  /** % menos de daño recibido. */ armor: number;
}
export type StatKey = keyof Stats;
export const STAT_KEYS: StatKey[] = ['power', 'life', 'mana', 'regen', 'haste', 'speed', 'armor'];
export const STAT_LABEL: Record<StatKey, (v: number) => string> = {
  power: (v) => `+${v}% daño de hechizos`,
  life: (v) => `+${v} vida`,
  mana: (v) => `+${v} maná`,
  regen: (v) => `+${v} maná por segundo`,
  haste: (v) => `−${v}% recarga`,
  speed: (v) => `+${v}% velocidad`,
  armor: (v) => `−${v}% daño recibido`,
};
export const emptyStats = (): Stats => ({ power: 0, life: 0, mana: 0, regen: 0, haste: 0, speed: 0, armor: 0 });
/** Topes para que el equipo no rompa el juego. */
export const STAT_CAP: Partial<Stats> = { haste: 40, armor: 60, speed: 40 };

/** Poderes de las armas legendarias: cada uno cambia cómo funciona un hechizo. */
export type Power = 'split' | 'chain' | 'toxic' | 'nova' | 'twin' | 'comet';
export const POWERS: Record<Power, { weapon: string; text: string }> = {
  split: { weapon: 'Espada de las Ascuas Gemelas', text: 'La bola de fuego se parte en tres bolas más pequeñas al explotar.' },
  chain: { weapon: 'Colmillo de la Tormenta', text: 'Los disparos de las hidras rebotan hasta dos veces a otros enemigos.' },
  toxic: { weapon: 'Hoja de la Víbora', text: 'Todos tus hechizos de fuego también envenenan.' },
  nova: { weapon: 'Filo del Fénix', text: 'Cada hechizo que lanzas suelta una onda de fuego a tu alrededor.' },
  twin: { weapon: 'Sable del Eco', text: 'El tornado sale doble, en espejo, y el muro de fuego es el doble de ancho.' },
  comet: { weapon: 'Espadón del Cometa', text: 'La lluvia de meteoritos termina con un cometa gigante en el centro.' },
};
export const POWER_LIST = Object.keys(POWERS) as Power[];

export interface Item {
  id: number; slot: Slot; rarity: Rarity; name: string; level: number;
  stats: Partial<Stats>;
  power?: Power;
  /** Variante del dibujo (tipo de arma o de pieza). */
  look: number;
}

const BASES: Record<Slot, string[]> = {
  weapon: ['Espada', 'Hoja', 'Sable', 'Espadón'],
  head: ['Capucha', 'Yelmo', 'Corona', 'Máscara'],
  chest: ['Túnica', 'Coraza', 'Manto', 'Cota'],
  hands: ['Guantes', 'Guanteletes', 'Brazales', 'Mitones'],
  feet: ['Botas', 'Grebas', 'Sandalias', 'Escarpes'],
};
const FEM = new Set(['Espada', 'Hoja', 'Capucha', 'Corona', 'Máscara', 'Túnica', 'Coraza', 'Cota', 'Botas', 'Grebas', 'Sandalias']);
const PLURAL = new Set(['Guantes', 'Guanteletes', 'Brazales', 'Mitones', 'Botas', 'Grebas', 'Sandalias', 'Escarpes']);
/** Adjetivos por atributo principal (masculino singular; se concuerdan con el objeto). */
const ADJ: Record<StatKey, string[]> = {
  power: ['ardiente', 'arcano', 'llameante'],
  life: ['robusto', 'vital', 'férreo'],
  mana: ['místico', 'sabio', 'rúnico'],
  regen: ['sereno', 'eterno'],
  haste: ['veloz', 'raudo'],
  speed: ['ligero', 'errante'],
  armor: ['blindado', 'templado', 'pétreo'],
};
function agree(adj: string, base: string): string {
  let a = adj;
  if (FEM.has(base)) a = a.endsWith('o') ? a.slice(0, -1) + 'a' : a;
  if (PLURAL.has(base)) a = /[aeiouáéíóú]$/.test(a) ? a + 's' : a + 'es';
  return a;
}
const SUFFIX = ['del Alba', 'de Ceniza', 'del Abismo', 'de la Hoguera', 'del Rey Caído', 'de Malagar', 'de las Brasas', 'del Ocaso'];

/** Rango de cada atributo a nivel 1 (crece con el nivel). */
const RANGE: Record<StatKey, [number, number]> = {
  power: [4, 10], life: [8, 20], mana: [6, 16], regen: [0.5, 1.5], haste: [3, 7], speed: [3, 7], armor: [3, 8],
};
/** Atributos preferidos por hueco (salen más a menudo). */
const PREF: Record<Slot, StatKey[]> = {
  weapon: ['power', 'power', 'haste', 'mana'],
  head: ['mana', 'regen', 'life', 'armor'],
  chest: ['life', 'armor', 'armor'],
  hands: ['power', 'haste', 'regen'],
  feet: ['speed', 'speed', 'life', 'armor'],
};

let nextItemId = 1;

/** Tira la rareza: los brutos dan mejor botín. */
export function rollRarity(rnd: () => number, brute: boolean): Rarity {
  const r = rnd() * 100;
  const leg = brute ? 6 : 1.5, rare = brute ? 22 : 9, magic = brute ? 45 : 30;
  if (r < leg) return 3;
  if (r < leg + rare) return 2;
  if (r < leg + rare + magic) return 1;
  return 0;
}

export function makeItem(rnd: () => number, level: number, rarity: Rarity, slot?: Slot, power?: Power): Item {
  if (rarity === 3 && !slot) slot = 'weapon'; // las legendarias son armas con poder
  slot ??= SLOTS[Math.floor(rnd() * SLOTS.length)];
  const look = Math.floor(rnd() * 4);
  const base = BASES[slot][look];
  const n = [1, 2, 3, 3][rarity];
  const keys: StatKey[] = [];
  const pool = [...PREF[slot], ...STAT_KEYS];
  while (keys.length < n) {
    const k = pool[Math.floor(rnd() * pool.length)];
    if (!keys.includes(k)) keys.push(k);
  }
  if (slot === 'weapon' && !keys.includes('power')) keys[0] = 'power';
  const mult = (1 + (level - 1) * 0.15) * [1, 1.15, 1.35, 1.6][rarity];
  const stats: Partial<Stats> = {};
  for (const k of keys) {
    const [a, b] = RANGE[k];
    const v = (a + (b - a) * rnd()) * mult * (slot === 'weapon' && k === 'power' ? 1.6 : 1);
    stats[k] = k === 'regen' ? Math.round(v * 10) / 10 : Math.max(1, Math.round(v));
  }
  let name: string;
  if (rarity === 3 && slot === 'weapon') {
    power ??= POWER_LIST[Math.floor(rnd() * POWER_LIST.length)];
    name = POWERS[power].weapon;
  } else {
    power = undefined;
    const adj = ADJ[keys[0]][Math.floor(rnd() * ADJ[keys[0]].length)];
    name = `${base} ${agree(adj, base)}`;
    if (rarity >= 2) name += ' ' + SUFFIX[Math.floor(rnd() * SUFFIX.length)];
  }
  return { id: nextItemId++, slot, rarity, name, level, stats, power, look };
}

/** Suma de atributos del equipo puesto, con topes. */
export function sumStats(items: (Item | null)[]): Stats {
  const s = emptyStats();
  for (const it of items) if (it) for (const k of STAT_KEYS) s[k] += it.stats[k] ?? 0;
  for (const k of STAT_KEYS) { const c = STAT_CAP[k]; if (c !== undefined) s[k] = Math.min(c, s[k]); }
  return s;
}

/** Tras cargar objetos guardados, que los nuevos no repitan id. */
export function restoreIds(items: (Item | null)[]): void {
  for (const it of items) if (it) nextItemId = Math.max(nextItemId, it.id + 1);
}
