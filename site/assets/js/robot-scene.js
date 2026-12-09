// 頭の3D（トップ・見る・測る）：robot.glb を白い地に置き、昇降と腕の姿勢を 0〜1 で決める。
// モデルの中身（ノード名・extras.taka・モーフ）は lift-viewer.js と同じ読み方。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const MODEL_URL = new URL('../models/robot.glb', import.meta.url);
const SKY = 0x91BDE8;

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ target?: number[], distance?: number, shiftX?: number, rings?: boolean,
 *           layout?: (aspect: number) => { distance: number, shiftX: number, target?: number[] } }} opts
 * @returns {Promise<{ setLift(f:number):void, setArm(f:number):void, setYaw(rad:number):void,
 *                     render():void, dispose():void }>}
 */
export function createRobotScene(canvas, opts = {}) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch (e) {
    return Promise.reject(e);
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 60);
  const view = { target: opts.target || [0, 1.95, 0], distance: opts.distance || 10, shiftX: opts.shiftX || 0 };
  const dir = new THREE.Vector3(0.62, 0.26, 1).normalize();

  scene.add(new THREE.HemisphereLight(0xffffff, 0xaab6c0, 2.5));
  const sun = new THREE.DirectionalLight(0xffffff, 1.7);
  sun.position.set(3, 6, 4);
  scene.add(sun);
  const back = new THREE.DirectionalLight(0xffffff, 0.7);
  back.position.set(-3, 2, -4);
  scene.add(back);

  if (opts.rings !== false) {
    [[0.62, 0.85], [0.9, 0.55], [1.2, 0.3]].forEach(([r, o]) => {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(r, r + 0.012, 128),
        new THREE.MeshBasicMaterial({ color: SKY, transparent: true, opacity: o, side: THREE.DoubleSide }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.003;
      scene.add(ring);
    });
  }

  const turn = new THREE.Group();
  scene.add(turn);

  let size = { w: 0, h: 0 };
  function place() {
    const { w, h } = size;
    if (!w || !h) return;
    const aspect = w / h;
    if (opts.layout) Object.assign(view, opts.layout(aspect));
    const tgt = new THREE.Vector3(...view.target);
    camera.position.copy(tgt).addScaledVector(dir, view.distance);
    camera.lookAt(tgt);
    camera.aspect = aspect;
    camera.setViewOffset(w, h, -view.shiftX * w, 0, w, h);
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(() => {
    size = { w: canvas.clientWidth, h: canvas.clientHeight };
    if (!size.w || !size.h) return;
    renderer.setSize(size.w, size.h, false);
    place();
    renderer.render(scene, camera);
  });
  ro.observe(canvas);

  return new Promise((resolve, reject) => {
    new GLTFLoader().load(MODEL_URL.href, (gltf) => {
      const model = gltf.scene.getObjectByName('robot');
      const k = model.userData.taka;
      const get = (name) => model.getObjectByName(name);
      const r = {
        liftMid: get('lift_mid'), liftTop: get('lift_top'), liftDrum: get('lift_drum'), pinion: get('pinion'),
        arm: get('arm'), armDrum: get('arm_drum'), morphs: [],
      };
      const base = {
        liftMid: r.liftMid.position.y, liftTop: r.liftTop.position.y,
        liftDrum: r.liftDrum.quaternion.clone(), pinion: r.pinion.quaternion.clone(),
        arm: r.arm.quaternion.clone(), armDrum: r.armDrum.quaternion.clone(),
      };
      model.traverse((o) => {
        if (o.isMesh && o.morphTargetDictionary) r.morphs.push(o);
        if (o.isMesh && o.material) o.material.metalness = Math.min(o.material.metalness ?? 0, 0.3);
      });
      gltf.scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(model);
      const baseBox = new THREE.Box3().setFromObject(get('base_mesh') || model);
      model.position.x -= (baseBox.min.x + baseBox.max.x) / 2;
      model.position.z -= (baseBox.min.z + baseBox.max.z) / 2;
      model.position.y -= box.min.y;
      turn.add(gltf.scene);

      const q = new THREE.Quaternion();
      const rotate = (node, from, axis, rad) => {
        if (!node) return;
        q.setFromAxisAngle(new THREE.Vector3(...axis), rad);
        node.quaternion.copy(from).multiply(q);
      };
      const state = { lift: 0, arm: 0 };
      function pose() {
        const mid = state.lift * k.lift.mid_max;
        const top = state.lift * k.lift.top_max;
        const lift = mid + top;
        r.liftMid.position.y = base.liftMid + mid;
        r.liftTop.position.y = base.liftTop + lift;
        rotate(r.liftDrum, base.liftDrum, [1, 0, 0], lift * k.drum_rad_per_m);
        rotate(r.pinion, base.pinion, [1, 0, 0], lift * k.pinion_rad_per_m);
        const deg = k.arm.stowed_deg + (k.arm.max_deg - k.arm.stowed_deg) * state.arm;
        rotate(r.arm, base.arm, k.arm.axis, THREE.MathUtils.degToRad(deg - k.arm.stowed_deg));
        rotate(r.armDrum, base.armDrum, [1, 0, 0], (deg - k.arm.stowed_deg) * k.arm.drum_rad_per_deg);
        // ロープ・ケーブル：昇降は2つのモーフの線形和、腕は角度の区間ごとに線形補間（lift-viewer.js と同じ）
        const steps = [k.arm.stowed_deg, ...k.arm.steps_deg];
        for (const mesh of r.morphs) {
          const dict = mesh.morphTargetDictionary;
          const w = mesh.morphTargetInfluences;
          w.fill(0);
          if ('mid' in dict) w[dict.mid] = mid / k.lift.mid_max;
          if ('top' in dict) w[dict.top] = top / k.lift.top_max;
          for (let i = 1; i < steps.length; i++) {
            if (deg <= steps[i] || i === steps.length - 1) {
              const f = THREE.MathUtils.clamp((deg - steps[i - 1]) / (steps[i] - steps[i - 1]), 0, 1);
              const hi = dict[`arm${Math.round(steps[i])}`];
              const lo = i > 1 ? dict[`arm${Math.round(steps[i - 1])}`] : undefined;
              if (hi !== undefined) w[hi] = f;
              if (lo !== undefined) w[lo] = 1 - f;
              break;
            }
          }
        }
      }
      pose();
      const clamp01 = (v) => Math.min(Math.max(v, 0), 1);
      resolve({
        setLift(f) { state.lift = clamp01(f); pose(); },
        setArm(f) { state.arm = clamp01(f); pose(); },
        setYaw(rad) { turn.rotation.y = rad; },
        render() { renderer.render(scene, camera); },
        dispose() { ro.disconnect(); renderer.dispose(); },
      });
    }, undefined, reject);
  });
}
