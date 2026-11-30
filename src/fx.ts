import * as THREE from 'three';

export const NOISE = /* glsl */ `
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<4;i++){ s+=a*noise(p); p*=2.03; a*=.5; } return s; }
`;
const TONE = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>`;

/** Partículas en un único Points. smoke=true: humo oscuro con mezcla normal en vez de fuego aditivo. */
export class Particles {
  readonly points: THREE.Points;
  alive = 0;
  private pos: Float32Array; private vel: Float32Array; private age: Float32Array; private life: Float32Array;
  private size: Float32Array; private a01: Float32Array; private kind: Float32Array;
  private cursor = 0;
  private geo = new THREE.BufferGeometry();
  private mat: THREE.ShaderMaterial;
  private smoke: boolean;

  constructor(readonly n = 5000, smoke = false) {
    this.smoke = smoke;
    this.pos = new Float32Array(n * 3); this.vel = new Float32Array(n * 3);
    this.age = new Float32Array(n); this.life = new Float32Array(n).fill(0);
    this.size = new Float32Array(n); this.a01 = new Float32Array(n).fill(1); this.kind = new Float32Array(n);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.geo.setAttribute('aAge', new THREE.BufferAttribute(this.a01, 1));
    this.geo.setAttribute('aKind', new THREE.BufferAttribute(this.kind, 1));
    const vertexShader = /* glsl */ `
      attribute float aSize; attribute float aAge; attribute float aKind; uniform float uScale;
      varying float vAge; varying float vKind;
      void main(){ vAge=aAge; vKind=aKind; vec4 mv=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*mv;
        float grow = ${smoke ? '(0.7+1.6*aAge)' : '(aKind<0.5 ? (0.6+0.7*sin(min(aAge,1.)*3.1416)) : (1.-aAge*.6))'};
        gl_PointSize = aAge>=1. ? 0. : aSize*grow*uScale/(-mv.z); }`;
    const fragmentShader = smoke ? /* glsl */ `
      varying float vAge; varying float vKind;
      void main(){ float d=length(gl_PointCoord-.5); float a=smoothstep(.5,.1,d);
        vec3 col=mix(vec3(.13,.1,.09), vec3(.07,.07,.075), smoothstep(0.,.5,vAge));
        a*=sin(min(vAge,1.)*3.1416)*.16;
        gl_FragColor=vec4(col,a); }` : /* glsl */ `
      varying float vAge; varying float vKind;
      void main(){ float d=length(gl_PointCoord-.5); float a=smoothstep(.5,.05,d);
        vec3 hot=vec3(1.,.92,.55), mid=vec3(1.,.45,.08), cold=vec3(.55,.06,.02);
        vec3 col = vAge<.35 ? mix(hot,mid,vAge/.35) : mix(mid,cold,(vAge-.35)/.65);
        if(vKind>0.5) col=mix(vec3(1.,.8,.4), vec3(1.,.3,.05), vAge);
        a*= (1.-vAge) * (vKind>0.5 ? 1. : .7);
        gl_FragColor=vec4(col*a, a); }`;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 } }, vertexShader, fragmentShader,
      blending: smoke ? THREE.NormalBlending : THREE.AdditiveBlending, depthWrite: false, transparent: true,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = smoke ? 3 : 5;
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
    const { pos, vel, age, life, a01, kind, smoke } = this;
    const drag = smoke ? Math.exp(-1.6 * dt) : 1;
    for (let i = 0; i < this.n; i++) {
      if (life[i] <= 0) continue;
      age[i] += dt;
      if (age[i] >= life[i]) { life[i] = 0; a01[i] = 1; continue; }
      alive++;
      const j = i * 3;
      if (smoke) { vel[j] *= drag; vel[j + 2] *= drag; vel[j + 1] = vel[j + 1] * drag + 1.4 * dt; }
      else if (kind[i] > 0.5) vel[j + 1] -= 9 * dt; // las ascuas caen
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

export const DECAL = { SCORCH: 0, RING: 1, SHADOW: 2, SHOCK: 3, LAVA: 4, GLOW: 5 } as const;

/** Calcos sobre el suelo (quemaduras, avisos, sombras, ondas, lava) en un InstancedMesh. */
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
            // grietas radiales incandescentes (solo cráteres)
            float ang=atan(c.y,c.x);
            float crack=smoothstep(.16,0.,abs(sin(ang*4.+n*5.+vP.z*20.)))*smoothstep(.95,.3,r)*smoothstep(.04,.25,r);
            crack*=vP.w*smoothstep(0.,.6,fade)*(.7+.3*sin(uTime*5.+r*9.));
            float core=smoothstep(.45,0.,r)*vP.w*smoothstep(.2,1.,fade)*.8;
            col=mix(vec3(.012,.01,.009), vec3(1.6,.36,.03), clamp(glow*.8+rim+crack,0.,1.));
            col=mix(col, vec3(2.,.9,.2), core);
            a=edge*mix(.6,.92,vP.w)*smoothstep(0.,.12,fade);
          } else if(kind<1.5){
            float ring=smoothstep(.1,0.,abs(r-.9)); float fill=smoothstep(1.,0.,r)*.12*step(r,1.);
            col=vec3(1.6,.35,.05); a=(ring*.9+fill)*fade;
          } else if(kind<2.5){ col=vec3(0.); a=smoothstep(1.,.15,r)*.6*fade; }
          else if(kind<3.5){ float ring=smoothstep(.09,0.,abs(r-.88)); col=vec3(1.8,.8,.25); a=ring*fade*.35; }
          else if(kind<4.5){
            float n=fbm(c*7.+vec2(uTime*.16,-uTime*.11)+vP.z*5.);
            float n2=fbm(c*12.-vec2(uTime*.22,uTime*.05)+n*2.2);
            float edge=smoothstep(1.,.62,r+(n-.5)*.55);
            float crust=smoothstep(.44,.6,n2);
            vec3 lava=mix(vec3(1.1,.2,.015), vec3(1.6,.6,.08), smoothstep(.35,.75,n));
            col=mix(lava, vec3(.04,.014,.01), crust*.92);
            col+=vec3(1.,.35,.05)*smoothstep(.12,0.,abs(r-.7+(n-.5)*.4))*.4;
            a=edge*fade;
          } else { col=vec3(1.7,.55,.1); a=pow(max(0.,1.-r),1.7)*fade*.55; }
          gl_FragColor=vec4(col,a);
          ${TONE}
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

/** Instancias con un vec4 de parámetros por instancia; base de halos, llamas y explosiones. */
class Pool {
  readonly mesh: THREE.InstancedMesh;
  protected params: THREE.InstancedBufferAttribute;
  protected count = 0;
  protected m = new THREE.Matrix4(); protected q = new THREE.Quaternion(); protected s = new THREE.Vector3(); protected p = new THREE.Vector3();
  protected mat: THREE.ShaderMaterial;
  constructor(geo: THREE.BufferGeometry, mat: THREE.ShaderMaterial, readonly cap: number, order: number) {
    this.mat = mat;
    this.params = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.params.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aP', this.params);
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.renderOrder = order;
  }
  begin(time: number): void { this.count = 0; this.mat.uniforms.uTime.value = time; }
  protected push(x: number, y: number, z: number, sx: number, sy: number, sz: number, a: number, b: number, c: number, d: number): void {
    if (this.count >= this.cap) return;
    this.m.compose(this.p.set(x, y, z), this.q, this.s.set(sx, sy, sz));
    this.mesh.setMatrixAt(this.count, this.m);
    this.params.setXYZW(this.count, a, b, c, d);
    this.count++;
  }
  end(): void { this.mesh.count = this.count; this.mesh.instanceMatrix.needsUpdate = true; this.params.needsUpdate = true; }
}

/** Halos aditivos que miran a la cámara: dan el resplandor de todo lo que arde. */
export class Glows extends Pool {
  constructor(cap = 128) {
    super(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `attribute vec4 aP; varying vec2 vUv; varying vec4 vP;
        void main(){ vUv=uv; vP=aP; vec4 mv=viewMatrix*modelMatrix*vec4(instanceMatrix[3].xyz,1.);
          mv.xy+=position.xy*length(instanceMatrix[0].xyz); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: /* glsl */ `varying vec2 vUv; varying vec4 vP;
        void main(){ float d=length(vUv-.5)*2.; float a=pow(max(0.,1.-d),2.4)*vP.w; gl_FragColor=vec4(vP.rgb*a,a); }`,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true,
    }), cap, 6);
  }
  add(x: number, y: number, z: number, size: number, r: number, g: number, b: number, alpha: number): void {
    this.q.identity(); this.push(x, y, z, size, size, size, r, g, b, alpha);
  }
}

