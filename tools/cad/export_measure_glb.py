"""測定期統合設計の Blender モデル（.blend）から、サイトの3Dビューア用 glb を書き出す。

Blender（4.2 以降）で動かす。Windows・Ubuntu のどちらでもよい。

    blender -b <測定期統合設計.blend> --python tools/cad/export_measure_glb.py -- [出力先]

出力先の既定は site/assets/models/robot.glb。

.blend は「操作（ここの値で可動部を動かす）」のカスタムプロパティから、ドライバで可動部を動かす作り。
Web ではドライバが使えないので、次のように変換する。

1. デモの動き（アクション）を外し、全ての値を格納の姿勢（腕 10.71771°・他 0）にする
2. 可動部（MOVING）ごとに部品をまとめる。ドライバは消し、動かし方は robot ノードの extras に書く
3. 複数の可動部にまたがって伸び縮みするもの（ロープ・ケーブル。HOOK で引っぱっている）は、
   姿勢を変えたときの形をシェイプキー（glTF のモーフターゲット）にする。ビューアで重みを決める
4. 面数の多い部品（市販品の STEP など）を間引き、カーブの分割を減らす
5. glb で書き出す（ファイル名・ノード名は英数字）

.blend の可動部やドライバの式が変わったら、MOVING・POSE・MORPHS と extras を直す。
"""

import datetime
import math
import os
import sys

import json
import struct

import bpy
import numpy as np  # Blender に同梱

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DEFAULT = os.path.join(HERE, "..", "..", "site", "assets", "models", "robot.glb")

CONTROL = "操作（ここの値で可動部を動かす）"
ROOT = "機体（全体を動かす）"

# 可動部：.blend の名前 → glb のノード名。ここに無いもの（とその子）は親の可動部と一緒に動く
MOVING = {
    "昇降_中段": "lift_mid",
    "昇降": "lift_top",
    "カメラ旋回": "cam_yaw",
    "カメラ俯仰": "cam_pitch",
    "腕の支点": "arm",
    "先端の可動部": "tip",
    "腕のドラム": "arm_drum",
    "巻取りドラム": "lift_drum",
    "エンコーダのピニオン": "pinion",
}

ARM_STOWED = 10.71771  # 腕の格納角（°）。ドライバの式の定数
POSE = {  # 格納の姿勢
    "昇降_中段_mm": 0.0,
    "昇降_上段_mm": 0.0,
    "腕_deg": ARM_STOWED,
    "先端_mm": 0.0,
    "カメラ旋回_deg": 0.0,
    "カメラ俯仰_deg": 0.0,
}
LIFT_MID_MAX = 557.0  # mm。高さ約 1.1 m の横棒に当たるまで（使い方.md）
LIFT_TOP_MAX = 250.0  # mm。CAD で部品が当たるまで
TIP_MAX = 150.0       # mm。ストロークは未定（仮）
ARM_STEPS = [30.0, 50.0, 70.0, 90.0]  # 腕を起こすロープのモーフを取る角度

# 伸び縮みするもの：名前 → モーフターゲット（名前, 変える値）
MORPHS_LIFT = [("mid", {"昇降_中段_mm": LIFT_MID_MAX}), ("top", {"昇降_上段_mm": LIFT_TOP_MAX})]
MORPHS = {
    "ロープ-1": MORPHS_LIFT,
    "電源ケーブル(赤)": MORPHS_LIFT,
    "電源ケーブル(黒)": MORPHS_LIFT,
    "腕を起こすロープ": MORPHS_LIFT + [(f"arm{int(a)}", {"腕_deg": a}) for a in ARM_STEPS],
}

# 間引き：面数が FACE_KEEP を超えた分は FACE_RATIO だけ残し、最大 FACE_MAX 面にする
FACE_KEEP = 150
FACE_RATIO = 0.1
FACE_MAX = 1200


def set_pose(values):
    ctl = bpy.data.objects[CONTROL]
    for k, v in {**POSE, **values}.items():
        ctl[k] = v
    ctl.update_tag()
    bpy.context.view_layer.update()


