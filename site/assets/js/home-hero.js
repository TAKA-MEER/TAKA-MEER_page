// トップの頭：下へ送ると機体のカメラが上がり、「カメラの高さ」の数字が転がる（設計書 §5、試作 top-a-v4）
// 3D が読めない・WebGL が無い・動きを減らす設定のときは .is-static にして、静止画と文字だけを見せる。
import { createRobotScene } from './robot-scene.js';

const pin = document.getElementById('home-pin');
const FROM = 2.5; // 始まり：lift/ の「カメラは床から約2.5m」（設計書 §12。決まったら直す）
const TO = 3.5;   // 最大：約3.5m

if (pin) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    pin.classList.add('is-static');
  } else {
    start(pin);
  }
}

function start(pin) {
  const stage = pin.querySelector('.home-stage');
  const canvas = pin.querySelector('.home-stage__canvas');
  const text = pin.querySelector('.home-hero__text');
  const readout = pin.querySelector('.home-readout');
  const cols = buildOdo(pin.querySelector('.home-readout__odo'), FROM.toFixed(1));
  const smooth = (a, b, x) => {
    const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
    return t * t * (3 - 2 * t);
  };

  // 区間の進み（0〜1）。数字は大見出しが流れきった所から、送った量に合わせて濃くなる（急に出さない）
  let progress = 0;
  let liftFrom = 0.14;
  const measure = () => {
    const r = pin.getBoundingClientRect();
    const span = r.height - stage.offsetHeight;
    progress = span > 0 ? Math.min(Math.max(-r.top / span, 0), 1) : 0;
    // 数字の位置は transform を含まない offsetTop で測る（濃さに合わせて動かしているため）
    const readoutTop = stage.getBoundingClientRect().top + readout.offsetTop;
    const gap = readoutTop - 16 - text.getBoundingClientRect().bottom;
    const fade = Math.max(120, innerHeight * 0.18);
    const appear = Math.min(Math.max(gap / fade, 0), 1);
    readout.style.setProperty('--appear', appear.toFixed(3));
    // カメラは「約2.5m」が濃くなりきってから伸び始める（PC は見出しが長く、数字の出が遅いため）
    if (span > 0) liftFrom = Math.min(Math.max(0.14, (-r.top + fade - gap) / span), 0.6);
    pin.classList.toggle('is-scrolled', r.top < -30);
  };
  addEventListener('scroll', measure, { passive: true });
  addEventListener('resize', measure);
  measure();

  const shift = () => parseFloat(getComputedStyle(pin).getPropertyValue('--shift')) || 0;
  createRobotScene(canvas, { target: [0, 1.95, 0], distance: 10.6, layout: () => ({ shiftX: shift() }) })
    .then((robot) => {
      pin.classList.add('is-live');
      const t0 = performance.now();
      let lift = 0;
      let last = 0;
      let shown = '';
      let raf = 0;
      let visible = true;

      const frame = (now) => {
        raf = 0;
        const t = (now - t0) / 1000;
        const dt = Math.min((now - (last || now)) / 1000, 0.1);
        last = now;
        // カメラは進み liftFrom（0.14 以降）〜0.94 で伸びる。フレームの速さによらず同じ時間で追いつく
        const target = smooth(liftFrom, 0.94, progress);
        lift += (target - lift) * (1 - Math.exp(-dt * 7));
        if (Math.abs(target - lift) < 0.004) lift = target;
        robot.setLift(lift);
        // 開いたときに少し回って向きを決め、あとはゆっくり揺れる（伸びるほど小さく）
        const intro = smooth(0, 1.8, t);
        robot.setYaw(0.55 - (1 - intro) * 1.1 + Math.sin(t * 0.5) * 0.12 * (1 - target * 0.6));
        robot.render();
        const value = (FROM + lift * (TO - FROM)).toFixed(1);
        if (value !== shown) {
          setOdo(cols, value);
          shown = value;
        }
        loop();
      };
      // 画面に見えている間だけ描く
      const loop = () => {
        if (!raf && visible && !document.hidden) raf = requestAnimationFrame(frame);
        else if (!visible || document.hidden) last = 0;
      };
      new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        loop();
      }).observe(stage);
      document.addEventListener('visibilitychange', loop);
      loop();
    })
    .catch(() => pin.classList.add('is-static'));
}

// 「2.5」→ 数字ごとに 0〜9 の列を作る（site.js の data-odo と同じ見た目の部品）
function buildOdo(el, value) {
  el.textContent = '';
  el.classList.add('odo');
  const cols = [];
  for (const ch of value) {
    const part = document.createElement('span');
    if (/\d/.test(ch)) {
      part.className = 'odo-d';
      const col = document.createElement('span');
      for (let i = 0; i < 10; i++) {
        const n = document.createElement('i');
        n.textContent = String(i);
        col.appendChild(n);
      }
      part.appendChild(col);
      cols.push(col);
    } else {
      part.className = 'odo-p';
      part.textContent = ch;
    }
    el.appendChild(part);
  }
  setOdo(cols, value);
  return cols;
}

function setOdo(cols, value) {
  const digits = value.replace(/\D/g, '');
  cols.forEach((col, i) => {
    col.style.transform = `translateY(${-Number(digits[i]) * 1.15}em)`;
  });
}