/** Lenguas de fuego (planos verticales de cara a la cámara): muro, rastro y cráteres. */
export class Flames extends Pool {
  constructor(cap = 400) {
    super(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `attribute vec4 aP; varying vec2 vUv; varying vec4 vP;
        void main(){ vUv=uv; vP=aP; gl_Position=projectionMatrix*viewMatrix*modelMatrix*instanceMatrix*vec4(position,1.); }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; varying vec2 vUv; varying vec4 vP; ${NOISE}
        void main(){ vec2 uv=vUv; float seed=vP.y;
          float y=uv.y;
          float wob=(noise(vec2(y*2.5-uTime*2.+seed, seed))-.5)*.5*y;
          float x=(uv.x-.5+wob)*2.;
          float n=fbm(vec2(x*1.6+seed, y*2.6-uTime*3.+seed*1.7));
          float n2=fbm(vec2(x*4.+seed*3., y*6.-uTime*5.2));
          float width=mix(.8,.12,pow(y,.7));
          float shape=1.-smoothstep(width*.2, width, abs(x)+(n2-.5)*.3);
          float dens=shape*(1.15-y*.9)+(n-.5)*.95;
          float f=smoothstep(.12,.7,dens)*smoothstep(0.,.08,y)*(1.-smoothstep(.85,1.,y));
          vec3 col=mix(vec3(.75,.06,0.), vec3(1.,.4,.04), smoothstep(.15,.6,dens));
          col=mix(col, vec3(1.,.8,.32), smoothstep(.7,1.15,dens));
          gl_FragColor=vec4(col*f*vP.x, f*vP.x); }`,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide,
    }), cap, 4);
  }
  add(x: number, z: number, w: number, h: number, alpha: number, seed: number, y = 0): void {
    this.q.identity(); this.push(x, y, z, w, h, 1, alpha, seed, 0, 0);
  }
}

