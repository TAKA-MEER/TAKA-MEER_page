// 機体の3Dビューア（盤の上を見る・盤の天面を測る ページ）
// モデルは tools/cad/export_measure_glb.py で Blender の測定期統合設計モデルから書き出した robot.glb。
// 可動部は名前つきのノード（lift_mid・lift_top・arm・tip・ドラム類）、
// 伸び縮みするロープ・ケーブルはモーフターゲット（morph_*）。動かし方は robot ノードの extras.taka にある。
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const MODEL_URL = new URL('../models/robot.glb', import.meta.url);
const STAND = 0.889;             // 盤面から機体の中心までの距離（m）。fk-system の立ち位置の下限（FK-V7）
const ANIM_SECONDS = 9;          // 格納→測定中にかかる時間

// スライダー（0〜1）の区切り。盤に向いたまま腕を起こすと盤に当たるので、
// 横を向く → 昇降機を上げる → 腕を起こす → 盤へ向き直る → 測定器を押し当てる（fk-system Spec-arm.md §2）
const PHASES = [
  { until: 0.15, label: '横を向く' },
  { until: 0.45, label: '昇降機を上げる' },
  { until: 0.7, label: '腕を起こす' },
  { until: 0.85, label: '盤へ向き直る' },
  { until: 1.0, label: '測定器を押し当てる' },
];

const root = document.querySelector('[data-lift-viewer]');
if (root) init(root);

