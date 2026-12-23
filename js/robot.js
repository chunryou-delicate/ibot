// i-SOBOT 관절 정의와 서보 통신 규칙.
// 동작은 사람이 읽기 쉬운 각도(도)로 저장하고, 로봇에 보낼 때만 서보 값(1~254)으로 바꾼다.
(function (root) {
  'use strict';

  // sign: 서보 값 = 128 + sign * 각도 + trim
  // basis: measured(신호 실측에서 확인), inferred(실측값에서 계산으로 유추), assumed(실물 확인 필요)
  // min/max: 기계 한계를 모르므로 보수적으로 잡은 임시 범위
  const PER_SIDE = [
    { key: 'shoulderPitch', name: '어깨 올림', part: 'arm', min: -90, max: 90, left: 1, basis: 'measured', hint: '아래 / 위' },
    { key: 'shoulderRoll', name: '어깨 벌림', part: 'arm', min: -90, max: 10, left: 1, basis: 'inferred', hint: '모으기 / 벌리기' },
    { key: 'elbow', name: '팔꿈치', part: 'arm', min: -20, max: 90, left: -1, basis: 'assumed', hint: '펴기 / 굽히기' },
    { key: 'hipRoll', name: '다리 벌림', part: 'leg', min: -15, max: 25, left: 1, basis: 'assumed', hint: '안쪽 / 바깥쪽' },
    { key: 'hipPitch', name: '허벅지', part: 'leg', min: -30, max: 80, left: -1, basis: 'inferred', hint: '뒤 / 앞' },
    { key: 'knee', name: '무릎', part: 'leg', min: 0, max: 100, left: 1, basis: 'inferred', hint: '펴기 / 굽히기' },
    { key: 'anklePitch', name: '발목 앞뒤', part: 'leg', min: -40, max: 45, left: 1, basis: 'inferred', hint: '발끝 내림 / 올림' },
    { key: 'ankleRoll', name: '발목 좌우', part: 'leg', min: -20, max: 25, left: -1, basis: 'assumed', hint: '안쪽 / 바깥쪽' },
  ];

  const JOINTS = [{
    id: 'head', key: 'head', side: null, name: '고개', part: 'head',
    min: -60, max: 60, sign: -1, basis: 'measured', hint: '오른쪽 / 왼쪽',
  }];
  // 공개된 17관절 제어 코드와 같은 순서: 머리, 왼팔, 오른팔, 왼다리, 오른다리
  for (const part of ['arm', 'leg']) {
    for (const side of ['L', 'R']) {
      for (const j of PER_SIDE.filter((p) => p.part === part)) {
        JOINTS.push({
          id: side + '.' + j.key, key: j.key, side, name: j.name, part,
          min: j.min, max: j.max, sign: side === 'L' ? j.left : -j.left,
          basis: j.basis, hint: j.hint,
        });
      }
    }
  }
  const IDS = JOINTS.map((j) => j.id);
  const BY_ID = Object.fromEntries(JOINTS.map((j) => [j.id, j]));

  // 신호선 5개. slots 는 프레임의 위치 바이트 5칸에 들어갈 관절이다.
  const LINES = [
    { id: 'head', slots: [null, null, null, 'head', null] },
    { id: 'armL', slots: ['L.shoulderPitch', 'L.shoulderRoll', 'L.elbow', null, null] },
    { id: 'armR', slots: ['R.shoulderPitch', 'R.shoulderRoll', 'R.elbow', null, null] },
    { id: 'legL', slots: ['L.hipRoll', 'L.hipPitch', 'L.knee', 'L.anklePitch', 'L.ankleRoll'] },
    { id: 'legR', slots: ['R.hipRoll', 'R.hipPitch', 'R.knee', 'R.anklePitch', 'R.ankleRoll'] },
  ];

  const CENTER = 128;
  const FRAME_MS = 1000 / 30; // 2400bps, 바이트당 10비트, 8바이트 = 초당 30프레임
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  // 0 은 힘 빼기, 255 는 프레임 시작 표시라서 위치 값으로는 쓰지 않는다.
  function toServo(id, deg, calib) {
    const j = BY_ID[id];
    const c = (calib && calib[id]) || {};
    const sign = c.flip ? -j.sign : j.sign;
    return clamp(Math.round(CENTER + sign * deg + (c.trim || 0)), 1, 254);
  }

  // 5 + 위치 5개를 더하고, 255 를 넘을 때마다 넘친 자리를 다시 더한다.
  function checksum(positions) {
    let sum = 5;
    for (const p of positions) sum += p;
    while (sum > 255) sum = (sum & 255) + (sum >> 8);
    return sum;
  }

  function frame(positions) {
    if (positions.length !== 5) throw new Error('위치 값은 5개여야 합니다');
    const p = positions.slice();
    // 체크섬이 255 면 시작 표시와 구분되지 않으므로 한 칸(약 1도)만 비켜 간다.
    if (checksum(p) === 255) {
      const i = p.findIndex((v) => v > 1);
      p[i] -= 1;
    }
    return [255, 5, ...p, checksum(p)];
  }

  function poseToFrames(pose, calib) {
    const out = {};
    for (const line of LINES) {
      out[line.id] = frame(line.slots.map((id) => (id ? toServo(id, pose[id], calib) : CENTER)));
    }
    return out;
  }

  const api = { JOINTS, IDS, BY_ID, LINES, CENTER, FRAME_MS, clamp, toServo, checksum, frame, poseToFrames };
  root.IsobotRobot = api;
  if (typeof module !== 'undefined') module.exports = api;
})(globalThis);