/** Bolas de fuego en expansión para las explosiones. */
export class Blasts extends Pool {
  constructor(cap = 24) {
    super(new THREE.IcosahedronGeometry(1, 3), new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `attribute vec4 aP; varying vec3 vN; varying vec3 vO; varying vec4 vP; varying vec3 vV; ${NOISE}
        void main(){ vP=aP; vO=position;
          float d=fbm(position.xy*2.2+position.z*1.7+aP.y*9.)*.45;
          vec4 mv=viewMatrix*modelMatrix*instanceMatrix*vec4(position*(1.+d),1.);
          vN=normalize(normalMatrix*mat3(instanceMatrix)*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: /* glsl */ `uniform float uTime; varying vec3 vN; varying vec3 vO; varying vec4 vP; varying vec3 vV; ${NOISE}
        void main(){ float age=vP.x; float n=fbm(vO.xy*2.6+vO.z*2.1+vP.y*13.+vec2(0.,-age*1.5));
          float face=abs(dot(normalize(vN),vV));
          float burn=smoothstep(age*1.3-.1, age*1.3+.3, n*.9+face*.25);
          vec3 col=mix(vec3(.9,.12,0.), vec3(1.,.55,.08), smoothstep(.2,.7,n+face*.4-age*.6));
          col=mix(col, vec3(1.,.88,.55), smoothstep(.7,1.,face)*(1.-age)*(1.-age)*.6);
          float a=burn*(1.-age)*vP.z;
          gl_FragColor=vec4(col*a,a); }`,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    }), cap, 5);
  }
  add(x: number, y: number, z: number, radius: number, age: number, seed: number, alpha = 1): void {
    this.q.identity(); this.push(x, y, z, radius, radius, radius, age, seed, alpha, 0);
  }
}

/** Embudo del tornado: vetas en espiral periódicas alrededor del eje, y el eje serpentea. */
export function tornadoMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uAlpha: { value: 1 }, uSeed: { value: 0 }, uSpin: { value: 1 } },
    vertexShader: /* glsl */ `uniform float uTime, uSeed; varying vec2 vUv; varying float vFace;
      void main(){ vUv=uv; vec3 p=position;
        p.xz+=vec2(sin(p.y*.75+uTime*2.6+uSeed), cos(p.y*.62+uTime*2.1+uSeed))*.13*p.y;
        vec4 mv=modelViewMatrix*vec4(p,1.); vFace=abs(dot(normalize(normalMatrix*normal), normalize(-mv.xyz)));
        gl_Position=projectionMatrix*mv; }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uAlpha, uSeed, uSpin; varying vec2 vUv; varying float vFace; ${NOISE}
      void main(){ float a=(vUv.x+uTime*uSpin)*6.2832 + vUv.y*7.;
        vec2 p=vec2(cos(a), sin(a))*1.7 + vec2(uSeed, vUv.y*4.-uTime*2.4);
        float n=fbm(p*1.5);
        float band=.5+.5*sin(a*2.+vUv.y*9.);
        float streak=smoothstep(.22,.6,n*.75+band*.3);
        float f=(streak*.85+.15)*(.5+.5*(1.-vUv.y))*smoothstep(0.,.05,vUv.y)*smoothstep(1.,.7,vUv.y)*(.55+.45*vFace);
        vec3 col=mix(vec3(1.,.14,0.), vec3(1.,.72,.2), smoothstep(.5,.85,n+band*.2));
        col=mix(col, vec3(1.,.95,.65), smoothstep(.8,1.,n+band*.25)*(1.-vUv.y));
        gl_FragColor=vec4(col*f*uAlpha*1.5, f*uAlpha); }`,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide,
  });
}

/** Cuello de la hidra: placas de escamas oscuras con lava entre ellas. aHeat marca el fuego que sube. */
export function hydraNeckMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `attribute float aHeat; varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying float vHeat;
      void main(){ vUv=uv; vHeat=aHeat; vec4 mv=modelViewMatrix*vec4(position,1.);
        vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }`,
    fragmentShader: /* glsl */ `uniform float uTime; varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying float vHeat; ${NOISE}
      void main(){ float u=vUv.x, v=vUv.y; vec3 N=normalize(vN);
        // escamas: celdas de Voronoi que cierran al dar la vuelta al cuello (8 celdas en v)
        vec2 g=vec2(u*15., v*8.); vec2 ip=floor(g), fp=fract(g); float f1=9., f2=9.;
        for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
          vec2 o=vec2(float(i),float(j)); vec2 c=ip+o; c.y=mod(c.y,8.);
          vec2 r=o+vec2(hash(c),hash(c+7.3))*.8+.1-fp; float d=dot(r,r);
          if(d<f1){ f2=f1; f1=d; } else if(d<f2){ f2=d; } }
        float edge=sqrt(f2)-sqrt(f1);
        float groove=1.-smoothstep(.0,.13,edge);
        float plate=smoothstep(.05,.5,edge);
        float n=fbm(vec2(u*5.-uTime*.7, v*7.));
        float belly=smoothstep(.22,.0,abs(v-.75));
        float heat=groove*(.05+.85*smoothstep(.4,.75,n)+belly*.4)+vHeat*(.45+groove);
        vec3 L1=normalize(vec3(-.35,.8,.5));
        vec3 lit=vec3(.15,.16,.22)*(.5+.5*N.y)+vec3(.4,.45,.62)*max(dot(N,L1),0.)+vec3(1.,.36,.08)*max(-N.y*.8+.25,0.);
        vec3 crust=mix(vec3(.1,.04,.03), vec3(.27,.115,.075), plate*(.6+.6*n))*lit*1.05*(1.-.5*groove);
        vec3 hot=mix(vec3(1.,.18,.01), vec3(1.,.66,.16), clamp(heat*1.2-.55,0.,1.));
        vec3 col=mix(crust, hot*1.3, clamp(heat,0.,1.));
        col+=vec3(.5,.55,.7)*pow(max(dot(N,normalize(L1+vV)),0.),28.)*.18*plate;
        col+=vec3(1.,.34,.06)*pow(1.-abs(dot(N,vV)),3.)*.25;
        gl_FragColor=vec4(col,1.);
        ${TONE}
      }`,
    side: THREE.DoubleSide,
  });
}

/** Piezas instanciadas con color por vértice (cabezas, mandíbulas, púas, rocas): sin luces, con borde caliente. */
export function emberMaterial(cracks = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `attribute vec3 color; varying vec3 vC; varying vec3 vN; varying vec3 vV; varying vec3 vO;
      void main(){ vC=color*instanceColor; vO=position; vec4 mv=viewMatrix*modelMatrix*instanceMatrix*vec4(position,1.);
        vN=normalize(normalMatrix*mat3(instanceMatrix)*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }`,
    fragmentShader: /* glsl */ `uniform float uTime; varying vec3 vC; varying vec3 vN; varying vec3 vV; varying vec3 vO; ${NOISE}
      void main(){ vec3 N=normalize(vN); float shade=.4+.6*clamp(N.y*.7+.45,0.,1.);
        float lum=max(vC.r,max(vC.g,vC.b));
        vec3 col=vC*mix(shade,1.,smoothstep(.9,1.4,lum));
        ${cracks ? `float n=fbm(vO.xy*2.4+vO.z*3.1); float crack=smoothstep(.035,0.,abs(n-.5));
        col=mix(col*(.6+.8*n), vec3(1.8,.55,.06), crack);` : ''}
        col+=vec3(1.,.38,.06)*pow(1.-abs(dot(N,vV)),3.)*.22;
        gl_FragColor=vec4(col,1.);
        ${TONE}
      }`,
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
