#!/bin/bash
# 在 Mac 的 Finder 裡按兩下就能啟動遊戲。
cd "$(dirname "$0")" || exit 1

stop() {
  echo
  echo "$1"
  echo
  read -r -p "按 Enter 關閉。" _
  exit 1
}

if ! command -v node >/dev/null 2>&1; then
  export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
fi
if ! command -v node >/dev/null 2>&1 && [ -s "$HOME/.nvm/nvm.sh" ]; then
  . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1
fi
if ! command -v node >/dev/null 2>&1; then
  stop "這台 Mac 還沒有安裝 Node.js。請到 https://nodejs.org 下載 LTS 版本，安裝完再按兩下 start.command。"
fi
major="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$major" -lt 18 ] 2>/dev/null; then
  stop "Node.js 版本太舊（目前是 $(node -v)，需要 18 以上）。請到 https://nodejs.org 下載 LTS 版本。"
fi

if [ ! -d node_modules/ws ] || [ ! -d node_modules/three ] || [ ! -d node_modules/qrcode-generator ]; then
  echo "第一次啟動，正在安裝需要的套件（需要網路）…"
  npm install --no-audit --no-fund || stop "套件安裝失敗。請確認網路連線後，再按兩下 start.command。"
fi

node server.js
code=$?
if [ "$code" -ne 0 ] && [ "$code" -ne 130 ]; then
  stop "遊戲意外結束（代碼 $code）。上面的訊息會說明原因。"
fi