def group_of(obj):
    """obj が一緒に動く可動部（.blend の名前）。可動部でなければ ROOT。"""
    o = obj
    while o is not None:
        if o.name in MOVING:
            return o.name
        if o.name == ROOT:
            return ROOT
        o = o.parent
    return None


def evaluated_mesh(obj, name):
    dg = bpy.context.evaluated_depsgraph_get()
    return bpy.data.meshes.new_from_object(obj.evaluated_get(dg), preserve_all_data_layers=False, depsgraph=dg)


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = os.path.abspath(argv[0] if argv else OUT_DEFAULT)

    ctl = bpy.data.objects[CONTROL]
    if ctl.animation_data:
        ctl.animation_data.action = None
    scene = bpy.context.scene
    scene.frame_set(1)

    # カーブの分割を減らす（伸び縮みするものも、形を取る前に減らす）
    for c in bpy.data.curves:
        c.resolution_u = min(c.resolution_u, 4)
        c.bevel_resolution = min(c.bevel_resolution, 1)
    set_pose({})

    root = bpy.data.objects[ROOT]
    parts = [o for o in root.children_recursive if o.type in ("MESH", "CURVE") and o.visible_get()]

    # 伸び縮みするもののモーフ（姿勢ごとの頂点位置）を先に取る
    morph_coords = {}
    for name, targets in MORPHS.items():
        obj = bpy.data.objects[name]
        shapes = []
        for tname, values in targets:
            set_pose(values)
            m = evaluated_mesh(obj, name)
            shapes.append((tname, [v.co.copy() for v in m.vertices]))
            bpy.data.meshes.remove(m)
        morph_coords[name] = shapes
    set_pose({})

    # 出力用のシーン：可動部ごとの空ノードと、まとめたメッシュ
    out_scene = bpy.data.scenes.new("export")
    coll = out_scene.collection

    def add(obj):
        coll.objects.link(obj)
        return obj

    nodes = {}
    robot = add(bpy.data.objects.new("robot", None))
    robot.matrix_world = root.matrix_world.copy()
    nodes[ROOT] = robot

    def node_for(src_name):
        if src_name in nodes:
            return nodes[src_name]
        src = bpy.data.objects[src_name]
        parent = node_for(group_of(src.parent))
        n = add(bpy.data.objects.new(MOVING[src_name], None))
        n.parent = parent
        n.matrix_world = src.matrix_world.copy()
        nodes[src_name] = n
        return n

    for name in MOVING:
        node_for(name)

    stats = {"before": 0, "after": 0}
    by_group = {}
    for obj in parts:
        mesh = evaluated_mesh(obj, obj.name)
        if not mesh.polygons:
            bpy.data.meshes.remove(mesh)
            continue
        group = group_of(obj)
        o = add(bpy.data.objects.new(obj.name, mesh))
        o.matrix_world = obj.matrix_world.copy()
        if obj.name in MORPHS:
            # 伸び縮みするものはまとめず、シェイプキーを付ける（ROOT 直下で動かない前提）
            o.shape_key_add(name="Basis")
            for tname, coords in morph_coords[obj.name]:
                key = o.shape_key_add(name=tname, from_mix=False)
                for i, co in enumerate(coords):
                    key.data[i].co = co
            o.name = "morph_" + {"ロープ-1": "lift_rope", "電源ケーブル(赤)": "cable_red",
                                 "電源ケーブル(黒)": "cable_black", "腕を起こすロープ": "arm_rope"}[obj.name]
            parent = nodes[group]
            mw = o.matrix_world.copy()
            o.parent = parent
            o.matrix_world = mw
            n = len(mesh.polygons)
            stats["before"] += n
            stats["after"] += n
            continue
        n = len(mesh.polygons)
        stats["before"] += n
        if n > FACE_KEEP:
            target = min(FACE_MAX, FACE_KEEP + (n - FACE_KEEP) * FACE_RATIO)
            # 間引きは元のシーンで評価する（出力用シーンには depsgraph が無い）
            tmp = bpy.data.objects.new("tmp", mesh)
            scene.collection.objects.link(tmp)
            mod = tmp.modifiers.new("decimate", "DECIMATE")
            mod.ratio = target / n
            mod.use_collapse_triangulate = True
            dg = bpy.context.evaluated_depsgraph_get()
            new = bpy.data.meshes.new_from_object(tmp.evaluated_get(dg), depsgraph=dg)
            bpy.data.objects.remove(tmp)
            o.data = new
            bpy.data.meshes.remove(mesh)
        stats["after"] += len(o.data.polygons)
        by_group.setdefault(group, []).append(o)

    # 可動部ごとに1つのメッシュへまとめる（描画回数を減らす）
    for group, objs in by_group.items():
        parent = nodes[group]
        for o in objs:
            o.data.transform(parent.matrix_world.inverted() @ o.matrix_world)
            o.matrix_world = parent.matrix_world.copy()
        with bpy.context.temp_override(active_object=objs[0], selected_editable_objects=objs,
                                       object=objs[0], scene=out_scene,
                                       view_layer=out_scene.view_layers[0]):
            bpy.ops.object.join()
        joined = objs[0]
        joined.name = (MOVING.get(group) or "base") + "_mesh"
        joined.parent = parent
        joined.matrix_parent_inverse.identity()
        joined.matrix_basis.identity()
        joined.data.shade_smooth()
        joined.data.set_sharp_from_angle(angle=math.radians(35))

    # 寸法（格納姿勢、glTF の向き：+Y 上・-Z 前）
    from mathutils import Vector
    lo = Vector((1e9, 1e9, 1e9))
    hi = -lo
    for o in coll.objects:
        if o.type != "MESH":
            continue
        for v in o.data.vertices:
            w = o.matrix_world @ v.co
            lo = Vector(map(min, lo, w))
            hi = Vector(map(max, hi, w))

    # 先端（測定器の下面）の位置：格納・測定中
    tip_src = bpy.data.objects["先端の可動部"]
    def tip_lowest(values):
        set_pose(values)
        z = 1e9
        y = 0
        for o in tip_src.children_recursive:
            if o.type == "MESH":
                for v in o.data.vertices:
                    w = o.matrix_world @ v.co
                    if w.z < z:
                        z, y = w.z, w.y
        return z, y
    meas = {"昇降_中段_mm": LIFT_MID_MAX, "昇降_上段_mm": LIFT_TOP_MAX, "腕_deg": 90.0}
    tip_z_arm, tip_y = tip_lowest(meas)
    tip_z_push, _ = tip_lowest({**meas, "先端_mm": TIP_MAX})
    set_pose({})

    # 動かし方（ドライバの式を glTF の座標に直したもの。Blender (x, y, z) → glTF (x, z, -y)）
    def gl(v):
        return [v[0], v[2], -v[1]]
    tip_dir = gl((-0.000230, -0.982555, -0.185970))
    robot["taka"] = {
        "exported": datetime.date.today().isoformat(),
        "source": "測定期統合設計.blend（SOLIDWORKS 統合設計.SLDASM 2026-12-08 版から作成）",
        "size": [hi.x - lo.x, hi.z - lo.z, hi.y - lo.y],
        "lift": {"mid_max": LIFT_MID_MAX / 1000, "top_max": LIFT_TOP_MAX / 1000, "axis": [0, 1, 0]},
        "drum_rad_per_m": 2 / 0.0300,
        "pinion_rad_per_m": -2 / 0.0300 * 4.4018,
        "arm": {"stowed_deg": ARM_STOWED, "max_deg": 90.0, "axis": [1, 0, 0],
                "steps_deg": ARM_STEPS, "drum_rad_per_deg": -0.148264},
        "tip": {"max": TIP_MAX / 1000, "dir": tip_dir},
        "cam": {"yaw_axis": [0, 1, 0], "pitch_axis": [1, 0, 0]},
        "measure_pose": {"tip_bottom": tip_z_push - lo.z, "tip_bottom_arm": tip_z_arm - lo.z,
                         "tip_forward": tip_y},
        "morph": {"mid": LIFT_MID_MAX / 1000, "top": LIFT_TOP_MAX / 1000},
    }

    with bpy.context.temp_override(scene=out_scene, view_layer=out_scene.view_layers[0]):
        bpy.ops.export_scene.gltf(
            filepath=out,
            export_format="GLB",
            use_active_scene=True,
            export_extras=True,
            export_apply=False,
            export_morph=True,
            export_morph_normal=False,
            export_animations=False,
            export_cameras=False,
            export_lights=False,
            export_yup=True,
            export_texcoords=False,
            export_normals=True,
            export_materials="EXPORT",
            export_image_format="NONE",
        )
    raw = os.path.getsize(out)
    quantize_glb(out)
    print(f"faces {stats['before']} -> {stats['after']}")
    print(f"quantized {raw / 1e6:.2f} MB ->")
    print("size(m)", list(robot["taka"]["size"]))
    print("measure", robot["taka"]["measure_pose"].to_dict())
    print(f"wrote {out} ({os.path.getsize(out) / 1e6:.2f} MB)")


