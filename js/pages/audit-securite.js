// ===== Page « audit-securite » — condition dans App : page === "audit-securite" && (isAdmin || (isSupervisor && hôtel actif avec audit_securite)) =====
// Audit sécurité en LECTURE SEULE (demande RSSI VOCO - Clichy, déc. 2026) : Active Directory et Microsoft 365,
// plus un renvoi vers la page Sauvegardes (Veeam). Aucun accès direct aux consoles n'est donné au client.
// Données : table audit_securite (supabase/audit_securite.sql), remplie par Oscar (Worker dsi-hotel-agent) :
//   - AD : script NinjaOne « DSI - AD Audit securite » sur le DC ; - M365 : app « DSI Hotel Lecture (Oscar) ».
// Actualisation automatique chaque jour vers 6 h ; bouton « Actualiser » réservé aux administrateurs DSI Hotel.
// Les états sont internes au composant AuditSecurite : app.js ne lui passe que hotels, isAdmin, myHotelId, mesHotels, setPage, isMobile.
function Page_audit_securite(ctx) {
  const { hotels, isAdmin, myHotelId, mesHotels, setPage, isMobile } = ctx;
  return React.createElement(AuditSecurite, { hotels, isAdmin, myHotelId, mesHotels, setPage, isMobile });
}

