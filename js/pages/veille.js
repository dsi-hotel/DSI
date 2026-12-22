// ===== Page « veille » — condition dans App : page === "veille" && isAdmin =====
// « Veille et sécurité » (déc. 2026) : journal de veille (CERT-FR, CISA KEV, IT-Connect, BleepingComputer,
// The Hacker News, ZATAZ), relié à l'inventaire NinjaOne (table machines) pour savoir ce qu'il faut mettre à jour.
// Les pages « Sécurité Anti Virus » (sophos) et « Sécurité Microsoft » (m365) sont regroupées ici en onglets
// (barre veilleOnglets() affichée par app.js au-dessus des trois pages).
// Sources : voir SOURCES dans supabase/functions/veille/index.ts (sécurité + actualité informatique générale, rubrique « actu »).
// Données : supabase/veille.sql (veille_articles, veille_logiciels, veille_installations),
// collecte : fonction Edge « veille » (supabase/functions/veille), appelée par la page quand les données ont plus d'une heure.
// Installation des mises à jour : route /patch/apply du Worker dsi-hotel-agent (NinjaOne).
// Les états sont internes au composant VeilleSecurite : app.js ne lui passe que les props ci-dessous.
// Nature d'une mise à jour en attente (titre NinjaOne) : Windows (KB) ou autre produit Microsoft à lancer via NinjaOne.
// Windows Update de Server 2016/2019 ne montre pas SQL Server, .NET ni Office tant que « autres produits Microsoft » n'est pas coché :
// d'où des machines « à jour » côté Windows mais en attente côté NinjaOne.
const VEI_MAJ_GENRES = [
  [/SQL Server/i, "SQL Server", "#B54708", "#FFF0DB"],
  [/\.NET|dotnet/i, ".NET", "#6B46C1", "#F1EBFD"],
  [/\bOffice\b|Microsoft 365|\bVisio\b|\bOutlook\b|\bExchange\b/i, "Office", "#C05621", "#FDEBDD"],
  [/Defender|Malicious Software Removal|suppression de logiciels malveillants|Antimalware/i, "Outil Microsoft", "#555", "#EDEDF2"],
  [/^Windows 1[01],? version \w+$/i, "Mise à niveau Windows", "#0E7490", "#E0F4F8"],
  [/Windows|Cumulative Update|Servicing Stack|Security Update|Rollup|Correctif|Mise à jour|Update|KB\s?\d{6,8}/i, "Windows", "#1D4ED8", "#E6EEFE"],
];
// Produits que Windows Update n'affiche pas par défaut (option « autres produits Microsoft » non cochée)
const VEI_MAJ_HORS_WU = ["SQL Server", "Office"];
function veiGenreMaj(titre) {
  const t = String(titre || "");
  const g = VEI_MAJ_GENRES.find(([re]) => re.test(t)) || [null, "Autre", "#666", "#EDEDF2"];
  const kb = (t.match(/KB\s?(\d{6,8})/i) || [])[1] || null;
  return { genre: g[1], couleur: g[2], fond: g[3], kb: kb ? "KB" + kb : null, titre: t };
}

// Libellé court d'une mise à jour pour la fenêtre « Machines » : « sécurité · 2026-12 », « Anti-malware v5.148 », « SQL Server 2016 Service Pack 3 »…
function veiLibelleMaj(g) {
  const t = g.titre.replace(/\s*\(KB\s?\d+\)/ig, "").replace(/\s*\(\d{5}\.\d+\)/g, "").trim();
  if (g.genre === "Outil Microsoft") { const v = (t.match(/v(\d+\.\d+)/) || [])[1]; return "Anti-malware" + (v ? " v" + v : ""); }
  if (g.genre === "SQL Server" || g.genre === "Autre") return t;
  if (g.genre === "Mise à niveau Windows") return t.replace(/,?\s*version\s*/i, " ");
  const date = (t.match(/^(\d{4}-\d{2})/) || [])[1];
  const nature = /pr[ée]version|preview/i.test(t) ? "préversion" : /cumul|rollup/i.test(t) ? "cumulative" : /s[ée]curit|security/i.test(t) ? "sécurité" : "mise à jour";
  const quoi = g.genre === ".NET" ? ((t.match(/(\d\.\d(?:\.\d)?(?:[, et and]+\d\.\d(?:\.\d)?)*)/) || [])[1] || "").replace(/\s+(et|and)\s+/g, ", ") : "";
  return [nature, quoi && "Fw " + quoi, date].filter(Boolean).join(" · ");
}
// « Microsoft Windows Server 2016 Standard Edition » → « Server 2016 Standard »
function veiOsCourt(os) { return String(os || "").replace(/^Microsoft\s+/i, "").replace(/^Windows\s+(Server)/i, "$1").replace(/\s+Edition$/i, "").trim(); }

function Page_veille(ctx) {
  const { hotels, isMobile, profile, adminFromName, setVeilleNbUrgent } = ctx;
  return React.createElement(VeilleSecurite, { hotels, isMobile, profile, adminFromName, setVeilleNbUrgent });
}

// Barre d'onglets commune aux pages veille / sophos / m365 (fonction simple, sans état)
function veilleOnglets(ctx) {
  const { page, go, soAlertes, soComptes, msTenants, msAlertes, veilleNbUrgent, isMobile } = ctx;
  const e = React.createElement;
  const estLic = (a) => a.licence === true || /licen[cs]e|subscription|abonnement|\bexpir/i.test([a.type, a.description, a.category].filter(Boolean).join(" "));
  const soHautes = (soAlertes || []).filter(a => a.statut === "ouverte" && !estLic(a) && a.severity === "high").length;
  const soOuv = (soAlertes || []).filter(a => a.statut === "ouverte" && !estLic(a)).length;
  const msOuv = (msAlertes || []).filter(a => a.statut !== "resolved" && a.severite !== "informational").length;
  const msErr = (msTenants || []).filter(t => t.actif && t.derniere_erreur && !/^Plus de/.test(t.derniere_erreur) && !/Account is not provisioned/i.test(String(t.derniere_erreur))).length;
  const pastille = (txt, bg) => e('span', { style: { fontSize: 10.5, fontWeight: 700, borderRadius: 9, padding: "1px 7px", color: "white", background: bg } }, txt);
  const ong = [
    ["veille", "📰 Veille", veilleNbUrgent > 0 ? pastille(veilleNbUrgent, "#D63B3B") : null],
    ["sophos", "🔒 Antivirus", soHautes > 0 ? pastille(soHautes, "#D63B3B") : soOuv > 0 ? pastille(soOuv, "#DD6B20") : null],
    ["m365", "🛡️ Microsoft 365", msOuv > 0 ? pastille(msOuv, "#D63B3B") : msErr > 0 ? pastille("⚠ " + msErr, "#DD6B20") : null],
    ["licences-m365", "🪪 Licences Microsoft 365", null],
    ["audit-securite", "🔎 Audit sécurité (lecture seule)", null],
  ];
  if (isMobile) {
    const court = { veille: "Veille", sophos: "Antivirus", m365: "M365", "licences-m365": "Licences", "audit-securite": "Audit" };
    return e('div', { role: "tablist", style: { display: "grid", gridTemplateColumns: "repeat(" + ong.length + ", minmax(0, 1fr))", gap: 6, padding: 5, background: "white", border: "1px solid #E2E4EE", borderRadius: 14, marginBottom: 14 } },
      ong.map(([p, , b]) => {
        const on = page === p;
        return e('button', { key: p, type: "button", role: "tab", "aria-selected": on, onClick: () => go(p),
          style: { minHeight: 48, border: 0, borderRadius: 10, background: on ? SB : "transparent", color: on ? "#E7C977" : "#1a1a3e", fontSize: 12.5, fontWeight: 700, fontFamily: "inherit", cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3, padding: "6px 4px" } },
          e('span', { style: { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "100%" } }, court[p]),
          b || e('span', { style: { fontSize: 10.5, fontWeight: 600, color: on ? "#C9C9DC" : "#8A90A0" } }, "RAS"));
      }));
  }
  return e('div', { className: "dsi-onglets", style: { display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginBottom: 16, borderBottom: "1px solid #E2E4EE" } },
    ong.map(([p, l, b]) => e('button', { key: p, onClick: () => go(p),
      style: { border: 0, background: "none", fontSize: 14, fontWeight: 600, color: page === p ? "#1a1a3e" : "#6B7090", padding: "10px 14px", cursor: "pointer", borderBottom: "3px solid " + (page === p ? G : "transparent"), marginBottom: -1, display: "flex", alignItems: "center", gap: 7, fontFamily: "inherit" } },
      l, b)),
    e('span', { className: "dsi-onglets-info", style: { marginLeft: "auto", fontSize: 12, color: "#777" } },
      "À traiter : ", e('b', null, (veilleNbUrgent || 0) + " faille" + (veilleNbUrgent > 1 ? "s" : "") + " urgente" + (veilleNbUrgent > 1 ? "s" : "")),
      " · ", e('b', null, soHautes + " alerte" + (soHautes > 1 ? "s" : "") + " Sophos haute" + (soHautes > 1 ? "s" : "")),
      " · " + msOuv + " alerte" + (msOuv > 1 ? "s" : "") + " Microsoft · " + msErr + " tenant" + (msErr > 1 ? "s" : "") + " en erreur"));
}

