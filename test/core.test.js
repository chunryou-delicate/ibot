// 실행: node --test
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../js/robot.js');
const M = require('../js/motion.js');
const V = require('../js/viewer.js');

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} vs ${b}`);
const preset = (name) => M.POSES.find((p) => p.name === name).pose;

test('체크섬이 공개된 실측 프레임과 같다', () => {
  const captured = [
    [[0, 0, 0, 0, 0x80], 0x85], // 왼팔 대기
    [[0, 0, 0, 0x80, 0x80], 0x06], // 오른팔 대기
    [[0, 0x65, 0xb5, 0x9a, 0], 0xba], // 왼다리 대기
    [[0, 0x9b, 0x4b, 0x66, 0], 0x52], // 오른다리 대기
    [[38, 53, 128, 128, 128], 225], // 기동 직후
    [[39, 128, 128, 128, 128], 46],
  ];
  for (const [p, sum] of captured) assert.equal(R.checksum(p), sum);
  assert.deepEqual(R.frame([38, 53, 128, 128, 128]), [255, 5, 38, 53, 128, 128, 128, 225]);
});

test('관절은 17개이고 공개 코드의 순서를 따른다', () => {
  assert.equal(R.IDS.length, 17);
  assert.equal(R.IDS[0], 'head');
  assert.deepEqual(R.IDS.slice(1, 4), ['L.shoulderPitch', 'L.shoulderRoll', 'L.elbow']);
  assert.equal(R.IDS[7], 'L.hipRoll');
  assert.equal(R.IDS[16], 'R.ankleRoll');
  const wired = R.LINES.flatMap((l) => l.slots.filter(Boolean));
  assert.deepEqual([...wired].sort(), [...R.IDS].sort());
});

test('기본 서기 자세가 실측 서보 값으로 바뀐다', () => {
  const f = R.poseToFrames(preset('기본 서기'));
  assert.deepEqual(f.legL.slice(3, 6), [0x65, 0xb5, 0x9a]);
  assert.deepEqual(f.legR.slice(3, 6), [0x9b, 0x4b, 0x66]);
  assert.deepEqual(f.armL.slice(2, 4), [38, 53]);
  assert.equal(f.armR[2], 0xda);
  near(R.toServo('head', 60), 0x45, 1, '왼쪽 60도');
  near(R.toServo('head', -60), 0xbb, 1, '오른쪽 60도');
});

test('T자 자세는 모든 서보가 중앙이다', () => {
  for (const f of Object.values(R.poseToFrames(preset('T자 (영점)')))) assert.deepEqual(f.slice(2, 7), [128, 128, 128, 128, 128]);
});

test('위치와 체크섬에 시작 표시 255 나 힘 빼기 0 이 섞이지 않는다', () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = 0; i < 50000; i++) {
    const f = R.frame(Array.from({ length: 5 }, () => 1 + Math.floor(rnd() * 254)));
    assert.ok(f.slice(1).every((v) => v > 0 && v < 255), f.join());
    assert.equal(f[7], R.checksum(f.slice(2, 7)));
  }
  assert.equal(R.toServo('head', -500), 254);
  assert.equal(R.toServo('head', 500), 1);
});

test('보정값은 방향과 영점을 바꾼다', () => {
  assert.equal(R.toServo('L.elbow', 30), 98);
  assert.equal(R.toServo('L.elbow', 30, { 'L.elbow': { flip: true } }), 158);
  assert.equal(R.toServo('L.elbow', 30, { 'L.elbow': { trim: 5 } }), 103);
});

test('화면 속 로봇이 자세대로 움직인다', () => {
  const t = V.build(preset('T자 (영점)')).tips;
  near(t.handL[0], -t.handR[0], 1e-6, '좌우 대칭');
  assert.ok(t.handL[0] > 100, '왼손은 +x');
  near(t.handL[1], 133, 4, '팔은 수평');

  const s = V.build(preset('기본 서기')).tips;
  assert.ok(s.handL[1] < 70, '차렷이면 손이 아래');
  near(s.toeL[1], s.heelL[1], 1.5, '발바닥 수평');

  assert.ok(V.build(preset('만세')).tips.handL[1] > 180, '만세면 손이 위');
  const f = V.build(preset('앞으로 나란히')).tips;
  assert.ok(f.handL[2] > 70 && f.handR[2] > 70, '양손이 앞');

  const lean = V.build(M.pose({ hipRoll: 10, ankleRoll: 10 })).tips;
  near(lean.soleinL[1], lean.soleoutL[1], 1e-6, '벌린 만큼 발목으로 보정하면 수평');

  const l = V.build(M.pose({ head: 0, 'L.elbow': 60 })).tips;
  assert.ok(l.handL[2] > 30, '팔꿈치를 굽히면 손이 앞');
  near(l.handR[2], 0, 1e-6, '오른팔은 그대로');
});

test('재생은 자세를 순서대로 지나고 끊기지 않는다', () => {
  for (const s of M.SAMPLES) {
    const m = s.make();
    M.arrivals(m).forEach((at, i) => {
      const p = M.sample(m, at).pose;
      for (const id of R.IDS) near(p[id], m.keyframes[i].pose[id], 1e-6, s.name + ' ' + i);
    });
    const end = M.duration(m);
    let prev = M.sample(m, 0).pose;
    for (let t = 5; t < end + (m.loop ? 1000 : 0); t += 5) {
      const p = M.sample(m, t).pose;
      for (const id of R.IDS) near(p[id], prev[id], (M.SAFE_DEG_PER_SEC * 5) / 1000 + 0.02, `${s.name} ${t}ms ${id}`);
      prev = p;
    }
  }
});

test('예제 동작은 속도와 범위를 지킨다', () => {
  for (const s of M.SAMPLES) {
    const m = s.make();
    assert.deepEqual(M.tooFast(m), [], s.name);
    for (const k of m.keyframes) for (const j of R.JOINTS) assert.ok(k.pose[j.id] >= j.min && k.pose[j.id] <= j.max);
  }
});

test('너무 빠른 구간을 찾아낸다', () => {
  const m = M.motion('빠름', [M.kf('a', M.pose({}), 500, 0), M.kf('b', M.pose({ head: 60 }), 200, 0)]);
  const [w] = M.tooFast(m);
  assert.equal(w.index, 1);
  assert.equal(w.joint, 'head');
  m.keyframes[1].move = w.ms;
  assert.deepEqual(M.tooFast(m), []);
});

test('저장한 파일을 다시 열면 같고, 잘못된 파일은 거절한다', () => {
  const m = M.SAMPLES[0].make();
  const strip = (x) => ({ ...x, keyframes: x.keyframes.map(({ id, ...k }) => k) });
  assert.deepEqual(strip(M.parse(M.serialize(m))), strip(m));
  assert.throws(() => M.parse('{'), /JSON/);
  assert.throws(() => M.parse('{"a":1}'), /동작 파일이 아닙니다/);
  assert.throws(() => M.parse('{"format":"isobot-motion","version":2}'), /버전/);
  const bad = JSON.parse(M.serialize(m));
  delete bad.keyframes[1].pose.head;
  assert.throws(() => M.parse(JSON.stringify(bad)), /2번 자세에 head/);
  const wild = JSON.parse(M.serialize(m));
  wild.keyframes[0].pose.head = 9999;
  wild.keyframes[0].move = -5;
  const fixed = M.parse(JSON.stringify(wild)).keyframes[0];
  assert.equal(fixed.pose.head, 60);
  assert.equal(fixed.move, 100);
});

test('좌우 뒤집기를 두 번 하면 원래대로다', () => {
  const p = M.pose({ head: 20, 'L.elbow': 40, 'R.knee': 10 });
  const q = M.mirror(p);
  assert.equal(q['R.elbow'], 40);
  assert.equal(q.head, -20);
  assert.deepEqual(M.mirror(q), p);
});

test('CSV 는 초당 30줄이고 값이 1~254 다', () => {
  for (const s of M.SAMPLES) {
    const m = s.make();
    const rows = M.toCsv(m).trim().split('\n').map((r) => r.split(','));
    assert.equal(rows[0].length, 18);
    const body = rows.slice(1).map((r) => r.map(Number));
    near(body.length, (M.duration(m) / 1000) * 30, 2, s.name);
    for (const r of body) assert.ok(r.slice(1).every((v) => v >= 1 && v <= 254));
  }
});
