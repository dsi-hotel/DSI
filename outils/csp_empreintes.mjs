// Recalcule les empreintes CSP (sha256) des scripts intégrés <script>…</script> de chaque page HTML.
// Lancé à chaque mise en ligne (build.sh pour Cloudflare, pages.yml pour GitHub Pages) :
// modifier un script intégré ne donne plus de page blanche.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
for (const f of process.argv.slice(2)) {
  let s = readFileSync(f, "utf8");
  const hs = [...s.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map(m => "'sha256-" + createHash("sha256").update(m[1], "utf8").digest("base64") + "'");
  const re = /(script-src 'self' https:\/\/cdnjs\.cloudflare\.com https:\/\/cdn\.jsdelivr\.net)([^;]*);/;
  const m = s.match(re);
  if (!m) { console.log(f + " : pas de CSP"); continue; }
  const nouveau = m[1] + (hs.length ? " " + hs.join(" ") : "") + ";";
  if (m[0] !== nouveau) { s = s.replace(m[0], nouveau); writeFileSync(f, s, "utf8"); console.log(f + " : empreintes CSP mises à jour"); }
  else console.log(f + " : empreintes CSP à jour");
}
