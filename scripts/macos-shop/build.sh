#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
root="$PWD"
dest="${1:-$HOME/Desktop}/TikTok Shop 工作台.app"
if [[ -e "$dest" || -L "$dest" ]]; then echo "已有同名启动项，已保留原文件。" >&2; exit 1; fi
tmp="$(mktemp -d /private/tmp/shop-launcher.XXXXXXXX)"
app="$tmp/TikTok Shop 工作台.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
swiftc -module-cache-path "${SWIFT_MODULE_CACHE:-$tmp/modules}" scripts/macos-shop/main.swift -o "$app/Contents/MacOS/ShopLauncher"
# The existing 512px ClipForge PNG fits the ic09 slot without re-encoding.
node - "$app/Contents/Resources/Shop.icns" <<'JS'
const fs = require('node:fs');
const png = fs.readFileSync('electron/icon.png');
const header = Buffer.alloc(16);
header.write('icns');
header.writeUInt32BE(16 + png.length, 4);
header.write('ic09', 8);
header.writeUInt32BE(8 + png.length, 12);
fs.writeFileSync(process.argv[2], Buffer.concat([header, png]));
JS
info="$app/Contents/Info.plist"
plutil -create xml1 "$info"
plutil -insert CFBundleName -string 'TikTok Shop 工作台' "$info"
plutil -insert CFBundleIdentifier -string local.tiktokshop.workbench.launcher "$info"
plutil -insert CFBundleVersion -string 1 "$info"
plutil -insert CFBundlePackageType -string APPL "$info"
plutil -insert CFBundleIconFile -string Shop.icns "$info"
plutil -insert CFBundleExecutable -string ShopLauncher "$info"
plutil -insert NSDocumentsFolderUsageDescription -string '工作台需要读取文稿中的项目和已保存的商品、素材及成片。' "$info"
plutil -insert LSUIElement -bool true "$info"
plutil -insert ShopRoot -string "$root" "$info"
plutil -insert ShopNode -string "$(command -v node)" "$info"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
mv -n "$app" "$dest"
echo "$dest"
