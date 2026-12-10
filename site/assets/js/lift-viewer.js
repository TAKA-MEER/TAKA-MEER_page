// 機体の3Dビューア（盤の上を見る・盤の天面を測る ページ）
// <figure data-lift-viewer="look"> は外観確認（見る）、data-lift-viewer だけなら測定（測る）の流れを動かす。
// モデルは tools/cad/export_measure_glb.py で Blender の測定期統合設計モデルから書き出した robot.glb。
// 可動部は名前つきのノード（lift_mid・lift_top・arm・tip・ドラム類）、
// 伸び縮みするロープ・ケーブルはモーフターゲット（morph_*）。動かし方は robot ノードの extras.taka にある。
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const MODEL_URL = new URL('../models/robot.glb', import.meta.url);
const STAND = 0.889;             // 盤面から機体の中心までの距離（m）。fk-system の立ち位置の下限（FK-V7）
const LOOK_YAW = THREE.MathUtils.degToRad(15); // 外観確認：左右へ見回す角度（映す枠が盤の幅 1.4m に収まる）
const SPOT = { w: 0.5, d: 0.45 };              // 外観確認：映している所の目安の枠（m、幅×奥行き）

// スライダー（0〜1）の区切りと、ボタン・表示の言葉
const MODES = {
  // 盤に向いたまま腕を起こすと盤に当たるので、
  // 横を向く → 昇降機を上げる → 腕を起こす → 盤へ向き直る → 測定器を押し当てる（fk-system Spec-arm.md §2）
  measure: {
    seconds: 9,
    phases: [
      { until: 0.15, label: '横を向く' },
      { until: 0.45, label: '昇降機を上げる' },
      { until: 0.7, label: '腕を起こす' },
      { until: 0.85, label: '盤へ向き直る' },
      { until: 1.0, label: '測定器を押し当てる' },
    ],
    rest: '格納', done: '測定中', go: '測定する', back: '格納する',
  },
  // 外観確認：映像を見ながら上げる → 盤の上へカメラを向ける → 左右を見回してキズや汚れを確かめる（lift/ の「盤の前での操作」）
  look: {
    seconds: 8,
    phases: [
      { until: 0.45, label: '昇降機を上げる' },
      { until: 0.65, label: 'カメラを盤の上へ向ける' },
      { until: 1.0, label: '左右を見回す' },
    ],
    rest: '格納', done: '盤の上を確認中', go: '盤の上を見る', back: '下げる',
  },
};

const root = document.querySelector('[data-lift-viewer]');
if (root) init(root);