# ---- 書き出した glb の量子化（KHR_mesh_quantization）----
# 頂点位置を int16、法線を int8 にして容量を約半分にする。
# 量子化を戻す行列は、メッシュを持つノードに子ノードを1段足してそこに置く。
# モーフターゲットを持つメッシュ（ロープ・ケーブル）は小さいのでそのまま。

def read_glb(path):
    data = open(path, "rb").read()
    json_len = struct.unpack_from("<I", data, 12)[0]
    gltf = json.loads(data[20:20 + json_len])
    return gltf, data[20 + json_len + 8:]


def write_glb(path, gltf, binary):
    js = json.dumps(gltf, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    js += b" " * (-len(js) % 4)
    binary += b"\0" * (-len(binary) % 4)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(binary)))
        f.write(struct.pack("<II", len(js), 0x4E4F534A) + js)
        f.write(struct.pack("<II", len(binary), 0x004E4942) + binary)


def accessor_array(gltf, binary, index):
    acc = gltf["accessors"][index]
    if "sparse" in acc:  # モーフターゲットは疎で書かれることがある。密にして返す
        sp = acc["sparse"]
        width = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[acc["type"]]
        base = {k: v for k, v in acc.items() if k != "sparse"}
        if "bufferView" in base:
            dense = accessor_array({**gltf, "accessors": [base]}, binary, 0).copy()
        else:
            dense = np.zeros((acc["count"], width), np.float32)
        ia = {"bufferView": sp["indices"]["bufferView"], "byteOffset": sp["indices"].get("byteOffset", 0),
              "componentType": sp["indices"]["componentType"], "count": sp["count"], "type": "SCALAR"}
        va = {"bufferView": sp["values"]["bufferView"], "byteOffset": sp["values"].get("byteOffset", 0),
              "componentType": acc["componentType"], "count": sp["count"], "type": acc["type"]}
        tmp = {**gltf, "accessors": [ia, va]}
        dense[accessor_array(tmp, binary, 0)] = accessor_array(tmp, binary, 1)
        return dense
    view = gltf["bufferViews"][acc["bufferView"]]
    dtype = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}[acc["componentType"]]
    width = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[acc["type"]]
    offset = view.get("byteOffset", 0) + acc.get("byteOffset", 0)
    stride = view.get("byteStride", 0) or np.dtype(dtype).itemsize * width
    raw = np.frombuffer(binary, np.uint8, count=stride * (acc["count"] - 1) + np.dtype(dtype).itemsize * width,
                        offset=offset)
    rows = np.lib.stride_tricks.as_strided(raw, (acc["count"], np.dtype(dtype).itemsize * width), (stride, 1))
    arr = np.ascontiguousarray(rows).view(dtype).reshape(acc["count"], width)
    return arr[:, 0] if width == 1 else arr


