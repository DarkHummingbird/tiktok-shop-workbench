#!/usr/bin/env bash
# Always use a new, empty directory. Never publish local data or the Next public tree.
set -euo pipefail
out=${1:?Specify a new output directory}
mkdir "$out"
node shop-pages/build.mjs "$out"
cp docs/shop-workbench/assets/readme/desk-demo.{mp4,srt} "$out/"
cp docs/shop-workbench/first-run/{01-tissue.png,02-reference-14s.mp4} "$out/"
cp docs/shop-workbench/first-run/三品类测试图/01-服装-雾霾蓝连帽卫衣.png "$out/hoodie.png"
cp docs/videos/input-{blender,coffee}.jpg "$out/"
{ printf 'WEBVTT\n\n'; sed '/ --> /s/,/./g' "$out/desk-demo.srt"; } > "$out/desk-demo.vtt"
cp docs/shop-workbench/first-run/03-ugc-preview.{mp4,srt} "$out/"
{ printf 'WEBVTT\n\n'; sed '/ --> /s/,/./g' "$out/03-ugc-preview.srt"; } > "$out/03-ugc-preview.vtt"
cp shop-pages/clips/{short,shot}-{1,2,3}{.mp4,-first.jpg,-last.jpg} "$out/"
