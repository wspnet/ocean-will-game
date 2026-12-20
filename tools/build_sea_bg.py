# -*- coding: utf-8 -*-
"""把 AI 扩展生成的横屏海底图压成小程序可用的极小远景底图。

用法： python tools/build_sea_bg.py
输入： tools/gen/海底扩展背景.png （由参考图 16:9 扩展生成，仅构建用，不进小程序包）
输出： miniprogram/assets/bg/sea.jpg （768x432, ~22KB）

体积策略：
  1) 只放一张 768x432 的 JPEG，运行时拉伸铺满并「原图 + 水平镜像」组成无缝周期，
     相当于免费获得 2 倍宽度且左右接缝天然连续，不额外增加字节。
  2) 轻微高斯模糊压掉高频光柱噪点，既是水下柔焦质感，也显著降低 JPEG 体积。
  3) 底部 20% 渐变淡出到上方水色，避免远景出现一条固定不动的硬沙地地平线，
     真实的海床仍由 render.js 在 floor 位置程序化绘制。
"""
import io
import os

import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'tools', 'gen', '海底扩展背景.png')
OUT = os.path.join(ROOT, 'miniprogram', 'assets', 'bg', 'sea.jpg')
W, H, QUALITY = 768, 432, 55

im = Image.open(SRC).convert('RGB').resize((W, H), Image.LANCZOS)
im = im.filter(ImageFilter.GaussianBlur(0.4))

a = np.asarray(im).astype(np.float32)
y0 = int(H * 0.80)
# 淡出目标取「该行水平宽核平滑后的水色」：保留大尺度光柱明暗，
# 又不会把珊瑚/沙地的逐列细节拉成竖条纹
kernel = np.ones(81, np.float32) / 81
ref = np.stack([np.convolve(np.pad(a[y0 - 1, :, c], 40, mode='edge'), kernel, mode='valid')
                for c in range(3)], axis=1)
for y in range(y0, H):
    k = ((y - y0) / (H - y0)) ** 2 * 0.72
    a[y] = a[y] * (1 - k) + ref * k
im = Image.fromarray(np.clip(a, 0, 255).astype('uint8'), 'RGB')

os.makedirs(os.path.dirname(OUT), exist_ok=True)
im.save(OUT, 'JPEG', quality=QUALITY, optimize=True, progressive=False)
print('sea.jpg', im.size, os.path.getsize(OUT), 'bytes (quality %d)' % QUALITY)

# 构建期预览：模拟运行时「原图 + 镜像」的一个完整周期
period = Image.new('RGB', (W * 2, H))
period.paste(im, (0, 0))
period.paste(im.transpose(Image.FLIP_LEFT_RIGHT), (W, 0))
period.save(os.path.join(ROOT, 'tools', 'gen', 'sea_period.jpg'), 'JPEG', quality=82)
