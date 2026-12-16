#!/bin/bash
# Private, offline, text-only replay. Never use URL or cloud credentials.
set -euo pipefail
if [ "$#" -lt 1 ] || [ "$#" -gt 2 ]; then
  echo "Usage: bash run_local.sh MODEL_DIR [SUITE_ID|directed|sku|serve]" >&2
  exit 2
fi
model_dir="$(cd "$1" && pwd)"
suite="${2:-8b3dfaf67f7da506}"
if [ "$suite" = directed ] || [ "$suite" = sku ] || [ "$suite" = serve ]; then suite=8b3dfaf67f7da506; fi
cd "$(dirname "$0")"
umask 077
python3 - "$model_dir" "$suite" <<'PY'
from local_trial import SERVER, WEIGHTS, file_sha, Path, frozen
import sys
folder = Path(sys.argv[1])
frozen(sys.argv[2])
if file_sha(folder / "llama-b12138/llama-server") != SERVER or file_sha(folder / "qwen3.5-9b-Q4_K_M.gguf") != WEIGHTS:
    raise SystemExit("离线运行程序或权重版本不匹配")
PY
work="$(mktemp -d /tmp/shop-infer.XXXXXXXX)"
sock="$work/lab.sock"
env -i PATH=/usr/bin:/bin HOME="$work" TMPDIR="$work" "$model_dir/llama-b12138/llama-server" \
  -m "$model_dir/qwen3.5-9b-Q4_K_M.gguf" --offline --host "$sock" --no-webui --alias shop-local \
  -c 16384 -np 2 --cache-ram 512 --reasoning-budget 0 -fa on >"$work/server.log" 2>&1 &
pid=$!
cleanup_shop_inference() {
  if kill -0 "$pid" 2>/dev/null; then kill -TERM "$pid"; fi
  wait "$pid" || true
}
trap cleanup_shop_inference EXIT
trap 'exit 130' INT TERM
for i in {1..120}; do
  if ! kill -0 "$pid" 2>/dev/null; then echo "服务启动失败，请查看 $work/server.log" >&2; exit 1; fi
  if curl --noproxy '*' --unix-socket "$sock" --silent --fail http://localhost/health >/dev/null; then break; fi
  sleep 1
done
curl --noproxy '*' --unix-socket "$sock" --silent --fail http://localhost/health >/dev/null
if [ "${2:-}" = serve ]; then
  echo "仅供离线评测脚本使用，设置 SHOP_LOCAL_REPAIR_SOCKET=$sock"
  echo "关闭本终端或按 Ctrl+C 停止模型。"
  wait "$pid"
  exit 0
fi
if [ "${2:-}" = sku ]; then
  out="$(mktemp -d /tmp/shop-sku.XXXXXXXX)"
  echo "本次原始记录目录 $out"
  python3 directed_trial.py --socket "$sock" --model-dir "$model_dir" --out "$out/fixed"
  python3 sku_trial.py --socket "$sock" --model-dir "$model_dir" --out "$out/current"
  python3 sku_results.py --records "$out"
  exit 0
fi
if [ "${2:-}" = directed ]; then
  out="${SHOP_DIRECTED_OUT:-state/directed}"
  python3 directed_trial.py --socket "$sock" --model-dir "$model_dir" --out "$out"
  python3 directed_results.py --records "$out"
  exit 0
fi
for option in basic --verified-handoff --structured --linked; do
  args=(--socket "$sock" --model-dir "$model_dir" --suite "$suite")
  if [ "$option" != basic ]; then args+=("$option"); fi
  python3 local_trial.py "${args[@]}"
done
python3 local_results.py --suite "$suite"
