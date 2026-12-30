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

// Points d'attention : { n: haut | moyen | info | ok, t: constat, p: pourquoi c'est important, a: que faire, l: éléments concernés }
// Comptes techniques écartés des alertes « utilisateur » :
//   - AD : comptes d'approbation entre domaines (nom finissant par $, sans mot de passe utilisateur par nature) ;
//   - M365 : compte de synchronisation Entra Connect (ne peut pas faire de MFA, protégé autrement).
const audTechAd = x => /\$$/.test(String(x.s || ""));
const audTechM365 = x => /^(ADToAADSyncServiceAccount|Sync_)/i.test(String(x.upn || "")) || (x.roles || []).some(r => /directory synchronization|synchronisation d.annuaire/i.test(r));
function audConstatsAd(d) {
  const out = [];
  if (!d) return out;
  const c = (d.comptes || []).filter(x => !audTechAd(x));
  const actifs = c.filter(x => x.a && !x.i);
  const inactifs = actifs.filter(x => { const j = audJours(x.dc); return j == null || j > 90; });
  const nExpire = actifs.filter(x => x.ne);
  const nonRequis = c.filter(x => x.a && x.nr);
  const verrouilles = c.filter(x => x.v);
  const vieuxMdp = actifs.filter(x => { const j = audJours(x.mp); return j != null && j > 365; });
  const priv = c.filter(x => x.p && x.a);
  const s = d.strategie || {};
  const ok = t => out.push({ n: "ok", t });
  if (nonRequis.length) out.push({ n: "haut", t: "Comptes pouvant n'avoir aucun mot de passe", l: nonRequis.map(x => x.s),
    p: "L'option « mot de passe non requis » permet de laisser le mot de passe vide.", a: "Retirer l'option et imposer un mot de passe." });
  else ok("Tous les comptes actifs exigent un mot de passe");
  if (s.complexite === false) out.push({ n: "haut", t: "Complexité des mots de passe désactivée", p: "Des mots de passe simples (« hotel2026 ») sont acceptés.", a: "Activer la complexité dans la stratégie du domaine." });
  else if (s.complexite) ok("Complexité des mots de passe activée");
  if (s.chiffrementReversible) out.push({ n: "haut", t: "Chiffrement réversible des mots de passe activé", p: "Les mots de passe peuvent être relus en clair.", a: "Désactiver l'option dans la stratégie du domaine." });
  if (s.verrouillageSeuil === 0) out.push({ n: "moyen", t: "Pas de verrouillage après des essais ratés", p: "Un attaquant peut essayer des mots de passe sans limite.", a: "Verrouiller le compte après 10 essais, pendant 15 à 30 minutes." });
  else if (s.verrouillageSeuil) ok("Verrouillage après " + s.verrouillageSeuil + " essais ratés");
  if (s.longueurMin != null && s.longueurMin < 10) out.push({ n: "moyen", t: "Mots de passe trop courts autorisés (" + s.longueurMin + " caractères)", p: "Un mot de passe court se devine plus vite.", a: "Passer la longueur minimale à 12 caractères." });
  else if (s.longueurMin) ok("Longueur minimale des mots de passe : " + s.longueurMin + " caractères");
  if (inactifs.length) out.push({ n: "moyen", t: "Comptes actifs inutilisés depuis plus de 90 jours", l: inactifs.map(x => x.s),
    p: "Un compte oublié (ancien salarié, prestataire) reste une porte d'entrée.", a: "Désactiver ceux qui ne servent plus." });
  else ok("Aucun compte actif inutilisé depuis plus de 90 jours");
  if (nExpire.length) out.push({ n: "moyen", t: "Mots de passe qui n'expirent jamais", l: nExpire.map(x => x.s),
    p: "Souvent normal pour des comptes de service (interfaces, scanners), à éviter pour des personnes.", a: "Vérifier qu'il s'agit bien de comptes de service." });
  if (priv.length > 5) out.push({ n: "moyen", t: "Beaucoup de comptes administrateurs (" + priv.length + ")", l: priv.map(x => x.s), p: "Chaque compte administrateur est une cible de choix.", a: "Garder le strict nécessaire." });
  else ok(priv.length + " compte(s) administrateur(s) actif(s)");
  if (vieuxMdp.length) out.push({ n: "info", t: "Mots de passe inchangés depuis plus d'un an", l: vieuxMdp.map(x => x.s) });
  if (verrouilles.length) out.push({ n: "info", t: "Comptes verrouillés au moment de la lecture", l: verrouilles.map(x => x.s) });
  const jk = audJours(d.krbtgtMdp);
  if (jk != null && jk > 180) out.push({ n: "info", t: "Mot de passe krbtgt changé il y a " + jk + " jours", p: "Recommandé : tous les 180 jours." });
  if (d.adminIntegre && d.adminIntegre.actif) out.push({ n: "info", t: "Compte Administrateur intégré actif", p: "Dernière connexion : " + audDate(d.adminIntegre.dc) + "." });
  const oi = (d.ordinateurs && d.ordinateurs.inactifs90) || [];
  if (oi.length) out.push({ n: "info", t: "Ordinateurs sans connexion depuis plus de 90 jours", l: oi.map(x => x.nom) });
  if (d.corbeilleAd) ok("Corbeille Active Directory activée");
  return out;
}
function audConstatsM365(d) {
  const out = [];
  if (!d) return out;
  const c = (d.comptes || []).filter(x => !audTechM365(x));
  const ok = t => out.push({ n: "ok", t });
  const adminsSansMfa = c.filter(x => x.actif && x.roles.length && x.mfa === false);
  const sansMfa = c.filter(x => x.actif && !x.invite && x.licencie && x.mfa === false);
  const tr = d.transferts || {};
  const ext = (tr.regles || []).filter(r => r.externe && r.active);
  const etr = ((d.connexions && d.connexions.evenements) || []).filter(e => e.etranger && !e.echec);
  const globaux = ((d.rolesAdmin || []).find(r => /global administrator|administrateur général/i.test(r.role)) || { membres: [] }).membres;
  const caActif = (d.accesConditionnel || []).some(p => p.etat === "enabled");
  if (adminsSansMfa.length) out.push({ n: "haut", t: "Administrateurs sans double authentification (MFA)", l: adminsSansMfa.map(x => x.upn),
    p: "Un mot de passe administrateur volé suffit pour prendre la main sur tout le tenant.", a: "Enregistrer une méthode MFA sur ces comptes." });
  else ok("Tous les administrateurs ont la MFA");
  if (ext.length) out.push({ n: "haut", t: "Mails transférés automatiquement vers l'extérieur", l: ext.map(r => r.boite + " → " + r.destinataires.join(", ")),
    p: "C'est le signe classique d'une boîte piratée, ou une fuite de données.", a: "Vérifier chaque règle avec l'utilisateur, supprimer celles qui ne sont pas voulues." });
  else if (tr.regles) ok("Aucun transfert automatique de mails vers l'extérieur");
  if (d.securiteParDefaut === false && !caActif) out.push({ n: "haut", t: "Aucune protection des connexions activée", p: "Ni « Paramètres de sécurité par défaut » ni accès conditionnel.", a: "Activer l'un des deux." });
  else ok(caActif ? "Accès conditionnel actif" : "Paramètres de sécurité par défaut activés");
  if (etr.length) {
    const parCompte = {};
    etr.forEach(e => { const k = e.compte + " (" + e.pays + ")"; parCompte[k] = (parCompte[k] || 0) + 1; });
    out.push({ n: "moyen", t: "Connexions réussies depuis l'étranger (7 jours)", l: Object.entries(parCompte).map(([k, n]) => k + " × " + n),
      p: "Normal pour un déplacement ou un prestataire basé à l'étranger, suspect sinon.", a: "Confirmer que ces connexions sont connues." });
  } else if (d.connexions) ok("Aucune connexion réussie depuis l'étranger sur 7 jours");
  if (sansMfa.length) out.push({ n: "moyen", t: "Utilisateurs sans double authentification (MFA)", l: sansMfa.map(x => x.upn), p: "Ces comptes ne sont protégés que par leur mot de passe.", a: "Faire enregistrer une méthode MFA." });
  else ok("Tous les utilisateurs ont la MFA");
  if (globaux.length > 4) out.push({ n: "moyen", t: "Trop d'administrateurs généraux (" + globaux.length + ")", l: globaux.map(m => m.upn || m.nom), p: "Recommandé : 2 à 4.", a: "Donner des rôles plus limités quand c'est possible." });
  const inact = c.filter(x => x.inactif90 && !x.invite);
  if (inact.length) out.push({ n: "moyen", t: "Comptes actifs inutilisés depuis plus de 90 jours", l: inact.map(x => x.upn), p: "Un compte oublié reste une porte d'entrée et une licence payée.", a: "Désactiver ceux qui ne servent plus." });
  const inv = c.filter(x => x.invite);
  if (inv.length) out.push({ n: "info", t: "Invités externes (Teams, partages)", l: inv.map(x => x.upn) });
  const cx = d.connexions;
  if (cx && cx.echecs) out.push({ n: "info", t: cx.echecs + " tentatives de connexion échouées sur 7 jours", p: "Détail dans l'onglet Microsoft 365." });
  return out;
}