function init(root) {
  const look = root.dataset.liftViewer === 'look';
  const M = look ? MODES.look : MODES.measure;
  const PHASES = M.phases;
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
  // 外観確認は盤の天面が見えるよう、少し上から見下ろす
  if (look) camera.position.set(4.6, 4.3, 2.4);
  else camera.position.set(4.9, 3.0, 2.3);

  const controls = new OrbitControls(camera, canvas);
  // 外観確認はカメラの頭と盤の天面が主役なので、少し高い所を見る
  controls.target.set(0, look ? 2.1 : 1.75, -0.9);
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

  // 色はサイトの CSS 変数（白い地に青）に合わせる（ロボットはモデルの色のまま）
  const applyTheme = () => {
    const css = getComputedStyle(document.documentElement);
    const c = (name) => new THREE.Color(css.getPropertyValue(name).trim());
    env.mat.floor.color = c('--white');
    env.mat.grid.color = c('--pale');
    env.mat.board.color = c('--pale');
    env.mat.boardEdge.color = c('--sky');
    view.fill.color = view.side.color = view.edge.color = c('--sky');
    requestRender();
  };

  let robot = null;
  let u = 0;
  const board = { top: 0, far: 0, pitch: 0 }; // 盤の天面の高さ・奥の端の z、天面の中ほどを向くカメラの下向きの角度
  const turn = new THREE.Group();  // その場旋回（機体の中心まわり）
  scene.add(turn);

  // 外観確認：カメラが映している所の目安。天面の上の枠と、カメラから枠へ広がるうすい青の四角すい
  const view = (() => {
    const glass = { transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide };
    const fill = new THREE.MeshBasicMaterial(glass);
    const side = new THREE.MeshBasicMaterial(glass);
    const edge = new THREE.LineBasicMaterial({ transparent: true, opacity: 0 });
    const spot = new THREE.BufferGeometry();     // 枠：4つの角
    spot.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
    spot.setIndex([0, 1, 2, 0, 2, 3]);
    const cone = new THREE.BufferGeometry();     // 四角すい：カメラ（0）と4つの角（1〜4）
    cone.setAttribute('position', new THREE.BufferAttribute(new Float32Array(15), 3));
    cone.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1]);
    const group = new THREE.Group();
    group.add(new THREE.Mesh(spot, fill), new THREE.LineLoop(spot, edge), new THREE.Mesh(cone, side));
    group.visible = false;
    group.renderOrder = 1;
    scene.add(group);
    return { group, spot, cone, fill, side, edge };
  })();
  const _cam = new THREE.Vector3();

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

  // u（0〜1）を外観確認の流れの姿勢にする。腕はしまったまま、機体は盤を向いたまま
  const setLook = () => {
    const k = robot.spec;
    const seg = (a, b) => {
      const t = THREE.MathUtils.clamp((u - a) / (b - a), 0, 1);
      return t * t * (3 - 2 * t);
    };
    const lift = seg(0, PHASES[0].until);
    const tilt = seg(PHASES[0].until, PHASES[1].until);
    const sweep = THREE.MathUtils.clamp((u - PHASES[1].until) / (PHASES[2].until - PHASES[1].until), 0, 1);
    turn.rotation.y = 0;
    pose({ mid: lift * k.lift.mid_max, top: lift * k.lift.top_max, deg: k.arm.stowed_deg, tip: 0 });
    // 見回し：まん中 → 片側 → 反対側 → まん中
    const yaw = Math.sin(sweep * Math.PI * 2) * LOOK_YAW;
    const down = tilt * board.pitch;
    setRotation(robot.camYaw, robot.base.camYaw, k.cam.yaw_axis, yaw);
    setRotation(robot.camPitch, robot.base.camPitch, k.cam.pitch_axis, -down);
    placeView(yaw, down, tilt);
    liftOut.textContent = (lift * (k.lift.mid_max + k.lift.top_max)).toFixed(2);
  };

  // 映している所の目安を置く：カメラの向き（yaw・下向き down）の先の天面に枠。向けるにつれて濃くなる
  const placeView = (yaw, down, fade) => {
    robot.camPitch.getWorldPosition(_cam);
    const high = _cam.y - board.top;
    view.group.visible = fade > 0.01 && high > 0;
    if (!view.group.visible) return;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);  // カメラの前（水平）
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);   // カメラの右
    // 下を向き始めは天面の奥に当たる。奥の端からはみ出さないところで止める
    const reach = Math.min(down > 0.001 ? high / Math.tan(down) : Infinity, (_cam.z - board.far) - SPOT.d / 2);
    const cx = _cam.x + fx * reach, cz = _cam.z + fz * reach, y = board.top + 0.004;
    const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [
      cx + rx * a * SPOT.w / 2 + fx * b * SPOT.d / 2, y, cz + rz * a * SPOT.w / 2 + fz * b * SPOT.d / 2,
    ]);
    view.spot.attributes.position.array.set(pts.flat());
    view.cone.attributes.position.array.set([_cam.x, _cam.y, _cam.z, ...pts.flat()]);
    view.spot.attributes.position.needsUpdate = view.cone.attributes.position.needsUpdate = true;
    view.spot.computeBoundingSphere();
    view.cone.computeBoundingSphere();
    view.fill.opacity = 0.35 * fade;
    view.side.opacity = 0.18 * fade;
    view.edge.opacity = fade;
  };

  // u（0〜1）を姿勢にする
  const setProgress = (value) => {
    u = THREE.MathUtils.clamp(value, 0, 1);
    if (look) setLook();
    else setMeasure();
    range.value = Math.round(u * 1000);
    phaseOut.textContent = u <= 0 ? M.rest : u >= 1 ? M.done : PHASES.find((p) => u <= p.until).label;
    button.textContent = u >= 0.5 ? M.back : M.go;
    requestRender();
  };

  // u（0〜1）を測定の流れの姿勢にする
  const setMeasure = () => {
    const k = robot.spec;
    const seg = (a, b) => THREE.MathUtils.clamp((u - a) / (b - a), 0, 1);
    const yaw = seg(0, PHASES[0].until) - seg(PHASES[2].until, PHASES[3].until);
    const lift = seg(PHASES[0].until, PHASES[1].until);
    const arm = seg(PHASES[1].until, PHASES[2].until);
    const tip = seg(PHASES[3].until, PHASES[4].until);
    turn.rotation.y = yaw * Math.PI / 2;
    const deg = k.arm.stowed_deg + (k.arm.max_deg - k.arm.stowed_deg) * arm;
    pose({ mid: lift * k.lift.mid_max, top: lift * k.lift.top_max, deg, tip: tip * k.tip.max });
    liftOut.textContent = (lift * (k.lift.mid_max + k.lift.top_max)).toFixed(2);
    if (armOut) armOut.textContent = Math.round(deg);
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
      camYaw: get('cam_yaw'),
      camPitch: get('cam_pitch'),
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
      camYaw: robot.camYaw?.quaternion.clone(),
      camPitch: robot.camPitch?.quaternion.clone(),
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
    // 測定器を押し当てたときの先端の下に天面が来るようにする（機体の前は -Z）。見る・測るで同じ盤
    gltf.scene.updateMatrixWorld(true);
    const stowed = new THREE.Box3().setFromObject(model);
    const front = Math.min(-STAND, stowed.min.z - 0.05);
    turn.rotation.y = 0;
    pose({ mid: spec.lift.mid_max, top: spec.lift.top_max, deg: spec.arm.max_deg, tip: spec.tip.max });
    gltf.scene.updateMatrixWorld(true);
    const tipBox = new THREE.Box3().setFromObject(robot.tip);
    const tipZ = (tipBox.min.z + tipBox.max.z) / 2;
    board.top = tipBox.min.y;
    env.placeBoard(board.top, front, tipZ);
    // 外観確認：上げきったカメラが天面の中ほど（測定器を当てる所と同じ奥行き）を向く角度
    board.far = front - Math.max(0.6, 2 * (front - tipZ));
    if (look) {
      pose({ mid: spec.lift.mid_max, top: spec.lift.top_max, deg: spec.arm.stowed_deg, tip: 0 });
      robot.camPitch.getWorldPosition(_cam);
      board.pitch = Math.atan2(_cam.y - board.top, _cam.z - tipZ);
    }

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
    anim = { to, speed: 1 / M.seconds };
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
