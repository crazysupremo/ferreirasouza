#!/bin/zsh
# Duplo clique para ligar o site neste computador
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null; then
  echo "Falta instalar o Node.js: https://nodejs.org (versão LTS)"; read -k1 "?Carrega numa tecla para fechar"; exit 1
fi
(sleep 1.5; open "http://localhost:${PORT:-3000}") &
node server.js