// Déduplication de la journalisation RGPD : la consultation de l'audit de sécurité
// n'est tracée qu'une fois par hôtel et par session (charger() est rappelé toutes les 20 s).
const _auditVu = new Set();
function AuditSecurite({ hotels, isAdmin, myHotelId, mesHotels, setPage, isMobile }) {
  const hc = React.createElement;
  // Hôtels avec l'audit complet (audit_securite : AD + Microsoft 365) ou l'AD seul (audit_ad)
  const eligibles = (hotels || []).filter(x => x.audit_securite || x.audit_ad).sort((a, b) => String(a.name).localeCompare(String(b.name), "fr"));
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
      if ((o.ad || o.m365) && !_auditVu.has(hid)) { _auditVu.add(hid); logAudit("read", "audit_securite", (hotel && hotel.name) || hid, hid, { domaines: Object.keys(o) }); }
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
  const q = recherche.trim().toLowerCase();
  const champRecherche = (ph) => hc('input', { value: recherche, onChange: e => setRecherche(e.target.value), placeholder: ph, style: { padding: "7px 10px", border: "1px solid #DDD", borderRadius: 7, fontSize: 12.5, minWidth: 220, flex: isMobile ? "1 1 100%" : "0 1 280px" } });
  const filtres = (opts) => hc('select', { value: filtre, onChange: e => setFiltre(e.target.value), style: { padding: "7px 10px", border: "1px solid #DDD", borderRadius: 7, fontSize: 12.5 } }, opts.map(([v, l]) => hc('option', { key: v, value: v }, l)));

  // ---------- en-tête ----------
  // Hôtel en « AD seul » (audit_ad) : pas de Microsoft 365 dans cette page
  const avecM365 = !!(hotel && hotel.audit_securite);
  const ONGLETS = [["synthese", "Synthèse"], ["ad", "Active Directory"], ...(avecM365 ? [["m365", "Microsoft 365"]] : []), ["veeam", "Sauvegardes"]];
  const entete = hc('div', null,
    hc('div', { style: { fontSize: 12.5, color: "#888", marginBottom: 14, lineHeight: 1.6 } },
      "Vue en lecture seule de la sécurité de " + (isAdmin ? "l'établissement" : "votre établissement") + " : comptes et droits de l'Active Directory" + (avecM365 ? ", comptes, administrateurs, MFA, connexions et transferts de mails Microsoft 365" : "") + ", état des sauvegardes. " +
      "Les données sont relues automatiquement chaque matin. Aucune modification n'est possible depuis cette page."),
    hc('div', { style: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 14 } },
      isAdmin && hc('select', { value: hotelSel, onChange: e => setHotelSel(e.target.value), style: { padding: "7px 10px", border: "1px solid #DDD", borderRadius: 7, fontSize: 12.5, minWidth: 220 } },
        eligibles.length ? eligibles.map(x => hc('option', { key: x.id, value: x.id }, x.name + (x.audit_securite ? "" : " · AD seul"))) : hc('option', { value: "" }, "Aucun établissement activé (hotels.audit_securite)")),
      hotel && hotel.logo_url && hc('img', { src: hotel.logo_url, alt: hotel.name, style: { height: 34, maxWidth: 120, objectFit: "contain", background: "white", border: "1px solid #E8E8F0", borderRadius: 7, padding: 3 } }),
      !isAdmin && hotel && hc('div', { style: { fontSize: 13, fontWeight: 600, color: "#1a1a3e" } }, hotel.name),
      hc('div', { style: { marginLeft: "auto", display: "flex", gap: 8, flexWrap: "wrap" } },
        btn(chargement ? "⏳" : "↻ Recharger", charger, false, chargement || !hid),
        isAdmin && btn(occupe === "ad" ? "⏳ AD…" : "🔄 Actualiser l'AD", () => actualiser("ad"), false, !!occupe || !hid),
        isAdmin && hotel && hotel.audit_securite && btn(occupe === "m365" ? "⏳ Microsoft 365…" : "🔄 Actualiser Microsoft 365", () => actualiser("m365"), false, !!occupe || !hid))),
    err && hc('div', { style: { fontSize: 12.5, marginBottom: 14, padding: "10px 13px", borderRadius: 8, background: "#FDECEC", border: "1px solid #F5B5B5", color: "#C53030" } }, err),
    hc('div', { style: { display: "flex", gap: 4, borderBottom: "1px solid #E8E8F0", marginBottom: 16, overflowX: "auto" } },
      ONGLETS.map(([k, l]) => hc('button', { key: k, onClick: () => { setOnglet(k); setRecherche(""); setFiltre("tous"); },
        style: { padding: "9px 14px", border: "none", borderBottom: "2px solid " + (onglet === k ? G : "transparent"), background: "none", fontSize: 13, fontWeight: onglet === k ? 700 : 500, color: onglet === k ? "#1a1a3e" : "#888", cursor: "pointer", whiteSpace: "nowrap" } }, l))));

  if (isAdmin && !hid) return hc('div', null, entete);

  // ---------- Synthèse : verdict, puis points classés par gravité, puis ce qui est conforme ----------
  const GROUPES = [
    { n: "haut", titre: "À corriger", sous: "risque réel, à traiter en priorité", c: "#C53030", bg: "#FDECEC", bord: "#F5B5B5" },
    { n: "moyen", titre: "À surveiller", sous: "à vérifier ou à améliorer", c: "#B7791F", bg: "#FFF8EB", bord: "#F6D9A8" },
    { n: "info", titre: "Pour information", sous: "", c: "#2B6CB0", bg: "#F3F8FE", bord: "#D3E4F8" },
  ];
  const puces = (l, cle) => {
    if (!l || !l.length) return null;
    const tout = ouverts[cle];
    const vis = tout ? l.slice(0, 300) : l.slice(0, 6);
    return hc('div', { style: { display: "flex", flexWrap: "wrap", gap: 5, marginTop: 8 } },
      vis.map((x, i) => hc('span', { key: i, style: { fontSize: 11.5, background: "white", border: "1px solid #E2E2EA", borderRadius: 6, padding: "2px 8px", color: "#333", wordBreak: "break-all" } }, x)),
      l.length > 6 && hc('button', { onClick: () => setOuverts(o => ({ ...o, [cle]: !o[cle] })), style: { fontSize: 11.5, border: "none", background: "none", color: "#2B6CB0", cursor: "pointer", padding: "2px 4px" } }, tout ? "réduire" : "+ " + (l.length - 6) + " autre(s)"));
  };
  const pointCarte = (x, g, cle) => hc('div', { key: cle, style: { background: g.bg, border: "1px solid " + g.bord, borderLeft: "4px solid " + g.c, borderRadius: 9, padding: "11px 14px", marginBottom: 8 } },
    hc('div', { style: { display: "flex", alignItems: "baseline", gap: 8 } },
      hc('div', { style: { fontSize: 13.5, fontWeight: 700, color: "#1a1a3e", flex: 1 } }, x.t),
      x.l && x.l.length > 0 && hc('span', { style: { fontSize: 12, fontWeight: 700, color: g.c, background: "white", borderRadius: 20, padding: "1px 9px", whiteSpace: "nowrap" } }, x.l.length)),
    (x.p || x.a) && hc('div', { style: { fontSize: 12, color: "#555", marginTop: 4, lineHeight: 1.55 } },
      x.p && hc('span', null, x.p + " "),
      x.a && hc('span', null, hc('b', { style: { color: "#333" } }, "À faire : "), x.a)),
    puces(x.l, cle));
  const blocDomaine = (titre, icone, ligne, cs, chiffres, ongletCible) => {
    const pts = cs.filter(x => x.n !== "ok"), oks = cs.filter(x => x.n === "ok");
    const nb = n => pts.filter(x => x.n === n).length;
    const etat = !ligne || !ligne.donnees ? { t: "Pas encore de données", c: "#888", bg: "#F3F3F7" }
      : nb("haut") ? { t: nb("haut") + " point(s) à corriger", c: "#C53030", bg: "#FDECEC" }
      : nb("moyen") ? { t: nb("moyen") + " point(s) à surveiller", c: "#B7791F", bg: "#FFF6E5" }
      : { t: "Conforme", c: "#2F855A", bg: "#EAF7EF" };
    const cleInfo = titre + ":info", cleOk = titre + ":ok";
    return hc('div', { style: { background: "white", border: "1px solid #E8E8F0", borderRadius: 12, padding: "16px 18px", marginBottom: 18 } },
      hc('div', { style: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 4 } },
        hc('span', { style: { fontSize: 20 } }, icone),
        hc('div', { style: { fontSize: 16, fontWeight: 700, color: "#1a1a3e" } }, titre),
        hc('span', { style: { fontSize: 12, fontWeight: 700, color: etat.c, background: etat.bg, borderRadius: 20, padding: "3px 11px" } }, etat.t),
        hc('button', { onClick: () => { setOnglet(ongletCible); setRecherche(""); setFiltre("tous"); }, style: { marginLeft: "auto", fontSize: 12, border: "1px solid #DDD", background: "white", borderRadius: 7, padding: "5px 11px", cursor: "pointer", color: "#555" } }, "Voir le détail →")),
      etatLigne(ligne, titre),
      ligne && ligne.donnees && hc('div', null,
        hc('div', { style: { display: "flex", gap: 10, flexWrap: "wrap", margin: "6px 0 16px" } }, chiffres.map(([l, v], i) =>
          hc('div', { key: i, style: { flex: "1 1 120px", background: "#F8F8FB", borderRadius: 8, padding: "8px 12px" } },
            hc('div', { style: { fontSize: 19, fontWeight: 700, color: "#0F0F24" } }, v == null ? "—" : String(v)),
            hc('div', { style: { fontSize: 11, color: "#888" } }, l)))),
        GROUPES.filter(g => g.n !== "info").map(g => {
          const l = pts.filter(x => x.n === g.n);
          if (!l.length) return null;
          return hc('div', { key: g.n, style: { marginBottom: 12 } },
            hc('div', { style: { fontSize: 12, fontWeight: 700, color: g.c, textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 7 } }, g.titre + " · " + l.length, hc('span', { style: { fontWeight: 400, textTransform: "none", letterSpacing: 0, color: "#999", marginLeft: 6 } }, g.sous)),
            l.map((x, i) => pointCarte(x, g, titre + g.n + i)));
        }),
        !nb("haut") && !nb("moyen") && hc('div', { style: { fontSize: 13, color: "#2F855A", fontWeight: 600, marginBottom: 12 } }, "✅ Aucun point à corriger ni à surveiller."),
        hc('div', { style: { display: "flex", gap: 8, flexWrap: "wrap", marginTop: 4 } },
          nb("info") > 0 && hc('button', { onClick: () => setOuverts(o => ({ ...o, [cleInfo]: !o[cleInfo] })), style: { fontSize: 12, border: "1px solid #D3E4F8", background: "#F3F8FE", color: "#2B6CB0", borderRadius: 7, padding: "5px 11px", cursor: "pointer" } }, (ouverts[cleInfo] ? "▾ " : "▸ ") + "Pour information (" + nb("info") + ")"),
          oks.length > 0 && hc('button', { onClick: () => setOuverts(o => ({ ...o, [cleOk]: !o[cleOk] })), style: { fontSize: 12, border: "1px solid #CDEBD8", background: "#EAF7EF", color: "#2F855A", borderRadius: 7, padding: "5px 11px", cursor: "pointer" } }, (ouverts[cleOk] ? "▾ " : "▸ ") + "Ce qui est conforme (" + oks.length + ")")),
        ouverts[cleInfo] && hc('div', { style: { marginTop: 10 } }, pts.filter(x => x.n === "info").map((x, i) => pointCarte(x, GROUPES[2], titre + "info" + i))),
        ouverts[cleOk] && hc('div', { style: { marginTop: 10, display: "grid", gridTemplateColumns: isMobile ? "minmax(0,1fr)" : "1fr 1fr", gap: "4px 16px" } },
          oks.map((x, i) => hc('div', { key: i, style: { fontSize: 12.5, color: "#2F855A", padding: "3px 0" } }, "✓ " + x.t)))));
  };
  const vueSynthese = () => {
    const tous = cAd.concat(cM3);
    const n = k => tous.filter(x => x.n === k).length;
    const recu = (ad || m3);
    const dates = [lignes.ad && lignes.ad.genere_le, lignes.m365 && lignes.m365.genere_le].filter(Boolean).sort();
    const verdict = !recu ? { t: "Les premières données arrivent après la prochaine collecte.", c: "#555", bg: "#F3F3F7", i: "⏳" }
      : n("haut") ? { t: n("haut") + " point(s) à corriger en priorité", c: "#C53030", bg: "#FDECEC", i: "⛔" }
      : n("moyen") ? { t: "Rien de critique — " + n("moyen") + " point(s) à surveiller", c: "#B7791F", bg: "#FFF6E5", i: "⚠️" }
      : { t: "Aucun point à corriger", c: "#2F855A", bg: "#EAF7EF", i: "✅" };
    const compteur = (lbl, v, c) => hc('div', { style: { textAlign: "center", minWidth: 90 } },
      hc('div', { style: { fontSize: 26, fontWeight: 800, color: v ? c : "#BBB", lineHeight: 1.1 } }, v),
      hc('div', { style: { fontSize: 11, color: "#777" } }, lbl));
    const adC = ad ? (ad.comptes || []).filter(x => !audTechAd(x)) : [];
    const m3C = m3 ? (m3.comptes || []).filter(x => !audTechM365(x)) : [];
    return hc('div', null,
      hc('div', { style: { display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap", background: verdict.bg, borderRadius: 12, padding: "16px 20px", marginBottom: 18 } },
        hc('span', { style: { fontSize: 30 } }, verdict.i),
        hc('div', { style: { flex: "1 1 260px" } },
          hc('div', { style: { fontSize: 17, fontWeight: 700, color: verdict.c } }, verdict.t),
          dates.length > 0 && hc('div', { style: { fontSize: 12, color: "#777", marginTop: 3 } }, "Situation au " + audDateH(dates[0]) + " · actualisée chaque matin")),
        recu && hc('div', { style: { display: "flex", gap: 8, background: "white", borderRadius: 10, padding: "8px 14px" } },
          compteur("à corriger", n("haut"), "#C53030"), compteur("à surveiller", n("moyen"), "#B7791F"), compteur("conformes", n("ok"), "#2F855A"))),
      blocDomaine("Active Directory", "🗂️", lignes.ad, cAd, [
        ["comptes actifs", adC.filter(x => x.a && !x.i).length],
        ["administrateurs", adC.filter(x => x.p && x.a).length],
        ["comptes désactivés", adC.filter(x => !x.a).length],
        ["ordinateurs", ad && ad.ordinateurs ? ad.ordinateurs.total : null]], "ad"),
      avecM365 && blocDomaine("Microsoft 365", "☁️", lignes.m365, cM3, [
        ["comptes", m3 ? m3C.filter(x => x.actif && !x.invite).length : null],
        ["administrateurs", m3 ? m3C.filter(x => x.roles.length).length : null],
        ["sans MFA", m3 ? m3C.filter(x => x.actif && !x.invite && x.licencie && x.mfa === false).length : null],
        ["invités", m3 ? m3C.filter(x => x.invite).length : null]], "m365"),
      hc('div', { style: { background: "white", border: "1px solid #E8E8F0", borderRadius: 12, padding: "14px 18px", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } },
        hc('span', { style: { fontSize: 20 } }, "💾"),
        hc('div', { style: { flex: 1, fontSize: 13, color: "#555" } }, hc('b', { style: { color: "#1a1a3e" } }, "Sauvegardes Veeam"), " — état détaillé des sauvegardes dans la page dédiée."),
        btn("Ouvrir les Sauvegardes →", () => setPage(isAdmin ? "backups" : "sauvegardes-client"), false)));
  };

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
      hc('div', { style: { display: "grid", gridTemplateColumns: isMobile ? "minmax(0,1fr)" : "1fr 1fr", gap: 16 } },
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
    onglet === "synthese" ? vueSynthese() : onglet === "ad" ? vueAd() : (onglet === "m365" && avecM365) ? vueM365() : onglet === "m365" ? vueSynthese() : vueVeeam());
}