const AUD_NIV = { haut: { c: "#C53030", bg: "#FDECEC", i: "⛔" }, moyen: { c: "#B7791F", bg: "#FFF6E5", i: "⚠️" }, ok: { c: "#2F855A", bg: "#EAF7EF", i: "✅" }, info: { c: "#2B6CB0", bg: "#EBF4FF", i: "ℹ️" } };
const audJours = (iso) => { if (!iso) return null; const t = new Date(iso).getTime(); return isNaN(t) ? null : Math.floor((Date.now() - t) / 86400000); };
const audDate = (iso) => { try { return iso ? new Date(iso.length === 10 ? iso + "T12:00:00" : iso).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" }) : "—"; } catch (e) { return "—"; } };
const audDateH = (iso) => { try { return iso ? new Date(iso).toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—"; } catch (e) { return "—"; } };

// Points d'attention calculés à partir de l'export AD
function audConstatsAd(d) {
  const out = [];
  if (!d) return out;
  const c = d.comptes || [];
  const actifs = c.filter(x => x.a && !x.i);
  const inactifs = actifs.filter(x => { const j = audJours(x.dc); return j == null || j > 90; });
  const nExpire = actifs.filter(x => x.ne);
  const nonRequis = c.filter(x => x.a && x.nr);
  const verrouilles = c.filter(x => x.v);
  const vieuxMdp = actifs.filter(x => { const j = audJours(x.mp); return j != null && j > 365; });
  const priv = c.filter(x => x.p && x.a);
  const s = d.strategie || {};
  if (nonRequis.length) out.push({ n: "haut", t: nonRequis.length + " compte(s) actif(s) pouvant n'avoir AUCUN mot de passe (« mot de passe non requis »)", l: nonRequis.map(x => x.s) });
  if (s.longueurMin != null && s.longueurMin < 10) out.push({ n: "moyen", t: "Longueur minimale des mots de passe : " + s.longueurMin + " caractères (recommandé : 12 ou plus)" });
  if (s.complexite === false) out.push({ n: "haut", t: "Complexité des mots de passe désactivée" });
  if (s.verrouillageSeuil === 0) out.push({ n: "moyen", t: "Aucun verrouillage de compte après des essais de mot de passe ratés" });
  if (s.chiffrementReversible) out.push({ n: "haut", t: "Chiffrement réversible des mots de passe activé" });
  if (priv.length > 5) out.push({ n: "moyen", t: priv.length + " comptes actifs avec des droits élevés (groupes privilégiés)", l: priv.map(x => x.s) });
  if (inactifs.length) out.push({ n: "moyen", t: inactifs.length + " compte(s) actif(s) sans connexion depuis plus de 90 jours", l: inactifs.map(x => x.s) });
  if (nExpire.length) out.push({ n: "moyen", t: nExpire.length + " compte(s) actif(s) dont le mot de passe n'expire jamais", l: nExpire.map(x => x.s) });
  if (vieuxMdp.length) out.push({ n: "info", t: vieuxMdp.length + " compte(s) actif(s) avec un mot de passe inchangé depuis plus d'un an", l: vieuxMdp.map(x => x.s) });
  if (verrouilles.length) out.push({ n: "info", t: verrouilles.length + " compte(s) verrouillé(s) au moment de la lecture", l: verrouilles.map(x => x.s) });
  const jk = audJours(d.krbtgtMdp);
  if (jk != null && jk > 180) out.push({ n: "info", t: "Mot de passe du compte krbtgt changé il y a " + jk + " jours (recommandé : tous les 180 jours)" });
  if (d.adminIntegre && d.adminIntegre.actif) out.push({ n: "info", t: "Compte Administrateur intégré actif (dernière connexion : " + audDate(d.adminIntegre.dc) + ")" });
  const oi = (d.ordinateurs && d.ordinateurs.inactifs90) || [];
  if (oi.length) out.push({ n: "info", t: oi.length + " ordinateur(s) actif(s) dans l'annuaire sans connexion depuis plus de 90 jours", l: oi.map(x => x.nom) });
  if (!out.some(x => x.n !== "info")) out.unshift({ n: "ok", t: "Aucun point bloquant détecté dans l'Active Directory" });
  return out;
}
function audConstatsM365(d) {
  const out = [];
  if (!d) return out;
  const c = d.comptes || [];
  const adminsSansMfa = c.filter(x => x.actif && x.roles.length && x.mfa === false);
  const sansMfa = c.filter(x => x.actif && !x.invite && x.licencie && x.mfa === false);
  const regles = (d.transferts && d.transferts.regles) || [];
  const ext = regles.filter(r => r.externe && r.active);
  const etr = ((d.connexions && d.connexions.evenements) || []).filter(e => e.etranger && !e.echec);
  const globaux = ((d.rolesAdmin || []).find(r => /global administrator|administrateur général/i.test(r.role)) || { membres: [] }).membres;
  if (adminsSansMfa.length) out.push({ n: "haut", t: adminsSansMfa.length + " compte(s) administrateur(s) sans MFA", l: adminsSansMfa.map(x => x.upn) });
  if (ext.length) out.push({ n: "haut", t: ext.length + " règle(s) de boîte transférant des mails vers l'extérieur", l: ext.map(r => r.boite + " → " + r.destinataires.join(", ")) });
  if (etr.length) out.push({ n: "haut", t: etr.length + " connexion(s) RÉUSSIE(S) depuis l'étranger (7 jours)", l: [...new Set(etr.map(e => e.compte + " (" + e.pays + ")"))] });
  if (d.securiteParDefaut === false && !(d.accesConditionnel || []).some(p => p.etat === "enabled")) out.push({ n: "haut", t: "Ni « Paramètres de sécurité par défaut » ni stratégie d'accès conditionnel active" });
  if (globaux.length > 4) out.push({ n: "moyen", t: globaux.length + " administrateurs généraux (recommandé : 2 à 4)", l: globaux.map(m => m.upn || m.nom) });
  if (sansMfa.length) out.push({ n: "moyen", t: sansMfa.length + " compte(s) utilisateur(s) sans méthode MFA enregistrée", l: sansMfa.map(x => x.upn) });
  const inact = c.filter(x => x.inactif90);
  if (inact.length) out.push({ n: "moyen", t: inact.length + " compte(s) actif(s) sans connexion depuis plus de 90 jours", l: inact.map(x => x.upn) });
  const inv = c.filter(x => x.invite);
  if (inv.length) out.push({ n: "info", t: inv.length + " compte(s) invité(s) externes (Teams / partage)", l: inv.map(x => x.upn) });
  const cx = d.connexions;
  if (cx && cx.echecs) out.push({ n: "info", t: cx.echecs + " tentative(s) de connexion en échec sur 7 jours (détail dans l'onglet Microsoft 365)" });
  if (!out.some(x => x.n !== "info")) out.unshift({ n: "ok", t: "Aucun point bloquant détecté dans Microsoft 365" });
  return out;
}

function AuditSecurite({ hotels, isAdmin, myHotelId, mesHotels, setPage, isMobile }) {
  const hc = React.createElement;
  const eligibles = (hotels || []).filter(x => x.audit_securite).sort((a, b) => String(a.name).localeCompare(String(b.name), "fr"));
  const [hotelSel, setHotelSel] = React.useState(isAdmin ? ((eligibles[0] && eligibles[0].id) || "") : myHotelId);
  React.useEffect(() => { if (isAdmin && !hotelSel && eligibles[0]) setHotelSel(eligibles[0].id); }, [isAdmin, hotelSel, eligibles.length]);
  const hid = isAdmin ? hotelSel : myHotelId;
  const hotel = (hotels || []).find(x => x.id === hid) || (mesHotels || []).find(x => x.id === hid);
  const [lignes, setLignes] = React.useState({});
  const [chargement, setChargement] = React.useState(false);
  const [err, setErr] = React.useState(null);
  const [onglet, setOnglet] = React.useState("synthese");
  const [recherche, setRecherche] = React.useState("");
  const [filtre, setFiltre] = React.useState("tous");
  const [occupe, setOccupe] = React.useState("");
  const [ouverts, setOuverts] = React.useState({});

  const charger = React.useCallback(async () => {
    if (!hid) return;
    setChargement(true); setErr(null);
    try {
      const { data, error } = await sb.from("audit_securite").select("*").eq("hotel_id", hid);
      if (error) throw error;
      const o = {}; (data || []).forEach(l => { o[l.domaine] = l; });
      setLignes(o);
    } catch (e) { setErr("Lecture impossible : " + ((e && e.message) || e)); }
    setChargement(false);
  }, [hid]);
  React.useEffect(() => { setLignes({}); charger(); }, [charger]);
  // Collecte AD en cours : relecture toutes les 20 s
  React.useEffect(() => {
    const encours = Object.values(lignes).some(l => l.statut === "en_cours" && audJours(l.demande_le) === 0 && (Date.now() - new Date(l.demande_le).getTime()) < 30 * 60000);
    if (!encours) return;
    const t = setTimeout(charger, 20000);
    return () => clearTimeout(t);
  }, [lignes, charger]);

  const actualiser = async (domaine) => {
    setOccupe(domaine); setErr(null);
    try {
      const { data: s } = await sb.auth.getSession();
      const res = await fetch(AGENT_API_URL + "/audit/actualiser", { method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + ((s && s.session && s.session.access_token) || "") },
        body: JSON.stringify({ hotelId: hid, domaine }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || ("Erreur " + res.status));
    } catch (e) { setErr((domaine === "ad" ? "Active Directory" : "Microsoft 365") + " : " + ((e && e.message) || e)); }
    setOccupe(""); charger();
  };

  const ad = lignes.ad && lignes.ad.donnees;
  const m3 = lignes.m365 && lignes.m365.donnees;
  const cAd = audConstatsAd(ad), cM3 = audConstatsM365(m3);

  // ---------- éléments ----------
  const carte = (titre, droite, ...enfants) => hc('div', { style: { background: "white", border: "1px solid #E8E8F0", borderRadius: 10, padding: "14px 16px", marginBottom: 16 } },
    hc('div', { style: { display: "flex", alignItems: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" } },
      hc('div', { style: { fontSize: 13.5, fontWeight: 700, color: "#1a1a3e" } }, titre), droite && hc('div', { style: { marginLeft: "auto", fontSize: 11.5, color: "#999" } }, droite)), ...enfants);
  const tuile = (lbl, val, coul, sous) => hc('div', { style: { flex: "1 1 130px", background: "white", border: "1px solid #E8E8F0", borderRadius: 10, padding: "11px 14px" } },
    hc('div', { style: { fontSize: 11, color: "#888", marginBottom: 4 } }, lbl),
    hc('div', { style: { fontSize: 21, fontWeight: 700, color: coul || "#0F0F24" } }, String(val == null ? "—" : val)),
    sous && hc('div', { style: { fontSize: 10.5, color: "#999", marginTop: 3 } }, sous));
  const past = (txt, n) => { const v = AUD_NIV[n] || AUD_NIV.info; return hc('span', { style: { fontSize: 10.5, fontWeight: 700, color: v.c, background: v.bg, padding: "2px 8px", borderRadius: 20, whiteSpace: "nowrap", marginRight: 4 } }, txt); };
  const btn = (lbl, onClick, principal, disabled) => hc('button', { onClick, disabled, style: { padding: "7px 13px", background: principal ? G : "white", border: "1px solid " + (principal ? G : "#DDD"), color: principal ? "#111" : "#555", fontWeight: principal ? 600 : 400, borderRadius: 7, fontSize: 12, cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.6 : 1, whiteSpace: "nowrap" } }, lbl);
  const th = { textAlign: "left", padding: "8px 9px", fontSize: 11, color: "#888", fontWeight: 600, borderBottom: "1px solid #EEE", whiteSpace: "nowrap", position: "sticky", top: 0, background: "white" };
  const td = { padding: "8px 9px", fontSize: 12, color: "#333", borderBottom: "1px solid #F3F3F7", verticalAlign: "top" };
  const tableau = (entetes, rangees, vide) => rangees.length
    ? hc('div', { style: { overflowX: "auto", maxHeight: 520, overflowY: "auto" } }, hc('table', { style: { width: "100%", borderCollapse: "collapse" } },
        hc('thead', null, hc('tr', null, entetes.map((e, i) => hc('th', { key: i, style: th }, e)))),
        hc('tbody', null, rangees)))
    : hc('div', { style: { fontSize: 12.5, color: "#999", padding: "8px 2px" } }, vide || "Rien à afficher.");
  const etatLigne = (l, nom) => {
    if (!l) return hc('div', { style: { fontSize: 12.5, color: "#999" } }, "Pas encore de données " + nom + ". " + (isAdmin ? "Cliquez sur « Actualiser »." : "Elles seront disponibles après la prochaine collecte (chaque matin vers 6 h)."));
    return hc('div', { style: { fontSize: 11.5, color: "#888", marginBottom: 10, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" } },
      l.genere_le ? "Données du " + audDateH(l.genere_le) : "Aucune donnée encore reçue",
      l.serveur && hc('span', null, "· lu sur " + l.serveur),
      l.statut === "en_cours" && past("⏳ collecte en cours", "info"),
      l.statut === "erreur" && past("dernière collecte en échec", "moyen"),
      isAdmin && l.statut === "erreur" && l.erreur && hc('span', { style: { color: "#C53030" } }, l.erreur));
  };
  const listeConstats = (cs) => cs.map((x, i) => {
    const v = AUD_NIV[x.n]; const cle = x.t;
    return hc('div', { key: i, style: { display: "flex", gap: 8, padding: "8px 10px", borderRadius: 8, background: v.bg, marginBottom: 6, fontSize: 12.5, color: "#333", lineHeight: 1.5 } },
      hc('span', null, v.i),
      hc('div', { style: { flex: 1, minWidth: 0 } },
        hc('div', { style: { color: v.c, fontWeight: 600 } }, x.t),
        x.l && x.l.length > 0 && hc('div', null,
          hc('button', { onClick: () => setOuverts(o => ({ ...o, [cle]: !o[cle] })), style: { border: "none", background: "none", color: "#2B6CB0", fontSize: 11.5, cursor: "pointer", padding: 0 } }, ouverts[cle] ? "Masquer la liste" : "Voir la liste (" + x.l.length + ")"),
          ouverts[cle] && hc('div', { style: { fontSize: 11.5, color: "#555", marginTop: 4, wordBreak: "break-word" } }, x.l.slice(0, 200).join(" · ")))));
  });
  const q = recherche.trim().toLowerCase();
  const champRecherche = (ph) => hc('input', { value: recherche, onChange: e => setRecherche(e.target.value), placeholder: ph, style: { padding: "7px 10px", border: "1px solid #DDD", borderRadius: 7, fontSize: 12.5, minWidth: 220, flex: isMobile ? "1 1 100%" : "0 1 280px" } });
  const filtres = (opts) => hc('select', { value: filtre, onChange: e => setFiltre(e.target.value), style: { padding: "7px 10px", border: "1px solid #DDD", borderRadius: 7, fontSize: 12.5 } }, opts.map(([v, l]) => hc('option', { key: v, value: v }, l)));

  // ---------- en-tête ----------
  const ONGLETS = [["synthese", "Synthèse"], ["ad", "Active Directory"], ["m365", "Microsoft 365"], ["veeam", "Sauvegardes"]];
  const entete = hc('div', null,
    hc('div', { style: { fontSize: 12.5, color: "#888", marginBottom: 14, lineHeight: 1.6 } },
      "Vue en lecture seule de la sécurité de " + (isAdmin ? "l'établissement" : "votre établissement") + " : comptes et droits de l'Active Directory, comptes, administrateurs, MFA, connexions et transferts de mails Microsoft 365, état des sauvegardes. " +
      "Les données sont relues automatiquement chaque matin. Aucune modification n'est possible depuis cette page."),
    hc('div', { style: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 14 } },
      isAdmin && hc('select', { value: hotelSel, onChange: e => setHotelSel(e.target.value), style: { padding: "7px 10px", border: "1px solid #DDD", borderRadius: 7, fontSize: 12.5, minWidth: 220 } },
        eligibles.length ? eligibles.map(x => hc('option', { key: x.id, value: x.id }, x.name)) : hc('option', { value: "" }, "Aucun établissement activé (hotels.audit_securite)")),
      hotel && hotel.logo_url && hc('img', { src: hotel.logo_url, alt: hotel.name, style: { height: 34, maxWidth: 120, objectFit: "contain", background: "white", border: "1px solid #E8E8F0", borderRadius: 7, padding: 3 } }),
      !isAdmin && hotel && hc('div', { style: { fontSize: 13, fontWeight: 600, color: "#1a1a3e" } }, hotel.name),
      hc('div', { style: { marginLeft: "auto", display: "flex", gap: 8, flexWrap: "wrap" } },
        btn(chargement ? "⏳" : "↻ Recharger", charger, false, chargement || !hid),
        isAdmin && btn(occupe === "ad" ? "⏳ AD…" : "🔄 Actualiser l'AD", () => actualiser("ad"), false, !!occupe || !hid),
        isAdmin && btn(occupe === "m365" ? "⏳ Microsoft 365…" : "🔄 Actualiser Microsoft 365", () => actualiser("m365"), false, !!occupe || !hid))),
    err && hc('div', { style: { fontSize: 12.5, marginBottom: 14, padding: "10px 13px", borderRadius: 8, background: "#FDECEC", border: "1px solid #F5B5B5", color: "#C53030" } }, err),
    hc('div', { style: { display: "flex", gap: 4, borderBottom: "1px solid #E8E8F0", marginBottom: 16, overflowX: "auto" } },
      ONGLETS.map(([k, l]) => hc('button', { key: k, onClick: () => { setOnglet(k); setRecherche(""); setFiltre("tous"); },
        style: { padding: "9px 14px", border: "none", borderBottom: "2px solid " + (onglet === k ? G : "transparent"), background: "none", fontSize: 13, fontWeight: onglet === k ? 700 : 500, color: onglet === k ? "#1a1a3e" : "#888", cursor: "pointer", whiteSpace: "nowrap" } }, l))));

  if (isAdmin && !hid) return hc('div', null, entete);

  // ---------- Synthèse ----------
  const vueSynthese = () => hc('div', null,
    hc('div', { style: { display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 16 } },
      tuile("Comptes AD actifs", ad ? (ad.comptes || []).filter(x => x.a && !x.i).length : null, null, ad ? (ad.nbComptesTotal || 0) + " comptes au total" : "pas encore lu"),
      tuile("Comptes AD à privilèges", ad ? (ad.comptes || []).filter(x => x.p && x.a).length : null, null, "groupes administrateurs"),
      tuile("Comptes Microsoft 365", m3 ? m3.totaux.comptes : null, null, m3 ? m3.totaux.invites + " invité(s)" : "pas encore lu"),
      tuile("Admins Microsoft 365", m3 ? m3.totaux.admins : null, null, "rôles d'administration"),
      tuile("Sans MFA", m3 ? m3.totaux.sansMfa : null, m3 && m3.totaux.sansMfa ? "#DD6B20" : "#2F855A", "comptes Microsoft 365")),
    carte("Active Directory — points d'attention", null, etatLigne(lignes.ad, "Active Directory"), ad && listeConstats(cAd)),
    carte("Microsoft 365 — points d'attention", null, etatLigne(lignes.m365, "Microsoft 365"), m3 && listeConstats(cM3)));

  // ---------- Active Directory ----------
  const vueAd = () => {
    if (!ad) return carte("Active Directory", null, etatLigne(lignes.ad, "Active Directory"));
    const s = ad.strategie || {};
    let comptes = (ad.comptes || []).slice();
    if (filtre === "actifs") comptes = comptes.filter(x => x.a);
    else if (filtre === "desactives") comptes = comptes.filter(x => !x.a);
    else if (filtre === "priv") comptes = comptes.filter(x => x.p);
    else if (filtre === "inactifs") comptes = comptes.filter(x => x.a && (audJours(x.dc) == null || audJours(x.dc) > 90));
    else if (filtre === "nexpire") comptes = comptes.filter(x => x.a && x.ne);
    else if (filtre === "recents") comptes = comptes.filter(x => audJours(x.mo) != null && audJours(x.mo) <= 30);
    if (q) comptes = comptes.filter(x => (x.s + " " + (x.n || "") + " " + (x.ou || "") + " " + (x.d || "")).toLowerCase().includes(q));
    const ligneStrat = (l, v) => hc('div', { style: { display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12.5, padding: "5px 0", borderBottom: "1px solid #F3F3F7" } }, hc('span', { style: { color: "#666" } }, l), hc('b', null, v));
    return hc('div', null,
      etatLigne(lignes.ad, "Active Directory"),
      hc('div', { style: { display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 16 } },
        carte("Domaine", null,
          ligneStrat("Domaine", ad.domaine + " (" + ad.netbios + ")"),
          ligneStrat("Niveau fonctionnel domaine / forêt", (ad.niveauDomaine || "?") + " / " + (ad.niveauForet || "?")),
          ligneStrat("Contrôleurs de domaine", (ad.controleurs || []).join(", ") || "—"),
          ligneStrat("Corbeille Active Directory", ad.corbeilleAd ? "activée" : "désactivée"),
          ligneStrat("Mot de passe krbtgt changé le", audDate(ad.krbtgtMdp)),
          ad.adminIntegre && ligneStrat("Administrateur intégré", (ad.adminIntegre.actif ? "actif" : "désactivé") + " · mot de passe du " + audDate(ad.adminIntegre.mdp))),
        carte("Stratégie de mots de passe", null,
          ligneStrat("Longueur minimale", (s.longueurMin != null ? s.longueurMin : "?") + " caractères"),
          ligneStrat("Complexité", s.complexite ? "oui" : "non"),
          ligneStrat("Historique", (s.historique != null ? s.historique : "?") + " mots de passe"),
          ligneStrat("Durée de vie maximale", s.ageMaxJours ? s.ageMaxJours + " jours" : "illimitée"),
          ligneStrat("Verrouillage", s.verrouillageSeuil ? "après " + s.verrouillageSeuil + " essais, " + s.verrouillageDureeMin + " min" : "aucun"),
          (ad.strategiesAffinees || []).length > 0 && ligneStrat("Stratégies affinées", ad.strategiesAffinees.map(f => f.nom + " (" + f.longueurMin + " car.)").join(", ")))),
      carte("Groupes privilégiés", "membres directs et imbriqués",
        tableau(["Groupe", "Membres", "Modifié le"], (ad.groupesPrivilegies || []).map((g, i) => hc('tr', { key: i },
          hc('td', { style: td }, hc('b', null, g.libelle), hc('div', { style: { fontSize: 11, color: "#999" } }, g.nom)),
          hc('td', { style: td }, g.n ? g.membres.map(m => m.sam + (m.type && m.type !== "user" ? " (" + m.type + ")" : "")).join(", ") : hc('span', { style: { color: "#999" } }, "aucun membre")),
          hc('td', { style: { ...td, whiteSpace: "nowrap" } }, audDate(g.modifie)))))),
      carte("Comptes utilisateurs", comptes.length + " affiché(s)" + (ad.tronque ? " · liste limitée à 600" : ""),
        hc('div', { style: { display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 } },
          champRecherche("Rechercher un compte, une OU…"),
          filtres([["tous", "Tous les comptes"], ["actifs", "Actifs"], ["desactives", "Désactivés"], ["priv", "À privilèges"], ["inactifs", "Actifs sans connexion > 90 j"], ["nexpire", "Mot de passe sans expiration"], ["recents", "Créés / modifiés < 30 j"]])),
        tableau(["Compte", "État", "Dernière connexion", "Mot de passe changé", "Créé / modifié", "OU"], comptes.map((x, i) => {
          const jd = audJours(x.dc);
          return hc('tr', { key: i },
            hc('td', { style: td }, hc('b', null, x.s), x.n && hc('div', { style: { fontSize: 11, color: "#888" } }, x.n), x.d && hc('div', { style: { fontSize: 10.5, color: "#aaa" } }, x.d)),
            hc('td', { style: td }, past(x.a ? "actif" : "désactivé", x.a ? "ok" : "info"), x.p && past("privilégié", "moyen"), x.ne && past("n'expire jamais", "moyen"), x.nr && past("mdp non requis", "haut"), x.v && past("verrouillé", "info"), x.sy && past("synchro M365", "info"), x.i && past("intégré", "info")),
            hc('td', { style: { ...td, whiteSpace: "nowrap", color: x.a && (jd == null || jd > 90) ? "#DD6B20" : "#333" } }, x.dc ? audDate(x.dc) : "jamais"),
            hc('td', { style: { ...td, whiteSpace: "nowrap" } }, audDate(x.mp)),
            hc('td', { style: { ...td, whiteSpace: "nowrap" } }, audDate(x.cr), hc('div', { style: { fontSize: 11, color: "#999" } }, audDate(x.mo))),
            hc('td', { style: { ...td, fontSize: 11, color: "#888", wordBreak: "break-word" } }, String(x.ou || "").replace(/,DC=.*$/, "")));
        }), "Aucun compte ne correspond.")),
      (ad.groupesModifies || []).length > 0 && carte("Groupes créés ou modifiés depuis 30 jours", null,
        tableau(["Groupe", "Créé le", "Modifié le", "OU"], ad.groupesModifies.map((g, i) => hc('tr', { key: i },
          hc('td', { style: td }, g.nom), hc('td', { style: td }, audDate(g.cree)), hc('td', { style: td }, audDate(g.modifie)), hc('td', { style: { ...td, fontSize: 11, color: "#888" } }, String(g.ou || "").replace(/,DC=.*$/, "")))))),
      ad.ordinateurs && carte("Ordinateurs", ad.ordinateurs.total + " actifs dans l'annuaire",
        hc('div', { style: { fontSize: 12, color: "#555", marginBottom: 10 } }, Object.entries(ad.ordinateurs.parOs || {}).sort((a, b) => b[1] - a[1]).map(([os, n]) => os + " : " + n).join(" · ")),
        tableau(["Ordinateur sans connexion > 90 j", "Système", "Dernière connexion"], (ad.ordinateurs.inactifs90 || []).map((o, i) => hc('tr', { key: i },
          hc('td', { style: td }, o.nom), hc('td', { style: td }, o.os), hc('td', { style: td }, o.dc ? audDate(o.dc) : "jamais"))), "Aucun ordinateur inactif.")));
  };

  // ---------- Microsoft 365 ----------
  const vueM365 = () => {
    if (!m3) return carte("Microsoft 365", null, etatLigne(lignes.m365, "Microsoft 365"));
    let comptes = (m3.comptes || []).slice();
    if (filtre === "admins") comptes = comptes.filter(x => x.roles.length);
    else if (filtre === "sansmfa") comptes = comptes.filter(x => x.actif && x.mfa === false);
    else if (filtre === "invites") comptes = comptes.filter(x => x.invite);
    else if (filtre === "inactifs") comptes = comptes.filter(x => x.inactif90);
    else if (filtre === "desactives") comptes = comptes.filter(x => !x.actif);
    if (q) comptes = comptes.filter(x => (x.nom + " " + x.upn + " " + x.roles.join(" ")).toLowerCase().includes(q));
    const cx = m3.connexions, au = m3.audit, tr = m3.transferts;
    return hc('div', null,
      etatLigne(lignes.m365, "Microsoft 365"),
      (m3.avertissements || []).length > 0 && hc('div', { style: { fontSize: 11.5, color: "#8A5A00", background: "#FFF6E5", border: "1px solid #F6D9A8", borderRadius: 8, padding: "8px 12px", marginBottom: 14 } }, m3.avertissements.join(" ")),
      carte("Protection des connexions", m3.tenant,
        hc('div', { style: { fontSize: 12.5, lineHeight: 1.8 } },
          hc('div', null, "Paramètres de sécurité par défaut : ", hc('b', null, m3.securiteParDefaut == null ? "?" : m3.securiteParDefaut ? "activés" : "désactivés")),
          hc('div', null, "Stratégies d'accès conditionnel : ", (m3.accesConditionnel || []).length
            ? m3.accesConditionnel.map((p, i) => hc('span', { key: i, style: { marginRight: 6 } }, past(p.nom + (p.etat === "enabled" ? "" : p.etat === "disabled" ? " (désactivée)" : " (test)"), p.etat === "enabled" ? "ok" : "info")))
            : hc('b', null, m3.accesConditionnel ? "aucune" : "?")))),
      carte("Rôles d'administration", null,
        tableau(["Rôle", "Membres"], (m3.rolesAdmin || []).map((r, i) => hc('tr', { key: i },
          hc('td', { style: { ...td, fontWeight: 600 } }, r.role),
          hc('td', { style: td }, r.membres.map(m => (m.upn || m.nom) + (m.type && m.type !== "user" ? " (" + m.type + ")" : "")).join(", ")))), "Rôles non lus.")),
      carte("Comptes", comptes.length + " affiché(s)",
        hc('div', { style: { display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 } },
          champRecherche("Rechercher un compte, un rôle…"),
          filtres([["tous", "Tous les comptes"], ["admins", "Administrateurs"], ["sansmfa", "Sans MFA"], ["invites", "Invités"], ["inactifs", "Sans connexion > 90 j"], ["desactives", "Désactivés"]])),
        tableau(["Compte", "État", "MFA", "Dernière connexion", "Mot de passe changé", "Rôles"], comptes.map((x, i) => hc('tr', { key: i },
          hc('td', { style: td }, hc('b', null, x.nom), hc('div', { style: { fontSize: 11, color: "#888" } }, x.upn)),
          hc('td', { style: td }, past(x.actif ? "actif" : "désactivé", x.actif ? "ok" : "info"), x.invite && past("invité", "info"), x.synchro && past("synchro AD", "info"), !x.licencie && !x.invite && past("sans licence", "info")),
          hc('td', { style: td }, x.mfa == null ? "—" : x.mfa ? past("oui", "ok") : past("non", x.actif ? "haut" : "info")),
          hc('td', { style: { ...td, whiteSpace: "nowrap", color: x.inactif90 ? "#DD6B20" : "#333" } }, x.derniereConnexion ? audDate(x.derniereConnexion) : "—"),
          hc('td', { style: { ...td, whiteSpace: "nowrap" } }, audDate(x.mdp)),
          hc('td', { style: { ...td, fontSize: 11.5 } }, x.roles.join(", ") || "—"))), "Aucun compte ne correspond.")),
      carte("Connexions des 7 derniers jours (Teams, Outlook, Office…)", cx ? cx.total + " connexions" + (cx.incomplet ? " (les plus récentes)" : "") : null,
        !cx ? hc('div', { style: { fontSize: 12.5, color: "#999" } }, "Journal des connexions indisponible.") : hc('div', null,
          hc('div', { style: { display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 12 } },
            Object.entries(cx.parFamille || {}).sort((a, b) => (b[1].reussies + b[1].echecs) - (a[1].reussies + a[1].echecs)).map(([f, v]) =>
              hc(React.Fragment, { key: f }, tuile(f, v.reussies, null, v.echecs ? v.echecs + " échec(s)" : "aucun échec")))),
          hc('div', { style: { fontSize: 12, color: "#555", marginBottom: 10 } }, "Pays : ", Object.entries(cx.parPays || {}).sort((a, b) => b[1] - a[1]).map(([p, n]) => p + " (" + n + ")").join(", ") || "—"),
          tableau(["Date", "Compte", "Application", "Résultat", "IP / lieu"], (cx.evenements || []).map((e, i) => hc('tr', { key: i },
            hc('td', { style: { ...td, whiteSpace: "nowrap" } }, audDateH(e.le)),
            hc('td', { style: td }, e.compte),
            hc('td', { style: td }, e.application || e.famille),
            hc('td', { style: td }, past(e.resultat, e.echec ? "moyen" : e.etranger ? "haut" : "ok")),
            hc('td', { style: { ...td, whiteSpace: "nowrap" } }, (e.ip || "") + (e.pays ? " · " + [e.ville, e.pays].filter(Boolean).join(", ") : "")))), "Aucune tentative en échec ni connexion depuis l'étranger."))),
      carte("Transferts de mails (règles de boîte)", tr && tr.boitesLues ? tr.boitesLues + " boîtes lues" : null,
        !tr ? hc('div', { style: { fontSize: 12.5, color: "#999" } }, "Non lu.")
          : tr.indisponible ? hc('div', { style: { fontSize: 12.5, color: "#999" } }, isAdmin ? "Indisponible : " + tr.indisponible : "Contrôle pas encore disponible.")
          : tableau(["Boîte", "Règle", "Vers", "État"], (tr.regles || []).map((r, i) => hc('tr', { key: i },
              hc('td', { style: td }, r.boite), hc('td', { style: td }, r.regle), hc('td', { style: td }, r.destinataires.join(", ")),
              hc('td', { style: td }, past(r.active ? "active" : "désactivée", r.active ? (r.externe ? "haut" : "info") : "info"), r.externe && past("externe", "haut")))), "Aucune règle de transfert ou de redirection.")),
      carte("Journal d'audit Microsoft 365 — 30 jours (comptes, rôles, mots de passe, applications)", au ? au.evenements.length + " action(s) sensible(s)" : null,
        !au ? hc('div', { style: { fontSize: 12.5, color: "#999" } }, "Journal d'audit indisponible.") :
          tableau(["Date", "Action", "Cible", "Par", "Résultat"], au.evenements.filter(e => !q || (e.action + " " + (e.cible || "") + " " + (e.par || "")).toLowerCase().includes(q)).map((e, i) => hc('tr', { key: i },
            hc('td', { style: { ...td, whiteSpace: "nowrap" } }, audDateH(e.le)), hc('td', { style: td }, e.action), hc('td', { style: td }, e.cible || "—"),
            hc('td', { style: td }, e.par || "—"), hc('td', { style: td }, past(e.resultat === "success" ? "réussi" : (e.resultat || "?"), e.resultat === "success" ? "ok" : "moyen")))), "Aucune action sensible sur la période.")));
  };

  // ---------- Sauvegardes ----------
  const vueVeeam = () => carte("Sauvegardes Veeam", null,
    hc('div', { style: { fontSize: 12.5, color: "#555", lineHeight: 1.6, marginBottom: 12 } },
      "Le bon fonctionnement des sauvegardes (dernières exécutions, réussites, avertissements, échecs et rapports détaillés) se consulte dans la page Sauvegardes, alimentée directement par les rapports Veeam de l'établissement."),
    btn("💾 Ouvrir la page Sauvegardes", () => setPage(isAdmin ? "backups" : "sauvegardes-client"), true));

  return hc('div', null, entete,
    onglet === "synthese" ? vueSynthese() : onglet === "ad" ? vueAd() : onglet === "m365" ? vueM365() : vueVeeam());
}
