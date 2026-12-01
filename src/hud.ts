import { SPELLS, Sim } from './sim';

const $ = (id: string) => document.getElementById(id)!;

/** Iconos de hechizo dibujados en canvas (sin emojis ni imágenes). */
function drawIcon(c: HTMLCanvasElement, i: number): void {
  c.width = c.height = 96;
  const g = c.getContext('2d')!;
  const venom = i === 5;
  const bg = g.createRadialGradient(48, 52, 4, 48, 48, 60);
  bg.addColorStop(0, venom ? '#1f4a0a' : '#5a1c08'); bg.addColorStop(1, venom ? '#061003' : '#120805');
  g.fillStyle = bg; g.fillRect(0, 0, 96, 96);
  const orb = (x: number, y: number, r: number) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    if (venom) { gr.addColorStop(0, '#f4ffc0'); gr.addColorStop(0.35, '#7aff30'); gr.addColorStop(1, 'rgba(40,200,0,0)'); }
    else { gr.addColorStop(0, '#fff6c0'); gr.addColorStop(0.35, '#ffb030'); gr.addColorStop(1, 'rgba(255,60,0,0)'); }
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  };
  const flame = (x: number, y: number, w: number, h: number) => {
    const gr = g.createLinearGradient(0, y, 0, y - h);
    gr.addColorStop(0, '#ff3a00'); gr.addColorStop(0.6, '#ffb030'); gr.addColorStop(1, '#fff0a0');
    g.fillStyle = gr; g.beginPath();
    g.moveTo(x - w / 2, y); g.quadraticCurveTo(x - w / 2, y - h * 0.5, x, y - h); g.quadraticCurveTo(x + w / 2, y - h * 0.5, x + w / 2, y); g.fill();
  };
  g.lineCap = 'round';
  if (i === 0) {
    g.strokeStyle = '#ff7a20'; g.lineWidth = 7;
    for (const d of [0, 10, -10]) { g.globalAlpha = d ? 0.5 : 1; g.beginPath(); g.moveTo(14, 26 + d); g.lineTo(52, 56 + d * 0.3); g.stroke(); }
    g.globalAlpha = 1; orb(60, 62, 26);
  } else if (i === 1) {
    for (let k = 0; k < 6; k++) flame(13 + k * 14, 80, 18, 44 + (k % 2) * 16);
    g.fillStyle = '#ffb030'; g.beginPath(); g.moveTo(48, 8); g.lineTo(60, 24); g.lineTo(36, 24); g.fill();
  } else if (i === 2) {
    g.strokeStyle = '#ff9a30';
    for (let k = 0; k < 6; k++) { g.lineWidth = 5; g.beginPath(); g.ellipse(48 + Math.sin(k) * 3, 82 - k * 13, 8 + k * 6, 4 + k, 0, 0.4, 5.6); g.stroke(); }
  } else if (i === 3 || i === 5) {
    g.strokeStyle = venom ? '#5ad420' : '#ff8a20'; g.lineWidth = 8;
    for (const [x, y, cx] of [[22, 30, 20], [48, 16, 48], [74, 30, 76]]) {
      g.beginPath(); g.moveTo(48, 88); g.quadraticCurveTo(cx, 62, x, y + 6); g.stroke(); orb(x, y, 13);
    }
    if (venom) { // gotas que caen de las bocas
      g.fillStyle = '#b6ff60';
      for (const [x, y] of [[22, 50], [74, 52], [48, 36], [30, 66]]) { g.beginPath(); g.arc(x, y, 3.2, 0, 7); g.moveTo(x - 3, y - 1); g.lineTo(x, y - 8); g.lineTo(x + 3, y - 1); g.fill(); }
    }
  } else {
    g.strokeStyle = '#ff7a20'; g.lineWidth = 5;
    for (const [x, y] of [[30, 30], [58, 44], [44, 70], [76, 76]]) { g.beginPath(); g.moveTo(x + 16, y - 24); g.lineTo(x, y); g.stroke(); orb(x, y, 11); }
  }
}