def quantize_glb(path):
    gltf, binary = read_glb(path)
    blob = bytearray()
    views, accessors = [], []

    def add_view(array, target=None, stride=None):
        blob.extend(b"\0" * (-len(blob) % 4))
        view = {"buffer": 0, "byteOffset": len(blob), "byteLength": array.nbytes}
        if target:
            view["target"] = target
        if stride:
            view["byteStride"] = stride
        blob.extend(array.tobytes())
        views.append(view)
        return len(views) - 1

    def add_acc(acc):
        accessors.append(acc)
        return len(accessors) - 1

    def copy_acc(index):
        a = {k: v for k, v in gltf["accessors"][index].items() if k != "sparse"}
        arr = accessor_array(gltf, binary, index)
        a["bufferView"] = add_view(np.ascontiguousarray(arr))
        a.pop("byteOffset", None)
        return add_acc(a)

    mesh_dequant = {}
    for mi, mesh in enumerate(gltf["meshes"]):
        morph = any("targets" in p for p in mesh["primitives"])
        if morph:
            for p in mesh["primitives"]:
                p["attributes"] = {k: copy_acc(v) for k, v in p["attributes"].items()}
                p["targets"] = [{k: copy_acc(v) for k, v in t.items()} for t in p.get("targets", [])]
                if "indices" in p:
                    p["indices"] = copy_acc(p["indices"])
            continue
        prims = [(accessor_array(gltf, binary, p["attributes"]["POSITION"]).astype(np.float64),
                  accessor_array(gltf, binary, p["attributes"]["NORMAL"]).astype(np.float64),
                  accessor_array(gltf, binary, p["indices"])) for p in mesh["primitives"]]
        allpos = np.concatenate([pos for pos, _, _ in prims])
        lo, hi = allpos.min(axis=0), allpos.max(axis=0)
        center = (lo + hi) / 2
        half = max(float((hi - lo).max()) / 2, 1e-9)  # 法線が歪まないよう等倍
        for p, (pos, nrm, idx) in zip(mesh["primitives"], prims):
            q = np.zeros((len(pos), 4), np.int16)
            q[:, :3] = np.round((pos - center) / half * 32767)
            n = np.zeros((len(nrm), 4), np.int8)
            n[:, :3] = np.round(nrm / np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-9) * 127)
            idx = idx.astype(np.uint16 if len(pos) < 65536 else np.uint32)
            p["attributes"] = {
                "POSITION": add_acc({"bufferView": add_view(q, 34962, 8), "componentType": 5122, "normalized": True,
                                     "count": len(pos), "type": "VEC3",
                                     "min": q[:, :3].min(axis=0).tolist(), "max": q[:, :3].max(axis=0).tolist()}),
                "NORMAL": add_acc({"bufferView": add_view(n, 34962, 4), "componentType": 5120, "normalized": True,
                                   "count": len(nrm), "type": "VEC3"}),
            }
            p["indices"] = add_acc({"bufferView": add_view(idx, 34963),
                                    "componentType": 5123 if idx.dtype == np.uint16 else 5125,
                                    "count": len(idx), "type": "SCALAR"})
        mesh_dequant[mi] = [half, 0, 0, 0, 0, half, 0, 0, 0, 0, half, 0, *center.tolist(), 1]

    for node in list(gltf["nodes"]):
        mi = node.get("mesh")
        if mi in mesh_dequant:
            del node["mesh"]
            gltf["nodes"].append({"mesh": mi, "matrix": mesh_dequant[mi]})
            node.setdefault("children", []).append(len(gltf["nodes"]) - 1)

    gltf["accessors"] = accessors
    gltf["bufferViews"] = views
    gltf["buffers"] = [{"byteLength": len(blob)}]
    for key in ("extensionsUsed", "extensionsRequired"):
        gltf[key] = sorted(set(gltf.get(key, [])) | {"KHR_mesh_quantization"})
    write_glb(path, gltf, bytes(blob))


main()
