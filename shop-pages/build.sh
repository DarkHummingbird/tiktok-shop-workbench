#!/usr/bin/env bash
# Package only the public demo. Run from repository root with a fresh output path.
set -euo pipefail
out=${1:?Specify an empty output directory}
mkdir "$out"
cp shop-pages/{index.html,styles.css,app.js,icon.svg} "$out/"
cp docs/shop-workbench/assets/readme/{board,delivery,product,start}.png "$out/"
cp docs/shop-workbench/assets/readme/desk-demo.{mp4,srt} "$out/"
cp docs/shop-workbench/first-run/01-tissue.png "$out/"
cp docs/videos/input-{blender,coffee}.jpg "$out/"
{ printf 'WEBVTT\n\n'; sed '/ --> /s/,/./g' "$out/desk-demo.srt"; } > "$out/desk-demo.vtt"
