# -*- coding: utf-8 -*-
"""
把 1536x1536 的角色原图处理成小程序可用的小型透明 PNG 素材。

用法:
  python tools/build_fish_assets.py [原图目录] [输出目录]

处理步骤:
  1. 去掉右下角固定的「豆包 AI 生成」水印
  2. 从边界扩散识别浅色低饱和的渐变背景，生成 alpha（连通域法，保护主体内部白色）
  3. 只保留最大主体连通块，去掉零散阴影
  4. 按主体包围盒裁剪、统一翻转为「头朝右」，等比缩放到 192px
  5. PNG-8 调色板量化 + optimize，控制单张体积
"""
import os
import sys
import cv2
import numpy as np
from PIL import Image

# 原图文件名 -> (素材文件名, 是否水平翻转)
# 游戏内鱼默认朝 +x（右），原图头朝左的统一翻转
MAP = [
    ('新月鱼.png',     'F01.png', True,  0),
    ('飞鱼.png',       'F02.png', False, 0),
    ('皮皮虾.png',     'F03.png', True,  0),
    ('海螃蟹.png',     'F04.png', False, 0),
    ('海螺.png',       'F05.png', False, 0),
    ('水母.png',       'F06.png', False, 0),
    ('乌贼.png',       'F07.png', True, -55),
    ('海胆.png',       'F08.png', False, 0),
    ('海星.png',       'F09.png', False, 0),
    ('海贝.png',       'F10.png', False, 0),
    ('海鲈鱼.png',     'F11.png', True,  0),
    ('石斑鱼.png',     'F12.png', True,  0),
    ('螳螂虾.png',     'F13.png', True,  0),
    ('灯笼鱼.png',     'F14.png', True,  0),
    ('蓝鳍金枪鱼.png', 'A06.png', True,  0),
    ('海蛇.png',       'A07.png', True,  0),
]

SIZE = 192        # 输出最长边
COLORS = 128      # PNG-8 调色板颜色数


def remove_watermark(rgb):
    """右下角水印区域直接透明化（该区域在原图中恒为背景）"""
    h, w = rgb.shape[:2]
    return (int(w * 0.70), int(h * 0.915), w, h)


def make_alpha(rgb):
    h, w = rgb.shape[:2]
    f = rgb.astype(np.float32)
    mx = f.max(axis=2)
    mn = f.min(axis=2)
    sat = mx - mn
    light = f.mean(axis=2)

    # 浅色、低饱和 = 候选背景（灰白渐变）
    cand = ((light > 172) & (sat < 52)).astype(np.uint8)
    # 轻微闭运算，连上渐变里被噪点打断的区域
    k = np.ones((3, 3), np.uint8)
    cand = cv2.morphologyEx(cand, cv2.MORPH_CLOSE, k)

    # 连通域：只有与图像边界相接的候选块才算背景
    n, labels, stats, _ = cv2.connectedComponentsWithStats(cand, 8)
    bg = np.zeros((h, w), np.uint8)
    border = set(labels[0, :].tolist()) | set(labels[-1, :].tolist()) \
        | set(labels[:, 0].tolist()) | set(labels[:, -1].tolist())
    for lb in border:
        if lb == 0:
            continue
        bg[labels == lb] = 1
    # 膨胀一点，吃掉主体边缘的浅色抗锯齿像素
    bg = cv2.dilate(bg, np.ones((3, 3), np.uint8), iterations=1)

    alpha = ((1 - bg) * 255).astype(np.uint8)
    # 只保留主体：去掉与主体不相连的零散阴影/杂点
    solid = (alpha > 128).astype(np.uint8)
    n2, lab2, st2, _ = cv2.connectedComponentsWithStats(solid, 8)
    if n2 > 1:
        areas = st2[1:, cv2.CC_STAT_AREA]
        biggest = int(areas.max())
        keep = np.zeros(n2, bool)
        for i, a in enumerate(areas, start=1):
            if a >= max(60, biggest * 0.012):
                keep[i] = True
        alpha[~keep[lab2]] = 0
    # 边缘羽化 1px，缩放后更自然
    alpha = cv2.GaussianBlur(alpha, (3, 3), 0.55)
    return alpha


def process(src, out, flip, rotate):
    # Windows 下 cv2.imread 不支持中文路径，用字节流解码
    with open(src, 'rb') as fp:
        raw = np.frombuffer(fp.read(), np.uint8)
    bgr = cv2.imdecode(raw, cv2.IMREAD_COLOR)
    if bgr is None:
        raise RuntimeError('cannot read ' + src)
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    alpha = make_alpha(rgb)
    wx0, wy0, wx1, wy1 = remove_watermark(rgb)
    alpha[wy0:wy1, wx0:wx1] = 0

    # 主体包围盒 + 留白
    ys, xs = np.where(alpha > 24)
    if len(xs) == 0:
        raise RuntimeError('empty subject ' + src)
    x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    pad = int(max(x1 - x0, y1 - y0) * 0.045) + 4
    x0, y0 = max(0, x0 - pad), max(0, y0 - pad)
    x1, y1 = min(alpha.shape[1], x1 + pad), min(alpha.shape[0], y1 + pad)

    rgba = np.dstack([rgb, alpha])[y0:y1, x0:x1]
    im = Image.fromarray(rgba, 'RGBA')

    if flip:
        im = im.transpose(Image.FLIP_LEFT_RIGHT)  # 统一头朝右
    if rotate:
        im = im.rotate(rotate, resample=Image.BICUBIC, expand=True)
    if rotate:
        # 旋转后透明角可能很多，重新贴紧主体
        a = np.array(im)[:, :, 3]
        yy, xx = np.where(a > 24)
        im = im.crop((int(xx.min()), int(yy.min()), int(xx.max()) + 1, int(yy.max()) + 1))

    # 等比缩放到统一尺寸
    scale = SIZE / max(im.size)
    im = im.resize((max(1, round(im.width * scale)), max(1, round(im.height * scale))),
                   Image.LANCZOS)

    # PNG-8 调色板（保留 alpha），比 RGBA PNG 小很多
    q = im.quantize(colors=COLORS, method=Image.FASTOCTREE, dither=Image.NONE)
    q.save(out, 'PNG', optimize=True, compress_level=9)
    return im.size, os.path.getsize(out)


def main():
    base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    src_dir = sys.argv[1] if len(sys.argv) > 1 else r'C:/Users/wspne/Downloads'
    out_dir = sys.argv[2] if len(sys.argv) > 2 else os.path.join(base, 'miniprogram', 'assets', 'fish')
    os.makedirs(out_dir, exist_ok=True)
    total = 0
    for name, out, flip, rotate in MAP:
        src = os.path.join(src_dir, name)
        dst = os.path.join(out_dir, out)
        # 翻转/旋转放在缩放前做，避免二次插值损失
        size, nbytes = process(src, dst, flip, rotate)
        total += nbytes
        tag = ('  flip' if flip else '') + ('  rot' if rotate else '')
        print('%-14s -> %-8s %sx%-4s %6.1f KB%s' %
              (name, out, size[0], size[1], nbytes / 1024, tag))
    print('TOTAL %.1f KB / %d files' % (total / 1024, len(MAP)))


if __name__ == '__main__':
    main()
