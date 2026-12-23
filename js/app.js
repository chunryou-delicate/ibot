// 화면 동작. 계산은 robot.js, motion.js, viewer.js 가 맡는다.
(function () {
  'use strict';
  const R = IsobotRobot, M = IsobotMotion;
  const $ = (id) => document.getElementById(id);
  const el = (tag, props, ...kids) => {
    const n = Object.assign(document.createElement(tag), props);
    n.append(...kids);
    return n;
  };
  const store = {
    get(k) { try { return localStorage.getItem('isobot.' + k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem('isobot.' + k, v); } catch { /* 저장소를 못 쓰는 브라우저 */ } },
  };

  let motion = M.SAMPLES[0].make();
  let sel = 0;
  let calib = {};
  try { motion = M.parse(store.get('motion')); } catch { /* 저장된 작업이 없으면 예제로 시작 */ }
  try {
    const saved = JSON.parse(store.get('calib')) || {};
    for (const id of R.IDS) {
      const c = saved[id];
      if (c) calib[id] = { flip: c.flip === true, trim: Number.isFinite(c.trim) ? R.clamp(Math.round(c.trim), -30, 30) : 0 };
    }
  } catch { calib = {}; }

  let toastTimer;
  function toast(text) {
    $('toast').textContent = text;
    $('toast').classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toast').classList.remove('show'), 3500);
  }

  // ---- 되돌리기: 바뀌기 직전 상태를 쌓는다. 같은 조작이 이어지면 하나로 묶는다.
  const past = [], future = [];
  let lastTag = null, lastAt = 0;
  const snap = () => JSON.stringify({ file: M.serialize(motion), sel });
  function change(tag, fn) {
    stop();
    const now = Date.now();
    if (!tag || tag !== lastTag || now - lastAt > 900) {
      past.push(snap());
      if (past.length > 200) past.shift();
    }
    lastTag = tag;
    lastAt = now;
    future.length = 0;
    fn();
    sel = R.clamp(sel, 0, motion.keyframes.length - 1);
    store.set('motion', M.serialize(motion));
    render();
  }
  function travel(from, to) {
    if (!from.length) return;
    stop();
    to.push(snap());
    const s = JSON.parse(from.pop());
    motion = M.parse(s.file);
    sel = s.sel;
    lastTag = null;
    store.set('motion', M.serialize(motion));
    render();
  }

  // ---- 미리보기
  let viewer = null;
  try { viewer = IsobotViewer.create($('view'), (id) => focusJoint(id)); } catch (e) { console.error(e); }
  if (!viewer) { $('view').hidden = true; $('nogl').hidden = false; document.querySelector('.views').hidden = true; }

  let active = null;
  function setActive(id) {
    active = id;
    viewer?.setActive(id);
    for (const j of R.IDS) ui[j].box.classList.toggle('on', j === id);
  }
  function focusJoint(id) {
    setActive(id);
    ui[id].range.focus({ preventScroll: true });
    ui[id].box.scrollIntoView({ block: 'nearest' });
  }

  // ---- 관절 슬라이더
  const ui = {};
  function jointControl(j) {
    const label = (j.side === 'L' ? '왼쪽 ' : j.side === 'R' ? '오른쪽 ' : '') + j.name;
    const range = el('input', { type: 'range', id: 'r-' + j.id, min: j.min, max: j.max, step: 1 });
    range.setAttribute('aria-label', label + ' 각도');
    const num = el('input', { type: 'number', id: 'n-' + j.id, min: j.min, max: j.max, step: 1 });
    num.setAttribute('aria-label', label + ' 각도 입력');
    const servo = el('small');
    const box = el('div', { className: 'j' }, range, num, servo);
    const set = (v) => {
      if (!Number.isFinite(v)) return;
      change('joint ' + j.id + sel, () => {
        const p = motion.keyframes[sel].pose;
        for (const id of j.side && $('both').checked ? [j.id, M.mirrorId(j.id)] : [j.id]) p[id] = R.clamp(Math.round(v), j.min, j.max);
      });
      setActive(j.id);
    };
    range.addEventListener('input', () => set(range.valueAsNumber));
    num.addEventListener('change', () => { set(num.valueAsNumber); render(); });
    range.addEventListener('focus', () => setActive(j.id));
    num.addEventListener('focus', () => setActive(j.id));
    ui[j.id] = { range, num, servo, box };
    return box;
  }
  function buildSliders() {
    const groups = [['head', '머리'], ['arm', '팔'], ['leg', '다리']];
    for (const [part, title] of groups) {
      const f = el('fieldset', {}, el('legend', { textContent: title }));
      if (part !== 'head') f.append(el('div', { className: 'cols' }, el('span'), el('span', { textContent: '로봇의 왼쪽' }), el('span', { textContent: '로봇의 오른쪽' })));
      for (const j of R.JOINTS.filter((x) => x.part === part && x.side !== 'R')) {
        const name = el('b', { textContent: j.name }, el('small', { textContent: j.hint }));
        const row = el('div', { className: j.side ? 'pair' : 'pair one' }, name, jointControl(j));
        if (j.side) row.append(jointControl(R.BY_ID[M.mirrorId(j.id)]));
        f.append(row);
      }
      $('sliders').append(f);
    }
    for (const p of M.POSES) {
      const b = el('button', { type: 'button', textContent: p.name });
      b.addEventListener('click', () => change(null, () => { motion.keyframes[sel].pose = { ...p.pose }; }));
      $('poses').append(b);
    }
  }

  // ---- 실물 보정
  const calUi = {};
  function saveCalib() { store.set('calib', JSON.stringify(calib)); render(); }
  function buildCalib() {
    for (const j of R.JOINTS) {
      const label = (j.side === 'L' ? '왼쪽 ' : j.side === 'R' ? '오른쪽 ' : '') + j.name;
      const flip = el('input', { type: 'checkbox', id: 'flip-' + j.id });
      const trim = el('input', { type: 'number', id: 'trim-' + j.id, min: -30, max: 30, step: 1 });
      trim.setAttribute('aria-label', label + ' 영점 보정');
      const name = el('span', { textContent: label });
      if (j.basis === 'assumed') name.append(el('small', { textContent: '방향 확인 필요' }));
      flip.addEventListener('change', () => { calib[j.id] = { ...calib[j.id], flip: flip.checked }; saveCalib(); });
      trim.addEventListener('change', () => {
        const v = trim.valueAsNumber;
        calib[j.id] = { ...calib[j.id], trim: Number.isFinite(v) ? R.clamp(Math.round(v), -30, 30) : 0 };
        saveCalib();
      });
      calUi[j.id] = { flip, trim };
      $('calib').append(el('div', { className: 'cal' }, name, el('label', { className: 'check' }, flip, '반대로'), trim));
    }
    $('calibReset').addEventListener('click', () => { calib = {}; saveCalib(); });
  }

  // ---- 재생
  let raf = 0, t = 0;
  const playing = () => raf !== 0;
  function showAt(ms) {
    t = ms;
    const s = M.sample(motion, ms);
    viewer?.setPose(s.pose);
    $('seek').value = ms;
    clock();
    [...$('cards').children].forEach((c, i) => c.firstChild.classList.toggle('now', i === s.index));
  }
  function clock() {
    $('clock').textContent = (t / 1000).toFixed(1) + ' / ' + (M.duration(motion) / 1000).toFixed(1) + '초';
  }
  function play() {
    const total = M.duration(motion);
    if (!total) { toast('자세를 하나 더 추가하면 재생할 수 있습니다.'); return; }
    if (t >= total) t = 0;
    let last = performance.now();
    const step = (now) => {
      const next = t + (now - last);
      last = now;
      if (!motion.loop && next >= total) { raf = 0; showAt(total); $('play').textContent = '재생'; return; }
      raf = requestAnimationFrame(step);
      showAt(motion.loop ? next % total : next);
    };
    raf = requestAnimationFrame(step);
    $('play').textContent = '멈춤';
  }
  function stop() {
    if (!playing()) return;
    cancelAnimationFrame(raf);
    raf = 0;
    $('play').textContent = '재생';
  }

  // ---- 그리기
  function render() {
    const k = motion.keyframes[sel];
    const setVal = (input, v) => { if (document.activeElement !== input || input.type === 'range') input.value = v; };
    setVal($('name'), motion.name);
    $('loop').checked = motion.loop;
    $('kfTitle').textContent = (sel + 1) + '번 자세' + (k.label ? ': ' + k.label : '');
    for (const j of R.JOINTS) {
      const u = ui[j.id], v = Math.round(k.pose[j.id]);
      u.range.value = v;
      setVal(u.num, v);
      u.servo.textContent = '서보 ' + R.toServo(j.id, k.pose[j.id], calib) + (j.basis === 'assumed' ? ' · 방향 미확인' : '');
      const c = calib[j.id] || {};
      calUi[j.id].flip.checked = !!c.flip;
      setVal(calUi[j.id].trim, c.trim || 0);
    }
    const fast = new Map(M.tooFast(motion).map((f) => [f.index, f]));
    const scroll = $('cards').scrollLeft;
    $('cards').replaceChildren(...motion.keyframes.map((x, i) => {
      const b = el('button', { type: 'button' },
        el('b', { textContent: (i + 1) + '. ' + (x.label || '이름 없음') }),
        el('small', { textContent: '이동 ' + (x.move / 1000).toFixed(1) + '초' }),
        el('small', { textContent: fast.has(i) ? '너무 빠름' : '멈춤 ' + (x.hold / 1000).toFixed(1) + '초' }));
      b.classList.toggle('fast', fast.has(i));
      if (i === sel) b.setAttribute('aria-current', 'true');
      b.addEventListener('click', () => { stop(); lastTag = null; sel = i; render(); $('cards').children[i].firstChild.focus(); });
      return el('li', {}, b);
    }));
    $('cards').scrollLeft = scroll;
    const card = $('cards').children[sel], box = $('cards');
    if (card.offsetLeft < box.offsetLeft + box.scrollLeft) box.scrollLeft = card.offsetLeft - box.offsetLeft;
    else if (card.offsetLeft + card.offsetWidth > box.offsetLeft + box.scrollLeft + box.clientWidth) box.scrollLeft = card.offsetLeft + card.offsetWidth - box.offsetLeft - box.clientWidth;

    setVal($('label'), k.label);
    setVal($('move'), k.move / 1000);
    setVal($('hold'), k.hold / 1000);
    $('warn').hidden = !fast.size;
    if (fast.size) {
      const f = fast.get(sel) || [...fast.values()][0];
      const j = R.BY_ID[f.joint];
      $('warnText').textContent = (f.index + 1) + '번 자세로 가는 동안 ' + (j.side === 'L' ? '왼쪽 ' : j.side === 'R' ? '오른쪽 ' : '') + j.name
        + ' 서보가 따라오지 못할 수 있습니다. ' + (f.ms / 1000).toFixed(1) + '초 이상을 권합니다.';
    }
    $('left').disabled = sel === 0;
    $('right').disabled = sel === motion.keyframes.length - 1;
    $('del').disabled = motion.keyframes.length === 1;
    $('undo').disabled = !past.length;
    $('redo').disabled = !future.length;
    $('seek').max = M.duration(motion);
    t = M.arrivals(motion)[sel];
    $('seek').value = t;
    clock();
    viewer?.setPose(k.pose);
  }

  // ---- 파일
  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    el('a', { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const fileName = () => motion.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim() || 'motion';
  function load(m) { change(null, () => { motion = m; sel = 0; }); }

  // ---- 연결
  buildSliders();
  buildCalib();
  for (const s of M.SAMPLES) $('sample').append(el('option', { value: s.name, textContent: s.name }));
  $('sample').addEventListener('change', (e) => {
    const s = M.SAMPLES.find((x) => x.name === e.target.value);
    e.target.value = '';
    if (s) { load(s.make()); toast('예제를 열었습니다. 이전 작업은 되돌리기로 돌아갑니다.'); }
  });
  $('new').addEventListener('click', () => {
    load(M.motion('새 동작', [M.kf('기본 서기', M.POSES[0].pose, 1500, 300)]));
    toast('새 동작을 시작합니다. 이전 작업은 되돌리기로 돌아갑니다.');
  });
  $('open').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try { load(M.parse(await f.text())); toast('파일을 열었습니다.'); } catch (err) { toast(err.message); }
  });
  $('save').addEventListener('click', () => download(fileName() + '.json', M.serialize(motion), 'application/json'));
  $('csv').addEventListener('click', () => download(fileName() + '.csv', M.toCsv(motion, calib), 'text/csv'));
  $('undo').addEventListener('click', () => travel(past, future));
  $('redo').addEventListener('click', () => travel(future, past));
  $('name').addEventListener('input', (e) => change('name', () => { motion.name = e.target.value; }));
  $('label').addEventListener('input', (e) => change('label' + sel, () => { motion.keyframes[sel].label = e.target.value; }));
  for (const key of ['move', 'hold']) {
    $(key).addEventListener('change', (e) => {
      const v = e.target.valueAsNumber;
      if (Number.isFinite(v)) change(null, () => { motion.keyframes[sel][key] = R.clamp(Math.round(v * 1000), ...M.LIMITS[key]); });
      e.target.value = motion.keyframes[sel][key] / 1000;
    });
  }
  $('add').addEventListener('click', () => {
    if (motion.keyframes.length >= M.LIMITS.frames) { toast('자세는 최대 ' + M.LIMITS.frames + '개입니다.'); return; }
    change(null, () => {
      motion.keyframes.splice(sel + 1, 0, M.kf('', motion.keyframes[sel].pose, 1000, 0));
      sel++;
    });
  });
  const shift = (d) => change(null, () => {
    const [k] = motion.keyframes.splice(sel, 1);
    sel += d;
    motion.keyframes.splice(sel, 0, k);
  });
  $('left').addEventListener('click', () => shift(-1));
  $('right').addEventListener('click', () => shift(1));
  $('del').addEventListener('click', () => change(null, () => { motion.keyframes.splice(sel, 1); }));
  $('mirror').addEventListener('click', () => change(null, () => { motion.keyframes[sel].pose = M.mirror(motion.keyframes[sel].pose); }));
  $('copyL').addEventListener('click', () => change(null, () => {
    const p = motion.keyframes[sel].pose;
    for (const id of R.IDS) if (id.startsWith('L.')) p[M.mirrorId(id)] = p[id];
  }));
  $('fix').addEventListener('click', () => change(null, () => {
    for (const f of M.tooFast(motion)) motion.keyframes[f.index].move = R.clamp(f.ms, ...M.LIMITS.move);
  }));
  $('loop').addEventListener('change', (e) => change(null, () => { motion.loop = e.target.checked; }));
  $('play').addEventListener('click', () => (playing() ? stop() : play()));
  $('seek').addEventListener('input', (e) => { stop(); showAt(e.target.valueAsNumber); });
  document.querySelector('.views').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b?.dataset.view) viewer.view(...b.dataset.view.split(',').map(Number));
    if (b?.dataset.zoom) viewer.zoom(Number(b.dataset.zoom));
  });
  document.addEventListener('keydown', (e) => {
    const typing = e.target.matches('input:not([type=range],[type=checkbox]),select');
    if ((e.ctrlKey || e.metaKey) && !typing) {
      const key = e.key.toLowerCase();
      if (key === 'z') { e.preventDefault(); if (e.shiftKey) travel(future, past); else travel(past, future); }
      if (key === 'y') { e.preventDefault(); travel(future, past); }
    } else if (e.code === 'Space' && !typing && !e.target.closest('button,summary,label,input')) {
      e.preventDefault();
      if (playing()) stop(); else play();
    }
  });
  render();
})();
