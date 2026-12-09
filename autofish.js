
(function () {
  'use strict';

  // ---------------- ตั้งค่า ----------------
  const CFG = {
    castPower: 0.96,        // ปล่อยเหวี่ยงเมื่อแรงถึงเท่านี้ (0-1) เหวี่ยงไกล = ปลาหายากมากขึ้น ขยะน้อยลง
    biteDelay: [110, 260],  // ms หน่วงก่อนกดตอน "!" (เกมให้เวลาอย่างน้อย ~620ms)
    nextCastDelay: [350, 900], // ms พักก่อนเหวี่ยงรอบถัดไป
    reelAim: 0.30,          // ตำแหน่งเป้าในช่องเขียว (0 = ขอบซ้าย, 1 = ขอบขวา) ค่อนซ้ายเพราะปลามักกระชากให้ตึงขึ้น
    reelBand: 0.012,        // ระยะกันสั่น รอบเป้า
    monsterWaitMax: 120000, // ms รอให้มอนที่ติดเบ็ดตายนานสุดเท่านี้ แล้วค่อยตกต่อ
    hotkey: 'F8',
  };

  // ---------------- สมองของบอท (ฟังก์ชันล้วน ทดสอบได้นอกเกม) ----------------
  // ตอนดึงปลา: กดค้างเมื่อเข็มต่ำกว่าเป้า ปล่อยเมื่อสูงกว่าเป้า
  function reelHold(a, holding, cfg) {
    const lo = a.gLo, hi = a.gHi;
    const target = lo + (hi - lo) * cfg.reelAim;
    if (a.T < target - cfg.reelBand) return true;
    if (a.T > target + cfg.reelBand) return false;
    return holding;
  }
  // ตอนชาร์จแรงเหวี่ยง: ปล่อยเมื่อแรงถึง หรือแรงเริ่มตกลง (เลยจุดสูงสุดแล้ว)
  function castRelease(a, cfg) {
    return a.power >= cfg.castPower || a.pdir < 0;
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { reelHold, castRelease, CFG };
  if (typeof window === 'undefined') return;

  if (window.__ncAutoFish) { window.__ncAutoFish.show(); console.log('[ตกปลาออโต้] โหลดอยู่แล้ว'); return; }


  let keyDown = false;
  function sendKey(type) {
    const target = document.getElementById('view') || document.body || document.documentElement;
    target.dispatchEvent(new KeyboardEvent(type, { code: 'Space', key: ' ', keyCode: 32, which: 32, bubbles: true, cancelable: true, composed: true }));
  }

  const typing = () => { const el = document.activeElement; return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable); };
  function safeToPress() { const g = window.NC && window.NC.game, p = g && g.player; return !!(p && p.fishAct && !g.paused && !typing()); }
  function down() { if (!keyDown && safeToPress()) { keyDown = true; sendKey('keydown'); } }
  function up() { if (keyDown) { keyDown = false; sendKey('keyup'); } }

  const rnd = (r) => r[0] + Math.random() * (r[1] - r[0]);
  const now = () => performance.now();

  const S = {
    on: false, status: 'หยุดอยู่', caught: 0, lost: 0, monsters: 0, startedAt: 0,
    lastPhase: null, waitUntil: 0, bitePressAt: 0, pressedBite: false, monsterUntil: 0, monsterIds: null,
    lastStartTry: 0, startFails: 0, phaseAt: 0, resets: 0,
  };

  const PHASE_MAX = { ready: 8, aim: 4, fly: 3, wait: 30, nibble: 30, bite: 3, reel: 180, lift: 4, show: 6, lost: 4 };

  const game = () => window.NC && window.NC.game;

  function fishSpot(g, p) {
    const L = window.NC.Life;
    if (!L || !L.nearest) return null;
    const n = L.nearest(g, p);
    return n && n.skill === 'fish' ? n : null;
  }
  const alive = (e) => e && e.hp > 0 && e.state !== 'dead' && !e.dead && !e.gone;

  function step() {
    if (!S.on) return;
    const g = game(), p = g && g.player;
    if (!p) return setStatus('ยังไม่เจอตัวละคร (เข้าเกมก่อน)');
    const t = now();
    // ช่วงที่บอทต้องรอ ไม่นับเป็นการค้าง
    if (p.dead > 0) { up(); S.phaseAt = t; return setStatus('ตัวละครตาย — รอเกิดใหม่'); }
    if (g.paused) { up(); S.phaseAt = t; return setStatus('เกมหยุด/เปิดเมนูอยู่'); }
    if (typing()) { up(); S.phaseAt = t; return setStatus('กำลังพิมพ์แชทอยู่ — รอก่อน'); }
    const a = p.fishAct;

    if (!a) {
      up();
      if (S.pressedBite && t - S.bitePressAt < 1500) {
        S.pressedBite = false; S.monsters++;
        S.monsterUntil = t + CFG.monsterWaitMax;
        S.monsterIds = (g.enemies || []).filter((e) => alive(e) && /crab|turtle|frog/.test(e.type) && Math.hypot(e.x - p.x, e.y - p.y) < 500);
      }
      if (S.monsterIds && S.monsterIds.length) {
        S.monsterIds = S.monsterIds.filter(alive);
        if (S.monsterIds.length && t < S.monsterUntil) return setStatus(`มอนติดเบ็ด! ตีมอนก่อน (เหลือ ${S.monsterIds.length})`);
        S.monsterIds = null; S.waitUntil = t + 800;
      }
      if (p.lifeAct) return setStatus('กำลังทำอาชีพอื่นอยู่');
      if (t < S.waitUntil) return;
      if (!window.NC.Life || !window.NC.Life.work) return setStatus('เกมเวอร์ชันนี้ไม่มีฟังก์ชันเริ่มตกปลา (NC.Life.work)');
      const spot = fishSpot(g, p);
      if (!spot) { S.startFails = 0; return setStatus('ไม่ได้ยืนริมน้ำ — เดินไปริมน้ำก่อน'); }
      if (t - S.lastStartTry < (S.startFails > 3 ? 3000 : 1500)) return;
      S.lastStartTry = t;
      S.startFails++;
      window.NC.Life.work(g, p, spot);
      if (!p.fishAct && S.startFails > 3) {
        console.log('[ตกปลาออโต้] หยิบเบ็ดไม่ได้', { sit: p.sit, casting: p.casting, channel: p.channel, lifeAct: !!p.lifeAct });
        return setStatus(p.casting ? 'รอร่ายสกิลจบก่อน แล้วจะหยิบเบ็ดใหม่' : `หยิบเบ็ดไม่ได้ ลองใหม่เรื่อย ๆ (${S.startFails})`);
      }
      return setStatus('หยิบเบ็ด เริ่มตกปลา');
    }
    S.startFails = 0;

    const channelLost = !!(p.channel && !p.channel.fish);
    const stuck = a.phase === S.lastPhase && t - S.phaseAt > (PHASE_MAX[a.phase] || 30) * 1000;
    if (channelLost || stuck) {
      up();
      S.resets++;
      console.log('[ตกปลาออโต้] ตกปลาค้าง เริ่มใหม่', { phase: a.phase, channelLost, stuck });
      if (window.NC.Life && window.NC.Life.stopFishing) window.NC.Life.stopFishing(g, p);
      else p.fishAct = null;
      S.lastPhase = null; S.waitUntil = t + 1000;
      return setStatus('ตกปลาค้าง — เก็บเบ็ดแล้วเริ่มใหม่');
    }

    if (a.phase !== S.lastPhase) {
      if (a.phase === 'show') S.caught++;
      if (a.phase === 'lost') S.lost++;
      if (a.phase === 'ready' && S.lastPhase) S.waitUntil = t + rnd(CFG.nextCastDelay);
      if (a.phase === 'bite') { S.bitePressAt = t + rnd(CFG.biteDelay); S.pressedBite = false; }
      S.lastPhase = a.phase; S.phaseAt = t;
    }

    switch (a.phase) {
      case 'ready':
        up();
        if (t >= S.waitUntil) { down(); setStatus('ชาร์จแรงเหวี่ยง'); } else setStatus('พักแป๊บ');
        break;
      case 'aim':
        if (!keyDown) down();
        if (castRelease(a, CFG)) { up(); setStatus('เหวี่ยง!'); } else setStatus(`ชาร์จแรง ${Math.round(a.power * 100)}%`);
        break;
      case 'fly': case 'wait': case 'nibble':
        up(); 
        setStatus(a.phase === 'nibble' ? 'ปลาตอดเหยื่อ...' : 'รอปลากิน...');
        break;
      case 'bite':
        if (!S.pressedBite && t >= S.bitePressAt) { up(); down(); S.pressedBite = true; S.bitePressAt = t; }
        setStatus('ปลากิน! กด!');
        break;
      case 'reel': {
        S.pressedBite = false;
        if (reelHold(a, keyDown, CFG)) down(); else up();
        setStatus(`ดึงปลา ${Math.round((a.C || 0) * 100)}%  เข็ม ${(a.T || 0).toFixed(2)} [${a.gLo.toFixed(2)}–${a.gHi.toFixed(2)}]`);
        break;
      }
      default:
        up();
        setStatus(a.phase === 'lost' ? 'ปลาหลุด' : 'ได้ปลา!');
    }
  }

  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:12px;top:120px;z-index:2147483647;background:rgba(20,18,32,.92);color:#f3ecdc;' +
    'font:13px/1.45 Mitr,Tahoma,sans-serif;padding:10px 12px;border-radius:10px;border:1px solid #6b5a8e;min-width:230px;' +
    'box-shadow:0 4px 18px rgba(0,0,0,.5);user-select:none';
  box.innerHTML = '<div id="af-head" style="display:flex;align-items:center;gap:8px;cursor:move;font-weight:700;margin-bottom:6px">' +
    '<span>🎣 ตกปลาออโต้</span><span style="flex:1"></span><span id="af-x" style="cursor:pointer;opacity:.7" title="ซ่อน">✕</span></div>' +
    '<button id="af-btn" style="width:100%;padding:6px;border:0;border-radius:7px;font:inherit;font-weight:700;cursor:pointer"></button>' +
    '<div id="af-st" style="margin-top:7px;min-height:19px;color:#bfe4ff"></div>' +
    '<div id="af-n" style="margin-top:3px;opacity:.85"></div>' +
    `<div style="margin-top:4px;opacity:.55;font-size:11px">${CFG.hotkey} = เริ่ม/หยุด · ยืนริมน้ำก่อนกดเริ่ม</div>`;
  document.body.appendChild(box);
  const $ = (id) => box.querySelector('#' + id);
  const btn = $('af-btn');

  function render() {
    btn.textContent = S.on ? '■ หยุด' : '▶ เริ่ม';
    btn.style.background = S.on ? '#e0705c' : '#7cc76a';
    btn.style.color = '#1a1626';
    $('af-st').textContent = S.status;
    const mins = S.on ? Math.floor((now() - S.startedAt) / 60000) : 0;
    $('af-n').textContent = `ได้ ${S.caught} · หลุด ${S.lost} · มอน ${S.monsters}` + (S.resets ? ` · ค้าง ${S.resets}` : '') + (S.on ? ` · ${mins} นาที` : '');
  }
  function setStatus(s) { S.status = s; }

  function start() {
    if (!game()) { alert('ไม่เจอเกม — เปิดหน้า play.nightcamp.app แล้วเข้าเกมก่อน'); return; }
    S.on = true; S.startedAt = now(); S.lastPhase = null; S.waitUntil = 0; S.startFails = 0; S.lastStartTry = 0;
    setStatus('เริ่มแล้ว'); render();
  }
  function stop() { S.on = false; up(); setStatus('หยุดอยู่'); render(); }
  const toggle = () => (S.on ? stop() : start());
  btn.onclick = toggle;
  $('af-x').onclick = () => { box.style.display = 'none'; };
  addEventListener('keydown', (e) => { if (e.key === CFG.hotkey && e.isTrusted) { e.preventDefault(); toggle(); } }, true);

  (function drag() {
    let sx, sy, ox, oy, moving = false;
    $('af-head').addEventListener('mousedown', (e) => { moving = true; sx = e.clientX; sy = e.clientY; ox = box.offsetLeft; oy = box.offsetTop; e.preventDefault(); e.stopPropagation(); });
    addEventListener('mousemove', (e) => { if (moving) { box.style.left = ox + e.clientX - sx + 'px'; box.style.top = oy + e.clientY - sy + 'px'; } });
    addEventListener('mouseup', () => { moving = false; });
  })();

  let lastStep = 0;
  function frame() { const t = now(); if (t - lastStep > 8) { lastStep = t; try { step(); } catch (e) { console.error('[ตกปลาออโต้]', e); } } requestAnimationFrame(frame); }
  requestAnimationFrame(frame);
  setInterval(() => { if (now() - lastStep > 100) { lastStep = now(); try { step(); } catch (e) {} } }, 50);
  setInterval(render, 250);
  render();

  window.__ncAutoFish = { start, stop, toggle, cfg: CFG, state: S, show: () => { box.style.display = ''; } };
  console.log('[ตกปลาออโต้] พร้อมแล้ว — ยืนริมน้ำ แล้วกด "เริ่ม" หรือ ' + CFG.hotkey);
})();
