// Botín en el suelo: icono del objeto flotando (billboard con atlas) y columna de luz del color de la rareza.
import * as THREE from 'three';
import { RARITY_COLOR, SLOTS } from './loot';
import { itemAtlas } from './icons';
import type { Drop } from './sim';

const MAX = 48;

export class LootView {
  readonly group = new THREE.Group();
  private icons: THREE.InstancedMesh;
  private beams: THREE.InstancedMesh;
  private cell = new Float32Array(MAX * 2);
  private m4 = new THREE.Matrix4(); private v = new THREE.Vector3(); private s = new THREE.Vector3(); private q = new THREE.Quaternion();
  private col = new THREE.Color();
  private colors = RARITY_COLOR.map((c) => new THREE.Color(c));

  constructor() {
    const tex = new THREE.CanvasTexture(itemAtlas());
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(this.cell, 2).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { tAtlas: { value: tex } },
      vertexShader: /* glsl */ `attribute vec2 aCell; varying vec2 vUv; varying vec3 vCol;
        void main(){
          vUv=(aCell+vec2(uv.x,1.-uv.y))*vec2(.25,.2); vUv.y=1.-vUv.y; vCol=instanceColor;
          // siempre de cara a la cámara: se coloca el centro y se abre el cuadrado en el espacio de vista
          vec4 c=modelViewMatrix*instanceMatrix*vec4(0.,0.,0.,1.);
          float sc=length(instanceMatrix[0].xyz);
          c.xy+=position.xy*sc;
          gl_Position=projectionMatrix*c; }`,
      fragmentShader: /* glsl */ `uniform sampler2D tAtlas; varying vec2 vUv; varying vec3 vCol;
        void main(){
          vec4 t=texture2D(tAtlas,vUv);
          // contorno del color de la rareza alrededor del dibujo
          float o=0.; for(int i=0;i<8;i++){ float a=float(i)*.785; o=max(o,texture2D(tAtlas,vUv+vec2(cos(a),sin(a))*.006).a); }
          vec3 col=mix(vCol*1.6, t.rgb*1.15, t.a);
          float a=max(t.a,o*.95);
          if(a<.3) discard;
          gl_FragColor=vec4(col,1.); }`,
    });
    this.icons = new THREE.InstancedMesh(geo, mat, MAX);
    this.icons.frustumCulled = false; this.icons.count = 0;
    this.icons.setColorAt(0, this.col.set(1, 1, 1));
    this.icons.renderOrder = 3;

    const bg = new THREE.CylinderGeometry(0.5, 0.5, 1, 12, 1, true).translate(0, 0.5, 0);
    const bm = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `varying float vY; varying vec3 vCol; varying vec3 vN; varying vec3 vV;
        void main(){ vY=position.y; vCol=instanceColor;
          vec4 w=modelMatrix*instanceMatrix*vec4(position,1.);
          vN=normalize(mat3(modelMatrix*instanceMatrix)*normal); vV=normalize(cameraPosition-w.xyz);
          gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: /* glsl */ `uniform float uTime; varying float vY; varying vec3 vCol; varying vec3 vN; varying vec3 vV;
        void main(){
          float edge=pow(1.-abs(dot(vN,vV)),1.5);           // más brillante en el borde: parece un haz de luz
          float fade=(1.-vY)*(1.-vY)*smoothstep(0.,.08,vY);
          float flick=.8+.2*sin(vY*14.-uTime*6.);
          gl_FragColor=vec4(vCol*(.35+edge)*fade*flick*.9,1.); }`,
    });
    this.beams = new THREE.InstancedMesh(bg, bm, MAX);
    this.beams.frustumCulled = false; this.beams.count = 0;
    this.beams.setColorAt(0, this.col.set(1, 1, 1));
    this.group.add(this.beams, this.icons);
  }

  update(drops: Drop[], t: number, glow: (x: number, y: number, z: number, size: number, r: number, g: number, b: number, a: number) => void): void {
    let n = 0;
    (this.beams.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
    for (const d of drops) {
      if (n >= MAX) break;
      const it = d.item, r = it.rarity, c = this.colors[r];
      // al caer salta un poco y luego flota
      const land = Math.min(1, d.t / 0.45);
      const hop = Math.sin(land * Math.PI) * 1.2;
      const y = 0.7 + hop + 0.08 * Math.sin(t * 2.6 + d.id) * land;
      const sc = (0.85 + r * 0.08) * (0.4 + 0.6 * land);
      this.m4.compose(this.v.set(d.x, y, d.z), this.q.identity(), this.s.setScalar(sc));
      this.icons.setMatrixAt(n, this.m4);
      this.icons.setColorAt(n, c);
      this.cell[n * 2] = it.look; this.cell[n * 2 + 1] = SLOTS.indexOf(it.slot);
      const h = [1.2, 2.4, 4, 7][r] * land, w = [0.25, 0.35, 0.45, 0.6][r];
      this.m4.compose(this.v.set(d.x, 0, d.z), this.q.identity(), this.s.set(w, h, w));
      this.beams.setMatrixAt(n, this.m4);
      this.col.copy(c).multiplyScalar([0.35, 0.7, 0.9, 1.3][r]);
      this.beams.setColorAt(n, this.col);
      glow(d.x, 0.4, d.z, [1.6, 2.2, 2.8, 3.8][r], c.r, c.g, c.b, [0.25, 0.35, 0.45, 0.6][r] * land);
      n++;
    }
    this.icons.count = n; this.beams.count = n;
    this.icons.instanceMatrix.needsUpdate = true; this.beams.instanceMatrix.needsUpdate = true;
    if (this.icons.instanceColor) this.icons.instanceColor.needsUpdate = true;
    if (this.beams.instanceColor) this.beams.instanceColor.needsUpdate = true;
    (this.icons.geometry.attributes.aCell as THREE.BufferAttribute).needsUpdate = true;
    this.group.visible = n > 0;
  }
}
