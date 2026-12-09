// 機能ページの頭の3D：下へ送ると、見るはカメラが伸び、測るはカメラが伸びてから腕が起きる。
// <div class="robot-stage" data-head-robot="lift|arm"> の中に静止画と canvas を置く。
// 3D が読めないときは静止画のまま。動きを減らす設定のときは最後の姿勢で1回だけ描く。
import { createRobotScene } from './robot-scene.js';

const stage = document.querySelector('[data-head-robot]');
if (stage) start(stage);

function start(stage) {
  const arm = stage.dataset.headRobot === 'arm';
  const clamp = (v) => Math.min(Math.max(v, 0), 1);
  const smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  };

  // 静止画と同じ構図（トップの頭と同じカメラ）で描く
  createRobotScene(stage.querySelector('canvas'), { target: [0, 1.95, 0], distance: 10.6, shiftX: 0 })
    .then((robot) => {
      // 測るは測定の手順（measure/ の「横を向いて腕を起こす」）と同じ順：横を向く → 上げる → 腕を起こす
      const yaw0 = 0.55;
      const yaw1 = arm ? 1.2 : yaw0;
      const pose = (f) => {
        if (arm) {
          robot.setYaw(yaw0 + (yaw1 - yaw0) * smooth(0, 0.3, f));
          robot.setLift(smooth(0.2, 0.6, f));
          robot.setArm(smooth(0.6, 1, f));
        } else {
          robot.setYaw(yaw0);
          robot.setLift(smooth(0, 1, f));
        }
        robot.render();
      };
      stage.classList.add('is-live');
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
        pose(1);
        return;
      }

      // スマホ：枠がまるごと画面に入ってから、枠の上がヘッダーに届くまでに、送る量に合わせて動く。
      // PC など、はじめから枠が全部見えていて送る余地がないときは、開いたときに1回だけ 2.4 秒で動く。
      const header = document.querySelector('.site-header')?.offsetHeight || 0;
      const box = stage.getBoundingClientRect();
      const top = box.top + scrollY;
      const autoplay = (top - header - 16) - Math.max(0, top + box.height - innerHeight) < innerHeight * 0.3;
      let target = 0;
      let now = 0;
      let raf = 0;
      let last = 0;
      let playFrom = 0;
      const frame = (t) => {
        raf = 0;
        if (autoplay) {
          now = clamp((t - (playFrom || (playFrom = t))) / 2400);
          pose(now);
          if (now < 1) raf = requestAnimationFrame(frame);
          return;
        }
        const dt = Math.min((t - (last || t)) / 1000, 0.1);
        last = t;
        now += (target - now) * (1 - Math.exp(-dt * 7));
        if (Math.abs(target - now) < 0.003) now = target;
        pose(now);
        if (now !== target) raf = requestAnimationFrame(frame);
        else last = 0;
      };
      pose(0);
      if (autoplay) {
        setTimeout(() => { raf = requestAnimationFrame(frame); }, 600);
        return;
      }
      const measure = () => {
        const r = stage.getBoundingClientRect();
        const y = r.top + scrollY;
        const start = Math.max(0, y + r.height - innerHeight);
        const end = Math.max(start + innerHeight * 0.3, y - header - 16);
        target = clamp((scrollY - start) / (end - start));
        if (target !== now && !raf) raf = requestAnimationFrame(frame);
      };
      addEventListener('scroll', measure, { passive: true });
      addEventListener('resize', measure);
      measure();
    })
    .catch(() => {});
}
