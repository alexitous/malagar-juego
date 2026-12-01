// Ventana de equipo (mochila + piezas puestas), avisos de botín y nombres de los objetos del suelo.
import { Item, POWERS, RARITY_COLOR, RARITY_NAME, SLOTS, SLOT_NAME, STAT_KEYS, STAT_LABEL, Stats, StatKey, sumStats } from './loot';
import { drawItem } from './icons';
import { BAG_SIZE, Sim } from './sim';

const $ = (id: string) => document.getElementById(id)!;
const el = (tag: string, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

/** Casilla con el dibujo del objeto y el borde de su rareza. */
function tile(it: Item | null, label = ''): HTMLElement {
  const t = el('div', 'tile');
  if (it) {
    const c = document.createElement('canvas'); c.width = c.height = 96;
    const g = c.getContext('2d')!;
    const bg = g.createRadialGradient(48, 48, 6, 48, 48, 68);
    bg.addColorStop(0, RARITY_COLOR[it.rarity] + '55'); bg.addColorStop(1, '#0c0907');
    g.fillStyle = bg; g.fillRect(0, 0, 96, 96);
    g.save(); g.translate(10, 10); drawItem(g, it.slot, it.look, 76, RARITY_COLOR[it.rarity]); g.restore();
    t.append(c);
    t.style.borderColor = RARITY_COLOR[it.rarity];
    if (it.rarity === 3) t.classList.add('leg');
  } else if (label) t.append(el('span', 'empty', label));
  return t;
}

function fmt(k: StatKey, v: number): string { return STAT_LABEL[k](k === 'regen' ? Math.round(v * 10) / 10 : Math.round(v)); }

export class Inventory {
  open = false;
  private sel: { where: 'bag' | 'gear'; id: number } | null = null;
  private newCount = 0;
  private toastT: { e: HTMLElement; t: number }[] = [];
  private labelEls: HTMLElement[] = [];
  /** Se llama al cambiar el equipo (para guardarlo). */
  onChange: () => void = () => {};

  constructor(private sim: () => Sim) {
    $('invBtn').addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); this.toggle(); });
    $('inv').addEventListener('pointerdown', (e) => e.stopPropagation());
    $('invClose').addEventListener('click', () => this.toggle(false));
  }

  toggle(v = !this.open): void {
    this.open = v;
    $('inv').style.display = v ? 'flex' : 'none';
    if (v) { this.newCount = 0; this.badge(); this.render(); }
  }

  private badge(): void {
    const b = $('invNew');
    b.textContent = String(this.newCount); b.style.display = this.newCount ? 'block' : 'none';
  }

  /** Aviso de objeto recogido. */
  pickup(it: Item, equipped: boolean): void {
    if (!this.open) { this.newCount++; this.badge(); }
    const t = el('div', 'toast' + (it.rarity === 3 ? ' leg' : ''));
    const n = el('b', '', it.name); n.style.color = RARITY_COLOR[it.rarity];
    t.append(n, el('span', '', equipped ? ' · equipado' : ` · ${SLOT_NAME[it.slot].toLowerCase()}`));
    if (it.power) t.append(el('i', '', POWERS[it.power].text));
    $('toasts').prepend(t);
    this.toastT.push({ e: t, t: it.rarity === 3 ? 7 : 4 });
    while ($('toasts').children.length > 5) $('toasts').lastElementChild!.remove();
    if (this.open) this.render();
  }

  message(text: string): void {
    const t = el('div', 'toast', text);
    $('toasts').prepend(t); this.toastT.push({ e: t, t: 3 });
  }

  update(dt: number): void {
    for (const k of this.toastT) {
      k.t -= dt;
      if (k.t < 0.6) k.e.style.opacity = String(Math.max(0, k.t / 0.6));
      if (k.t <= 0) k.e.remove();
    }
    this.toastT = this.toastT.filter((k) => k.t > 0);
  }

  /** Nombres flotando sobre los objetos del suelo cercanos (pos ya en pantalla). */
  labels(list: { x: number; y: number; it: Item }[]): void {
    const box = $('labels');
    // que no se pisen: de abajo arriba, cada nombre sube si choca con uno ya colocado
    list.sort((a, b) => b.y - a.y);
    const placed: { x: number; y: number; w: number }[] = [];
    for (const l of list) {
      const w = l.it.name.length * 6.2 + 12;
      for (let k = 0; k < 8; k++) {
        const hit = placed.find((q) => Math.abs(q.x - l.x) < (q.w + w) / 2 && Math.abs(q.y - l.y) < 17);
        if (!hit) break;
        l.y = hit.y - 17;
      }
      placed.push({ x: l.x, y: l.y, w });
    }
    while (this.labelEls.length < list.length) { const e = el('div', 'lbl'); box.append(e); this.labelEls.push(e); }
    this.labelEls.forEach((e, i) => {
      const l = list[i];
      if (!l) { e.style.display = 'none'; return; }
      e.style.display = 'block';
      if (e.dataset.id !== String(l.it.id)) { e.dataset.id = String(l.it.id); e.textContent = l.it.name; e.style.color = RARITY_COLOR[l.it.rarity]; }
      e.style.transform = `translate(${l.x.toFixed(0)}px,${l.y.toFixed(0)}px) translate(-50%,-100%)`;
    });
  }

  private selected(): Item | null {
    const s = this.sim(), sel = this.sel;
    if (!sel) return null;
    if (sel.where === 'bag') return s.bag.find((it) => it.id === sel.id) ?? null;
    return SLOTS.map((k) => s.gear[k]).find((it) => it?.id === sel.id) ?? null;
  }

  render(): void {
    const s = this.sim();
    const gear = $('invGear'); gear.replaceChildren();
    for (const k of SLOTS) {
      const it = s.gear[k];
      const t = tile(it, SLOT_NAME[k]);
      if (it && this.sel?.id === it.id) t.classList.add('sel');
      t.addEventListener('click', () => { if (it) { this.sel = { where: 'gear', id: it.id }; this.render(); } });
      const w = el('div', 'slotw'); w.append(t, el('small', '', SLOT_NAME[k])); gear.append(w);
    }
    const bag = $('invBag'); bag.replaceChildren();
    for (let i = 0; i < BAG_SIZE; i++) {
      const it = s.bag[i] ?? null;
      const t = tile(it);
      if (it && this.sel?.id === it.id) t.classList.add('sel');
      if (it) t.addEventListener('click', () => { this.sel = { where: 'bag', id: it.id }; this.render(); });
      bag.append(t);
    }
    $('invCount').textContent = `${s.bag.length}/${BAG_SIZE}`;
    const st = s.stats, parts = STAT_KEYS.filter((k) => st[k]).map((k) => fmt(k, st[k]));
    const pw = s.gear.weapon?.power;
    $('invStats').innerHTML = (parts.length ? parts.join(' · ') : 'Sin atributos de equipo') + (pw ? `<br><span class="pw">${POWERS[pw].text}</span>` : '');
    this.detail();
  }

  private detail(): void {
    const s = this.sim(), box = $('invDetail'); box.replaceChildren();
    const it = this.selected();
    if (!it) { box.append(el('p', 'hint', 'Toca un objeto para ver sus atributos.')); return; }
    const h = el('h3', '', it.name); h.style.color = RARITY_COLOR[it.rarity];
    box.append(h, el('div', 'sub', `${RARITY_NAME[it.rarity]} · ${SLOT_NAME[it.slot]} · nivel ${it.level}`));
    // comparación con lo que lleva puesto en ese hueco
    const worn = s.gear[it.slot];
    const inBag = this.sel?.where === 'bag';
    const ul = el('ul');
    for (const k of STAT_KEYS) {
      const v = it.stats[k];
      if (v === undefined) continue;
      ul.append(el('li', '', fmt(k, v)));
    }
    box.append(ul);
    if (it.power) box.append(el('p', 'pw', POWERS[it.power].text));
    if (inBag && worn) {
      const now = sumStats(SLOTS.map((k) => s.gear[k]));
      const then = sumStats(SLOTS.map((k) => (k === it.slot ? it : s.gear[k])));
      const diff: string[] = [];
      for (const k of STAT_KEYS) {
        const d = then[k] - now[k];
        if (Math.abs(d) < 0.05) continue;
        diff.push(`<span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${fmt(k as keyof Stats, Math.abs(d)).replace(/^[+−]/, '')}</span>`);
      }
      const p = el('p', 'cmp'); p.innerHTML = `Frente a <b style="color:${RARITY_COLOR[worn.rarity]}">${worn.name}</b>: ` + (diff.join(' ') || 'igual');
      if (worn.power && worn.power !== it.power) p.innerHTML += `<br><span class="down">▼ pierdes: ${POWERS[worn.power].text}</span>`;
      box.append(p);
    }
    const row = el('div', 'row');
    const btn = (text: string, f: () => boolean, cls = '') => {
      const b = el('button', cls, text);
      b.addEventListener('click', () => { if (f()) { this.onChange(); this.render(); } });
      row.append(b);
    };
    if (inBag) {
      btn('Equipar', () => { const ok = s.equip(it.id); if (ok) this.sel = { where: 'gear', id: it.id }; return ok; });
      btn('Tirar', () => { const ok = s.discard(it.id); this.sel = null; return ok; }, 'bad');
    } else btn('Quitar', () => { const ok = s.unequip(it.slot); if (ok) this.sel = { where: 'bag', id: it.id }; else this.message('La mochila está llena'); return ok; });
    box.append(row);
  }
}
