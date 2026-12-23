// 관절 각도로 로봇 모양을 계산하고 WebGL 로 그린다. 외부 라이브러리는 쓰지 않는다.
// 좌표: x = 로봇의 왼쪽, y = 위, z = 앞. 단위 mm.
(function (root) {
  'use strict';

  // 4x4 행렬, 열 우선
  const mul = (a, b) => {
    const o = new Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  };
  const T = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
  const S = (x, y, z) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
  const rad = (d) => (d * Math.PI) / 180;
  const RX = (d) => { const c = Math.cos(rad(d)), s = Math.sin(rad(d)); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; };
  const RY = (d) => { const c = Math.cos(rad(d)), s = Math.sin(rad(d)); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; };
  const RZ = (d) => { const c = Math.cos(rad(d)), s = Math.sin(rad(d)); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; };
  const chain = (...ms) => ms.reduce(mul);
  const apply = (m, [x, y, z]) => [0, 1, 2].map((i) => m[i] * x + m[4 + i] * y + m[8 + i] * z + m[12 + i]);

  // 상자: 부모 행렬, 중심, 크기, 색 이름, 고를 때 쓰는 관절
  // 치수는 사용설명서 정렬 도면의 비율을 키 165mm 에 맞춰 읽은 근삿값이다.
  function build(p) {
    const out = [];
    const box = (m, c, s, color, joint) => out.push({ m: chain(m, T(...c), S(...s)), color, joint });
    const I = T(0, 0, 0);
    box(I, [0, 121, 0], [58, 42, 44], 'shell');
    box(I, [0, 122, 22.5], [42, 26, 3], 'trim');
    box(I, [0, 91, 0], [30, 20, 26], 'dark');
    box(I, [0, 121, -24], [44, 34, 8], 'dark');

    const head = chain(T(0, 143, 0), RY(p.head));
    box(head, [0, 2, 0], [12, 6, 12], 'dark', 'head');
    box(head, [0, 13, 1], [26, 17, 24], 'shell', 'head');
    box(head, [0, 13, 13.5], [20, 6, 2], 'glow', 'head');
    box(head, [16, 17, 3], [7, 7, 18], 'trim', 'head');

    const tips = {};
    for (const side of ['L', 'R']) {
      const g = (k) => p[side + '.' + k];
      const id = (k) => side + '.' + k;
      const M = side === 'L' ? I : S(-1, 1, 1);

      const sp = chain(M, T(31, 133, 0), RX(-g('shoulderPitch')));
      box(sp, [6, 0, 0], [14, 20, 20], 'dark', id('shoulderPitch'));
      const sr = chain(sp, T(13, 0, 0), RY(g('shoulderRoll')));
      box(sr, [15, 0, 0], [26, 17, 15], 'shell', id('shoulderRoll'));
      const el = chain(sr, T(32, 0, 0), RY(-g('elbow')));
      box(el, [0, 0, 0], [12, 20, 12], 'dark', id('elbow'));
      box(el, [18, 0, 0], [26, 17, 15], 'shell', id('elbow'));
      box(el, [41, 0, 4], [20, 13, 5], 'trim', id('elbow'));
      box(el, [41, 0, -4], [18, 13, 4], 'dark', id('elbow'));
      tips['hand' + side] = apply(el, [51, 0, 0]);
      tips['elbow' + side] = apply(el, [0, 0, 0]);

      const hr = chain(M, T(20, 82, 0), RZ(g('hipRoll')));
      box(hr, [0, -5, 0], [16, 18, 16], 'dark', id('hipRoll'));
      const hp = chain(hr, T(0, -16, 0), RX(-g('hipPitch')));
      box(hp, [0, -7, 2], [30, 18, 20], 'shell', id('hipPitch'));
      const kn = chain(hp, T(0, -18, 0), RX(g('knee')));
      box(kn, [0, 0, 0], [31, 9, 12], 'dark', id('knee'));
      box(kn, [0, -13, 1], [28, 18, 20], 'shell', id('knee'));
      const an = chain(kn, T(0, -25, 0), RX(-g('anklePitch')));
      box(an, [0, -5, 0], [16, 16, 16], 'dark', id('anklePitch'));
      const ar = chain(an, T(0, -14, 0), RZ(-g('ankleRoll')));
      box(ar, [3, -5, 5], [41, 8, 56], 'shell', id('ankleRoll'));
      tips['toe' + side] = apply(ar, [3, -9, 33]);
      tips['heel' + side] = apply(ar, [3, -9, -23]);
      tips['solein' + side] = apply(ar, [-17, -9, 5]);
      tips['soleout' + side] = apply(ar, [23, -9, 5]);
    }

    // 가장 낮은 점을 바닥에 맞춘다
    let low = Infinity;
    for (const b of out) for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) low = Math.min(low, apply(b.m, [x, y, z])[1]);
    const lift = T(0, -low, 0);
    for (const b of out) b.m = mul(lift, b.m);
    for (const k in tips) tips[k][1] -= low;
    return { boxes: out, tips };
  }

  const FACES = [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
  ];
  function cube() {
    const v = [];
    for (const [n, u, w] of FACES) {
      const at = (a, b) => [0, 1, 2].map((i) => (n[i] + u[i] * a + w[i] * b) / 2);
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) v.push(...at(a, b), ...n, (a + 1) / 2, (b + 1) / 2);
    }
    return new Float32Array(v);
  }

  const VS = `attribute vec3 p,n;attribute vec2 uv;uniform mat4 vp,m;uniform vec3 size;varying vec3 vn,vw;varying vec2 e,f;
void main(){vec4 w=m*vec4(p,1.);vw=w.xyz;vn=(m*vec4(n,0.)).xyz;
vec3 a=abs(n);vec2 d=a.x>.5?(n.x>0.?size.yz:size.zy):a.y>.5?(n.y>0.?size.zx:size.xz):(n.z>0.?size.xy:size.yx);
f=d;e=uv*d;gl_Position=vp*w;}`;
  const FS = `precision mediump float;uniform vec3 color,edge;uniform float flat_;varying vec3 vn,vw;varying vec2 e,f;
void main(){if(flat_>.5){vec2 g=abs(fract(vw.xz/20.-.5)-.5)*20.;float l=1.-smoothstep(.2,.7,min(g.x,g.y));
float r=1.-smoothstep(90.,190.,length(vw.xz));float s=1.-smoothstep(20.,62.,length(vw.xz*vec2(.8,1.)));
gl_FragColor=vec4(mix(edge,color,s*.6),max(l*.5,s*.35)*r);return;}
vec3 n=normalize(vn);float k=.58+.34*max(0.,dot(n,normalize(vec3(-.45,.8,.6))))+.12*max(0.,dot(n,normalize(vec3(.8,.1,.4))));
vec2 q=min(e,f-e);float b=smoothstep(.35,1.1,min(q.x,q.y));gl_FragColor=vec4(mix(edge,color*k,b),1.);}`;

  function hex(c) {
    const m = /^#([0-9a-f]{6})$/i.exec(c.trim());
    const n = m ? parseInt(m[1], 16) : 0x888888;
    return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  function create(canvas, onPick) {
    const gl = canvas.getContext('webgl', { antialias: true, alpha: true });
    if (!gl) return null;
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
    gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, cube(), gl.STATIC_DRAW);
    [['p', 3, 0], ['n', 3, 12], ['uv', 2, 24]].forEach(([name, size, off]) => {
      const loc = gl.getAttribLocation(pr, name);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 32, off);
    });
    const U = Object.fromEntries(['vp', 'm', 'size', 'color', 'edge', 'flat_'].map((n) => [n, gl.getUniformLocation(pr, n)]));
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const cam = { yaw: 28, pitch: 12, zoom: 1 };
    let scene = null, active = null, vp = null, queued = false;

    function draw() {
      queued = false;
      if (!scene) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const css = getComputedStyle(canvas);
      const col = (n) => hex(css.getPropertyValue('--bot-' + n));
      const aspect = w / h, tan = Math.tan(rad(15));
      // T자로 벌린 팔(폭 270mm)과 위로 든 팔(높이 240mm)이 모두 들어오는 거리
      const dist = Math.max(142 / tan, 150 / (tan * aspect)) / cam.zoom;
      const near = 50, far = dist + 1000;
      const P = [1 / (tan * aspect), 0, 0, 0, 0, 1 / tan, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
      vp = chain(P, T(0, 0, -dist), RX(cam.pitch), RY(-cam.yaw), T(0, -114, 0));
      gl.uniformMatrix4fv(U.vp, false, vp);
      gl.uniform3fv(U.edge, col('edge'));
      gl.uniform1f(U.flat_, 0);
      for (const b of scene.boxes) {
        gl.uniformMatrix4fv(U.m, false, b.m);
        const len = (i) => Math.hypot(b.m[i], b.m[i + 1], b.m[i + 2]);
        gl.uniform3f(U.size, len(0), len(4), len(8));
        gl.uniform3fv(U.color, col(active && b.joint === active ? 'active' : b.color));
        gl.drawArrays(gl.TRIANGLES, 0, 36);
      }
      gl.uniform1f(U.flat_, 1);
      gl.uniformMatrix4fv(U.m, false, chain(T(0, -0.6, 0), S(400, 0.1, 400)));
      gl.uniform3f(U.size, 400, 0.1, 400);
      gl.uniform3fv(U.color, col('shadow'));
      gl.uniform3fv(U.edge, col('grid'));
      gl.drawArrays(gl.TRIANGLES, 12, 6);
    }
    const redraw = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };

    // 누른 위치에서 가장 가까운 상자를 찾는다
    function pick(x, y) {
      if (!vp) return null;
      let best = null;
      for (const b of scene.boxes) {
        if (!b.joint) continue;
        const pts = [];
        for (const i of [-0.5, 0.5]) for (const j of [-0.5, 0.5]) for (const k of [-0.5, 0.5]) {
          const q = mul(vp, mul(b.m, T(i, j, k)));
          pts.push([(q[12] / q[15] + 1) / 2 * canvas.clientWidth, (1 - q[13] / q[15]) / 2 * canvas.clientHeight, q[15]]);
        }
        const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
        if (x < Math.min(...xs) || x > Math.max(...xs) || y < Math.min(...ys) || y > Math.max(...ys)) continue;
        const depth = Math.min(...pts.map((q) => q[2]));
        if (!best || depth < best.depth) best = { depth, joint: b.joint };
      }
      return best && best.joint;
    }

    let drag = null;
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, yaw: cam.yaw, pitch: cam.pitch, moved: false };
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.hypot(dx, dy) > 4) drag.moved = true;
      if (!drag.moved) return;
      cam.yaw = drag.yaw - dx * 0.5;
      cam.pitch = Math.max(-10, Math.min(89, drag.pitch + dy * 0.4));
      redraw();
    });
    const end = (e) => {
      if (drag && !drag.moved && e.type === 'pointerup' && onPick) {
        const r = canvas.getBoundingClientRect();
        const j = pick(e.clientX - r.left, e.clientY - r.top);
        if (j) onPick(j);
      }
      drag = null;
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.shiftKey) return; // 일반 휠은 페이지 스크롤에 둔다
      e.preventDefault();
      cam.zoom = Math.max(0.6, Math.min(3, cam.zoom * Math.exp(-(e.deltaY || e.deltaX) * 0.0015)));
      redraw();
    }, { passive: false });
    new ResizeObserver(redraw).observe(canvas);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redraw);

    return {
      setPose(p) { scene = build(p); redraw(); },
      setActive(j) { if (active !== j) { active = j; redraw(); } },
      view(yaw, pitch) { cam.yaw = yaw; cam.pitch = pitch; redraw(); },
      zoom(f) { cam.zoom = Math.max(0.6, Math.min(3, cam.zoom * f)); redraw(); },
      cam,
    };
  }

  const api = { build, create };
  root.IsobotViewer = api;
  if (typeof module !== 'undefined') module.exports = api;
})(globalThis);
