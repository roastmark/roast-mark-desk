#!/bin/zsh
cd "${0:A:h:h}" || exit 1
export PATH="$HOME/.local/share/nodejs/current/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null 2>&1; then
  echo '请先安装 Node.js 22.19 或更新版本。'
  read -k 1
  exit 1
fi
if [[ ! -d node_modules ]]; then
  npm install || exit 1
fi
npm run build || exit 1
open 'http://127.0.0.1:8787'
caffeinate -i npm start
