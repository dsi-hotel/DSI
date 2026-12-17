// @ts-nocheck
// =====================================================================
//  Supabase Edge Function « veille » — DSI Hotel
//  Collecte la veille sécurité pour la page « Veille et sécurité » du portail :
//   - CERT-FR (alertes + avis), catalogue CISA KEV (failles activement exploitées),
//   - IT-Connect, BleepingComputer, The Hacker News, ZATAZ, SecurityWeek, The Record, Dark Reading,
//   - actualité informatique : Le Monde Informatique, LeMagIT, ZDNet, 01net, Numerama, Clubic (rubrique « actu »).
//  Chaque article est classé (failles / maj / hotel / plateformes), relié aux logiciels suivis
//  (table veille_logiciels), ses CVE sont extraites, et il est marqué urgent si besoin.
//  Résultat dans la table veille_articles (upsert par URL, l'état « traité » est conservé).
//  Appels :
//   - pg_cron toutes les heures : en-tête x-cron-secret = CRON_SECRET (même secret que rapport-mensuel)
//   - bouton « Actualiser » de la page : jeton d'un administrateur DSI Hotel
// =====================================================================
const SB_URL = Deno.env.get("SUPABASE_URL");
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const JOURS_MAX = 45;            // on ne garde que les publications récentes
const JOURS_URGENT = 21;         // une urgence ne reste « à traiter cette semaine » que si elle est récente
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

const SOURCES = [
  { nom: "CERT-FR", type: "certfr-alerte", url: "https://www.cert.ssi.gouv.fr/alerte/feed/" },
  { nom: "CERT-FR", type: "certfr-avis", url: "https://www.cert.ssi.gouv.fr/avis/feed/" },
  { nom: "IT-Connect", type: "news", url: "https://www.it-connect.fr/feed/" },
  { nom: "BleepingComputer", type: "news", url: "https://www.bleepingcomputer.com/feed/" },
  { nom: "The Hacker News", type: "news", url: "https://feeds.feedburner.com/TheHackersNews" },
  { nom: "ZATAZ", type: "news", url: "https://www.zataz.com/feed/" },
  { nom: "SecurityWeek", type: "news", url: "https://www.securityweek.com/feed/" },
  { nom: "The Record", type: "news", url: "https://therecord.media/feed" },
  { nom: "Dark Reading", type: "news", url: "https://www.darkreading.com/rss.xml" },
  { nom: "CERT-FR", type: "certfr-actu", url: "https://www.cert.ssi.gouv.fr/actualite/feed/" },
  // Actualité informatique générale (déc. 2026) : gardée si elle parle de nos logiciels, ou d'un piratage hôtellerie / plateformes
  { nom: "Le Monde Informatique", type: "it", url: "https://www.lemondeinformatique.fr/flux-rss/thematique/toutes-les-actualites/rss.xml" },
  { nom: "LeMagIT", type: "it", url: "https://www.lemagit.fr/rss/ContentSyndication.xml" },
  { nom: "ZDNet France", type: "it", url: "https://www.zdnet.fr/feeds/rss/actualites/" },
  { nom: "01net", type: "it", url: "https://www.01net.com/actualites/feed/" },
  { nom: "Numerama", type: "it", url: "https://www.numerama.com/feed/" },
  { nom: "Clubic", type: "it", url: "https://www.clubic.com/feed/news.rss" },
];
const KEV_URL = "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json";


// Sécurité (17/12/2026) : le secret des tâches planifiées est vérifié contre Vault (cron_secret_v2),
// en en-tête x-cron-secret uniquement (plus jamais dans l'URL).
async function secretCronValide(req) {
  const cle = req.headers.get("x-cron-secret") || "";
  if (!cle || cle.length > 200) return false;
  try {
    const r = await fetch(SB_URL + "/rest/v1/rpc/cron_secret_valide", { method: "POST",
      headers: { apikey: SB_KEY, Authorization: "Bearer " + SB_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ p_secret: cle }) });
    return r.ok && (await r.json()) === true;
  } catch (_) { return false; }
}