export class Hud {
  selected = 0;
  private btns: HTMLElement[] = [];
  private cds: HTMLElement[] = [];
  private hp = $('hp').firstElementChild as HTMLElement;
  private mana = $('mana').firstElementChild as HTMLElement;
  private helpT = 9;
  onRetry: () => void = () => {};
  /** Se pulsa un botón de hechizo (además de quedar seleccionado). */
  onPress: (i: number) => void = () => {};
  onView: () => void = () => {};

  constructor(private sim: () => Sim, touch: boolean) {
    const bar = $('spells');
    SPELLS.forEach((s, i) => {
      const b = document.createElement('div');
      b.className = 'spell'; b.title = s.name; b.dataset.spell = String(i);
      const c = document.createElement('canvas'); drawIcon(c, i);
      const cd = document.createElement('div'); cd.className = 'cd';
      const k = document.createElement('span'); k.className = 'key'; k.textContent = String(i + 1);
      b.append(c, cd, k);
      b.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); this.select(i); this.onPress(i); });
      bar.append(b); this.btns.push(b); this.cds.push(cd);
    });
    this.help(touch, true);
    $('view').addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); this.onView(); });
    $('retry').addEventListener('click', () => this.onRetry());
    $('build').textContent = __BUILD__;
    this.select(0);
  }

  /** Texto de ayuda según el dispositivo y la vista. */
  help(touch: boolean, tp: boolean): void {
    $('help').innerHTML = tp
      ? (touch
        ? 'Joystick abajo a la izquierda para moverte · Arrastra para girar la cámara<br>Toca un hechizo para lanzarlo al enemigo más cercano, o toca el suelo para elegir el punto.'
        : 'WASD: moverte · Arrastra con el botón derecho: girar la cámara · Rueda: acercar<br>Teclas 1–6: lanzar hacia el cursor · Clic derecho o Espacio: hechizo seleccionado · V: cambiar de vista · I: equipo')
      : (touch
        ? 'Joystick en la parte inferior izquierda para moverte.<br>Elige un hechizo y toca el suelo para lanzarlo.'
        : 'Clic izquierdo: moverte · Teclas 1–6: lanzar el hechizo hacia el cursor<br>Clic derecho o Espacio: lanzar el hechizo seleccionado · WASD también mueve · V: cambiar de vista · I: equipo');
    $('help').style.opacity = '1'; this.helpT = 9;
  }

  /** Botón para cambiar de mapa. */
  setMap(name: string, go: () => void): void {
    const b = $('mapBtn'); b.textContent = 'Mapa: ' + name;
    b.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); go(); });
  }

  /** Rótulo al entrar en una zona (se desvanece solo). */
  zone(name: string): void {
    const z = $('zone'); z.textContent = name;
    z.classList.remove('show'); void z.offsetWidth; z.classList.add('show');
  }

  select(i: number): void {
    this.selected = i;
    this.btns.forEach((b, k) => b.classList.toggle('sel', k === i));
    $('name').textContent = SPELLS[i].name;
  }

  update(dt: number, fps: number): void {
    const s = this.sim(), p = s.player;
    this.hp.style.transform = `scaleX(${p.hp / p.maxHp})`;
    this.mana.style.transform = `scaleX(${p.mana / p.maxMana})`;
    $('kills').textContent = String(s.kills);
    $('fps').textContent = fps ? `${fps.toFixed(0)} fps` : '';
    SPELLS.forEach((d, i) => {
      this.cds[i].style.height = `${(s.cds[i] / d.cd) * 100}%`;
      this.btns[i].classList.toggle('nomana', p.mana < d.mana);
    });
    $('hurt').style.opacity = String(Math.min(1, p.hurt * 4));
    if (this.helpT > 0) { this.helpT -= dt; if (this.helpT <= 0) $('help').style.opacity = '0'; }
    const dead = $('dead');
    if (p.dead && dead.style.display !== 'flex') {
      dead.style.display = 'flex';
      $('deadinfo').textContent = `${s.kills} bajas en ${Math.round(s.time)} s`;
    } else if (!p.dead && dead.style.display === 'flex') dead.style.display = 'none';
  }
}

declare const __BUILD__: string;