function init(root) {
  const canvas = root.querySelector('canvas');
  const range = root.querySelector('input[type="range"]');
  const button = root.querySelector('button');
  const phaseOut = root.querySelector('[data-phase]');
  const liftOut = root.querySelector('[data-travel]');
  const armOut = root.querySelector('[data-arm]');
  const dateOut = root.querySelector('[data-model-date]');

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch (e) {
    root.classList.add('is-unsupported');
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  root.classList.add('is-ready', 'is-loading');
  range.disabled = button.disabled = true;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 50);
  camera.position.set(4.9, 3.0, 2.3);

  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 1.75, -0.9);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 0.8;
  controls.maxDistance = 9;
  controls.maxPolarAngle = THREE.MathUtils.degToRad(88);
  controls.update();

  scene.add(new THREE.HemisphereLight(0xffffff, 0x888877, 2.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  sun.position.set(3, 6, 4);
  scene.add(sun);
  const back = new THREE.DirectionalLight(0xffffff, 0.6);
  back.position.set(-3, 2, -4);
  scene.add(back);

  const env = buildEnvironment();
  scene.add(env.group);

  // 色はサイトの CSS 変数に合わせ、ダークモードの切り替えにも追従する（ロボットはモデルの色のまま）
  const applyTheme = () => {
    const css = getComputedStyle(document.documentElement);
    const c = (name) => new THREE.Color(css.getPropertyValue(name).trim());
    env.mat.floor.color = c('--panel-soft');
    env.mat.grid.color = c('--line');
    env.mat.board.color = c('--panel');
    env.mat.boardEdge.color = c('--muted');
    requestRender();
  };
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

  let robot = null;
  let u = 0;
  const turn = new THREE.Group();  // その場旋回（機体の中心まわり）
  scene.add(turn);

  // 姿勢を値で決める（m：昇降の伸び、deg：腕の角度、tip：測定器の押し出し）
  function pose({ mid, top, deg, tip }) {
    const k = robot.spec;
    const lift = mid + top;
    robot.liftMid.position.y = robot.base.liftMid + mid;
    robot.liftTop.position.y = robot.base.liftTop + lift;
    setRotation(robot.liftDrum, robot.base.liftDrum, [1, 0, 0], lift * k.drum_rad_per_m);
    setRotation(robot.pinion, robot.base.pinion, [1, 0, 0], lift * k.pinion_rad_per_m);
    const armRad = THREE.MathUtils.degToRad(deg - k.arm.stowed_deg);
    setRotation(robot.arm, robot.base.arm, k.arm.axis, armRad);
    setRotation(robot.armDrum, robot.base.armDrum, [1, 0, 0], (deg - k.arm.stowed_deg) * k.arm.drum_rad_per_deg);
    robot.tip.position.copy(robot.base.tip).addScaledVector(robot.tipDir, tip);

    // ロープ・ケーブル：昇降は2つのモーフの線形和、腕は角度の区間ごとに線形補間
    const steps = [k.arm.stowed_deg, ...k.arm.steps_deg];
    for (const mesh of robot.morphs) {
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

  // u（0〜1）を測定の流れの姿勢にする
  const setProgress = (value) => {
    u = THREE.MathUtils.clamp(value, 0, 1);
    const k = robot.spec;
    const seg = (a, b) => THREE.MathUtils.clamp((u - a) / (b - a), 0, 1);
    const yaw = seg(0, PHASES[0].until) - seg(PHASES[2].until, PHASES[3].until);
    const lift = seg(PHASES[0].until, PHASES[1].until);
    const arm = seg(PHASES[1].until, PHASES[2].until);
    const tip = seg(PHASES[3].until, PHASES[4].until);
    turn.rotation.y = yaw * Math.PI / 2;
    const deg = k.arm.stowed_deg + (k.arm.max_deg - k.arm.stowed_deg) * arm;
    pose({ mid: lift * k.lift.mid_max, top: lift * k.lift.top_max, deg, tip: tip * k.tip.max });

    range.value = Math.round(u * 1000);
    const phase = u <= 0 ? '格納' : u >= 1 ? '測定中' : PHASES.find((p) => u <= p.until).label;
    phaseOut.textContent = phase;
    liftOut.textContent = (lift * (k.lift.mid_max + k.lift.top_max)).toFixed(2);
    armOut.textContent = Math.round(deg);
    button.textContent = u >= 0.5 ? '格納する' : '測定する';
    requestRender();
  };

  new GLTFLoader().load(MODEL_URL.href, (gltf) => {
    const model = gltf.scene.getObjectByName('robot');
    const spec = model.userData.taka;
    const get = (name) => model.getObjectByName(name);
    robot = {
      spec,
      liftMid: get('lift_mid'),
      liftTop: get('lift_top'),
      liftDrum: get('lift_drum'),
      pinion: get('pinion'),
      arm: get('arm'),
      armDrum: get('arm_drum'),
      tip: get('tip'),
      tipDir: new THREE.Vector3(...spec.tip.dir).normalize(),
      morphs: [],
    };
    robot.base = {
      liftMid: robot.liftMid.position.y,
      liftTop: robot.liftTop.position.y,
      liftDrum: robot.liftDrum.quaternion.clone(),
      pinion: robot.pinion.quaternion.clone(),
      arm: robot.arm.quaternion.clone(),
      armDrum: robot.armDrum.quaternion.clone(),
      tip: robot.tip.position.clone(),
    };
    model.traverse((o) => {
      if (o.isMesh && o.morphTargetDictionary) robot.morphs.push(o);
      // 3D プリント部品はほぼ黒。環境マップを使わないので、金属感を抑えて形が見えるようにする
      if (o.isMesh && o.material) {
        o.material.metalness = Math.min(o.material.metalness ?? 0, 0.3);
      }
    });

    // 床（最下端）を y=0、走行部（固定部）の平面の中心を原点（旋回の中心）にそろえる
    gltf.scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const baseBox = new THREE.Box3().setFromObject(get('base_mesh') || model);
    model.position.x -= (baseBox.min.x + baseBox.max.x) / 2;
    model.position.z -= (baseBox.min.z + baseBox.max.z) / 2;
    model.position.y -= box.min.y;
    turn.add(gltf.scene);

    // 配電盤の目安：機体の中心から STAND 離れた所に盤面を置き、
    // 測定器を押し当てたときの先端の下に天面が来るようにする（機体の前は -Z）
    gltf.scene.updateMatrixWorld(true);
    const stowed = new THREE.Box3().setFromObject(model);
    const front = Math.min(-STAND, stowed.min.z - 0.05);
    setProgress(1);
    gltf.scene.updateMatrixWorld(true);
    const tipBox = new THREE.Box3().setFromObject(robot.tip);
    const tipZ = (tipBox.min.z + tipBox.max.z) / 2;
    env.placeBoard(tipBox.min.y, front, tipZ);

    if (dateOut && spec.exported) {
      const [y, m] = spec.exported.split('-');
      dateOut.textContent = `${y}年${Number(m)}月`;
    }
    root.classList.remove('is-loading');
    range.disabled = button.disabled = false;
    setProgress(0);
  }, undefined, () => {
    root.classList.remove('is-loading');
    root.classList.add('is-failed');
  });

  let anim = null;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  range.addEventListener('input', () => {
    anim = null;
    setProgress(range.value / 1000);
  });
  button.addEventListener('click', () => {
    const to = u >= 0.5 ? 0 : 1;
    if (reduceMotion.matches) {
      setProgress(to);
      return;
    }
    anim = { to, speed: 1 / ANIM_SECONDS };
    requestRender();
  });

  // 描画は必要なときだけ行う（スマホの電池を使いすぎない）
  let pending = false;
  let last = 0;
  function requestRender() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(frame);
  }
  function frame(now) {
    pending = false;
    const dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
    last = now;
    if (anim) {
      const step = anim.speed * dt * Math.sign(anim.to - u);
      const next = Math.abs(anim.to - u) <= Math.abs(step) ? anim.to : u + step;
      setProgress(next);
      if (next === anim.to) anim = null;
    }
    const moving = controls.update();
    renderer.render(scene, camera);
    if (anim || moving) requestRender();
    else last = 0;
  }
  controls.addEventListener('change', requestRender);

  let framed = false;
  new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    // 縦長（スマホ）では最初の視点を少し引き、腕を起こした先まで収める
    if (!framed) {
      framed = true;
      if (camera.aspect < 1) {
        camera.position.sub(controls.target).multiplyScalar(1.35).add(controls.target);
        controls.update();
      }
    }
    requestRender();
  }).observe(canvas);

  applyTheme();
}

