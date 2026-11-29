import * as THREE from 'three';

const NOISE = /* glsl */ `
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<4;i++){ s+=a*noise(p); p*=2.03; a*=.5; } return s; }
`;

/** Todas las partículas del juego en un único Points (una llamada de dibujo). */
export class Particles {
  readonly n: number;
  readonly points: THREE.Points;
  alive = 0;
  private pos: Float32Array; private vel: Float32Array; private age: Float32Array; private life: Float32Array;
  private size: Float32Array; private a01: Float32Array; private kind: Float32Array;
  private cursor = 0;
  private geo = new THREE.BufferGeometry();
  private mat: THREE.ShaderMaterial;

  constructor(n = 5000) {
    this.n = n;
    this.pos = new Float32Array(n * 3); this.vel = new Float32Array(n * 3);
    this.age = new Float32Array(n); this.life = new Float32Array(n).fill(0);
    this.size = new Float32Array(n); this.a01 = new Float32Array(n).fill(1); this.kind = new Float32Array(n);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.geo.setAttribute('aAge', new THREE.BufferAttribute(this.a01, 1));
    this.geo.setAttribute('aKind', new THREE.BufferAttribute(this.kind, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 } },
      vertexShader: /* glsl */ `
        attribute float aSize; attribute float aAge; attribute float aKind; uniform float uScale;
        varying float vAge; varying float vKind;
        void main(){ vAge=aAge; vKind=aKind; vec4 mv=modelViewMatrix*vec4(position,1.);
          gl_Position=projectionMatrix*mv;
          float grow = aKind<0.5 ? (0.6+0.7*sin(min(aAge,1.)*3.1416)) : (1.-aAge*.6);
          gl_PointSize = aAge>=1. ? 0. : aSize*grow*uScale/(-mv.z); }`,
      fragmentShader: /* glsl */ `
        varying float vAge; varying float vKind;
        void main(){ float d=length(gl_PointCoord-.5); float a=smoothstep(.5,.05,d);
          vec3 hot=vec3(1.,.92,.55), mid=vec3(1.,.45,.08), cold=vec3(.55,.06,.02);
          vec3 col = vAge<.35 ? mix(hot,mid,vAge/.35) : mix(mid,cold,(vAge-.35)/.65);
          if(vKind>0.5) col=mix(vec3(1.,.8,.4), vec3(1.,.3,.05), vAge);
          a*= (1.-vAge) * (vKind>0.5 ? 1. : .7);
          gl_FragColor=vec4(col*a, a); }`,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  setScale(v: number): void { this.mat.uniforms.uScale.value = v; }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, kind = 0): void {
    const i = this.cursor; this.cursor = (i + 1) % this.n;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.age[i] = 0; this.life[i] = life; this.size[i] = size; this.kind[i] = kind; this.a01[i] = 0;
  }

  update(dt: number): void {
    let alive = 0;
    const { pos, vel, age, life, a01, kind } = this;
    for (let i = 0; i < this.n; i++) {
      if (life[i] <= 0) continue;
      age[i] += dt;
      if (age[i] >= life[i]) { life[i] = 0; a01[i] = 1; continue; }
      alive++;
      const j = i * 3;
      if (kind[i] > 0.5) vel[j + 1] -= 9 * dt; // las ascuas caen
      pos[j] += vel[j] * dt; pos[j + 1] += vel[j + 1] * dt; pos[j + 2] += vel[j + 2] * dt;
      if (pos[j + 1] < 0.05 && vel[j + 1] < 0) { pos[j + 1] = 0.05; vel[j + 1] *= -0.3; }
      a01[i] = age[i] / life[i];
    }
    this.alive = alive;
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aAge.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
    this.geo.attributes.aKind.needsUpdate = true;
  }
}

export const DECAL = { SCORCH: 0, RING: 1, SHADOW: 2, SHOCK: 3 } as const;

