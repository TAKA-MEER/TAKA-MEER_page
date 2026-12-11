// 全ページ共通の動き：メニュー／見出しの出方／数字が転がる／線が引かれる
// JS が無いとき・動きを減らす設定のときは、何も隠さず最後の状態のまま見せる（CSS は .js があるときだけ隠す）。
(() => {
  const root = document.documentElement;
  root.classList.add('js');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- メニュー（操作への反応） ----
  const button = document.querySelector('.menu-button');
  const menu = document.getElementById('site-menu');
  if (button && menu) {
    const label = button.querySelector('.menu-button__label');
    const setOpen = (open) => {
      root.classList.toggle('menu-open', open);
      button.setAttribute('aria-expanded', String(open));
      if (label) label.textContent = open ? '閉じる' : 'メニュー';
    };
    button.addEventListener('click', () => setOpen(!root.classList.contains('menu-open')));
    menu.addEventListener('click', (e) => { if (e.target.closest('a')) setOpen(false); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && root.classList.contains('menu-open')) {
        setOpen(false);
        button.focus();
      }
    });
  }

  // ---- 大見出し：ページを開いたときに1回だけ、1行ずつ出す ----
  const heads = document.querySelectorAll('[data-reveal], [data-reveal-after]');
  requestAnimationFrame(() => requestAnimationFrame(() => {
    heads.forEach((el) => el.classList.add('is-in'));
  }));

  if (reduce || !('IntersectionObserver' in window)) return;

  // ---- 数字が転がる：<span data-odo>3.5</span> の中身が最後の値 ----
  const odos = [...document.querySelectorAll('[data-odo]')].map(buildOdo);

  // ---- 線が引かれる：<svg data-draw> の中の .draw ----
  const draws = [...document.querySelectorAll('[data-draw]')];
  draws.forEach((svg) => {
    svg.querySelectorAll('.draw').forEach((el) => {
      const len = Math.ceil(el.getTotalLength ? el.getTotalLength() : 0);
      el.style.strokeDasharray = `${len}`;
      el.style.strokeDashoffset = `${len}`;
    });
  });

  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      io.unobserve(entry.target);
      const el = entry.target;
      if (el.hasAttribute('data-odo')) rollOdo(el);
      if (el.hasAttribute('data-draw')) drawSvg(el);
    });
  }, { threshold: 0.4 });
  odos.forEach((el) => io.observe(el));
  draws.forEach((el) => io.observe(el));

  function buildOdo(el) {
    const text = el.textContent.trim();
    el.textContent = '';
    el.classList.add('odo');
    const said = document.createElement('span');
    said.className = 'visually-hidden';
    said.textContent = text;
    el.appendChild(said);
    for (const ch of text) {
      const part = document.createElement('span');
      part.setAttribute('aria-hidden', 'true');
      if (/\d/.test(ch)) {
        part.className = 'odo-d';
        const col = document.createElement('span');
        // 0〜9 を2回並べ、1回転してから止まる
        for (let i = 0; i < 20; i++) {
          const n = document.createElement('i');
          n.textContent = String(i % 10);
          col.appendChild(n);
        }
        col.dataset.to = String(10 + Number(ch));
        part.appendChild(col);
      } else {
        part.className = 'odo-p';
        part.textContent = ch;
      }
      el.appendChild(part);
    }
    return el;
  }

  function rollOdo(el) {
    el.querySelectorAll('.odo-d > span').forEach((col, i) => {
      col.style.transitionDelay = `${i * 0.08}s`;
      col.style.transform = `translateY(${-Number(col.dataset.to) * 1.15}em)`;
    });
  }

  function drawSvg(svg) {
    svg.querySelectorAll('.draw').forEach((el) => {
      const delay = Number(el.dataset.delay || 0);
      el.style.transition = `stroke-dashoffset ${el.dataset.dur || 1.6}s cubic-bezier(.4,0,.2,1) ${delay}s`;
      el.style.strokeDashoffset = '0';
    });
    svg.classList.add('is-drawn');
  }
})();

// ---- 実演スケジュール（トップ）：当日は、実演中の回・次の回に印をつけ、終わった回を薄くする ----
// 実演のない時間（data-open〜data-close の間）は、来場者が操作して体験できる時間
// 時刻は見ている端末の時計（日本時間）。URL に ?now=2026-12-12T14:35 をつけると、その時刻として表示を確かめられる
(() => {
  const box = document.querySelector('[data-demo]');
  if (!box) return;
  const [y, m, d] = box.dataset.demo.split('-').map(Number);
  const LEN = 5; // 1回の長さ（分）
  const at = (hhmm) => {
    const [h, mi] = hhmm.split(':').map(Number);
    return new Date(y, m - 1, d, h, mi);
  };
  const open = at(box.dataset.open);
  const close = at(box.dataset.close);
  const slots = [...box.querySelectorAll('li[data-start]')].map((li, i) => {
    const start = at(li.dataset.start);
    return { li, no: i + 1, start, end: new Date(start.getTime() + LEN * 60000) };
  });
  const status = box.querySelector('.demo__status');
  const test = new URLSearchParams(location.search).get('now');
  const offset = test && !Number.isNaN(Date.parse(test)) ? Date.parse(test) - Date.now() : 0;
  const hm = (t) => `${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')}`;
  const mark = (s, cls, label) => {
    s.li.classList.add(cls);
    const tag = document.createElement('span');
    tag.className = 'demo__tag';
    tag.textContent = label;
    s.li.append(tag);
  };
  const update = () => {
    const now = new Date(Date.now() + offset);
    slots.forEach((s) => {
      s.li.classList.remove('is-now', 'is-next', 'is-done');
      s.li.querySelector('.demo__tag')?.remove();
    });
    let text = '';
    if (now.getFullYear() === y && now.getMonth() === m - 1 && now.getDate() === d) {
      slots.forEach((s) => { if (now >= s.end) s.li.classList.add('is-done'); });
      const cur = slots.find((s) => now >= s.start && now < s.end);
      const next = slots.find((s) => now < s.start);
      if (cur) {
        mark(cur, 'is-now', '実演中');
        text = `いま、${cur.no}回目を実演しています（${hm(cur.end)}まで）。`;
      } else if (next) {
        mark(next, 'is-next', '次の実演');
        text = now >= open
          ? `いまは、高見舎を操作して体験できる時間です。次の実演は ${hm(next.start)} からです。`
          : `次の実演は ${hm(next.start)} からです。`;
      } else if (now < close) {
        text = `本日の実演は、すべて終わりました。${hm(close)}まで、高見舎を操作して体験できます。`;
      } else {
        text = '本日の実演は、すべて終わりました。';
      }
    }
    if (status.textContent !== text) status.textContent = text;
    status.hidden = !text;
  };
  update();
  setInterval(update, 30000);
})();
