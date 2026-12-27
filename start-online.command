#!/bin/bash
# 手機不在同一個 Wi-Fi 時用這個啟動：透過 Cloudflare 的臨時網址，手機用 4G、5G 也能加入。
cd "$(dirname "$0")" || exit 1
VERSION=2026.12.2
case "$(uname -m)" in
  arm64) ARCH=arm64; SUM=9a01239dc2fbdb1af4b7ea7230db612069ae2e6a2ca4466ee70e18b04b7156e3 ;;
  *) ARCH=amd64; SUM=f64432dc7b116f78f70853900cc2bb2fd8bc2d9b38acd704b23dcdce2cacfa97 ;;
esac
BIN="$PWD/.tools/cloudflared-$VERSION"
fail() { echo; echo "$1"; read -r -p "按 Enter 關閉。" _; exit 1; }

if [ ! -x "$BIN" ]; then
  echo "第一次使用，正在下載連線工具（約 20 MB）…"
  mkdir -p .tools
  TGZ=".tools/download.tgz"
  curl -fL --progress-bar -o "$TGZ" "https://github.com/cloudflare/cloudflared/releases/download/$VERSION/cloudflared-darwin-$ARCH.tgz" || fail "下載失敗，請確認 Mac 能上網後再試一次。"
  [ "$(shasum -a 256 "$TGZ" | cut -d' ' -f1)" = "$SUM" ] || { rm -f "$TGZ"; fail "下載的檔案不完整，請再試一次。"; }
  tar -xzf "$TGZ" -C .tools cloudflared && mv .tools/cloudflared "$BIN" && chmod +x "$BIN" || fail "連線工具安裝失敗。"
  rm -f "$TGZ"
fi
TUNNEL_BIN="$BIN" exec ./start.command
