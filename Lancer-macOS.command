#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if [[ ! -d node_modules ]]; then echo "Exécutez d’abord Installer.command."; read -r -p "Entrée…"; exit 1; fi
npm start
