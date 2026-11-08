#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
trap 'echo; echo "Installation interrompue. Consultez le message ci-dessus et le README."; read -r -p "Entrée pour fermer…"' ERR
if [[ "$(uname -s)" != Darwin ]]; then echo "Ce programme est destiné à macOS."; exit 1; fi
if ! command -v node >/dev/null || ! command -v ffmpeg >/dev/null; then
  echo "Prérequis manquants : Node.js 22+ et FFmpeg."
  echo "Avec Homebrew déjà installé : brew install node ffmpeg"
  exit 1
fi
if ! /usr/bin/xcrun --find swiftc >/dev/null 2>&1; then
  echo "Installez les outils Apple avec : xcode-select --install"
  echo "Puis relancez ce fichier."; exit 1
fi
echo "Réutilisation des dépendances et des caches existants…"
npm install --prefer-offline --no-audit --no-fund
npm run dist:mac
echo
echo "L’application Massive.app est prête dans le dossier dist."
echo "Déplacez-la dans Applications, ouvrez-la puis gardez-la dans le Dock."
open dist
read -r -p "Entrée pour fermer…"