/** Calcos sobre el suelo (quemaduras, avisos, sombras, ondas) en un InstancedMesh. */
export class Decals {
  readonly mesh: THREE.InstancedMesh;
  private params: THREE.InstancedBufferAttribute;
  private count = 0;
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private s = new THREE.Vector3(); private p = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);
  private mat: THREE.ShaderMaterial;

  constructor(readonly cap = 320) {
    const g = new THREE.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    this.params = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.params.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aP', this.params);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec4 aP; varying vec2 vUv; varying vec4 vP;
        void main(){ vUv=uv; vP=aP; gl_Position=projectionMatrix*viewMatrix*modelMatrix*instanceMatrix*vec4(position,1.); }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; varying vec2 vUv; varying vec4 vP; ${NOISE}
        void main(){ vec2 c=vUv-.5; float r=length(c)*2.; float kind=vP.x, fade=vP.y; vec3 col; float a;
          if(kind<.5){
            float n=noise(c*9.+vP.z*17.); float n2=fbm(c*16.+vec2(vP.z*9., uTime*.35));
            float edge=smoothstep(1.,.5,r+(n-.5)*.4);
            float glow=smoothstep(.5,.72,n2)*edge*(.65+.35*sin(uTime*4.+vP.z*30.+n*6.))*smoothstep(0.,.35,fade);
            float rim=smoothstep(.2,0.,abs(r-.62+(n-.5)*.3))*smoothstep(0.,.5,fade)*.6*vP.w;
            col=mix(vec3(.012,.01,.009), vec3(1.5,.32,.03), clamp(glow*.8+rim,0.,1.)); a=edge*mix(.6,.92,vP.w)*smoothstep(0.,.12,fade);
          } else if(kind<1.5){
            float ring=smoothstep(.1,0.,abs(r-.9)); float fill=smoothstep(1.,0.,r)*.12*step(r,1.);
            col=vec3(1.6,.35,.05); a=(ring*.9+fill)*fade;
          } else if(kind<2.5){ col=vec3(0.); a=smoothstep(1.,.15,r)*.6*fade; }
          else { float ring=smoothstep(.09,0.,abs(r-.88)); col=vec3(1.8,.8,.25); a=ring*fade*.35; }
          gl_FragColor=vec4(col,a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.InstancedMesh(g, this.mat, cap);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  begin(time: number): void { this.count = 0; this.mat.uniforms.uTime.value = time; }

  add(kind: number, x: number, z: number, sx: number, sz: number, yaw: number, fade: number, seed = 0, y = 0.03, rim = 1): void {
    if (this.count >= this.cap) return;
    this.q.setFromAxisAngle(this.up, yaw);
    this.m.compose(this.p.set(x, y, z), this.q, this.s.set(sx, 1, sz));
    this.mesh.setMatrixAt(this.count, this.m);
    this.params.setXYZW(this.count, kind, fade, seed, rim);
    this.count++;
  }

  end(): void {
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.params.needsUpdate = true;
  }
}

/** Lenguas de fuego instanciadas que miran a la cámara (muro de fuego). */
export function flameMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `varying vec2 vUv; varying float vSeed; varying float vA;
      attribute float aAlpha;
      void main(){ vUv=uv; vA=aAlpha; vSeed=instanceMatrix[3].x*1.7+instanceMatrix[3].z*2.3;
        gl_Position=projectionMatrix*viewMatrix*modelMatrix*instanceMatrix*vec4(position,1.); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; varying vec2 vUv; varying float vSeed; varying float vA; ${NOISE}
      void main(){ vec2 uv=vUv;
        float n=fbm(vec2(uv.x*2.2+vSeed, uv.y*2.4-uTime*2.6+vSeed));
        float n2=fbm(vec2(uv.x*5.+vSeed*3., uv.y*5.-uTime*4.));
        float side=1.-abs(uv.x-.5)*2.;
        float body=(1.-uv.y)*1.1+n*.8+n2*.25-.75+side*.35;
        float f=smoothstep(.3,.8,body)*smoothstep(0.,.05,uv.y)*smoothstep(0.,.35,side);
        vec3 col=mix(vec3(1.,.14,0.), vec3(1.,.85,.35), smoothstep(.5,1.15,body))*1.5;
        gl_FragColor=vec4(col*f*vA, f*vA); }`,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide,
  });
}

/** Embudo del tornado: vetas en espiral, periódicas alrededor del eje. */
export function tornadoMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uAlpha: { value: 1 }, uSeed: { value: 0 } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uAlpha, uSeed; varying vec2 vUv; ${NOISE}
      void main(){ float a=vUv.x*6.2832 + vUv.y*5.;
        vec2 p=vec2(cos(a), sin(a))*1.7 + vec2(uSeed, vUv.y*3.5-uTime*2.2);
        float n=fbm(p*1.6);
        float streak=smoothstep(.42,.7,n);
        float f=streak*(.35+.65*(1.-vUv.y))*smoothstep(0.,.08,vUv.y)*smoothstep(1.,.8,vUv.y);
        vec3 col=mix(vec3(1.,.16,0.), vec3(1.,.8,.3), smoothstep(.55,.85,n))*1.4;
        gl_FragColor=vec4(col*f*uAlpha, f*uAlpha); }`,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide,
  });
}

/** Textura de losas de piedra generada en un canvas. */
export function groundTexture(): THREE.CanvasTexture {
  const S = 512, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = '#3a3836'; g.fillRect(0, 0, S, S);
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const N = 4, T = S / N;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const off = y % 2 ? T / 2 : 0;
    const v = 52 + Math.floor(rnd() * 26);
    g.fillStyle = `rgb(${v + 6},${v + 2},${v})`;
    for (const ox of [0, -S]) g.fillRect(x * T + off + ox + 3, y * T + 3, T - 6, T - 6);
  }
  for (let i = 0; i < 2600; i++) {
    const v = Math.floor(rnd() * 255);
    g.fillStyle = `rgba(${v},${v},${v},${0.03 + rnd() * 0.05})`;
    g.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 3, 1 + rnd() * 3);
  }
  g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1;
  for (let i = 0; i < 26; i++) {
    let x = rnd() * S, y = rnd() * S;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 5; k++) { x += (rnd() - 0.5) * 40; y += (rnd() - 0.5) * 40; g.lineTo(x, y); }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
