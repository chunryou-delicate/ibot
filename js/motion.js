// 자세, 동작(자세를 시간 순서로 이은 것), 속도 검사, 파일 입출력.
(function (root) {
  'use strict';
  const R = root.IsobotRobot || require('./robot.js');

  // 분해 실험 기사에서 90도에 1초가 조금 안 걸렸다고 해서, 여유를 두고 초당 90도로 본다.
  const SAFE_DEG_PER_SEC = 90;
  const LIMITS = { move: [100, 10000], hold: [0, 10000], frames: 300, name: 60 };

  // 좌우 공통 값만 적으면 양쪽에 들어간다. 한쪽만 바꾸려면 'L.elbow' 처럼 적는다.
  function pose(values) {
    const p = {};
    for (const j of R.JOINTS) {
      const v = values && (values[j.id] ?? values[j.key]);
      p[j.id] = R.clamp(Number.isFinite(v) ? v : 0, j.min, j.max);
    }
    return p;
  }

  const ARMS_DOWN = { shoulderPitch: -90, shoulderRoll: -75 };
  const CROUCH = { hipPitch: 27, knee: 53, anklePitch: 26 }; // 실측한 대기 자세
  const STAND = { ...ARMS_DOWN, ...CROUCH };

  const POSES = [
    { name: '기본 서기', pose: pose(STAND) },
    { name: 'T자 (영점)', pose: pose({}) },
    { name: '만세', pose: pose({ ...CROUCH, shoulderPitch: 90, shoulderRoll: -65 }) },
    { name: '앞으로 나란히', pose: pose({ ...CROUCH, shoulderRoll: -90 }) },
    { name: '앉기', pose: pose({ ...ARMS_DOWN, hipPitch: 50, knee: 90, anklePitch: 40 }) },
  ];

  let seq = 0;
  const kf = (label, p, move, hold) => ({ id: 'k' + (++seq), label, pose: { ...p }, move, hold });
  const motion = (name, keyframes, loop) => ({ name, loop: !!loop, keyframes });

  const SAMPLES = [
    {
      name: '손 흔들기',
      make() {
        const up = { ...STAND, 'R.shoulderPitch': 75, 'R.shoulderRoll': -35 };
        return motion('손 흔들기', [
          kf('기본 서기', pose(STAND), 1500, 300),
          kf('오른팔 들기', pose({ ...up, 'R.elbow': 10, head: -20 }), 3000, 100),
          kf('안쪽으로', pose({ ...up, 'R.elbow': 50, head: -20 }), 800, 0),
          kf('바깥으로', pose({ ...up, 'R.elbow': 10, head: -20 }), 800, 0),
          kf('안쪽으로', pose({ ...up, 'R.elbow': 50, head: -20 }), 800, 0),
          kf('바깥으로', pose({ ...up, 'R.elbow': 10, head: -20 }), 800, 200),
          kf('팔 내리기', pose(STAND), 3000, 300),
        ]);
      },
    },
    {
      name: '만세',
      make() {
        return motion('만세', [
          kf('기본 서기', pose(STAND), 1500, 300),
          kf('팔 앞으로', pose({ ...CROUCH, shoulderRoll: -90 }), 1700, 0),
          kf('만세', pose({ ...CROUCH, shoulderPitch: 90, shoulderRoll: -65 }), 1700, 800),
          kf('팔 앞으로', pose({ ...CROUCH, shoulderRoll: -90 }), 1700, 0),
          kf('기본 서기', pose(STAND), 1700, 300),
        ]);
      },
    },
    {
      name: '아니오',
      make() {
        return motion('아니오', [
          kf('정면', pose(STAND), 800, 200),
          kf('왼쪽', pose({ ...STAND, head: 35 }), 700, 0),
          kf('오른쪽', pose({ ...STAND, head: -35 }), 1300, 0),
          kf('왼쪽', pose({ ...STAND, head: 35 }), 1300, 0),
          kf('정면', pose(STAND), 700, 300),
        ]);
      },
    },
    {
      name: '로봇 춤',
      make() {
        const a = { ...CROUCH, 'L.shoulderPitch': 0, 'L.shoulderRoll': 0, 'L.elbow': 80, 'R.shoulderPitch': -60, 'R.shoulderRoll': -20, 'R.elbow': 60, head: 30 };
        const b = { ...CROUCH, 'R.shoulderPitch': 0, 'R.shoulderRoll': 0, 'R.elbow': 80, 'L.shoulderPitch': -60, 'L.shoulderRoll': -20, 'L.elbow': 60, head: -30 };
        const low = { hipPitch: 38, knee: 73, anklePitch: 35 };
        return motion('로봇 춤', [
          kf('시작', pose({ ...CROUCH, elbow: 60, shoulderRoll: -10, shoulderPitch: -30 }), 1500, 200),
          kf('왼팔 위', pose(a), 1200, 200),
          kf('낮추기', pose({ ...a, ...low }), 500, 100),
          kf('오른팔 위', pose(b), 1200, 200),
          kf('낮추기', pose({ ...b, ...low }), 500, 100),
        ], true);
      },
    },
  ];

  const ease = (t) => (1 - Math.cos(Math.PI * t)) / 2;

  function mix(a, b, t) {
    const p = {};
    for (const id of R.IDS) p[id] = a[id] + (b[id] - a[id]) * t;
    return p;
  }

  // 첫 자세의 이동 시간은 반복 재생에서 처음으로 돌아올 때만 쓴다.
  function duration(m) {
    let ms = m.loop && m.keyframes.length > 1 ? m.keyframes[0].move : 0;
    m.keyframes.forEach((k, i) => { ms += (i ? k.move : 0) + k.hold; });
    return ms;
  }

  // 각 자세에 도착하는 시각
  function arrivals(m) {
    let t = 0;
    return m.keyframes.map((k, i) => {
      if (i) t += k.move;
      const at = t;
      t += k.hold;
      return at;
    });
  }

  function sample(m, ms) {
    const ks = m.keyframes;
    const total = duration(m);
    let t = m.loop && total > 0 ? ms % total : R.clamp(ms, 0, total);
    for (let i = 0; i < ks.length; i++) {
      if (i) {
        if (t < ks[i].move) return { pose: mix(ks[i - 1].pose, ks[i].pose, ease(t / ks[i].move)), index: i };
        t -= ks[i].move;
      }
      if (t <= ks[i].hold) return { pose: { ...ks[i].pose }, index: i };
      t -= ks[i].hold;
    }
    const last = ks.length - 1;
    if (m.loop && last > 0) return { pose: mix(ks[last].pose, ks[0].pose, ease(R.clamp(t / ks[0].move, 0, 1))), index: 0 };
    return { pose: { ...ks[last].pose }, index: last };
  }

  // 부드러운 가감속의 최고 속도는 평균의 π/2 배다.
  function neededMs(a, b) {
    let d = 0;
    let joint = null;
    for (const id of R.IDS) {
      const x = Math.abs(b[id] - a[id]);
      if (x > d) { d = x; joint = id; }
    }
    return { ms: Math.ceil((d * Math.PI / 2 / SAFE_DEG_PER_SEC) * 100) * 10, joint };
  }

  function tooFast(m) {
    const out = [];
    m.keyframes.forEach((k, i) => {
      if (!i && !(m.loop && m.keyframes.length > 1)) return;
      const prev = m.keyframes[i ? i - 1 : m.keyframes.length - 1];
      const need = neededMs(prev.pose, k.pose);
      if (need.ms > k.move) out.push({ index: i, ...need });
    });
    return out;
  }

  const mirrorId = (id) => (id[1] === '.' ? (id[0] === 'L' ? 'R' : 'L') + id.slice(1) : id);
  function mirror(p) {
    const q = {};
    for (const id of R.IDS) q[mirrorId(id)] = id === 'head' ? -p[id] : p[id];
    return q;
  }

  function serialize(m) {
    return JSON.stringify({
      format: 'isobot-motion', version: 1, name: m.name, loop: m.loop,
      keyframes: m.keyframes.map((k) => ({ label: k.label, move: k.move, hold: k.hold, pose: k.pose })),
    }, null, 2);
  }

  function parse(text) {
    let d;
    try { d = JSON.parse(text); } catch { throw new Error('JSON 파일이 아니거나 내용이 깨졌습니다.'); }
    if (!d || d.format !== 'isobot-motion') throw new Error('이 편집기에서 저장한 동작 파일이 아닙니다.');
    if (d.version !== 1) throw new Error('지원하지 않는 파일 버전입니다: ' + d.version);
    if (!Array.isArray(d.keyframes) || !d.keyframes.length) throw new Error('자세가 하나도 없습니다.');
    if (d.keyframes.length > LIMITS.frames) throw new Error('자세가 너무 많습니다. 최대 ' + LIMITS.frames + '개입니다.');
    const ms = (v, [lo, hi], what, i) => {
      if (!Number.isFinite(v)) throw new Error((i + 1) + '번 자세의 ' + what + ' 값이 숫자가 아닙니다.');
      return R.clamp(Math.round(v), lo, hi);
    };
    return motion(String(d.name || '이름 없음').slice(0, LIMITS.name), d.keyframes.map((k, i) => {
      if (!k || typeof k.pose !== 'object' || !k.pose) throw new Error((i + 1) + '번 자세에 관절 값이 없습니다.');
      for (const id of R.IDS) {
        if (!Number.isFinite(k.pose[id])) throw new Error((i + 1) + '번 자세에 ' + id + ' 값이 없습니다.');
      }
      return kf(String(k.label || '').slice(0, LIMITS.name), pose(k.pose), ms(k.move, LIMITS.move, '이동 시간', i), ms(k.hold, LIMITS.hold, '멈춤 시간', i));
    }), d.loop === true);
  }

  // 초당 30줄, 각 줄은 시각(ms)과 서보 값 17개
  function toCsv(m, calib) {
    const rows = [['ms', ...R.IDS].join(',')];
    const total = duration(m);
    const n = Math.ceil(total / R.FRAME_MS - 1e-9);
    for (let i = 0; i <= n; i++) {
      const t = Math.min(total, i * R.FRAME_MS);
      // 반복 동작의 마지막 시각은 첫 자세와 같으므로 줄을 만들지 않는다.
      if (m.loop && t >= total && total > 0) break;
      const p = sample(m, t).pose;
      rows.push([Math.round(t), ...R.IDS.map((id) => R.toServo(id, p[id], calib))].join(','));
    }
    return rows.join('\n') + '\n';
  }

  const api = { SAFE_DEG_PER_SEC, LIMITS, POSES, SAMPLES, pose, kf, motion, duration, arrivals, sample, neededMs, tooFast, mirror, mirrorId, serialize, parse, toCsv };
  root.IsobotMotion = api;
  if (typeof module !== 'undefined') module.exports = api;
})(globalThis);
