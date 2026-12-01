// Iconos de objetos dibujados en canvas: se usan en la mochila y, como atlas, en el suelo.
import type { Slot } from './loot';
import { SLOTS } from './loot';

/** Dibuja el objeto (hueco + variante) centrado en un cuadrado de lado S. */
export function drawItem(g: CanvasRenderingContext2D, slot: Slot, look: number, S: number, glow = '#ffffff'): void {
  g.save();
  g.scale(S / 96, S / 96);
  g.lineJoin = 'round'; g.lineCap = 'round';
  const metal = (y0: number, y1: number) => {
    const gr = g.createLinearGradient(0, y0, 0, y1);
    gr.addColorStop(0, '#f2f2f6'); gr.addColorStop(0.45, '#9aa0ad'); gr.addColorStop(1, '#4a4e58');
    return gr;
  };
  const leather = (y0: number, y1: number) => {
    const gr = g.createLinearGradient(0, y0, 0, y1);
    gr.addColorStop(0, '#b07a48'); gr.addColorStop(1, '#5a3418');
    return gr;
  };
  g.strokeStyle = '#111'; g.lineWidth = 3;
  const shape = (path: () => void, fill: string | CanvasGradient) => { g.beginPath(); path(); g.fillStyle = fill; g.fill(); g.stroke(); };
  if (slot === 'weapon') {
    // hoja en diagonal, guarda y empuñadura; la variante cambia el ancho y la forma
    g.translate(48, 48); g.rotate(-Math.PI / 4);
    const w = [7, 9, 6, 11][look], L = [34, 30, 36, 38][look];
    shape(() => {
      g.moveTo(-w / 2, 10); g.lineTo(-w / 2, -L + (look === 2 ? 0 : 6));
      if (look === 2) g.quadraticCurveTo(-w / 2, -L - 6, w / 2 + 3, -L - 4); else g.lineTo(0, -L - 4);
      g.lineTo(w / 2, -L + 6); g.lineTo(w / 2, 10); g.closePath();
    }, metal(-L, 10));
    g.strokeStyle = glow; g.globalAlpha = 0.7; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, 6); g.lineTo(0, -L + 4); g.stroke(); g.globalAlpha = 1; g.strokeStyle = '#111'; g.lineWidth = 3;
    shape(() => g.rect(-15, 9, 30, 6), '#c89a3a');
    shape(() => g.rect(-3.5, 15, 7, 17), leather(15, 32));
    shape(() => g.arc(0, 35, 5, 0, 7), '#c89a3a');
    g.fillStyle = glow; g.beginPath(); g.arc(0, 12, 3, 0, 7); g.fill();
  } else if (slot === 'head') {
    if (look === 0) shape(() => { g.moveTo(16, 80); g.quadraticCurveTo(14, 14, 48, 12); g.quadraticCurveTo(82, 14, 80, 80); g.quadraticCurveTo(48, 64, 16, 80); }, leather(12, 80));
    else if (look === 2) {
      shape(() => { g.moveTo(18, 70); g.lineTo(18, 36); g.lineTo(30, 50); g.lineTo(40, 26); g.lineTo(48, 46); g.lineTo(56, 26); g.lineTo(66, 50); g.lineTo(78, 36); g.lineTo(78, 70); g.closePath(); }, '#d8a83a');
    } else {
      shape(() => { g.moveTo(18, 74); g.lineTo(18, 46); g.quadraticCurveTo(18, 14, 48, 14); g.quadraticCurveTo(78, 14, 78, 46); g.lineTo(78, 74); g.lineTo(60, 74); g.lineTo(60, 50); g.lineTo(36, 50); g.lineTo(36, 74); g.closePath(); }, metal(14, 74));
      if (look === 3) { g.fillStyle = '#111'; g.fillRect(30, 40, 36, 6); }
      else { g.lineWidth = 3; g.beginPath(); g.moveTo(48, 14); g.lineTo(48, 50); g.stroke(); }
    }
    g.fillStyle = glow; g.beginPath(); g.arc(48, 30, 4, 0, 7); g.fill();
  } else if (slot === 'chest') {
    const fill = look === 0 || look === 2 ? leather(14, 86) : metal(14, 86);
    shape(() => {
      g.moveTo(30, 14); g.lineTo(40, 20); g.lineTo(56, 20); g.lineTo(66, 14); g.lineTo(86, 26); g.lineTo(80, 46); g.lineTo(72, 42);
      g.lineTo(72, 84); g.lineTo(24, 84); g.lineTo(24, 42); g.lineTo(16, 46); g.lineTo(10, 26); g.closePath();
    }, fill);
    g.beginPath(); g.moveTo(48, 22); g.lineTo(48, 84); g.stroke();
    if (look === 3) for (let y = 34; y < 84; y += 10) { g.beginPath(); g.moveTo(26, y); g.lineTo(70, y); g.lineWidth = 1.5; g.stroke(); }
    g.lineWidth = 3;
    g.fillStyle = glow; g.beginPath(); g.arc(48, 40, 4.5, 0, 7); g.fill();
  } else if (slot === 'hands') {
    const fill = look === 1 ? metal(16, 84) : leather(16, 84);
    for (const m of [-1, 1]) {
      g.save(); g.translate(48 + m * 18, 50); g.scale(m, 1);
      shape(() => {
        g.moveTo(-12, 32); g.lineTo(-12, -6); g.lineTo(-10, -24); g.lineTo(-5, -24); g.lineTo(-4, -8); g.lineTo(-2, -30); g.lineTo(3, -30);
        g.lineTo(4, -8); g.lineTo(7, -26); g.lineTo(12, -24); g.lineTo(12, -4); g.lineTo(18, -12); g.lineTo(21, -8); g.lineTo(12, 14); g.lineTo(12, 32); g.closePath();
      }, fill);
      g.fillStyle = look === 2 ? '#c89a3a' : '#3a2a1a'; g.fillRect(-12, 22, 24, 8); g.strokeRect(-12, 22, 24, 8);
      g.restore();
    }
    g.fillStyle = glow; g.beginPath(); g.arc(30, 72, 3.5, 0, 7); g.arc(66, 72, 3.5, 0, 7); g.fill();
  } else {
    const fill = look === 1 || look === 3 ? metal(14, 84) : leather(14, 84);
    for (const m of [-1, 1]) {
      g.save(); g.translate(48 + m * 17, 0);
      shape(() => { g.moveTo(-11, 14); g.lineTo(9, 14); g.lineTo(9, 64); g.lineTo(m > 0 ? 22 : 20, 72); g.lineTo(m > 0 ? 22 : 20, 84); g.lineTo(-12, 84); g.lineTo(-12, 64); g.closePath(); }, fill);
      g.fillStyle = '#2a1a0e'; g.fillRect(-12, 80, 34, 5);
      g.restore();
    }
    g.fillStyle = glow; g.beginPath(); g.arc(31, 30, 3.5, 0, 7); g.arc(65, 30, 3.5, 0, 7); g.fill();
  }
  g.restore();
}

/** Atlas de iconos: columnas = variante (4), filas = hueco (5), celdas de 128 px. */
export function itemAtlas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 640;
  const g = c.getContext('2d')!;
  SLOTS.forEach((slot, r) => {
    for (let k = 0; k < 4; k++) {
      g.save(); g.translate(k * 128 + 16, r * 128 + 16);
      drawItem(g, slot, k, 96, '#fff6d0');
      g.restore();
    }
  });
  return c;
}
