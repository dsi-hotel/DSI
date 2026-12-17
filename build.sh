#!/bin/sh
# Mise en ligne du portail sur Cloudflare (Workers Builds) — commande de build : sh build.sh
# Liste blanche, comme pages.yml : le code des Workers, les scripts NinjaOne et le SQL ne sont JAMAIS publiés.
set -e
rm -rf _site && mkdir _site
cp index.html apercu-mobile.html rh.html tableau.html offline.html manifest.webmanifest sw.js _headers _site/
cp -r js img _site/
node outils/csp_empreintes.mjs _site/index.html _site/apercu-mobile.html _site/rh.html _site/tableau.html
echo "Fichiers publiés :" && find _site -type f | sort