const VEI_CATS = [["all", "À la une"], ["failles", "🔴 Failles"], ["maj", "⬆️ Mises à jour"], ["hotel", "🏨 Piratages hôtellerie"], ["plateformes", "🛎️ Booking, Airbnb, Tripadvisor…"], ["actu", "💻 Actu informatique"], ["traites", "✔️ Traités"]];
const VEI_URG = { "EXPLOITÉE": "#C53030", "SANS CORRECTIF": "#C53030", "ZERO-DAY": "#6B46C1", "CRITIQUE": "#B7791F" };
const VEI_COVER = { failles: "linear-gradient(135deg,#0F0F24,#2B3A6B)", maj: "linear-gradient(135deg,#0F0F24,#A8872E)", hotel: "linear-gradient(135deg,#2a0b0b,#C53030)", plateformes: "linear-gradient(135deg,#2a0b0b,#C53030)", urgent: "linear-gradient(135deg,#2a0b0b,#C53030)", zd: "linear-gradient(135deg,#1c1030,#6B46C1)" };
const VEI_OPS = [["Orange", "orange", "#FF7900", "orange"], ["SFR", "SFR", "#E2001A", "sfr"], ["Free", "free", "#111", "free"], ["Bouygues", "bouy", "#009DCC", "bouygues-telecom"]];
const VEI_MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
// Logiciels tiers remontés par NinjaOne → clé de veille_logiciels
const VEI_LOG_CLE = [[/teamviewer/i, "teamviewer"], [/acrobat|adobe/i, "adobe"], [/chrome|edge|firefox/i, "navig"], [/java|jre|jdk/i, "java"], [/microsoft365|office|outlook/i, "exch"], [/veeam/i, "veeam"]];
const veiDate = (iso) => { try { return new Date(iso).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric" }); } catch (x) { return "—"; } };
const veiDateH = (iso) => { try { return new Date(iso).toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); } catch (x) { return "—"; } };
const veiPl = (n, mot) => n + " " + mot + (n > 1 ? "s" : "");
const veiNomLogiciel = (s) => String(s || "").replace(/\s*\((X64|X86|ARM64)\)\s*$/i, "").replace(/Continuous$/i, "").trim();

function VeilleSecurite({ hotels, isMobile, profile, adminFromName, setVeilleNbUrgent }) {
  const e = React.createElement;
  const [articles, setArticles] = React.useState([]);
  const [logiciels, setLogiciels] = React.useState([]);
  const [machines, setMachines] = React.useState([]);
  const [charge, setCharge] = React.useState(true);
  const [collecte, setCollecte] = React.useState("");     // "" | "en cours" | message
  const [ninjaSync, setNinjaSync] = React.useState("");   // "" | "en cours" | message (relecture de l'inventaire NinjaOne)
  const [erreur, setErreur] = React.useState("");
  const [cat, setCat] = React.useState("all");
  const [soft, setSoft] = React.useState(null);
  const [nbBref, setNbBref] = React.useState(12);
  const [modal, setModal] = React.useState(null);
  const [toast, setToast] = React.useState("");
  const [opOuvert, setOpOuvert] = React.useState(null);
  const [nouveauLog, setNouveauLog] = React.useState("");
  const moi = adminFromName || (profile && (profile.full_name || profile.email)) || "Admin";
  const montrer = (t) => { setToast(t); setTimeout(() => setToast(x => x === t ? "" : x), 4500); };

  const charger = async () => {
    setErreur("");
    try {
      const [a, l, m] = await Promise.all([
        sb.from("veille_articles").select("*").order("publie_le", { ascending: false }).limit(600),
        sb.from("veille_logiciels").select("*").order("ordre"),
        sb.from("machines").select("ninja_id,hotel_id,nom,type,os,os_build,en_ligne,maj_attente,maj_echec,maj_liste,log_attente,log_liste,maj_le"),
      ]);
      if (a.error) throw a.error;
      setArticles(a.data || []); setLogiciels(l.data || []); setMachines(m.data || []);
      return a.data || [];
    } catch (x) { setErreur("Lecture impossible : " + (x.message || x)); return []; }
    finally { setCharge(false); }
  };
  const lancerCollecte = async (manuel) => {
    setCollecte("en cours");
    try {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) throw new Error("Session expirée");
      const r = await fetch(SUPABASE_URL + "/functions/v1/veille", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + session.access_token, apikey: SUPABASE_KEY }, body: "{}" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || ("HTTP " + r.status));
      const erreurs = Object.entries(j.sources || {}).filter(([, v]) => /^erreur/.test(String(v))).map(([k]) => k);
      setCollecte(erreurs.length ? "Sources injoignables : " + erreurs.join(", ") : "");
      if (manuel) montrer("✓ Veille actualisée : " + j.gardes + " articles, dont " + j.urgents + " urgent" + (j.urgents > 1 ? "s" : "") + ".");
      await charger();
    } catch (x) { setCollecte("Actualisation impossible : " + (x.message || x)); }
  };
  React.useEffect(() => {
    (async () => {
      const a = await charger();
      const derniere = a.reduce((m, x) => Math.max(m, new Date(x.collecte_le).getTime() || 0), 0);
      if (!derniere || Date.now() - derniere > 60 * 60000) lancerCollecte(false);
    })();
  }, []);

  // ---------- Calculs ----------
  const visible = (a) => !a.traite_le;
  const urgents = articles.filter(a => a.urgent && visible(a) && (Date.now() - new Date(a.publie_le).getTime()) < 21 * 86400000);
  React.useEffect(() => { if (setVeilleNbUrgent) setVeilleNbUrgent(urgents.length); }, [urgents.length]);
  const derniereCollecte = articles.reduce((m, x) => Math.max(m, new Date(x.collecte_le).getTime() || 0), 0);
  const nomLog = (cle) => (logiciels.find(l => l.cle === cle) || {}).nom || cle;
  let liste = articles.filter(a => cat === "traites" ? !visible(a) : visible(a));
  if (cat !== "all" && cat !== "traites") liste = liste.filter(a => (a.cats || []).includes(cat));
  if (soft) liste = liste.filter(a => (a.logiciels || []).includes(soft));
  const nCat = (k) => k === "all" ? articles.filter(visible).length : k === "traites" ? articles.filter(a => !visible(a)).length : articles.filter(a => visible(a) && (a.cats || []).includes(k)).length;
  const vueUne = cat === "all" && !soft;
  const une = vueUne ? (urgents[0] || null) : null;
  const cartes = vueUne ? liste.filter(a => a !== une && (a.urgent || ((a.logiciels || []).length && (a.cats || []).some(c => c !== "actu")))).slice(0, 6) : liste.slice(0, 40);
  const bref = vueUne ? liste.filter(a => a !== une && !cartes.includes(a)) : [];
  const etatLog = (cle) => {
    const as = articles.filter(a => visible(a) && (a.logiciels || []).includes(cle) && (Date.now() - new Date(a.publie_le).getTime()) < 30 * 86400000);
    const u = as.find(a => a.urgent);
    if (u) return ["#C53030", u.urgent.toLowerCase() + " · " + veiDate(u.publie_le).slice(0, 5)];
    if (as.length) return ["#B7791F", as.length + " info" + (as.length > 1 ? "s" : "") + " · " + veiDate(as[0].publie_le).slice(0, 5)];
    return ["#C8CAD6", "—"];
  };
  const nomHotel = (id) => (hotels.find(h => h.id === id) || {}).name || "?";

  // ---------- Inventaire NinjaOne ----------
  const postes = machines.filter(m => m.type === "Poste"), serveurs = machines.filter(m => m.type === "Serveur"), hotes = machines.filter(m => m.type === "Hôte");
  const majWin = machines.filter(m => (m.maj_attente || 0) > 0 && m.type !== "Hôte");
  const syncMax = machines.reduce((m, x) => Math.max(m, new Date(x.maj_le).getTime() || 0), 0);
  const syncAncienne = syncMax && Date.now() - syncMax > 36 * 3600000;
  const tiers = {};
  machines.forEach(m => (Array.isArray(m.log_liste) ? m.log_liste : []).forEach(n => {
    if (/base de connaissances|KB\d{6,}/i.test(n)) return;
    const k = veiNomLogiciel(n); (tiers[k] = tiers[k] || []).push(m);
  }));
  const tiersTries = Object.entries(tiers).sort((a, b) => b[1].length - a[1].length);
  const finSupport = [
    ["VMware ESXi 6.5 / 6.7", m => /esxi 6\.[57]/i.test(m.os || "")],
    ["Windows Server 2012 / 2012 R2", m => /server 2012/i.test(m.os || "")],
    ["Windows 10", m => /windows 10/i.test(m.os || "") && m.type !== "Serveur"],
  ].map(([l, f]) => [l, machines.filter(f)]).filter(x => x[1].length);
  const nbHotels = (ms) => new Set(ms.map(m => m.hotel_id)).size;
  const cvesDe = (cle) => [...new Set(articles.filter(a => visible(a) && (a.logiciels || []).includes(cle) && (a.urgent || a.exploitee)).flatMap(a => a.cves || []))].slice(0, 4);
  const articlesUrgDe = (cle) => urgents.filter(a => (a.logiciels || []).includes(cle));

  // ---------- Actions ----------
  const majArticle = async (a, champs) => {
    const { error } = await sb.from("veille_articles").update(champs).eq("id", a.id);
    if (error) { montrer("❌ " + error.message); return false; }
    setArticles(prev => prev.map(x => x.id === a.id ? { ...x, ...champs } : x));
    return true;
  };
  // Relit l'inventaire NinjaOne de tous les hôtels (Worker dsi-hotel-inventaire, route /machines), puis recharge le tableau
  const actualiserNinja = async () => {
    setNinjaSync("en cours");
    try {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) throw new Error("Session expirée");
      const r = await fetch(INVENTAIRE_API_URL + "/machines", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + session.access_token }, body: "{}" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || ("HTTP " + r.status));
      const m = await sb.from("machines").select("ninja_id,hotel_id,nom,type,os,os_build,en_ligne,maj_attente,maj_echec,maj_liste,log_attente,log_liste,maj_le");
      if (!m.error) setMachines(m.data || []);
      setNinjaSync("✓ Inventaire NinjaOne actualisé" + (d.machines != null ? " : " + d.machines + " machines relues" : "") + (d.erreurs && d.erreurs.length ? " (lecture partielle : " + d.erreurs.length + " erreur(s))" : "") + ".");
      setTimeout(() => setNinjaSync(x => /^✓/.test(x) ? "" : x), 8000);
    } catch (x) { setNinjaSync("❌ Actualisation NinjaOne impossible : " + (x.message || x)); }
  };
  const traiter = async (a, oui) => { if (await majArticle(a, oui ? { traite_par: moi, traite_le: new Date().toISOString() } : { traite_par: null, traite_le: null })) montrer(oui ? "✔️ Marqué comme traité. Retrouvez-le dans « Traités »." : "Article remis dans la veille."); };
  const ajouterLogiciel = async () => {
    const nom = nouveauLog.trim(); if (!nom) return;
    const cle = nom.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || ("log-" + Date.now());
    const { error } = await sb.from("veille_logiciels").insert({ cle, nom, groupe: "Ajoutés", motcles: [nom.toLowerCase()], ordre: 200 });
    if (error) { montrer("❌ " + error.message); return; }
    setNouveauLog(""); montrer("« " + nom + " » sera surveillé dès la prochaine actualisation."); charger();
  };

  // ---------- Styles ----------
  const carte = { background: "white", border: "1px solid #E8E8F0", borderRadius: 12, overflow: "hidden" };
  const btn = (lbl, onClick, opts = {}) => e('button', { onClick, disabled: opts.disabled, title: opts.title,
    style: { fontSize: 11.5, borderRadius: 7, padding: "6px 11px", cursor: opts.disabled ? "default" : "pointer", whiteSpace: "nowrap", fontFamily: "inherit",
      border: "1px solid " + (opts.or ? G : opts.ok ? "#C6E6D0" : "#DDD"), background: opts.or ? G : opts.ok ? "#E9F6EE" : "white", color: opts.or ? "#111" : opts.ok ? "#2F855A" : "#555", fontWeight: opts.or || opts.ok ? 600 : 400, opacity: opts.disabled && !opts.ok ? 0.6 : 1 } }, lbl);
  const sect = (t, droite) => e('div', { style: { fontSize: 11, fontWeight: 700, letterSpacing: "1.3px", textTransform: "uppercase", color: "#6B7090", margin: "0 0 10px", display: "flex", alignItems: "center", gap: 10 } }, t, droite && e('span', { style: { marginLeft: "auto", textTransform: "none", letterSpacing: 0, fontWeight: 500 } }, droite));
  const tag = (txt, bg) => e('span', { style: { position: "absolute", left: 12, top: 12, fontSize: 10.5, fontWeight: 700, letterSpacing: ".5px", padding: "3px 10px", borderRadius: 20, color: "white", background: bg } }, txt);
  const meta = (a, prefixe) => e('div', { style: { fontSize: 11.5, color: "#999", marginBottom: 6 } },
    e('b', { style: { color: G2, textTransform: "uppercase", letterSpacing: ".6px", fontSize: 10.5 } }, (prefixe ? prefixe + " · " : "") + ((a.logiciels || []).map(nomLog).join(", ") || ((a.cats || []).includes("plateformes") ? "Plateformes" : (a.cats || []).includes("hotel") ? "Hôtellerie" : "Sécurité"))),
    " · " + veiDate(a.publie_le) + " · " + a.source,
    a.gravite ? e('span', { style: { marginLeft: 6, fontWeight: 800, fontSize: 10.5, color: a.gravite >= 9 ? "#B42318" : "#B54708", background: a.gravite >= 9 ? "#FDE7E6" : "#FFF0DB", borderRadius: 5, padding: "1px 6px" } }, "CVSS " + a.gravite) : null);
  const couverture = (a) => a.urgent === "ZERO-DAY" ? VEI_COVER.zd : a.urgent ? VEI_COVER.urgent : VEI_COVER[(a.cats || [])[0]] || VEI_COVER.failles;
  const emoji = (a) => (a.cats || []).includes("plateformes") ? "🛎️" : (a.cats || []).includes("hotel") ? "🏨" : a.urgent ? "⚠️" : (a.cats || []).includes("maj") ? "⬆️" : "🛡️";
  const actions = (a, grand) => {
    const win = (a.logiciels || []).includes("win");
    const plat = (a.cats || []).some(c => c === "plateformes" || c === "hotel");
    return e('div', { style: { display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" } },
      e('button', { onClick: () => setModal({ type: "lire", a }), style: { fontSize: 12.5, color: G2, fontWeight: 600, marginRight: "auto", cursor: "pointer", background: "none", border: 0, padding: 0, fontFamily: "inherit" } }, "Lire l'article →"),
      win && majWin.length > 0 && btn("⬇ Installer" + (grand ? " le correctif" : ""), () => setModal({ type: "installer", objet: a.titre, cible: "os" }), { or: true }),
      a.ticket_ref ? btn("🎫 " + a.ticket_ref, null, { ok: true, disabled: true }) : btn("🎫 Créer un ticket", () => setModal({ type: "ticket", a })),
      plat && (a.prevenus ? btn("📣 " + a.prevenus + " hôtels prévenus", null, { ok: true, disabled: true }) : btn("📣 Prévenir les hôtels", () => setModal({ type: "prevenir", a }))),
      a.traite_le ? btn("↩ Remettre", () => traiter(a, false)) : btn("✔️ Traité", () => traiter(a, true)));
  };

  // ---------- Blocs ----------
  const blocUne = une && e('article', { style: { ...carte, display: "grid", gridTemplateColumns: isMobile ? "minmax(0,1fr)" : "1fr 1.15fr", marginBottom: 22 } },
    e('div', { style: { minHeight: isMobile ? 120 : 220, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 60, position: "relative", background: couverture(une) } }, tag(une.urgent, VEI_URG[une.urgent] || "#C53030"), "⚠️"),
    e('div', { style: { padding: "16px 20px", display: "flex", flexDirection: "column" } },
      meta(une, "À la une"),
      e('h3', { onClick: () => setModal({ type: "lire", a: une }), style: { fontSize: 21, lineHeight: 1.3, margin: "0 0 8px", cursor: "pointer" } }, une.titre),
      e('p', { style: { fontSize: 13, lineHeight: 1.6, color: "#555", margin: "0 0 12px" } }, une.resume),
      (une.logiciels || []).includes("win") && e('div', { style: { background: "#F4F6FB", border: "1px solid #E2E4EE", borderRadius: 8, padding: "8px 11px", fontSize: 12, marginBottom: 12, lineHeight: 1.5 } },
        e('b', { style: { color: "#2B6CB0", fontSize: 10.5, letterSpacing: ".5px", textTransform: "uppercase", display: "block", marginBottom: 2 } }, "🖥️ Chez nous, d'après NinjaOne"),
        "Machines Windows suivies : ", e('b', null, veiPl(postes.length, "poste") + " et " + veiPl(serveurs.length, "serveur")), ". ",
        e('b', null, veiPl(majWin.filter(m => m.type === "Poste").length, "poste") + " et " + veiPl(majWin.filter(m => m.type === "Serveur").length, "serveur")), " ont des mises à jour en attente, dans " + veiPl(nbHotels(majWin), "hôtel") + ".",
        syncAncienne ? " Attention : dernière synchro de l'inventaire le " + veiDateH(syncMax) + ", le correctif peut ne pas encore apparaître." : ""),
      e('div', { style: { marginTop: "auto" } }, actions(une, true))));

  const blocCve = e('div', null,
    sect(e(React.Fragment, null, "CVE et nos machines (NinjaOne)",
      e('span', { style: { textTransform: "none", letterSpacing: 0, marginLeft: 12 } }, btn("📢 Message aux utilisateurs", () => setModal({ type: "message" }), { or: true, title: "Afficher un message à l'écran des postes (script NinjaOne IA-Message-Ecran)" }))),
      e('span', { style: { display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" } },
      e('span', { style: { fontSize: 11.5, color: syncAncienne ? "#B7791F" : "#888" } }, ninjaSync === "en cours" ? "⏳ Relecture de NinjaOne en cours (1 à 2 minutes)…" : "Inventaire NinjaOne du " + (syncMax ? veiDateH(syncMax) : "—") + (syncAncienne ? " ⚠ synchro ancienne" : "")),
      btn(ninjaSync === "en cours" ? "⏳ Actualisation…" : "🔄 Actualiser NinjaOne", actualiserNinja, { disabled: ninjaSync === "en cours", title: "Relit toutes les machines de tous les hôtels dans NinjaOne (mises à jour en attente, logiciels, en ligne)" }))),
    ninjaSync && ninjaSync !== "en cours" && e('div', { style: { background: /^❌/.test(ninjaSync) ? "#FDECEC" : "#E9F6EE", color: /^❌/.test(ninjaSync) ? "#C53030" : "#2F855A", borderRadius: 8, padding: "8px 12px", fontSize: 12.5, margin: "-4px 0 10px" } }, ninjaSync),
    e('div', { style: { ...carte, marginBottom: 22, overflowX: "auto" } },
      e('table', { style: { width: "100%", borderCollapse: "collapse", fontSize: 12.5 } },
        e('thead', null, e('tr', null, ["Produit", "Failles récentes", "Chez nous", "État", ""].map((h, i) => e('th', { key: i, style: { textAlign: "left", fontSize: 10.5, textTransform: "uppercase", letterSpacing: ".5px", color: "#6B7090", background: "#F7F7FB", padding: "9px 12px", borderBottom: "1px solid #E8E8F0" } }, h)))),
        e('tbody', null,
          ligneCve("Windows (mises à jour en attente)", "win", majWin, "os"),
          ...tiersTries.slice(0, 8).map(([nom, ms]) => { const cle = (VEI_LOG_CLE.find(([re]) => re.test(nom)) || [])[1]; return ligneCve(nom, cle, ms, "software"); }),
          ...finSupport.map(([l, ms]) => ligneCve(l + " — fin de support", null, ms, null, true)),
          articlesUrgDe("exch").length ? e('tr', { key: "exch" }, td(e('b', null, "Exchange sur site")), td(chipsCve(cvesDe("exch")), urgBadge(articlesUrgDe("exch")[0])), td("Logiciels des serveurs pas encore relevés par NinjaOne"), td(etat("à vérifier", "g")), td(btn("🎫 Créer un ticket", () => setModal({ type: "ticket", a: articlesUrgDe("exch")[0] })), true)) : null))));
  function td(x, droite) { return e('td', { style: { padding: "10px 12px", borderBottom: "1px solid #F0F0F4", verticalAlign: "top", textAlign: droite ? "right" : "left", whiteSpace: droite ? "nowrap" : "normal" } }, x); }
  function etat(t, k) { const c = { r: ["#FDE7E6", "#B42318"], o: ["#FFF0DB", "#B54708"], v: ["#E6F6EC", "#2F7D4A"], g: ["#EDEDF2", "#666"] }[k]; return e('span', { style: { fontSize: 11, fontWeight: 700, borderRadius: 10, padding: "2px 8px", background: c[0], color: c[1], whiteSpace: "nowrap" } }, t); }
  function chipsCve(l) { return l.length ? e('div', { style: { display: "flex", gap: 4, flexWrap: "wrap" } }, l.map(c => e('a', { key: c, href: "https://nvd.nist.gov/vuln/detail/" + c, target: "_blank", rel: "noopener noreferrer", style: { fontFamily: "ui-monospace,Consolas,monospace", fontSize: 11, fontWeight: 700, color: "#1a1a3e", textDecoration: "none", background: "#F0F0F6", borderRadius: 5, padding: "1px 6px" } }, c))) : e('span', { style: { color: "#aaa" } }, "—"); }
  function urgBadge(a) { return a ? e('span', { style: { display: "inline-block", marginTop: 4, fontSize: 10, fontWeight: 700, color: "white", background: VEI_URG[a.urgent] || "#C53030", borderRadius: 10, padding: "2px 7px" } }, a.urgent) : null; }
  function ligneCve(nom, cle, ms, typeMaj, fin) {
    const p = ms.filter(m => m.type === "Poste").length, s = ms.filter(m => m.type !== "Poste").length;
    const urg = cle ? articlesUrgDe(cle)[0] : null;
    return e('tr', { key: nom },
      td(e('b', null, nom)),
      td(cle ? e('div', null, chipsCve(cvesDe(cle)), urgBadge(urg)) : e('span', { style: { color: "#888" } }, "plus aucun correctif de l'éditeur")),
      td(e('span', null, e('b', null, [p ? p + " poste" + (p > 1 ? "s" : "") : "", s ? s + " serveur" + (s > 1 ? "s" : "") + (fin ? "/hôte" + (s > 1 ? "s" : "") : "") : ""].filter(Boolean).join(" · ") || "0"), e('small', { style: { display: "block", color: "#888", marginTop: 2 } }, nbHotels(ms) + " hôtel" + (nbHotels(ms) > 1 ? "s" : "")))),
      td(fin ? etat("non corrigeable", "r") : urg ? etat("à installer", "r") : etat("en attente", "o")),
      td(e('span', null, btn("👁 Machines", () => setModal({ type: "machines", titre: nom, ms, detailMaj: typeMaj === "os" && !fin })), " ",
        fin ? btn("🎫 Ticket", () => setModal({ type: "ticket", a: null, titre: nom + " en fin de support : prévoir le remplacement (" + ms.length + " machines)", texte: "Machines concernées :\n" + ms.map(m => "- " + m.nom + " (" + nomHotel(m.hotel_id) + ")").join("\n") }))
          : btn("⬇ Installer", () => setModal({ type: "installer", objet: nom, cible: typeMaj, ms }), { or: true })), true));
  }

  const blocCartes = cartes.length ? e('div', { style: { display: "grid", gridTemplateColumns: isMobile ? "minmax(0,1fr)" : "repeat(2,minmax(0,1fr))", gap: 16, marginBottom: 22 } },
    cartes.map(a => e('article', { key: a.id, style: { ...carte, display: "flex", flexDirection: "column", opacity: a.traite_le ? .6 : 1 } },
      e('div', { style: { minHeight: 96, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 36, position: "relative", background: couverture(a) } },
        tag(a.urgent || ((a.cats || []).includes("maj") ? "MISE À JOUR" : (a.cats || []).some(c => c === "hotel" || c === "plateformes") ? "PIRATAGE" : "FAILLE"), a.urgent ? (VEI_URG[a.urgent] || "#C53030") : (a.cats || []).includes("maj") ? "#B7791F" : "#2B6CB0"), emoji(a)),
      e('div', { style: { padding: "13px 16px 15px", display: "flex", flexDirection: "column", flex: 1 } },
        meta(a),
        e('h4', { onClick: () => setModal({ type: "lire", a }), style: { fontSize: 15, lineHeight: 1.35, margin: "0 0 6px", cursor: "pointer" } }, a.titre),
        e('p', { style: { fontSize: 12.5, lineHeight: 1.6, color: "#666", margin: "0 0 10px", flex: 1 } }, (a.resume || "").slice(0, 240) + ((a.resume || "").length > 240 ? "…" : "")),
        actions(a))))) : e('div', { style: { ...carte, padding: 26, textAlign: "center", color: "#999", fontSize: 13, marginBottom: 22 } },
    cat === "traites" ? "Aucun article traité pour l'instant." : soft ? "Aucune info récente pour ce logiciel. 👍" : charge ? "Chargement…" : "Rien dans cette rubrique.");

  const blocBref = bref.length > 0 && e('div', null, sect("En bref", bref.length + " articles"),
    e('div', { style: { ...carte, marginBottom: 10 } }, bref.slice(0, nbBref).map((a, i) => {
      const d = new Date(a.publie_le);
      return e('div', { key: a.id, onClick: () => setModal({ type: "lire", a }), style: { display: "flex", gap: 14, padding: "11px 16px", borderTop: i ? "1px solid #F0F0F4" : "none", cursor: "pointer", alignItems: "center" } },
        e('div', { style: { width: 46, textAlign: "center", flexShrink: 0 } }, e('b', { style: { display: "block", fontSize: 19 } }, String(d.getDate()).padStart(2, "0")), e('span', { style: { fontSize: 10, textTransform: "uppercase", color: "#999" } }, VEI_MOIS[d.getMonth()])),
        e('div', { style: { flex: 1, minWidth: 0 } }, e('div', { style: { fontSize: 13.5, fontWeight: 600, marginBottom: 2 } }, a.titre), e('div', { style: { fontSize: 11.5, color: "#888" } }, a.source + ((a.logiciels || []).length ? " · " + a.logiciels.map(nomLog).join(", ") : ""))),
        e('span', { style: { color: "#bbb" } }, "›"));
    })),
    bref.length > nbBref && e('div', { style: { textAlign: "center", marginBottom: 22 } }, btn("Voir " + Math.min(20, bref.length - nbBref) + " articles de plus", () => setNbBref(n => n + 20))));

  const groupes = [...new Set(logiciels.map(l => l.groupe))];
  const colonne = e('div', null,
    e('div', { style: { background: SB, color: "white", borderRadius: 12, padding: "14px 16px", marginBottom: 14 } },
      e('div', { style: { fontSize: 11, fontWeight: 700, letterSpacing: "1.3px", textTransform: "uppercase", color: "rgba(255,255,255,.6)", marginBottom: 6 } }, "À traiter cette semaine"),
      e('div', { style: { fontSize: 30, fontWeight: 800, color: G } }, urgents.length),
      urgents.length ? urgents.slice(0, 8).map(a => e('div', { key: a.id, onClick: () => setModal({ type: "lire", a }), style: { fontSize: 12.5, padding: "7px 0", borderTop: "1px solid rgba(255,255,255,.1)", cursor: "pointer" } },
        e('small', { style: { display: "block", fontSize: 10, fontWeight: 700, letterSpacing: ".5px", color: "#FF8A80" } }, a.urgent), a.titre.length > 70 ? a.titre.slice(0, 70) + "…" : a.titre))
        : e('div', { style: { fontSize: 12.5, paddingTop: 6 } }, "Rien d'urgent sur nos logiciels 🎉")),
    e('div', { style: { ...carte, padding: "14px 16px", marginBottom: 14 } },
      sect("Fibre des opérateurs"),
      VEI_OPS.map(([n, abr, coul, slug], i) => e(React.Fragment, { key: n },
        e('div', { onClick: () => setOpOuvert(opOuvert === i ? null : i), style: { display: "flex", alignItems: "center", gap: 10, padding: "7px 0", borderTop: i ? "1px solid #F0F0F4" : "none", cursor: "pointer" } },
          e('span', { style: { width: 32, height: 32, borderRadius: 8, background: coul, color: "white", fontSize: 9.5, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" } }, abr),
          e('b', { style: { flex: 1, fontSize: 13 } }, n),
          e('a', { href: "https://downdetector.fr/statut/" + slug + "/", target: "_blank", rel: "noopener noreferrer", onClick: ev => ev.stopPropagation(), style: { fontSize: 11.5, color: "#2B6CB0", textDecoration: "none" } }, "Downdetector ↗")))),
      e('div', { style: { marginTop: 8, fontSize: 11.5, color: "#888", lineHeight: 1.5 } }, "Downdetector n'offre pas de lecture automatique gratuite : les liens ouvrent l'état en direct de chaque opérateur.")),
    e('div', { style: { ...carte, padding: "14px 16px", marginBottom: 14 } },
      sect("Nos logiciels", e('span', { style: { fontSize: 11, color: "#888" } }, "cliquer pour filtrer")),
      groupes.map(g => e('div', { key: g },
        e('div', { style: { fontSize: 10.5, fontWeight: 700, color: G2, textTransform: "uppercase", letterSpacing: ".6px", margin: "10px 0 2px" } }, g),
        logiciels.filter(l => l.groupe === g).map(l => { const [c, t] = etatLog(l.cle); return e('div', { key: l.cle, onClick: () => { setSoft(soft === l.cle ? null : l.cle); setCat("all"); }, style: { display: "flex", justifyContent: "space-between", gap: 6, fontSize: 12.5, padding: "5px 6px", margin: "0 -6px", borderRadius: 6, cursor: "pointer", background: soft === l.cle ? "#FBF3DF" : "transparent", fontWeight: soft === l.cle ? 600 : 400 } },
          e('span', null, e('i', { style: { display: "inline-block", width: 8, height: 8, borderRadius: "50%", marginRight: 7, background: c } }), l.nom), e('em', { style: { fontStyle: "normal", fontSize: 11, color: "#888", textAlign: "right" } }, t)); }))),
      e('div', { style: { display: "flex", gap: 6, marginTop: 10 } },
        e('input', { value: nouveauLog, onChange: ev => setNouveauLog(ev.target.value), onKeyDown: ev => { if (ev.key === "Enter") ajouterLogiciel(); }, placeholder: "Ajouter un logiciel…", style: { flex: 1, minWidth: 0, padding: "6px 9px", border: "1px solid #DDE0EA", borderRadius: 7, fontSize: 12, fontFamily: "inherit" } }),
        btn("+ Ajouter", ajouterLogiciel))),
    e('div', { style: { ...carte, padding: "14px 16px" } }, sect("Sources"),
      e('div', { style: { fontSize: 12, color: "#777", lineHeight: 1.6 } }, "Sécurité : CERT-FR (alertes, avis, actualités) · CISA (failles activement exploitées) · IT-Connect · BleepingComputer · The Hacker News · SecurityWeek · The Record · Dark Reading · ZATAZ. Informatique : Le Monde Informatique · LeMagIT · ZDNet · 01net · Numerama · Clubic (articles sur nos logiciels). Actualisation automatique à l'ouverture si les données ont plus d'une heure.")));

  // ---------- Page ----------
  const nbPirat = articles.filter(a => visible(a) && (a.cats || []).some(c => c === "hotel" || c === "plateformes")).length;
  const page = e('div', null,
    e('div', { style: { background: SB, borderRadius: 14, padding: "22px 26px", color: "white", display: "flex", alignItems: "flex-end", gap: 20, marginBottom: 14, flexWrap: "wrap" } },
      e('div', null,
        e('div', { style: { fontSize: 11, fontWeight: 700, letterSpacing: "1.3px", textTransform: "uppercase", color: G } }, "Le journal de la veille · réservé aux administrateurs"),
        e('h1', { style: { margin: "6px 0 4px", fontSize: isMobile ? 20 : 26 } }, "Édition du " + new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })),
        e('div', { style: { fontSize: 13, color: "rgba(255,255,255,.7)" } },
          collecte === "en cours" ? "⏳ Actualisation en cours…" : "Dernière actualisation : " + (derniereCollecte ? veiDateH(derniereCollecte) : "jamais"), " · ",
          e('button', { onClick: () => lancerCollecte(true), disabled: collecte === "en cours", style: { background: "none", border: 0, color: G, cursor: "pointer", fontSize: 13, padding: 0, fontFamily: "inherit", textDecoration: "underline" } }, "🔄 Actualiser"))),
      e('div', { style: isMobile ? { width: "100%", display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10, borderTop: "1px solid rgba(255,255,255,.15)", paddingTop: 12 } : { marginLeft: "auto", display: "flex", gap: 22 } },
        [[urgents.length, "à traiter", "#FF8A80"], [articles.filter(visible).length, "articles", G], [nbPirat, isMobile ? "piratages" : "piratages hôtellerie / plateformes", G]].map(([n, l, c]) =>
          e('div', { key: l, style: { textAlign: isMobile ? "left" : "right", fontSize: isMobile ? 12 : 11, color: "rgba(255,255,255,.75)" } }, e('b', { style: { display: "block", fontSize: 24, color: c } }, n), l)))),
    erreur && e('div', { style: { background: "#FDECEC", border: "1px solid #F5B5B5", color: "#C53030", borderRadius: 8, padding: "9px 12px", fontSize: 12.5, marginBottom: 12 } }, erreur),
    collecte && collecte !== "en cours" && e('div', { style: { background: "#FFF8EC", border: "1px solid #F0D98A", color: "#8A6D1F", borderRadius: 8, padding: "9px 12px", fontSize: 12.5, marginBottom: 12 } }, collecte),
    isMobile && e('div', { style: { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8, marginBottom: 18 } },
      VEI_CATS.map(([k, l]) => { const on = cat === k && !soft; return e('button', { key: k, type: "button", "aria-pressed": on, onClick: () => { setCat(k); setSoft(null); setNbBref(12); },
        style: { minHeight: 46, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, padding: "8px 12px", borderRadius: 11, border: "1px solid " + (on ? G : "#DDE0EA"), background: on ? G : "white", color: on ? "#14142E" : "#1a1a3e", fontSize: 13.5, fontWeight: 700, fontFamily: "inherit", cursor: "pointer", textAlign: "left" } },
        e('span', { style: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, l),
        e('span', { style: { flexShrink: 0, fontSize: 12, fontWeight: 700, padding: "1px 8px", borderRadius: 10, background: on ? "rgba(20,20,46,.15)" : "#EEF0F5", color: on ? "#14142E" : "#5A6172" } }, nCat(k))); }),
      soft && e('button', { type: "button", onClick: () => setSoft(null), style: { gridColumn: "1 / -1", minHeight: 44, borderRadius: 11, border: "1px solid " + G, background: G, color: "#14142E", fontSize: 13.5, fontWeight: 700, fontFamily: "inherit", cursor: "pointer" } }, "⭐ " + nomLog(soft) + " ✕")),
    !isMobile && e('div', { className: "dsi-onglets", style: { display: "flex", gap: 2, flexWrap: "wrap", marginBottom: 18, alignItems: "center", borderBottom: "1px solid #E2E4EE" } },
      VEI_CATS.map(([k, l]) => ongletBouton(k, [l, e('span', { key: "n", style: { fontSize: 11, fontWeight: 500, color: "#999" } }, nCat(k))], cat === k && !soft, () => { setCat(k); setSoft(null); setNbBref(12); }, true)),
      soft && ongletBouton("soft", "⭐ " + nomLog(soft) + " ✕", true, () => setSoft(null), true)),
    e('div', { style: { display: "grid", gridTemplateColumns: isMobile ? "minmax(0,1fr)" : "minmax(0,1fr) 300px", gap: 20 } },
      e('div', null,
        blocUne,
        vueUne && blocCve,
        sect(vueUne ? "Derniers articles importants" : cat === "traites" ? "Articles traités" : "Articles" + (soft ? " · " + nomLog(soft) : ""), liste.length + " article" + (liste.length > 1 ? "s" : "")),
        blocCartes, blocBref),
      colonne),
    modal && fenetre(),
    toast && e('div', { style: { position: "fixed", right: 18, bottom: 18, zIndex: 300, background: SB, color: "white", borderRadius: 10, padding: "11px 15px", fontSize: 12.5, boxShadow: "0 10px 30px rgba(15,15,36,.3)", maxWidth: 380, borderLeft: "4px solid " + G } }, toast));
  return page;

  // ---------- Fenêtres ----------
  function fenetre() {
    const fermer = () => setModal(null);
    const cadre = (kicker, titre, corps, pied, large) => e('div', { onClick: ev => { if (ev.target === ev.currentTarget) fermer(); }, style: { position: "fixed", inset: 0, background: "rgba(15,15,36,.55)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 250, padding: 20 } },
      e('div', { style: { background: "white", borderRadius: 16, width: large || 620, maxWidth: "100%", maxHeight: "calc(100vh - 40px)", display: "flex", flexDirection: "column", boxShadow: "0 24px 60px rgba(15,15,36,.35)", overflow: "hidden" } },
        e('div', { style: { background: SB, color: "white", padding: "16px 20px", display: "flex", gap: 10 } },
          e('div', { style: { flex: 1 } }, e('div', { style: { color: G, fontSize: 10.5, fontWeight: 700, letterSpacing: "1.2px", textTransform: "uppercase" } }, kicker), e('div', { style: { fontSize: 16, fontWeight: 600, marginTop: 3 } }, titre)),
          e('button', { onClick: fermer, style: { background: "none", border: 0, color: "rgba(255,255,255,.7)", fontSize: 18, cursor: "pointer" } }, "✕")),
        e('div', { style: { padding: "16px 20px", fontSize: 13, overflow: "auto", lineHeight: 1.55 } }, corps),
        pied && e('div', { style: { display: "flex", gap: 8, justifyContent: "flex-end", padding: "14px 20px", borderTop: "1px solid #F0F0F4", background: "#FAFAFC" } }, ...pied)));
    const m = modal;
    if (m.type === "lire") {
      const a = articles.find(x => x.id === m.a.id) || m.a;
      return cadre(((a.logiciels || []).map(nomLog).join(", ") || a.source) + " · " + veiDate(a.publie_le), a.titre,
        e('div', null, e('div', { style: { fontSize: 12, color: "#999", marginBottom: 8 } }, "Source : ", e('b', null, a.source), a.urgent ? " · " : "", a.urgent && e('b', { style: { color: VEI_URG[a.urgent] } }, a.urgent)),
          e('p', { style: { fontSize: 14 } }, a.resume || "Pas de résumé fourni par la source."),
          (a.cves || []).length > 0 && e('div', { style: { marginBottom: 10 } }, e('b', { style: { fontSize: 12 } }, "CVE : "), chipsCve(a.cves)),
          a.traite_le && e('div', { style: { fontSize: 12, color: "#2F855A" } }, "✔️ Traité par " + (a.traite_par || "?") + " le " + veiDateH(a.traite_le)),
          e('a', { href: a.url, target: "_blank", rel: "noopener noreferrer", style: { display: "inline-block", marginTop: 8, fontSize: 13, color: "#2B6CB0", fontWeight: 600 } }, "Lire la source originale ↗")),
        [btn("Fermer", fermer), actions(a)]);
    }
    if (m.type === "machines") {
      const det = !!m.detailMaj;
      // Mises à jour d'une machine, sans doublon de KB
      const genresDe = (x) => { const vus = new Set(); return (x.maj_liste || []).map(veiGenreMaj).filter(g => { const k = g.kb || g.titre; if (vus.has(k)) return false; vus.add(k); return true; }); };
      const horsWU = (x) => genresDe(x).some(y => VEI_MAJ_HORS_WU.includes(y.genre));
      const resume = {};
      if (det) m.ms.forEach(x => { [...new Set(genresDe(x).map(g => g.genre))].forEach(g => { resume[g] = (resume[g] || 0) + 1; }); });
      const seulementAutre = det ? m.ms.filter(x => { const g = genresDe(x); return g.length && g.every(y => VEI_MAJ_HORS_WU.includes(y.genre) || y.genre === "Autre"); }).length : 0;
      const couleurs = (genre) => VEI_MAJ_GENRES.find(z => z[1] === genre) || [null, genre, "#666", "#EDEDF2"];
      const etiquette = (genre, extra) => { const c = couleurs(genre); return e('span', { style: { display: "inline-block", fontSize: 10, fontWeight: 700, borderRadius: 6, padding: "2px 0", width: 92, textAlign: "center", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", color: c[2], background: c[3], ...extra } }, genre); };
      const lienNinja = (x, contenu, st) => e('a', { href: NINJA_CONSOLE_URL + "/#/deviceDashboard/" + x.ninja_id + "/overview", target: "_blank", rel: "noopener noreferrer", title: "Ouvrir la fiche de " + x.nom + " dans NinjaOne", style: st }, contenu);
      // Une ligne par mise à jour : [étiquette fixe] [KB] [libellé court], alignés en grille
      const colMaj = (x) => {
        const g = genresDe(x);
        if (!g.length) return e('span', { style: { color: "#aaa" } }, "—");
        return e('div', null,
          e('div', { style: { display: "grid", gridTemplateColumns: "92px 76px minmax(0,1fr)", columnGap: 8, rowGap: 4, alignItems: "center" } },
            ...g.slice(0, 5).flatMap((y, i) => [
              e('span', { key: "g" + i }, etiquette(y.genre)),
              y.kb ? e('a', { key: "k" + i, href: "https://www.catalog.update.microsoft.com/Search.aspx?q=" + y.kb, target: "_blank", rel: "noopener noreferrer", title: "Voir " + y.kb + " dans le catalogue Microsoft Update",
                style: { fontFamily: "ui-monospace,Consolas,monospace", fontSize: 11, fontWeight: 700, color: "#1a1a3e", textDecoration: "none", borderBottom: "1px dotted #9aa" } }, y.kb) : e('span', { key: "k" + i, style: { color: "#bbb", fontSize: 11 } }, "—"),
              e('span', { key: "l" + i, title: y.titre, style: { fontSize: 11.5, color: "#555", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }, veiLibelleMaj(y))])),
          g.length > 5 ? e('div', { style: { fontSize: 11, color: "#888", marginTop: 3 } }, "+ " + (g.length - 5) + " autre(s) dans NinjaOne") : null,
          (x.maj_echec || 0) > 0 ? e('div', { style: { fontSize: 11, color: "#B42318", fontWeight: 600, marginTop: 4 } }, "⚠ " + x.maj_echec + " en échec") : null,
          horsWU(x) ? e('div', { style: { marginTop: 6, fontSize: 11, lineHeight: 1.4, color: "#8a5a10", background: "#FFF8EC", border: "1px solid #F6DFB5", borderRadius: 6, padding: "4px 8px" } },
            "Absent de Windows Update sur la machine : à lancer via NinjaOne") : null);
      };
      const tri = m.ms.slice().sort((x, y) => ((x.type === "Poste") - (y.type === "Poste")) || nomHotel(x.hotel_id).localeCompare(nomHotel(y.hotel_id)) || String(x.nom).localeCompare(String(y.nom)));
      const cols = det ? [["Machine", 175], ["Système", 150], ["En attente", null], ["", 104]] : [["Machine", null], ["Établissement", null], ["Type", 70], ["Système", null], ["État", 90], ["", 90]];
      const cell = { padding: "10px 8px", borderBottom: "1px solid #F0F0F4", verticalAlign: "top" };
      const ligneDetail = (x) => e('tr', { key: x.ninja_id, style: { background: horsWU(x) ? "#FFFCF6" : "white" } },
        e('td', { style: cell },
          lienNinja(x, x.nom, { fontFamily: "ui-monospace,Consolas,monospace", fontSize: 11.5, fontWeight: 700, color: "#1a1a3e", wordBreak: "break-all" }),
          e('div', { style: { fontSize: 11.5, color: "#666", marginTop: 3 } }, nomHotel(x.hotel_id)),
          e('div', { style: { display: "flex", gap: 6, alignItems: "center", marginTop: 5 } },
            e('span', { style: { fontSize: 10.5, color: "#6B7090", fontWeight: 600 } }, x.type),
            x.en_ligne ? etat("en ligne", "v") : etat("hors ligne", "r"))),
        e('td', { style: cell },
          e('div', { style: { fontSize: 12, color: "#333" } }, veiOsCourt(x.os) || "—"),
          x.os_build ? e('div', { style: { fontSize: 11, color: "#999", marginTop: 2 } }, "build " + x.os_build) : null),
        e('td', { style: cell }, colMaj(x)),
        e('td', { style: { ...cell, textAlign: "right" } },
          e('div', { style: { display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" } },
            x.en_ligne && (x.maj_liste || []).length > 0 ? btn("⬇ Installer", () => setModal({ type: "installer", objet: m.titre + " — " + x.nom, cible: "os", ms: [x] }), { title: "Lancer via NinjaOne l'installation des mises à jour approuvées de " + x.nom }) : null,
            lienNinja(x, "NinjaOne ↗", { fontSize: 11.5, color: "#2B6CB0", fontWeight: 600, textDecoration: "none", whiteSpace: "nowrap" }))));
      const ligneSimple = (x) => e('tr', { key: x.ninja_id },
        [lienNinja(x, x.nom, { fontFamily: "ui-monospace,Consolas,monospace", fontSize: 11.5, fontWeight: 700, color: "#1a1a3e" }), nomHotel(x.hotel_id), x.type, (x.os || "") + (x.os_build ? " (" + x.os_build + ")" : ""), x.en_ligne ? etat("en ligne", "v") : etat("hors ligne", "r"),
          lienNinja(x, "NinjaOne ↗", { fontSize: 11.5, color: "#2B6CB0", fontWeight: 600, textDecoration: "none", whiteSpace: "nowrap" })].map((c, i) => e('td', { key: i, style: { padding: "6px 8px", borderBottom: "1px solid #F4F4F8" } }, c)));
      return cadre("NinjaOne · inventaire", m.titre + " (" + m.ms.length + ")",
        e('div', null,
          det && Object.keys(resume).length > 0 && e('div', { style: { display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginBottom: 12, paddingBottom: 12, borderBottom: "1px solid #F0F0F4", fontSize: 12, color: "#555" } },
            Object.entries(resume).sort((a, b) => b[1] - a[1]).map(([g, n]) => { const c = couleurs(g);
              return e('span', { key: g, style: { fontSize: 11.5, fontWeight: 700, borderRadius: 10, padding: "3px 10px", color: c[2], background: c[3] } }, g + " · " + n); }),
            seulementAutre > 0 ? e('span', { style: { marginLeft: 4, color: "#8a5a10" } }, seulementAutre + " machine" + (seulementAutre > 1 ? "s" : "") + " n'attend" + (seulementAutre > 1 ? "ent" : "") + " rien de Windows lui-même (fond orangé)") : null),
          e('table', { style: { width: "100%", borderCollapse: "collapse", fontSize: 12.5, tableLayout: det ? "fixed" : "auto" } },
            e('colgroup', null, cols.map(([, w], i) => e('col', { key: i, style: w ? { width: w } : null }))),
            e('thead', null, e('tr', null, cols.map(([h], i) => e('th', { key: i, style: { textAlign: "left", fontSize: 10.5, color: "#6B7090", textTransform: "uppercase", letterSpacing: ".4px", padding: "6px 8px", borderBottom: "1px solid #E8E8F0", position: "sticky", top: -16, background: "white", zIndex: 1 } }, h)))),
            e('tbody', null, /* serveurs et hôtes d'abord, puis les postes */ tri.map(x => det ? ligneDetail(x) : ligneSimple(x))))),
        [e('a', { key: "nj", href: NINJA_CONSOLE_URL, target: "_blank", rel: "noopener noreferrer", style: { marginRight: "auto", alignSelf: "center", fontSize: 12.5, color: "#2B6CB0", fontWeight: 600, textDecoration: "none" } }, "Ouvrir la console NinjaOne ↗"), btn("Fermer", fermer)],
        det ? 980 : null);
    }
    if (m.type === "ticket") return e(VeilleTicket, { a: m.a, titre: m.titre, texte: m.texte, hotels, moi, profile, fermer, cadre, btn,
      fait: async (ref) => { fermer(); if (m.a) await majArticle(m.a, { ticket_ref: ref }); montrer("🎫 Ticket " + ref + " créé. Il est dans Support › Tickets."); } });
    if (m.type === "prevenir") return e(VeillePrevenir, { a: m.a, hotels, fermer, cadre, btn,
      fait: async (n) => { fermer(); await majArticle(m.a, { prevenus: n }); montrer("📣 Message envoyé à " + n + " hôtel" + (n > 1 ? "s" : "") + "."); } });
    if (m.type === "message") return e(VeilleMessage, { postes: machines.filter(x => x.type === "Poste"), hotels, nomHotel, moi, fermer, cadre, btn });
    if (m.type === "installer") {
      const ms = (m.ms || majWin).filter(x => x.type !== "Hôte");
      return e(VeilleInstaller, { objet: m.objet, cible: m.cible || "os", ms, nomHotel, moi, fermer, cadre, btn, montrer });
    }
    return null;
  }
}

// ---------- Fenêtre « Créer un ticket » ----------
function VeilleTicket({ a, titre, texte, hotels, moi, profile, fermer, cadre, btn, fait }) {
  const e = React.createElement;
  const demo = hotels.find(h => /DSI/i.test(h.name || ""));
  const [hotelId, setHotelId] = React.useState(demo ? demo.id : (hotels[0] || {}).id);
  const [sujet, setSujet] = React.useState(titre || (a ? "[Veille] " + a.titre : "[Veille]"));
  const [prio, setPrio] = React.useState(a && a.urgent ? "Urgent" : "Haute");
  const [msg, setMsg] = React.useState(texte || (a ? (a.resume || "") + "\n\nSource : " + a.url + ((a.cves || []).length ? "\nCVE : " + a.cves.join(", ") : "") : ""));
  const [envoi, setEnvoi] = React.useState(false);
  const [err, setErr] = React.useState("");
  const champ = { width: "100%", padding: "8px 10px", border: "1px solid #DDE0EA", borderRadius: 7, fontSize: 13, boxSizing: "border-box", fontFamily: "inherit" };
  const lbl = (t) => e('div', { style: { fontSize: 11, fontWeight: 700, color: "#6B7090", textTransform: "uppercase", letterSpacing: ".5px", margin: "10px 0 4px" } }, t);
  const creer = async () => {
    setEnvoi(true); setErr("");
    const { data, error } = await sb.from("tickets").insert({
      hotel_id: hotelId, contact_name: moi, contact_role: "Veille sécurité", contact_email: (profile && profile.email) || "",
      category: "Cyber Sécurité", priority: prio, subject: sujet, message: msg + "\n\nCréé depuis « Veille et sécurité » par " + moi + ".", status: "open"
    }).select().single();
    setEnvoi(false);
    if (error) { setErr(error.message); return; }
    fait(data.reference || ("#" + String(data.id).slice(0, 6)));
  };
  return cadre("Créer un ticket", "Nouveau ticket",
    e('div', null,
      lbl("Titre"), e('input', { value: sujet, onChange: ev => setSujet(ev.target.value), style: champ }),
      e('div', { style: { display: "flex", gap: 10, flexWrap: "wrap" } },
        e('div', { style: { flex: "1 1 220px" } }, lbl("Établissement"), e('select', { value: hotelId, onChange: ev => setHotelId(ev.target.value), style: champ }, hotels.slice().sort((x, y) => String(x.name).localeCompare(String(y.name))).map(h => e('option', { key: h.id, value: h.id }, h.name)))),
        e('div', { style: { flex: "1 1 180px" } }, lbl("Priorité"), e('select', { value: prio, onChange: ev => setPrio(ev.target.value), style: champ },
          [["Urgent", "P1 — urgent, action immédiate"], ["Haute", "P2 — sous 2 h"], ["Moyenne", "P3 — sous 24 h"], ["Basse", "P4 — sous 48 h"]].map(([v, l]) => e('option', { key: v, value: v }, l))))),
      lbl("Description"), e('textarea', { value: msg, onChange: ev => setMsg(ev.target.value), style: { ...champ, minHeight: 130, resize: "vertical" } }),
      err && e('div', { style: { color: "#C53030", fontSize: 12.5, marginTop: 8 } }, "❌ " + err)),
    [btn("Annuler", fermer), btn(envoi ? "Création…" : "🎫 Créer le ticket", creer, { or: true, disabled: envoi || !hotelId || !sujet.trim() })]);
}

// ---------- Fenêtre « Prévenir les hôtels » (un e-mail par hôtel, au Superviseur et au directeur) ----------
const VEI_MSG = {
  fr: { sujet: "DSI Hotel — Alerte sécurité : vigilance sur vos comptes de réservation", corps: "Bonjour,\n\nDes pirates ciblent en ce moment les comptes des hôtels sur les plateformes de réservation (Booking.com, Expedia, Airbnb…), pour ensuite escroquer vos clients en leur écrivant depuis la vraie messagerie de la plateforme.\n\nMerci de :\n• activer la double authentification sur vos extranets (Booking, Expedia, Airbnb…) ;\n• ne jamais vous connecter depuis un lien reçu par e-mail ou message ;\n• ne jamais installer un « correctif » ou suivre une page « je ne suis pas un robot » qui vous demande de copier une commande ;\n• nous signaler tout message suspect ou toute demande de paiement inhabituelle.\n\nL'équipe DSI Hotel" },
  en: { sujet: "DSI Hotel — Security alert: protect your booking accounts", corps: "Hello,\n\nAttackers are currently targeting hotel accounts on booking platforms (Booking.com, Expedia, Airbnb…) in order to scam your guests by messaging them through the platform's real messaging system.\n\nPlease:\n• enable two-factor authentication on your extranets (Booking, Expedia, Airbnb…);\n• never log in from a link received by e-mail or message;\n• never install a \"fix\" or follow an \"I am not a robot\" page asking you to copy a command;\n• report any suspicious message or unusual payment request to us.\n\nThe DSI Hotel team" }
};
function VeillePrevenir({ a, hotels, fermer, cadre, btn, fait }) {
  const e = React.createElement;
  const dests = (h) => [...new Set([h.account_email, h.gm_email].filter(x => x && /@/.test(x)).map(x => String(x).trim().toLowerCase()))];
  const eligibles = hotels.filter(h => dests(h).length && !/DSI/i.test(h.name || "")).sort((x, y) => String(x.name).localeCompare(String(y.name)));
  const [coches, setCoches] = React.useState(() => new Set(eligibles.map(h => h.id)));
  const [lang, setLang] = React.useState("fr");
  const [sujet, setSujet] = React.useState(VEI_MSG.fr.sujet);
  const [corps, setCorps] = React.useState(VEI_MSG.fr.corps);
  const [etape, setEtape] = React.useState("choix");   // choix | confirmer | envoi
  const [prog, setProg] = React.useState({ ok: 0, ko: 0 });
  const champ = { width: "100%", padding: "8px 10px", border: "1px solid #DDE0EA", borderRadius: 7, fontSize: 13, boxSizing: "border-box", fontFamily: "inherit" };
  const choisirLang = (l) => { setLang(l); setSujet(VEI_MSG[l].sujet); setCorps(VEI_MSG[l].corps); };
  const envoyer = async () => {
    setEtape("envoi");
    let ok = 0, ko = 0;
    for (const h of eligibles.filter(x => coches.has(x.id))) {
      try {
        const d = dests(h);
        const html = "<div style=\"font-family:Arial,sans-serif;font-size:14px;line-height:1.6;color:#1a1a3e\">" + corps.replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c])).replace(/\n/g, "<br>") + "</div>";
        const r = await fetchEmailApi({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ to: d[0], cc: d.slice(1), subject: sujet, text: corps, html, fromName: "DSI Hotel" }) });
        if (r.ok) ok++; else ko++;
      } catch (x) { ko++; }
      setProg({ ok, ko });
    }
    if (ok) fait(ok); else setEtape("choix");
  };
  const n = coches.size;
  if (etape === "envoi") return cadre("Prévenir les hôtels", "Envoi en cours…", e('div', null, "Envoyés : " + prog.ok + " · échecs : " + prog.ko + " / " + n), null);
  if (etape === "confirmer") return cadre("Prévenir les hôtels", "Confirmer l'envoi",
    e('div', null, e('p', null, "Un e-mail « ", e('b', null, sujet), " » va partir vers ", e('b', null, n + " hôtel" + (n > 1 ? "s" : "")), " (Superviseur et directeur de chaque hôtel, un e-mail par hôtel)."), e('p', { style: { color: "#C53030" } }, "Cet envoi ne peut pas être annulé.")),
    [btn("Retour", () => setEtape("choix")), btn("📣 Oui, envoyer", envoyer, { or: true })]);
  return cadre("Prévenir les hôtels", a ? a.titre : "Message aux hôtels",
    e('div', null,
      e('div', { style: { fontSize: 11, fontWeight: 700, color: "#6B7090", textTransform: "uppercase", letterSpacing: ".5px", marginBottom: 4, display: "flex", gap: 8 } }, "Établissements (" + n + " / " + eligibles.length + ")",
        e('a', { href: "#", onClick: ev => { ev.preventDefault(); setCoches(new Set(eligibles.map(h => h.id))); }, style: { textTransform: "none", fontWeight: 500 } }, "tout cocher"),
        e('a', { href: "#", onClick: ev => { ev.preventDefault(); setCoches(new Set()); }, style: { textTransform: "none", fontWeight: 500 } }, "tout décocher")),
      e('div', { style: { display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: "4px 14px", maxHeight: 200, overflow: "auto", border: "1px solid #E8E8F0", borderRadius: 8, padding: "8px 10px", marginBottom: 10 } },
        eligibles.map(h => e('label', { key: h.id, style: { fontSize: 12, display: "flex", gap: 6, alignItems: "center", cursor: "pointer" } },
          e('input', { type: "checkbox", checked: coches.has(h.id), onChange: () => setCoches(s => { const x = new Set(s); x.has(h.id) ? x.delete(h.id) : x.add(h.id); return x; }) }), h.name))),
      e('div', { style: { display: "flex", gap: 6, marginBottom: 8 } }, [["fr", "Français"], ["en", "English"]].map(([k, l]) => e(React.Fragment, { key: k }, btn(l, () => choisirLang(k), { or: lang === k })))),
      e('input', { value: sujet, onChange: ev => setSujet(ev.target.value), style: { ...champ, marginBottom: 8 } }),
      e('textarea', { value: corps, onChange: ev => setCorps(ev.target.value), style: { ...champ, minHeight: 190, resize: "vertical" } })),
    [btn("Annuler", fermer), btn("📣 Envoyer à " + n + " hôtel" + (n > 1 ? "s" : ""), () => setEtape("confirmer"), { or: true, disabled: !n || !sujet.trim() })]);
}

// ---------- Fenêtre « Installer via NinjaOne » ----------
function VeilleInstaller({ objet, cible, ms, nomHotel, moi, fermer, cadre, btn, montrer }) {
  const e = React.createElement;
  const p = ms.filter(m => m.type === "Poste"), s = ms.filter(m => m.type === "Serveur");
  const [avecPostes, setAvecPostes] = React.useState(p.length > 0);
  const [avecServeurs, setAvecServeurs] = React.useState(false);
  const [test, setTest] = React.useState(true);
  const [etape, setEtape] = React.useState("choix");   // choix | envoi | fini
  const [log, setLog] = React.useState([]);
  const [res, setRes] = React.useState(null);
  const TEST_N = 5, LOT_MAX = 40;   // Worker en offre gratuite : 50 appels sortants max par requête
  // Machines déjà envoyées à NinjaOne (même type) ces 7 derniers jours : écartées, pour que « relancer » passe au reste
  const [dejaEnvoyes, setDejaEnvoyes] = React.useState(new Set());
  const [inclureDeja, setInclureDeja] = React.useState(false);
  React.useEffect(() => {
    sb.from("veille_installations").select("ninja_ids,acceptes").eq("type", cible === "software" ? "software" : "os").gte("cree_le", new Date(Date.now() - 7 * 86400000).toISOString())
      .then(({ data }) => setDejaEnvoyes(new Set((data || []).flatMap(r => (r.ninja_ids || []).map(String)))), () => {});
  }, []);
  const tous = [...(avecPostes ? p : []), ...(avecServeurs ? s : [])].filter(m => m.en_ligne !== false);
  const nbDeja = tous.filter(m => dejaEnvoyes.has(String(m.ninja_id))).length;
  const choisis = inclureDeja ? tous : tous.filter(m => !dejaEnvoyes.has(String(m.ninja_id)));
  const horsLigne = [...(avecPostes ? p : []), ...(avecServeurs ? s : [])].filter(m => m.en_ligne === false).length;
  const lot = test ? choisis.slice(0, TEST_N) : choisis;
  const lancer = async () => {
    setEtape("envoi"); setLog(["Envoi de " + lot.length + " ordre(s) à NinjaOne…"]);
    const total = { acceptes: 0, refuses: 0, resultats: [] };
    try {
      // Par paquets de 40 machines (limite de 50 appels sortants par requête du Worker, offre gratuite)
      for (let i = 0; i < lot.length; i += LOT_MAX) {
        const paquet = lot.slice(i, i + LOT_MAX);
        const { data: { session } } = await sb.auth.getSession();
        if (!session) throw new Error("Session expirée");
        const r = await fetch(AGENT_API_URL + "/patch/apply", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + session.access_token },
          body: JSON.stringify({ type: cible === "software" ? "software" : "os", ninja_ids: paquet.map(m => m.ninja_id), objet }) });
        if (r.status === 404) throw new Error("La route d'installation n'est pas encore active sur le Worker dsi-hotel-agent (mise à jour du Worker à déployer).");
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || ("HTTP " + r.status));
        total.acceptes += j.acceptes || 0; total.refuses += j.refuses || 0; total.resultats.push(...(j.resultats || []));
        setRes({ ...total });
        setLog(l => [...l, ...(j.resultats || []).map(x => (x.ok ? "✓ " : "✗ ") + (ms.find(m => String(m.ninja_id) === String(x.id)) || {}).nom + (x.ok ? " → accepté" : " → " + (x.erreur || "refusé")))]);
        try { await sb.from("veille_installations").insert({ cree_par: moi, objet, type: cible, ninja_ids: paquet.map(m => m.ninja_id), acceptes: j.acceptes || 0, refuses: j.refuses || 0, detail: j }); } catch (x) {}
      }
      setEtape("fini");
    } catch (x) { setLog(l => [...l, "❌ " + (x.message || x)]); setEtape("fini"); }
  };
  if (etape !== "choix") return cadre("Installer via NinjaOne", objet,
    e('div', null, e('div', { style: { fontFamily: "ui-monospace,Consolas,monospace", fontSize: 11.5, background: "#F7F7FB", borderRadius: 8, padding: "9px 11px", maxHeight: 260, overflow: "auto", lineHeight: 1.6 } }, log.map((l, i) => e('div', { key: i }, l))),
      res && e('p', { style: { marginTop: 10 } }, e('b', null, (res.acceptes || 0) + " accepté(s), " + (res.refuses || 0) + " refusé(s)."), test && choisis.length > lot.length ? " Groupe test envoyé : relancez pour le reste quand les machines test sont à jour." : "")),
    etape === "fini" ? [btn("Fermer", fermer, { or: true })] : null);
  const ligne = (coche, set, titre, detail, dis) => e('label', { style: { display: "flex", alignItems: "center", gap: 12, padding: "11px 12px", border: "1px solid #E8E8F0", borderRadius: 10, marginBottom: 8, cursor: dis ? "default" : "pointer", opacity: dis ? .5 : 1 } },
    e('input', { type: "checkbox", checked: coche, disabled: dis, onChange: () => set(!coche), style: { width: 17, height: 17, accentColor: G } }),
    e('span', { style: { flex: 1 } }, e('b', { style: { display: "block", fontSize: 13.5 } }, titre), e('small', { style: { color: "#777", fontSize: 11.5 } }, detail)));
  return cadre("Installer via NinjaOne", objet,
    e('div', null,
      ligne(avecPostes, setAvecPostes, p.length + " poste" + (p.length > 1 ? "s" : ""), veiPl([...new Set(p.map(m => nomHotel(m.hotel_id)))].length, "hôtel") + " · installation immédiate, redémarrage selon la politique NinjaOne", !p.length),
      ligne(avecServeurs, setAvecServeurs, s.length + " serveur" + (s.length > 1 ? "s" : ""), s.length ? s.slice(0, 4).map(m => m.nom + " (" + nomHotel(m.hotel_id) + ")").join(", ") + (s.length > 4 ? "…" : "") : "aucun", !s.length),
      avecServeurs && e('div', { style: { background: "#FDECEC", borderRadius: 8, padding: "9px 12px", fontSize: 12, color: "#C53030", margin: "6px 0" } }, "⚠ Les serveurs peuvent redémarrer pendant l'installation. À lancer hors service (le soir), jamais en pleine journée sur un serveur Opera / réception."),
      e('div', { style: { background: "#FFF8EC", borderRadius: 8, padding: "9px 12px", fontSize: 12, color: "#8a5a10", lineHeight: 1.5, margin: "10px 0" } },
        "NinjaOne installe les mises à jour approuvées par la politique de chaque machine. Une machine qui attend un redémarrage n'installe rien tant qu'elle n'a pas redémarré.",
        horsLigne ? " " + horsLigne + " machine(s) hors ligne sont écartées." : "",
        nbDeja && !inclureDeja ? " " + nbDeja + " machine(s) déjà envoyées ces 7 derniers jours sont écartées." : ""),
      nbDeja > 0 && e('label', { style: { fontSize: 12.5, color: "#555", display: "flex", gap: 8, alignItems: "flex-start", cursor: "pointer", marginBottom: 6 } },
        e('input', { type: "checkbox", checked: inclureDeja, onChange: () => setInclureDeja(!inclureDeja) }), "Renvoyer aussi aux " + nbDeja + " machine(s) déjà envoyées cette semaine"),
      e('label', { style: { fontSize: 12.5, color: "#555", display: "flex", gap: 8, alignItems: "flex-start", cursor: "pointer" } },
        e('input', { type: "checkbox", checked: test, onChange: () => setTest(!test) }), "Groupe test : seulement " + TEST_N + " machines (décocher pour envoyer aux " + choisis.length + ")")),
    [btn("Annuler", fermer), btn("Confirmer l'installation (" + lot.length + " machine" + (lot.length > 1 ? "s" : "") + ")", lancer, { or: true, disabled: !lot.length })]);
}

// ---------- Fenêtre « Message aux utilisateurs » : message libre affiché à l'écran des postes (script NinjaOne IA-Message-Ecran) ----------
// Worker dsi-hotel-agent, route /message/diffuser (postes uniquement, paquets de 30). Journal : veille_installations (type « message »).
const VEI_MODELES = [
  "⚠️ URGENT : merci de redémarrer votre PC dès que possible pour installer une mise à jour de sécurité.",
  "Merci d'enregistrer votre travail : votre PC va redémarrer ce soir pour une mise à jour de sécurité.",
  "⚠️ Attention : ne cliquez sur aucun lien dans les e-mails « Booking.com » ou « Expedia » reçus aujourd'hui. Prévenez DSI Hotel en cas de doute.",
  "Une maintenance informatique est en cours. Merci de ne pas éteindre votre PC.",
];
function VeilleMessage({ postes, hotels, nomHotel, moi, fermer, cadre, btn }) {
  const e = React.createElement;
  const PAQUET = 30;
  const [texte, setTexte] = React.useState("");
  const [enLigneSeul, setEnLigneSeul] = React.useState(true);
  const hotelsAvecPostes = [...new Set(postes.map(p => p.hotel_id))].map(id => ({ id, name: nomHotel(id) })).sort((a, b) => a.name.localeCompare(b.name));
  const [coches, setCoches] = React.useState(() => new Set(hotelsAvecPostes.map(h => h.id)));
  const [etape, setEtape] = React.useState("choix");   // choix | confirmer | envoi | fini
  const [log, setLog] = React.useState([]);
  const [tot, setTot] = React.useState({ ok: 0, ko: 0 });
  const cibles = postes.filter(p => coches.has(p.hotel_id) && (!enLigneSeul || p.en_ligne !== false));
  const nbHotels = new Set(cibles.map(p => p.hotel_id)).size;
  const champ = { width: "100%", padding: "8px 10px", border: "1px solid #DDE0EA", borderRadius: 7, fontSize: 13, boxSizing: "border-box", fontFamily: "inherit" };
  const envoyer = async () => {
    setEtape("envoi"); setLog(["Envoi à " + cibles.length + " poste(s), par paquets de " + PAQUET + "…"]);
    let ok = 0, ko = 0;
    try {
      for (let i = 0; i < cibles.length; i += PAQUET) {
        const paquet = cibles.slice(i, i + PAQUET);
        const { data: { session } } = await sb.auth.getSession();
        if (!session) throw new Error("Session expirée");
        const r = await fetch(AGENT_API_URL + "/message/diffuser", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + session.access_token },
          body: JSON.stringify({ message: texte.trim(), ninja_ids: paquet.map(p => p.ninja_id) }) });
        if (r.status === 404) throw new Error("La route d'envoi n'est pas encore active sur le Worker dsi-hotel-agent (mise à jour du Worker à déployer).");
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || ("HTTP " + r.status));
        ok += j.acceptes || 0; ko += j.refuses || 0; setTot({ ok, ko });
        const ko_ = (j.resultats || []).filter(x => !x.ok);
        setLog(l => [...l, "Paquet " + (i / PAQUET + 1) + " : " + (j.acceptes || 0) + " affiché(s)" + (ko_.length ? ", " + ko_.length + " refusé(s)" : ""),
          ...ko_.slice(0, 5).map(x => "  ✗ " + ((paquet.find(p => String(p.ninja_id) === String(x.id)) || {}).nom || x.id) + " → " + (x.erreur || "refusé"))]);
        try { await sb.from("veille_installations").insert({ cree_par: moi, objet: "Message : " + texte.trim().slice(0, 200), type: "message", ninja_ids: paquet.map(p => p.ninja_id), acceptes: j.acceptes || 0, refuses: j.refuses || 0, detail: j }); } catch (x) {}
      }
      setLog(l => [...l, "✓ Terminé."]);
    } catch (x) { setLog(l => [...l, "❌ " + (x.message || x)]); }
    setEtape("fini");
  };
  if (etape === "envoi" || etape === "fini") return cadre("Message aux utilisateurs", "Envoi du message",
    e('div', null,
      e('div', { style: { fontSize: 13, marginBottom: 8 } }, e('b', null, tot.ok + " poste(s) ont reçu l'ordre"), tot.ko ? " · " + tot.ko + " refusé(s)" : ""),
      e('div', { style: { fontFamily: "ui-monospace,Consolas,monospace", fontSize: 11.5, background: "#F7F7FB", borderRadius: 8, padding: "9px 11px", maxHeight: 260, overflow: "auto", lineHeight: 1.6 } }, log.map((l, i) => e('div', { key: i }, l)))),
    etape === "fini" ? [btn("Fermer", fermer, { or: true })] : null);
  if (etape === "confirmer") return cadre("Message aux utilisateurs", "Confirmer l'envoi",
    e('div', null,
      e('p', null, "Ce message va s'afficher à l'écran de ", e('b', null, cibles.length + " poste" + (cibles.length > 1 ? "s" : "")), " dans ", e('b', null, nbHotels + " hôtel" + (nbHotels > 1 ? "s" : "")), " :"),
      e('div', { style: { background: "#FBF3DF", borderLeft: "3px solid " + G, borderRadius: "0 7px 7px 0", padding: "10px 12px", whiteSpace: "pre-wrap", fontSize: 13.5, margin: "8px 0 12px" } }, texte.trim()),
      e('p', { style: { color: "#C53030", fontSize: 12.5 } }, "L'affichage ne peut pas être annulé une fois envoyé.")),
    [btn("Retour", () => setEtape("choix")), btn("📢 Oui, envoyer", envoyer, { or: true })]);
  return cadre("Message aux utilisateurs", "Afficher un message à l'écran des postes",
    e('div', null,
      e('div', { style: { fontSize: 11, fontWeight: 700, color: "#6B7090", textTransform: "uppercase", letterSpacing: ".5px", marginBottom: 4 } }, "Message (libre)"),
      e('textarea', { value: texte, maxLength: 600, onChange: ev => setTexte(ev.target.value), placeholder: "Ex. : Attention, urgent, merci de redémarrer votre PC.", style: { ...champ, minHeight: 110, resize: "vertical" } }),
      e('div', { style: { fontSize: 11, color: "#999", textAlign: "right", marginBottom: 6 } }, texte.length + " / 600"),
      e('div', { style: { fontSize: 11, fontWeight: 700, color: "#6B7090", textTransform: "uppercase", letterSpacing: ".5px", margin: "4px 0 6px" } }, "Modèles (cliquer pour reprendre)"),
      e('div', { style: { display: "flex", flexDirection: "column", gap: 5, marginBottom: 12 } }, VEI_MODELES.map((m, i) => e('div', { key: i, onClick: () => setTexte(m), style: { fontSize: 12, padding: "6px 10px", border: "1px solid #E8E8F0", borderRadius: 7, cursor: "pointer", background: texte === m ? "#FBF3DF" : "white" } }, m))),
      e('div', { style: { fontSize: 11, fontWeight: 700, color: "#6B7090", textTransform: "uppercase", letterSpacing: ".5px", marginBottom: 4, display: "flex", gap: 8, flexWrap: "wrap" } }, "Établissements (" + coches.size + " / " + hotelsAvecPostes.length + ")",
        e('a', { href: "#", onClick: ev => { ev.preventDefault(); setCoches(new Set(hotelsAvecPostes.map(h => h.id))); }, style: { textTransform: "none", fontWeight: 500 } }, "tout cocher"),
        e('a', { href: "#", onClick: ev => { ev.preventDefault(); setCoches(new Set()); }, style: { textTransform: "none", fontWeight: 500 } }, "tout décocher")),
      e('div', { style: { display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(200px,1fr))", gap: "4px 14px", maxHeight: 170, overflow: "auto", border: "1px solid #E8E8F0", borderRadius: 8, padding: "8px 10px", marginBottom: 8 } },
        hotelsAvecPostes.map(h => e('label', { key: h.id, style: { fontSize: 12, display: "flex", gap: 6, alignItems: "center", cursor: "pointer" } },
          e('input', { type: "checkbox", checked: coches.has(h.id), onChange: () => setCoches(s => { const x = new Set(s); x.has(h.id) ? x.delete(h.id) : x.add(h.id); return x; }) }),
          h.name + " (" + postes.filter(p => p.hotel_id === h.id && (!enLigneSeul || p.en_ligne !== false)).length + ")"))),
      e('label', { style: { fontSize: 12.5, color: "#555", display: "flex", gap: 8, alignItems: "center", cursor: "pointer" } },
        e('input', { type: "checkbox", checked: enLigneSeul, onChange: () => setEnLigneSeul(!enLigneSeul) }), "Seulement les postes en ligne (d'après le dernier inventaire NinjaOne)"),
      e('div', { style: { background: "#FFF8EC", borderRadius: 8, padding: "9px 12px", fontSize: 12, color: "#8a5a10", lineHeight: 1.5, marginTop: 10 } },
        "Postes uniquement, jamais les serveurs. Le message s'affiche à l'écran de la personne connectée (script NinjaOne « IA-Message-Ecran »).")),
    [btn("Annuler", fermer), btn("📢 Envoyer à " + cibles.length + " poste" + (cibles.length > 1 ? "s" : ""), () => setEtape("confirmer"), { or: true, disabled: !texte.trim() || !cibles.length })]);
}
