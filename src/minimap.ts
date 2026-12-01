// Minimapa de la cueva: se descubre al pasar (niebla de guerra), con el jugador, los enemigos y el botín.
import { BRIDGE, CELL, Cave, FLOOR, GH, GW, LAVA, WATER, X0, Z0, chamberAt } from './cave';
import { RARITY_COLOR } from './loot';
import type { Sim } from './sim';

export class Minimap {
  private base = document.createElement('canvas');
  private seen = new Uint8Array(GW * GH);
  private img: ImageData;
  private t = 0;
  private zone = '';
  /** Se llama al entrar en una cámara con nombre. */
  onZone: (name: string) => void = () => {};

  constructor(private cave: Cave, private el: HTMLCanvasElement) {
    this.base.width = GW; this.base.height = GH;
    this.img = this.base.getContext('2d')!.createImageData(GW, GH);
    el.width = el.height = 300;
    el.style.display = 'block';
  }

  private colorOf(k: number): [number, number, number, number] {
    const t = this.cave.type[k];
    if (t === FLOOR) return [120, 108, 92, 235];
    if (t === BRIDGE) return [150, 128, 96, 235];
    if (t === LAVA) return [255, 96, 20, 255];
    if (t === WATER) return [30, 70, 120, 255];
    // roca: solo el borde junto a lo transitable, para dibujar el contorno
    return this.cave.sdf[k] > -1.2 ? [40, 36, 34, 255] : [0, 0, 0, 0];
  }

  update(dt: number, sim: Sim): void {
    const p = sim.player;
    const z = chamberAt(p.x, p.z)?.name ?? '';
    if (z && z !== this.zone) this.onZone(z);
    if (z) this.zone = z;
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 0.1;
    // descubre lo que hay alrededor (9 m)
    const R = 9 / CELL, ci = Math.floor((p.x - X0) / CELL), cj = Math.floor((p.z - Z0) / CELL);
    const d = this.img.data;
    let dirty = false;
    for (let j = Math.max(0, cj - R); j < Math.min(GH, cj + R); j++) for (let i = Math.max(0, ci - R); i < Math.min(GW, ci + R); i++) {
      const k = j * GW + i;
      if (this.seen[k] || (i - ci) ** 2 + (j - cj) ** 2 > R * R) continue;
      this.seen[k] = 1; dirty = true;
      d.set(this.colorOf(k), k * 4);
    }
    if (dirty) this.base.getContext('2d')!.putImageData(this.img, 0, 0);
    // dibuja una ventana de 64 m centrada en el jugador
    const g = this.el.getContext('2d')!, S = this.el.width, span = 64 / CELL, sc = S / span;
    g.clearRect(0, 0, S, S);
    g.save();
    g.imageSmoothingEnabled = false;
    const ox = ci - span / 2, oy = cj - span / 2;
    g.drawImage(this.base, ox, oy, span, span, 0, 0, S, S);
    const toS = (x: number, z: number): [number, number] => [((x - X0) / CELL - ox) * sc, ((z - Z0) / CELL - oy) * sc];
    for (const dr of sim.drops) {
      const [x, y] = toS(dr.x, dr.z);
      g.fillStyle = RARITY_COLOR[dr.item.rarity]; g.fillRect(x - 4, y - 4, 8, 8);
    }
    g.fillStyle = '#ff3a2a';
    for (const e of sim.enemies) {
      if (e.dead) continue;
      const [x, y] = toS(e.x, e.z);
      if (x < 0 || y < 0 || x > S || y > S) continue;
      g.beginPath(); g.arc(x, y, e.kind ? 6 : 4.5, 0, 7); g.fill();
    }
    const [px, py] = toS(p.x, p.z);
    g.translate(px, py); g.rotate(-p.yaw + Math.PI);
    g.fillStyle = '#ffe0a0'; g.strokeStyle = '#000'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -11); g.lineTo(8, 8); g.lineTo(0, 4); g.lineTo(-8, 8); g.closePath(); g.fill(); g.stroke();
    g.restore();
  }
}