async function sb(chemin, options = {}) {
  const r = await fetch(SB_URL + "/rest/v1/" + chemin, {
    ...options,
    headers: { apikey: SB_KEY, Authorization: "Bearer " + SB_KEY, "Content-Type": "application/json", ...(options.headers || {}) },
  });
  if (!r.ok) throw new Error("Supabase " + r.status + " : " + (await r.text()).slice(0, 300));
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

// ---------- Lecture RSS (sans bibliothèque) ----------
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", hellip: "…", ndash: "–", mdash: "—", eacute: "é", egrave: "è", agrave: "à", ccedil: "ç", ecirc: "ê", ocirc: "ô", ucirc: "û", icirc: "î", laquo: "«", raquo: "»" };
function decoder(s) {
  return String(s || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
}
const texte = (s) => decoder(decoder(s)).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
function balise(item, nom) {
  const m = item.match(new RegExp("<" + nom + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + nom + ">", "i"));
  return m ? m[1] : "";
}
function lireRss(xml) {
  const items = [];
  const re = /<item[\s>][\s\S]*?<\/item>/gi;
  let m;
  while ((m = re.exec(xml))) {
    const it = m[0];
    const titre = texte(balise(it, "title"));
    const lien = texte(balise(it, "link")) || texte(balise(it, "guid"));
    let resume = texte(balise(it, "description"));
    resume = resume.replace(/\s*(Le post|The post|L’article|L'article)\s.+?(est apparu en premier sur|appeared first on).+$/i, "").trim();
    const date = new Date(texte(balise(it, "pubDate")) || texte(balise(it, "dc:date")) || Date.now());
    if (titre && lien) items.push({ titre, lien, resume, date: isNaN(date) ? new Date() : date });
  }
  return items;
}
async function telecharger(url) {
  const r = await fetch(url, { headers: { "User-Agent": "DSI-Hotel-Veille/1.0 (+https://portail.dsihotel.com)", Accept: "application/rss+xml, application/xml, application/json, text/xml, */*" }, signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error(url + " → HTTP " + r.status);
  return r.text();
}

// ---------- Classement ----------
const RE_SECU = /vuln|faille|flaw|\brce\b|remote code execution|exécution de code|cve-\d|zero[- ]?day|0[- ]?day|exploit|ransomware|rançongiciel|piratage|pirat|hack|breach|fuite|leak|malware|phishing|hameçonnage|backdoor|porte dérobée|attaque|attack|compromis|compromise|patch|correctif|security update|mise à jour de sécurité/i;
const RE_MAJ = /patch tuesday|mise[s]? à jour|correctif|security update|updates? (fix|patch)|fixes|corrige|nouvelle version|version \d/i;
const RE_HOTEL = /h[oô]tel|hospitality|h[oô]tellerie|marriott|hilton|accor|\bihg\b|hyatt|radisson|best western|wyndham|crowne plaza|holiday inn|novotel|ibis\b|resort/i;
const RE_PLATEF = /booking\.com|\bbooking\b|airbnb|expedia|hotels\.com|vrbo|tripadvisor/i;
const RE_EXPLOIT = /activement exploit|exploitée?s? (dans la nature|activement)|en cours d'exploitation|tentatives? d'exploitation|actively exploited|exploited in (the wild|attacks)|under active exploitation|exploitation active/i;
const RE_ZERODAY = /zero[- ]?day|0[- ]?day/i;
const RE_SANSPATCH = /pas de correctif|aucun correctif|sans correctif|pas encore de correctif|no patch|unpatched|not yet patched|without a patch|no fix available/i;
const RE_CRITIQUE = /cvss[^.]{0,12}(9\.\d|10(\.0)?)|(9\.[89]|10\.0)[- ]rated|\bcritique\b|\bcritical\b/i;
const RE_CVE = /CVE-\d{4}-\d{4,7}/gi;

function echapperRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
function compilerLogiciels(logiciels) {
  return logiciels.filter(l => l.actif !== false).map(l => ({
    cle: l.cle,
    re: new RegExp("(^|[^a-z0-9])(" + (l.motcles || []).filter(Boolean).map(m => echapperRe(String(m).toLowerCase())).join("|") + ")(?![a-z0-9])", "i"),
    vide: !(l.motcles || []).filter(Boolean).length,
  })).filter(l => !l.vide);
}

function classer(a, logs, kevSet) {
  const tout = (a.titre + " " + (a.resume || "")).toLowerCase();
  const logiciels = logs.filter(l => l.re.test(tout)).map(l => l.cle);
  const cves = [...new Set(((a.titre + " " + (a.resume || "")).match(RE_CVE) || []).map(c => c.toUpperCase()))];
  const cats = new Set();
  const estCert = a.type && a.type.startsWith("certfr");
  if (estCert || a.type === "kev" || /vuln|faille|flaw|\brce\b|remote code execution|exécution de code|cve-\d|zero[- ]?day|0[- ]?day|exploit/i.test(tout)) cats.add("failles");
  if (RE_MAJ.test(tout)) cats.add("maj");
  if (a.type === "it" || a.type === "certfr-actu") cats.add("actu");
  if (RE_HOTEL.test(tout) && RE_SECU.test(tout)) cats.add("hotel");
  if (RE_PLATEF.test(tout) && RE_SECU.test(tout)) cats.add("plateformes");
  const exploitee = a.type === "kev" || RE_EXPLOIT.test(tout) || cves.some(c => kevSet.has(c));
  let urgent = null;
  const recent = (Date.now() - a.date.getTime()) < JOURS_URGENT * 86400000;
  if (recent && logiciels.length) {
    if (RE_SANSPATCH.test(tout)) urgent = "SANS CORRECTIF";
    else if (exploitee) urgent = "EXPLOITÉE";
    else if (RE_ZERODAY.test(tout)) urgent = "ZERO-DAY";
    else if (a.type === "certfr-alerte" || (cats.has("failles") && RE_CRITIQUE.test(tout))) urgent = "CRITIQUE";
  }
  const mc = tout.match(/cvss[^0-9]{0,12}(\d{1,2}(?:\.\d)?)/) || tout.match(/\b(\d{1,2}\.\d)[- ]rated/);
  const gravite = mc && +mc[1] <= 10 ? +mc[1] : null;
  return { logiciels, cves, cats: [...cats], exploitee, urgent, gravite };
}

// Garde-t-on l'article ?
function garder(a, c) {
  if (a.type === "certfr-alerte" || a.type === "certfr-actu") return true;   // peu nombreuses : toutes
  if (a.type === "it") return c.logiciels.length > 0 || ((c.cats.includes("hotel") || c.cats.includes("plateformes")) && RE_SECU.test(a.titre + " " + (a.resume || "")));
  if (a.type === "certfr-avis" || a.type === "kev") return c.logiciels.length > 0;   // seulement nos logiciels
  const tout = a.titre + " " + (a.resume || "");
  if (!RE_SECU.test(tout)) return false;
  return c.logiciels.length > 0 || c.cats.includes("hotel") || c.cats.includes("plateformes");
}

// ---------- Collecte ----------
async function collecter() {
  const logiciels = await sb("veille_logiciels?select=cle,nom,motcles,actif");
  const logs = compilerLogiciels(logiciels || []);
  const limite = Date.now() - JOURS_MAX * 86400000;
  const rapport = { sources: {}, gardes: 0, urgents: 0 };
  const bruts = [];

  // Catalogue CISA KEV (failles exploitées)
  const kevSet = new Set();
  try {
    const kev = JSON.parse(await telecharger(KEV_URL));
    const vulns = kev.vulnerabilities || [];
    vulns.forEach(v => kevSet.add(String(v.cveID).toUpperCase()));
    let n = 0;
    for (const v of vulns) {
      const d = new Date(v.dateAdded + "T12:00:00Z");
      if (isNaN(d) || d.getTime() < limite) continue;
      bruts.push({
        type: "kev", source: "CISA KEV", date: d,
        lien: "https://nvd.nist.gov/vuln/detail/" + v.cveID,
        titre: "Faille exploitée : " + v.vendorProject + " " + v.product + " (" + v.cveID + ")",
        resume: (v.vulnerabilityName ? v.vulnerabilityName + ". " : "") + (v.shortDescription || "") + (v.requiredAction ? " Action demandée : " + v.requiredAction : "") + (v.knownRansomwareCampaignUse === "Known" ? " Utilisée par des rançongiciels." : ""),
      });
      n++;
    }
    rapport.sources["CISA KEV"] = n + " récentes / " + vulns.length;
  } catch (e) { rapport.sources["CISA KEV"] = "erreur : " + e.message; }

  const flux = await Promise.all(SOURCES.map(s => telecharger(s.url).then(x => ({ ok: x }), e => ({ err: e }))));
  for (const [i, s] of SOURCES.entries()) {
    try {
      if (flux[i].err) throw flux[i].err;
      const items = lireRss(flux[i].ok).filter(i => i.date.getTime() >= limite);
      items.forEach(i => bruts.push({ ...i, type: s.type, source: s.nom }));
      rapport.sources[s.nom + (s.type === "certfr-avis" ? " (avis)" : s.type === "certfr-alerte" ? " (alertes)" : s.type === "certfr-actu" ? " (actualités)" : "")] = items.length + " récents";
    } catch (e) { rapport.sources[s.nom + (s.type.startsWith("certfr") ? " (" + s.type.slice(7) + ")" : "")] = "erreur : " + e.message; }
  }

  const lignes = [];
  const vus = new Set();
  for (const a of bruts) {
    const url = a.lien.replace(/^http:/, "https:").replace("www.cert.cyber.gouv.fr", "www.cert.ssi.gouv.fr");
    if (!/^https:\/\/[^\s"'<>]+$/i.test(url)) continue; // Sécurité : jamais de lien javascript:/data: venu d'un flux
    if (vus.has(url)) continue;
    vus.add(url);
    const c = classer(a, logs, kevSet);
    if (!garder(a, c)) continue;
    lignes.push({
      url, titre: a.titre.slice(0, 300), resume: (a.resume || "").slice(0, 420), source: a.source,
      publie_le: a.date.toISOString(), collecte_le: new Date().toISOString(),
      cats: c.cats, logiciels: c.logiciels, cves: c.cves.slice(0, 12), exploitee: c.exploitee, urgent: c.urgent, gravite: c.gravite,
    });
    if (c.urgent) rapport.urgents++;
  }
  for (let i = 0; i < lignes.length; i += 200) {
    await sb("veille_articles?on_conflict=url", {
      method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(lignes.slice(i, i + 200)),
    });
  }
  rapport.gardes = lignes.length;
  // Ménage : on oublie les vieux articles non traités
  await sb("veille_articles?publie_le=lt." + new Date(Date.now() - 180 * 86400000).toISOString(), { method: "DELETE", headers: { Prefer: "return=minimal" } }).catch(() => {});
  return rapport;
}

async function estAdmin(req) {
  const jeton = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!jeton) return false;
  const r = await fetch(SB_URL + "/auth/v1/user", { headers: { Authorization: "Bearer " + jeton, apikey: SB_KEY } });
  if (!r.ok) return false;
  const u = await r.json().catch(() => null);
  if (!u || !u.id) return false;
  // Sécurité (17/12/2026) : MFA exigée (jeton aal2)
  try { const pj = jeton.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"); if (JSON.parse(atob(pj + "=".repeat((4 - pj.length % 4) % 4))).aal !== "aal2") return false; } catch (_) { return false; }
  const p = await sb("profiles?id=eq." + u.id + "&select=role").catch(() => []);
  return !!(p && p[0] && p[0].role === "admin");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const url = new URL(req.url);
  const parCron = await secretCronValide(req);
  if (!parCron && !(await estAdmin(req))) return new Response(JSON.stringify({ error: "Non autorisé" }), { status: 401, headers: { ...CORS, "Content-Type": "application/json" } });
  try {
    const rapport = await collecter();
    return new Response(JSON.stringify({ ok: true, ...rapport }), { headers: { ...CORS, "Content-Type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: String(e && e.message || e) }), { status: 500, headers: { ...CORS, "Content-Type": "application/json" } });
  }
});

