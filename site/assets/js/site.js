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
