# Recalcule les empreintes CSP (sha256) des scripts intégrés <script>…</script> de chaque page HTML.
# Lancé par le déploiement (pages.yml) : modifier un script intégré ne casse plus la page.
import base64, hashlib, re, sys
for f in sys.argv[1:]:
    s = open(f, encoding="utf-8").read()
    hs = ["'sha256-" + base64.b64encode(hashlib.sha256(m.group(1).encode("utf-8")).digest()).decode() + "'"
          for m in re.finditer(r"<script>([\s\S]*?)</script>", s)]
    m = re.search(r"(script-src 'self' https://cdnjs\.cloudflare\.com https://cdn\.jsdelivr\.net)([^;]*);", s)
    if not m:
        print(f, ": pas de CSP"); continue
    nouveau = m.group(1) + (" " + " ".join(hs) if hs else "") + ";"
    if m.group(0) != nouveau:
        s = s.replace(m.group(0), nouveau, 1)
        open(f, "w", encoding="utf-8").write(s)
        print(f, ": empreintes CSP mises à jour")
    else:
        print(f, ": empreintes CSP à jour")