const _q = new THREE.Quaternion();
function setRotation(node, base, axis, rad) {
  if (!node) return;
  _q.setFromAxisAngle(new THREE.Vector3(...axis), rad);
  node.quaternion.copy(base).multiply(_q);
}

// 床と、配電盤の目安（中身は描かない）
function buildEnvironment() {
  const mat = {
    floor: new THREE.MeshBasicMaterial(),
    grid: new THREE.LineBasicMaterial({ transparent: true, opacity: 0.6 }),
    board: new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.18, depthWrite: false }),
    boardEdge: new THREE.LineBasicMaterial(),
  };
  const group = new THREE.Group();

  const floor = new THREE.Mesh(new THREE.CircleGeometry(4, 64), mat.floor);
  floor.rotation.x = -Math.PI / 2;
  group.add(floor);
  const grid = new THREE.GridHelper(8, 16);
  grid.material = mat.grid;
  grid.position.y = 0.001;
  group.add(grid);

  const board = new THREE.Group();
  group.add(board);

  // 天面の高さ top、手前の面の z（front）、天面の中央の z（center）に合わせて盤の箱を作る
  function placeBoard(top, front, center) {
    board.clear();
    const depth = Math.max(0.6, 2 * (front - center));
    const geo = new THREE.BoxGeometry(1.4, top, depth);
    const mesh = new THREE.Mesh(geo, mat.board);
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), mat.boardEdge));
    mesh.position.set(0, top / 2, front - depth / 2);
    board.add(mesh);
  }

  return { group, placeBoard, mat };
}
