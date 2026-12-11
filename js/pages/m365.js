// ===== Page « m365 » — condition dans App : page === "m365" && isAdmin =====
// Extrait de App (index.html). Les variables de App utilisées ici sont reçues dans ctx.
// Si vous utilisez une NOUVELLE variable de App dans cette page, ajoutez-la ici ET dans l'appel Page_m365({...}) de app.js.
function Page_m365(ctx) {
  let content = ctx.content;
  const {
    M365_APP_ID, fmtDateHeureFr2, hotels, loadM365, msAjout, msAjouterTenant, msAlertes, msDomaine,
    msEnregistrerNote, msErr, msFiltre, msLoading, msMajTenant, msMsg, msNoteEdit, msPrendreEnCharge, msTab,
    msTenants, msVoirInfo, msVoirResolues, msPartages, msRetirerPartage, setMsAjout, setMsDomaine, setMsFiltre, setMsMsg, setMsNoteEdit,
    setMsTab, setMsVoirInfo, setMsVoirResolues, setPendingTicketRef, msAjoutOuvert, setMsAjoutOuvert, isMobile
  } = ctx;
    const SEVM = { high: { l: "Haute", c: "#C53030", bg: "#FDECEC" }, medium: { l: "Moyenne", c: "#B7791F", bg: "#FFF6E5" }, low: { l: "Faible", c: "#718096", bg: "#F0F0F4" }, informational: { l: "Info", c: "#2B6CB0", bg: "#EBF4FF" } };
    const sevM = (s) => SEVM[s] || { l: s || "—", c: "#718096", bg: "#F0F0F4" };
    const STATM = { new: "Nouvelle", inProgress: "En cours", resolved: "Résolue" };
    const SRCM = { microsoftDefenderForOffice365: "Defender pour Office 365", azureAdIdentityProtection: "Entra ID Protection", microsoftDefenderForCloudApps: "Defender for Cloud Apps", microsoftDefenderForEndpoint: "Defender for Endpoint", microsoftDefenderForIdentity: "Defender for Identity", microsoft365Defender: "Defender XDR", microsoftDataLossPrevention: "Protection contre la perte de données" };
    const tenantDe = (id) => msTenants.find(t => t.tenant_id === id);
    const nomHotelM = (id) => { const h = hotels.find(x => x.id === id); return h ? h.name : null; };
    const nomTenant = (id) => { const t = tenantDe(id); if (!t) return "Tenant inconnu"; if ((msPartages || []).some(p => p.tenant_id === id)) return t.nom || "Tenant partagé"; return nomHotelM(t.hotel_id) || t.nom; };
    const estOuverte = (a) => a.statut !== "resolved";
    // « Account is not provisioned » (Graph 403 sur /security/alerts_v2) : le tenant n'a pas de produit Defender,
    // l'API des alertes n'existe pas chez lui. Ce n'est pas une panne : affiché en information (jaune), pas en erreur.
    const sansApiAlertes = (t) => /Account is not provisioned/i.test(String(t.derniere_erreur || ""));
    const enErreur = (t) => t.actif && t.derniere_erreur && !/^Plus de/.test(t.derniere_erreur) && !sansApiAlertes(t);
    const actifsT = msTenants.filter(t => t.actif);
    const idsActifs = new Set(actifsT.map(t => t.tenant_id));
    const ouv = msAlertes.filter(a => estOuverte(a) && idsActifs.has(a.tenant_id));
    const nbHautes = ouv.filter(a => a.severite === "high").length;
    const nbNonPrises = ouv.filter(a => !a.vu_par && a.severite !== "informational").length;
    const nbErr = actifsT.filter(enErreur).length;
    const nbSansDef = actifsT.filter(t => t.defender === false).length;
    const rankSev = { high: 0, medium: 1, low: 2, informational: 3 };
    let vues = msAlertes.filter(a => (msVoirResolues || estOuverte(a)) && (msVoirInfo || a.severite !== "informational"));
    vues = vues.slice().sort((a, b) =>
      (estOuverte(a) ? 0 : 1) - (estOuverte(b) ? 0 : 1) ||
      (rankSev[a.severite] ?? 4) - (rankSev[b.severite] ?? 4) ||
      new Date(b.cree_le || 0) - new Date(a.cree_le || 0));
    const tuile = (lbl, val, coul) => React.createElement('div', { style: { flex: "1 1 140px", background: "white", border: "1px solid #E8E8F0", borderRadius: 10, padding: "12px 15px" } },
      React.createElement('div', { style: { fontSize: 11, color: "#888", marginBottom: 5 } }, lbl),
      React.createElement('div', { style: { fontSize: 22, fontWeight: 700, color: coul } }, String(val)));
    const btn = (lbl, onClick, extra) => React.createElement('button', { onClick, disabled: extra && extra.disabled, title: extra && extra.title, style: Object.assign({ padding: "6px 12px", background: "white", border: "1px solid #DDD", color: "#555", borderRadius: 7, fontSize: 12, cursor: "pointer" }, (extra && extra.style) || {}) }, lbl);
    const inputS = { width: "100%", padding: "8px 10px", border: "1px solid #DDD", borderRadius: 7, fontSize: 13, boxSizing: "border-box", fontFamily: "inherit" };
    const pastille = (txt, c, bg, title) => React.createElement('span', { title, style: { fontSize: 10.5, fontWeight: 700, color: c, background: bg, padding: "2px 9px", borderRadius: 20, whiteSpace: "nowrap" } }, txt);
    const badgeLic = (lbl, val) => val === true ? pastille("✓ " + lbl, "#2F855A", "#E9F6EE") : val === false ? pastille("✗ " + lbl, "#A0AEC0", "#F4F4F8") : pastille("? " + lbl, "#A0AEC0", "#F4F4F8", "Licences pas encore relues");
    const lienConsentLecture = (tid) => "https://login.microsoftonline.com/" + encodeURIComponent(tid) + "/adminconsent?client_id=" + M365_LECTURE_APP_ID + "&state=lecture&redirect_uri=" + encodeURIComponent("https://portail.dsihotel.com");
    const lienConsentBlocage = (tid) => "https://login.microsoftonline.com/" + encodeURIComponent(tid) + "/adminconsent?client_id=" + M365_BLOCAGE_APP_ID + "&state=blocage&redirect_uri=" + encodeURIComponent("https://portail.dsihotel.com");
    const lienConsentProv = (tid) => "https://login.microsoftonline.com/" + encodeURIComponent(tid) + "/adminconsent?client_id=" + M365_PROV_APP_ID + "&state=provisioning&redirect_uri=" + encodeURIComponent("https://portail.dsihotel.com");
    const lienConsent = (dom) => "https://login.microsoftonline.com/" + encodeURIComponent((dom || "").trim()) + "/adminconsent?client_id=" + M365_APP_ID + "&redirect_uri=" + encodeURIComponent("https://portail.dsihotel.com");
    const copier = (txt, msg) => { try { navigator.clipboard.writeText(txt); setMsMsg("✅ " + msg); } catch (e) { window.prompt("Copiez :", txt); } };
    const ouvrirTicket = (ref) => { if (ref) setPendingTicketRef(String(ref).toUpperCase()); };
    const hotelsTries = hotels.slice().sort((a, b) => String(a.name).localeCompare(String(b.name)));
    // Cartes de l'onglet Établissements : une par tenant, ou une par établissement quand le tenant est partagé (m365_tenant_hotels)
    const partagesDe = (tid) => (msPartages || []).filter(p => p.tenant_id === tid);
    const cartes = [];
    msTenants.forEach(t => {
      const parts = partagesDe(t.tenant_id);
      if (!parts.length) { cartes.push({ cle: t.tenant_id, t, hotelId: null, nom: nomTenant(t.tenant_id), principal: true, parts }); return; }
      cartes.push({ cle: t.tenant_id + ":principal", t, hotelId: null, nom: t.nom || "Tenant partagé", principal: true, estTenant: true, parts, domaines: [] });
      parts.forEach(p => cartes.push({ cle: t.tenant_id + ":" + p.hotel_id, t, hotelId: p.hotel_id, nom: nomHotelM(p.hotel_id) || "?", principal: false, parts, domaines: p.domaines || [] }));
    });
    // Alertes d'une carte : celles de l'hôtel ; la carte principale garde aussi les alertes non réparties (hotel_id vide)
    const alertesDeCarte = (c, liste) => liste.filter(a => a.tenant_id === c.t.tenant_id && (!c.parts.length || (c.estTenant ? !a.hotel_id : a.hotel_id === c.hotelId)));
    const valeurFiltre = (c) => c.parts.length ? "h:" + c.tenant_id_hotel : c.t.tenant_id;
    cartes.forEach(c => { c.tenant_id_hotel = c.t.tenant_id + "|" + (c.hotelId || "") + "|" + (c.principal ? "1" : "0"); c.filtre = valeurFiltre(c); });
    const carteDuFiltre = (f) => cartes.find(c => c.filtre === f);
    if (msFiltre) { const cf = carteDuFiltre(msFiltre); vues = cf ? alertesDeCarte(cf, vues) : vues.filter(a => a.tenant_id === msFiltre); }

    // ===== COCKPIT (présentation A) : chiffres clés, « À traiter maintenant », tuiles des tenants =====
    const pl = (n, mot) => n + " " + mot + (n > 1 ? "s" : "");
    const consentements = (t) => {
      const manque = /missing service principal|AADSTS7000229|AADSTS700016|Consentement administrateur manquant/i.test(String(t.derniere_erreur || ""));
      const l = [["Supervision", !manque && !!t.derniere_synchro]];
      if (M365_PROV_APP_ID) l.push(["Création de comptes", !!t.consent_prov_le]);
      if (typeof M365_BLOCAGE_APP_ID !== "undefined" && M365_BLOCAGE_APP_ID) l.push(["Bloquer expéditeur", !!t.consent_blocage_le]);
      if (typeof M365_LECTURE_APP_ID !== "undefined" && M365_LECTURE_APP_ID) l.push(["Lecture Oscar", !!t.consent_lecture_le]);
      return { total: l.length, ok: l.filter(x => x[1]).length, manquants: l.filter(x => !x[1]).map(x => x[0]) };
    };
    const consManquants = actifsT.reduce((n, t) => n + (consentements(t).total - consentements(t).ok), 0);
    const hotelsSuivis = new Set();
    cartes.forEach(c => { if (c.t.actif) { if (c.hotelId) hotelsSuivis.add(c.hotelId); else if (!c.parts.length && c.t.hotel_id) hotelsSuivis.add(c.t.hotel_id); } });
    const sansTenant = Math.max(0, hotels.length - hotelsSuivis.size);
    const allerCarte = (c) => {
      setMsTab("tenants");
      setTimeout(() => { const el = document.getElementById("ms-carte-" + c.cle); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); }, 120);
    };
    const voirAlertesCarte = (c) => { setMsFiltre(c.filtre); setMsTab("alertes"); };
    const ouvrirAjout = () => { setMsTab("tenants"); setMsAjoutOuvert(true); setTimeout(() => { const el = document.getElementById("ms-ajout"); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); }, 120); };
    // Une ligne par problème, du plus urgent au moins urgent
    const actions = [];
    cartes.forEach(c => {
      const t = c.t;
      if (!t.actif) return;
      const ouvT = alertesDeCarte(c, ouv), hautesT = ouvT.filter(a => a.severite === "high").length;
      const aPrendre = ouvT.filter(a => !a.vu_par && a.severite !== "informational" && a.severite !== "high").length;
      if (hautesT > 0) actions.push({ p: 0, n: 1000 + hautesT, t: pl(hautesT, "alerte") + " haute" + (hautesT > 1 ? "s" : ""), d: c.nom, b: "Voir", fn: () => voirAlertesCarte(c) });
      if (aPrendre > 0) actions.push({ p: 1, n: aPrendre, t: pl(aPrendre, "alerte") + " à prendre en charge", d: c.nom, b: "Voir", fn: () => voirAlertesCarte(c) });
      if (!c.principal) return; // réglages du tenant : une seule fois, sur la carte principale
      if (enErreur(t)) actions.push({ p: 0, n: 500, t: "Erreur de synchronisation", d: c.nom + " · " + String(t.derniere_erreur || "").slice(0, 90), b: "Voir", fn: () => allerCarte(c) });
      if (t.defender === false) actions.push({ p: 1, n: 0, t: "Pas de licence Defender", d: c.nom + " · les alertes de sécurité ne remontent pas", b: "Voir", fn: () => allerCarte(c) });
      const cs = consentements(t);
      if (cs.manquants.length) actions.push({ p: 1, n: cs.manquants.length, t: cs.manquants.length > 1 ? cs.manquants.length + " consentements à accorder" : "Consentement à accorder", d: c.nom + " · " + cs.manquants.join(", "), b: "Accorder", fn: () => allerCarte(c) });
      if (t.entra_p1 === false) actions.push({ p: 2, n: 0, t: "Pas d'Entra ID P1", d: c.nom + " · connexions à risque non visibles", b: "Voir", fn: () => allerCarte(c) });
    });
    cartes.filter(c => c.principal && !c.t.actif).forEach(c => actions.push({ p: 3, n: 0, t: "Supervision suspendue", d: c.nom, b: "Voir", fn: () => allerCarte(c) }));
    if (sansTenant > 0) actions.push({ p: 3, n: sansTenant, t: pl(sansTenant, "établissement") + " sans tenant", d: "pas encore rattaché" + (sansTenant > 1 ? "s" : "") + " au portail", b: "Ajouter", fn: ouvrirAjout });
    actions.sort((a, b) => a.p - b.p || b.n - a.n || String(a.d).localeCompare(String(b.d)));
    const COUL = { 0: "#C53030", 1: "#DD6B20", 2: "#E0A526", 3: "#A0AEC0" };
    const etatCarte = (c) => {
      const t = c.t, ouvT = alertesDeCarte(c, ouv);
      if (!t.actif) return { r: 4, l: "Suspendu" };
      if (enErreur(t) || ouvT.some(a => a.severite === "high")) return { r: 0, l: enErreur(t) ? "Erreur" : "Alerte haute" };
      const cs = consentements(t);
      if (ouvT.length || t.defender === false || cs.manquants.length) return { r: 2, l: ouvT.length ? pl(ouvT.length, "alerte") : "À compléter" };
      return { r: 3, l: "OK" };
    };
    const TUILE = { 0: ["#FDECEC", "#F5B5B5", "#9B2C2C"], 2: ["#FFF6E5", "#F5D9A8", "#8A4B08"], 3: ["#E9F6EE", "#B7E0C6", "#276749"], 4: ["#F4F5F9", "#E2E4EE", "#5A6172"] };
    const carteBloc = { background: "white", border: "1px solid #E2E4EE", borderRadius: 12 };
    const kpi = (lbl, val, coul, sous, sombre, onClick) => React.createElement(onClick ? 'button' : 'div', { type: onClick ? "button" : undefined, onClick, title: onClick ? "Voir le détail" : undefined,
        style: Object.assign({ textAlign: "left", padding: "14px 16px", fontFamily: "inherit", cursor: onClick ? "pointer" : "default", minWidth: 0 }, sombre ? { background: "#14142E", border: "1px solid #14142E", borderRadius: 12 } : carteBloc) },
      React.createElement('div', { style: { fontSize: 12, color: sombre ? "#C9C9DC" : "#5A6172" } }, lbl),
      React.createElement('div', { style: { fontSize: 30, fontWeight: 800, color: coul, lineHeight: 1.2, margin: "2px 0" } }, String(val)),
      React.createElement('div', { style: { fontSize: 11.5, color: sombre ? "#C9C9DC" : "#5A6172" } }, sous));
    const titreCockpit = (nbHautes > 0 ? pl(nbHautes, "alerte") + " haute" + (nbHautes > 1 ? "s" : "") : ouv.length > 0 ? pl(ouv.length, "alerte") + " ouverte" + (ouv.length > 1 ? "s" : "") : "Aucune alerte")
      + (nbErr > 0 ? " · " + pl(nbErr, "tenant") + " en erreur" : "") + (nbSansDef > 0 ? " · " + pl(nbSansDef, "tenant") + " sans Defender" : "");
    const cartesTriees = cartes.slice().map(c => ({ c, e: etatCarte(c) })).sort((a, b) => a.e.r - b.e.r || String(a.c.nom).localeCompare(String(b.c.nom)));
    const bOr = { padding: "9px 16px", background: G, border: "1px solid " + G, color: "#14142E", borderRadius: 8, fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" };
    const bBlanc = { padding: "9px 14px", background: "white", border: "1px solid #DDE0EA", color: "#1a1a3e", borderRadius: 8, fontSize: 12.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", textDecoration: "none", display: "inline-flex", alignItems: "center" };

    content = React.createElement('div', null,
      React.createElement('div', { style: { display: "flex", alignItems: "flex-end", gap: 10, flexWrap: "wrap", marginBottom: 16 } },
        React.createElement('div', { style: { flex: "1 1 360px", minWidth: 0 } },
          React.createElement('div', { style: { fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", color: G2, textTransform: "uppercase" } }, "Microsoft 365 · " + pl(actifsT.length, "tenant") + " suivi" + (actifsT.length > 1 ? "s" : "") + " · " + hotelsSuivis.size + " établissements sur " + hotels.length),
          React.createElement('div', { style: { fontSize: isMobile ? 21 : 26, fontWeight: 800, color: "#1a1a3e", marginTop: 4 } }, titreCockpit)),
        React.createElement('button', { type: "button", onClick: ouvrirAjout, style: bBlanc }, "+ Ajouter un tenant"),
        React.createElement('a', { href: "https://security.microsoft.com/alerts", target: "_blank", rel: "noopener noreferrer", style: bBlanc }, "Microsoft Defender ↗"),
        React.createElement('button', { type: "button", onClick: () => loadM365(), disabled: msLoading, style: bOr }, msLoading ? "Actualisation…" : "🔄 Actualiser")),
      React.createElement('div', { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12, marginBottom: 16 } },
        kpi("Alertes hautes ouvertes", nbHautes, nbHautes > 0 ? "#FF8A80" : "#68D391", nbNonPrises + " à prendre en charge", true, () => { setMsFiltre(""); setMsTab("alertes"); }),
        kpi("Tenants suivis", actifsT.length, "#1a1a3e", hotelsSuivis.size + " établissements sur " + hotels.length),
        kpi("Sans Defender", nbSansDef, nbSansDef > 0 ? "#B45309" : "#2F855A", nbSansDef > 0 ? "alertes non remontées" : "tous couverts"),
        kpi("Consentements manquants", consManquants, consManquants > 0 ? "#B45309" : "#2F855A", consManquants > 0 ? "à accorder" : "tous accordés"),
        kpi("Tenants en erreur", nbErr, nbErr > 0 ? "#C53030" : "#2F855A", nbErr > 0 ? "synchro à corriger" : "synchro OK")),
      React.createElement('div', { style: { display: "flex", gap: 18, flexWrap: "wrap", alignItems: "flex-start", marginBottom: 22 } },
        React.createElement('div', { style: Object.assign({ flex: "1 1 400px", minWidth: 0, padding: "16px 18px" }, carteBloc) },
          React.createElement('div', { style: { display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6 } },
            React.createElement('div', { style: { fontSize: 15, fontWeight: 700, color: "#1a1a3e" } }, "À traiter maintenant"),
            React.createElement('span', { style: { fontSize: 12, color: "#5A6172" } }, pl(actions.length, "action"))),
          actions.length === 0
            ? React.createElement('div', { style: { padding: "18px 0", fontSize: 13, color: "#276749" } }, "✅ Rien à traiter pour le moment.")
            : React.createElement('div', { style: { maxHeight: 470, overflowY: "auto", margin: "0 -4px", padding: "0 4px" } },
                actions.map((a, i) => React.createElement('div', { key: i, style: { display: "flex", gap: 12, alignItems: "center", padding: "11px 0", borderTop: "1px solid #EEF0F5" } },
                  React.createElement('span', { style: { width: 10, height: 10, borderRadius: 5, background: COUL[a.p], flexShrink: 0 } }),
                  React.createElement('div', { style: { flex: 1, minWidth: 0 } },
                    React.createElement('div', { style: { fontSize: 13.5, fontWeight: 600, color: "#1a1a3e" } }, a.t),
                    React.createElement('div', { title: a.d, style: { fontSize: 12, color: "#5A6172", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, a.d)),
                  React.createElement('button', { type: "button", onClick: a.fn, style: { height: 32, padding: "0 13px", borderRadius: 8, border: "1px solid #DDE0EA", background: "white", fontSize: 12.5, fontWeight: 600, color: "#1a1a3e", cursor: "pointer", fontFamily: "inherit", flexShrink: 0 } }, a.b))))),
        React.createElement('div', { style: { flex: "1 1 480px", minWidth: 0 } },
          React.createElement('div', { style: { display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 } },
            React.createElement('div', { style: { fontSize: 15, fontWeight: 700, color: "#1a1a3e" } }, "Tenants"),
            React.createElement('span', { style: { fontSize: 12, color: "#5A6172" } }, "clic = réglages du tenant")),
          cartes.length === 0
            ? React.createElement('div', { style: { padding: 18, fontSize: 13, color: "#888" } }, "Aucun tenant suivi pour l'instant.")
            : React.createElement('div', { style: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))", gap: 10 } },
              cartesTriees.map(({ c, e }) => {
                const t = c.t, [bg, bd, tx] = TUILE[e.r] || TUILE[4], cs = consentements(t);
                const lic = (lbl, v) => React.createElement('span', { key: lbl, style: { padding: "2px 7px", borderRadius: 10, background: v === true ? "white" : v === false ? "#FDECEC" : "#F4F5F9", color: v === true ? "#276749" : v === false ? "#9B2C2C" : "#888" } }, lbl + (v === true ? " ✓" : v === false ? " ✗" : " ?"));
                return React.createElement('button', { key: c.cle, type: "button", onClick: () => allerCarte(c), title: "Voir les réglages de " + c.nom,
                    style: { textAlign: "left", background: bg, border: "1px solid " + bd, borderRadius: 12, padding: "12px 13px", cursor: "pointer", fontFamily: "inherit", display: "flex", flexDirection: "column", gap: 6, minWidth: 0 } },
                  React.createElement('div', { style: { display: "flex", justifyContent: "space-between", gap: 8, width: "100%" } },
                    React.createElement('b', { style: { fontSize: 13.5, color: "#1a1a3e", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 } }, c.nom),
                    React.createElement('span', { style: { fontSize: 11, fontWeight: 700, color: tx, whiteSpace: "nowrap" } }, e.l)),
                  React.createElement('span', { style: { fontSize: 11.5, color: "#5A6172" } }, t.derniere_synchro ? "Synchro " + fmtDateHeureFr2(t.derniere_synchro) : "En attente de synchro"),
                  React.createElement('div', { style: { display: "flex", gap: 5, flexWrap: "wrap", fontSize: 11 } },
                    lic("Defender", t.defender), lic("Entra P1", t.entra_p1),
                    React.createElement('span', { key: "cs", style: { padding: "2px 7px", borderRadius: 10, background: cs.ok === cs.total ? "white" : "#FFF6E5", color: cs.ok === cs.total ? "#276749" : "#8A4B08" } }, "Consentements " + cs.ok + "/" + cs.total)));
              })))),
      React.createElement('div', { style: { fontSize: 15, fontWeight: 700, color: "#1a1a3e", marginBottom: 4 } }, "Détail"),
      ongletsBarre([["tenants", "🏨 Établissements" + (nbErr ? " (⚠ " + nbErr + ")" : "")], ["alertes", "🚨 Alertes" + (ouv.length ? " (" + ouv.length + ")" : "")]], msTab, setMsTab),
      msMsg && React.createElement('div', { style: { fontSize: 12.5, marginBottom: 12, padding: "9px 12px", borderRadius: 8, background: msMsg.startsWith("❌") ? "#FDECEC" : "#F0F7F2", border: "1px solid " + (msMsg.startsWith("❌") ? "#F5B5B5" : "#C6E6D0"), color: msMsg.startsWith("❌") ? "#C53030" : "#2F855A", display: "flex", gap: 10, alignItems: "flex-start" } },
        React.createElement('span', { style: { flex: 1 } }, msMsg),
        React.createElement('button', { onClick: () => setMsMsg(""), style: { border: "none", background: "none", cursor: "pointer", color: "inherit", fontSize: 14 } }, "×")),
      msErr && React.createElement('div', { style: { fontSize: 12.5, marginBottom: 12, padding: "9px 12px", borderRadius: 8, background: "#FDECEC", border: "1px solid #F5B5B5", color: "#C53030" } }, msErr),

      // ----- Onglet ALERTES -----
      msTab === "alertes" && React.createElement('div', null,
        React.createElement('div', { style: { display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 12 } },
          React.createElement('select', { value: msFiltre, onChange: e => setMsFiltre(e.target.value), style: { padding: "7px 10px", border: "1px solid #DDD", borderRadius: 7, fontSize: 12.5, maxWidth: 280 } },
            React.createElement('option', { value: "" }, "Tous les établissements"),
            cartes.slice().sort((a, b) => String(a.nom).localeCompare(String(b.nom))).map(c => React.createElement('option', { key: c.cle, value: c.filtre }, c.nom))),
          React.createElement('label', { style: { fontSize: 12.5, color: "#555", display: "flex", alignItems: "center", gap: 6, cursor: "pointer" } },
            React.createElement('input', { type: "checkbox", checked: msVoirInfo, onChange: e => setMsVoirInfo(e.target.checked) }), "Alertes informatives (e-mails signalés…)"),
          React.createElement('label', { style: { fontSize: 12.5, color: "#555", display: "flex", alignItems: "center", gap: 6, cursor: "pointer" } },
            React.createElement('input', { type: "checkbox", checked: msVoirResolues, onChange: e => setMsVoirResolues(e.target.checked) }), "Alertes résolues"),
          React.createElement('span', { style: { fontSize: 12, color: "#888" } }, vues.length + " alerte" + (vues.length > 1 ? "s" : ""))
        ),
        !msLoading && vues.length === 0 && React.createElement('div', { style: { padding: 28, textAlign: "center", background: "#E9F6EE", border: "1px solid #B7E0C6", borderRadius: 10, color: "#2F855A", fontSize: 13.5, fontWeight: 600 } },
          msTenants.length === 0 ? "Aucun tenant Microsoft 365 suivi : commencez par l'onglet « Établissements »." : "✅ Aucune alerte de sécurité Microsoft 365 ouverte."),
        React.createElement('div', { style: { display: "flex", flexDirection: "column", gap: 8 } },
          vues.map(a => {
            const sm = sevM(a.severite);
            const ouverte = estOuverte(a);
            const msgs = Array.isArray(a.messages) ? a.messages : [];
            const users = Array.isArray(a.utilisateurs) ? a.utilisateurs : [];
            return React.createElement('div', { key: a.id, style: { background: ouverte ? "white" : "#FAFAFC", border: "1px solid " + (ouverte && a.severite === "high" ? "#F5B5B5" : "#E8E8F0"), borderLeft: "5px solid " + (ouverte ? sm.c : "#CBD5E0"), borderRadius: 10, padding: "12px 15px", opacity: ouverte ? 1 : 0.75 } },
              React.createElement('div', { style: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 5 } },
                pastille(sm.l, sm.c, sm.bg),
                React.createElement('span', { style: { fontSize: 13, fontWeight: 700, color: "#1a1a3e" } }, (a.hotel_id && nomHotelM(a.hotel_id)) || nomTenant(a.tenant_id)),
                a.service_source && React.createElement('span', { style: { fontSize: 11, color: "#888" } }, SRCM[a.service_source] || a.service_source),
                a.categorie && React.createElement('span', { style: { fontSize: 11, color: "#AAA" } }, "· " + a.categorie),
                React.createElement('span', { style: { marginLeft: "auto", fontSize: 11, color: "#999" } }, fmtDateHeureFr2(a.cree_le)),
                ouverte
                  ? (a.statut === "inProgress" && pastille("En cours (Microsoft)", "#2B6CB0", "#EBF4FF"))
                  : pastille("✓ Résolue" + (a.resolu_le ? " le " + fmtDateHeureFr2(a.resolu_le) : ""), "#2F855A", "#E9F6EE")
              ),
              React.createElement('div', { style: { fontSize: 13.5, fontWeight: 600, color: "#1a1a3e", marginBottom: 3, wordBreak: "break-word" } }, a.titre || "(sans titre)"),
              a.description && React.createElement('div', { style: { fontSize: 12.5, color: "#444", lineHeight: 1.5, wordBreak: "break-word", whiteSpace: "pre-wrap" } }, a.description.length > 600 ? a.description.slice(0, 600) + "…" : a.description),
              users.length > 0 && React.createElement('div', { style: { display: "flex", gap: 6, flexWrap: "wrap", marginTop: 7 } },
                users.map(u => React.createElement('span', { key: u, style: { fontSize: 11.5, color: "#555", background: "#F0F0F8", padding: "2px 8px", borderRadius: 20 } }, "👤 " + u))),
              msgs.length > 0 && React.createElement('div', { style: { marginTop: 7, display: "flex", flexDirection: "column", gap: 3 } },
                msgs.slice(0, 5).map((m, i) => React.createElement('div', { key: i, style: { fontSize: 12, color: "#555", wordBreak: "break-word" } },
                  "✉️ « " + (m.sujet || "?") + " » — de " + (m.expediteur || "?") + (m.ip_expediteur ? " (" + m.ip_expediteur + ")" : "") + " → " + (m.destinataire || "?"))),
                msgs.length > 5 && React.createElement('div', { style: { fontSize: 11.5, color: "#999" } }, "… et " + (msgs.length - 5) + " autre(s) e-mail(s)")),
              a.note && msNoteEdit?.id !== a.id && React.createElement('div', { style: { marginTop: 7, fontSize: 12, color: "#8A6D1F", background: "#FFFBEB", border: "1px solid #F0D98A", borderRadius: 7, padding: "6px 9px", whiteSpace: "pre-wrap" } }, "📝 " + a.note),
              msNoteEdit?.id === a.id && React.createElement('div', { style: { marginTop: 8 } },
                React.createElement('textarea', { value: msNoteEdit.note, onChange: e => setMsNoteEdit({ ...msNoteEdit, note: e.target.value }), rows: 2, autoFocus: true, placeholder: "Action menée (mot de passe réinitialisé, règle supprimée, faux positif…)", style: { ...inputS, resize: "vertical" } }),
                React.createElement('div', { style: { display: "flex", gap: 6, marginTop: 6 } },
                  btn("Enregistrer", msEnregistrerNote, { style: { background: G, border: "none", color: "#111", fontWeight: 600 } }),
                  btn("Annuler", () => setMsNoteEdit(null)))),
              React.createElement('div', { style: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 9 } },
                a.vu_par
                  ? React.createElement('span', { style: { fontSize: 11.5, color: "#2B6CB0", background: "#EBF4FF", padding: "3px 10px", borderRadius: 20 } }, "👤 Pris en charge par " + a.vu_par + (a.vu_le ? " — " + fmtDateHeureFr2(a.vu_le) : ""))
                  : (ouverte && btn("✋ Prendre en charge", () => msPrendreEnCharge(a), { style: { border: "1px solid " + G, color: G2, fontWeight: 600 } })),
                msNoteEdit?.id !== a.id && btn(a.note ? "✏️ Modifier la note" : "📝 Ajouter une note", () => setMsNoteEdit({ id: a.id, note: a.note || "" })),
                a.ticket_ref && btn("🎫 " + a.ticket_ref, () => ouvrirTicket(a.ticket_ref), { title: "Ouvrir le ticket créé automatiquement", style: { border: "1px solid #F5B5B5", color: "#C53030", fontWeight: 600 } }),
                a.lien_microsoft && React.createElement('a', { href: a.lien_microsoft, target: "_blank", rel: "noopener noreferrer", style: { fontSize: 12, color: "#2B6CB0", textDecoration: "none", border: "1px solid #BEE3F8", borderRadius: 7, padding: "5px 10px" } }, "Ouvrir dans Defender ↗")
              )
            );
          })
        )
      ),

      // ----- Onglet ÉTABLISSEMENTS (tenants) -----
      msTab === "tenants" && React.createElement('div', null,
        (msAjoutOuvert || (msAjout && msAjout.tenant_id) || msDomaine) && React.createElement('div', { id: "ms-ajout", style: { background: "white", border: "1px solid " + G, borderRadius: 10, padding: "14px 16px", marginBottom: 14, scrollMarginTop: 90 } },
          React.createElement('div', { style: { display: "flex", alignItems: "center", marginBottom: 8 } },
            React.createElement('div', { style: { fontSize: 13.5, fontWeight: 700, color: "#1a1a3e", flex: 1 } }, "➕ Ajouter un tenant"),
            React.createElement('button', { type: "button", onClick: () => { setMsAjoutOuvert(false); setMsDomaine(""); setMsAjout({ tenant_id: "", nom: "", hotel_id: "" }); }, "aria-label": "Fermer", style: { border: "none", background: "none", cursor: "pointer", fontSize: 16, color: "#888" } }, "×")),
          React.createElement('div', { style: { fontSize: 12, color: "#666", lineHeight: 1.6, marginBottom: 10 } },
            "1. Saisissez le domaine Microsoft 365 de l'hôtel et ouvrez le lien de consentement, connecté avec un compte administrateur global de ce tenant → « Accepter ». ",
            "2. De retour sur le portail, l'ID de locataire est rempli automatiquement (sinon : Entra → Vue d'ensemble → ID de locataire). ",
            "3. Choisissez l'établissement et cliquez sur « Ajouter »."),
          React.createElement('div', { style: { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 10 } },
            React.createElement('input', { value: msDomaine, onChange: e => setMsDomaine(e.target.value), placeholder: "Domaine de l'hôtel (ex. ic-bordeaux.com)", style: { ...inputS, width: 280 } }),
            btn("🔗 Ouvrir le lien de consentement", () => { if (!msDomaine.trim()) { setMsMsg("❌ Saisissez d'abord le domaine."); return; } window.open(lienConsent(msDomaine), "_blank", "noopener"); }, { disabled: !msDomaine.trim() }),
            btn("📋 Copier le lien", () => copier(lienConsent(msDomaine), "Lien de consentement copié : envoyez-le à l'administrateur du tenant si ce n'est pas vous."), { disabled: !msDomaine.trim() })),
          React.createElement('div', { style: { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" } },
            React.createElement('input', { value: msAjout.tenant_id, onChange: e => setMsAjout({ ...msAjout, tenant_id: e.target.value }), placeholder: "ID de locataire (GUID)", style: { ...inputS, width: 320, fontFamily: "monospace", fontSize: 12 } }),
            React.createElement('select', { value: msAjout.hotel_id, onChange: e => setMsAjout({ ...msAjout, hotel_id: e.target.value }), style: { ...inputS, width: 240 } },
              React.createElement('option', { value: "" }, "— Établissement —"),
              hotelsTries.map(h => React.createElement('option', { key: h.id, value: h.id }, h.name))),
            React.createElement('input', { value: msAjout.nom, onChange: e => setMsAjout({ ...msAjout, nom: e.target.value }), placeholder: "Libellé (facultatif)", style: { ...inputS, width: 200 } }),
            btn("Ajouter", msAjouterTenant, { style: { background: G, border: "none", color: "#111", fontWeight: 600 } }))
        ),
        msTenants.length === 0 && React.createElement('div', { style: { padding: 24, textAlign: "center", color: "#888", fontSize: 13 } }, "Aucun tenant suivi pour l'instant."),
        React.createElement('div', { style: { display: "flex", flexDirection: "column", gap: 8 } },
          cartes.slice().sort((a, b) => (enErreur(b.t) ? 1 : 0) - (enErreur(a.t) ? 1 : 0) || String(a.nom).localeCompare(String(b.nom))).map(c => {
            const t = c.t;
            const partage = c.parts.length > 0;
            const ouvT = alertesDeCarte(c, ouv);
            const hautesT = ouvT.filter(a => a.severite === "high").length;
            const err = enErreur(t);
            const lic = Array.isArray(t.licences) ? t.licences : [];
            const nomPrincipal = partage ? (t.nom || "Tenant partagé") : nomTenant(t.tenant_id);
            const autres = c.parts.filter(p => c.estTenant || p.hotel_id !== c.hotelId).map(p => nomHotelM(p.hotel_id) || "?").sort((x, y) => x.localeCompare(y));
            const manque = /missing service principal|AADSTS7000229|AADSTS700016|Consentement administrateur manquant/i.test(String(t.derniere_erreur || ""));
            const consentOk = !manque && !!t.derniere_synchro;
            const consentProvOk = !!t.consent_prov_le;
            const consentBlocOk = !!t.consent_blocage_le;
            const consentLecOk = !!t.consent_lecture_le;
            const surTous = partage ? " (commun aux " + c.parts.length + " établissements du tenant)" : "";
            return React.createElement('div', { key: c.cle, id: "ms-carte-" + c.cle, style: { scrollMarginTop: 90, background: t.actif ? "white" : "#FAFAFC", border: "1px solid " + (err ? "#F5B5B5" : "#E8E8F0"), borderLeft: "5px solid " + (!t.actif ? "#CBD5E0" : err ? "#C53030" : hautesT ? "#C53030" : ouvT.length ? "#DD6B20" : "#2F855A"), borderRadius: 10, padding: "11px 15px", opacity: t.actif ? 1 : 0.7 } },
              React.createElement('div', { style: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" } },
                React.createElement('span', { style: { fontSize: 13.5, fontWeight: 700, color: "#1a1a3e" } }, c.nom),
                partage && c.domaines && c.domaines.length > 0 && React.createElement('span', { style: { fontSize: 11.5, color: "#2B6CB0" } }, "@" + c.domaines.join(", @")),
                !partage && t.hotel_id && nomHotelM(t.hotel_id) !== t.nom && React.createElement('span', { style: { fontSize: 11.5, color: "#888" } }, "(" + t.nom + ")"),
                badgeLic("Defender", t.defender), badgeLic("Entra P1", t.entra_p1), badgeLic("Entra P2", t.entra_p2),
                ouvT.length > 0 && pastille(ouvT.length + " ouverte" + (ouvT.length > 1 ? "s" : "") + (hautesT ? " · " + hautesT + " haute" + (hautesT > 1 ? "s" : "") : ""), hautesT ? "#C53030" : "#B7791F", hautesT ? "#FDECEC" : "#FFF6E5"),
                React.createElement('span', { style: { marginLeft: "auto", fontSize: 11, color: "#999" } }, t.derniere_synchro ? "Synchro : " + fmtDateHeureFr2(t.derniere_synchro) : "En attente de première synchro")),
              React.createElement('div', { style: { fontSize: 11, color: "#AAA", marginTop: 4, fontFamily: "monospace", wordBreak: "break-all" } }, t.tenant_id + (lic.length ? "  ·  " + lic.join(", ") : "")),
              partage && React.createElement('div', { style: { marginTop: 7, fontSize: 12, color: "#2B6CB0", background: "#EBF4FF", border: "1px solid #BEE3F8", borderRadius: 7, padding: "6px 9px", display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" } },
                React.createElement('span', { style: { fontWeight: 600 } }, c.estTenant ? "🏢 Tenant principal — " + c.parts.length + " établissements rattachés :" : "🏢 Tenant partagé avec " + nomPrincipal + " (tenant principal) :"),
                React.createElement('span', { title: autres.join("\n") }, c.estTenant ? autres.join(", ") : autres.length + " autre" + (autres.length > 1 ? "s" : "") + " établissement" + (autres.length > 1 ? "s" : "") + " — " + autres.join(", ")),
                !c.estTenant && c.hotelId && c.parts.some(p => p.hotel_id === c.hotelId) && React.createElement('button', { onClick: () => msRetirerPartage(c.hotelId, c.nom), title: "Retirer cet établissement du tenant partagé", style: { marginLeft: "auto", border: "1px solid #BEE3F8", background: "white", borderRadius: 7, cursor: "pointer", color: "#888", fontSize: 11.5, padding: "2px 8px" } }, "Dissocier")),
              err && (c.principal || !partage
                ? React.createElement('div', { style: { marginTop: 7, fontSize: 12, color: "#C53030", background: "#FDECEC", border: "1px solid #F5B5B5", borderRadius: 7, padding: "6px 9px", wordBreak: "break-word" } }, "⚠️ " + t.derniere_erreur)
                : React.createElement('div', { title: t.derniere_erreur, style: { marginTop: 7, fontSize: 12, color: "#C53030", background: "#FDECEC", border: "1px solid #F5B5B5", borderRadius: 7, padding: "6px 9px" } }, "⚠️ Erreur de synchronisation sur le tenant partagé — détail sur la carte « " + nomPrincipal + " »")),
              sansApiAlertes(t)
                ? React.createElement('div', { title: t.derniere_erreur, style: { marginTop: 7, fontSize: 12, color: "#8A6D1F", background: "#FFFBEB", border: "1px solid #F0D98A", borderRadius: 7, padding: "6px 9px" } }, "ℹ️ Pas d'alertes de sécurité Microsoft sur ce tenant : aucune licence Defender (Microsoft 365 Business Premium ou Defender pour Office 365 P1/P2), Microsoft n'y active pas l'API des alertes. La lecture des licences et la création de comptes ne sont pas concernées.")
                : t.defender === false && React.createElement('div', { style: { marginTop: 7, fontSize: 12, color: "#8A6D1F", background: "#FFFBEB", border: "1px solid #F0D98A", borderRadius: 7, padding: "6px 9px" } }, "Pas de licence Defender pour Office 365 (Business Premium ou Defender P1/P2) : seules les alertes de base remontent."),
              React.createElement('div', { style: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 8 } },
                c.estTenant && React.createElement('span', { style: { fontSize: 12, color: "#666" } }, "Alertes non réparties →"),
                c.principal && React.createElement('select', { value: t.hotel_id || "", onChange: e => msMajTenant(t.tenant_id, { hotel_id: e.target.value || null }, "✅ Rattachement enregistré pour « " + t.nom + " »."), title: partage ? "Établissement qui reçoit les alertes du tenant non réparties par domaine (ex. comptes @dsihotel.fr)" : undefined, style: { padding: "5px 8px", border: "1px solid #DDD", borderRadius: 7, fontSize: 12, maxWidth: 260 } },
                  React.createElement('option', { value: "" }, "— Non rattaché (pas de ticket auto) —"),
                  hotelsTries.map(h => React.createElement('option', { key: h.id, value: h.id }, h.name))),
                React.createElement('label', { title: partage ? "Réglage du tenant" + surTous : undefined, style: { fontSize: 12, color: "#555", display: "flex", alignItems: "center", gap: 5, cursor: "pointer" } },
                  React.createElement('input', { type: "checkbox", checked: !!t.actif, onChange: e => { if (partage && !window.confirm((e.target.checked ? "Réactiver" : "Suspendre") + " la supervision du tenant partagé ? Cela s'applique aux " + c.parts.length + " établissements.")) return; msMajTenant(t.tenant_id, { actif: e.target.checked }, (e.target.checked ? "✅ Supervision réactivée" : "⏸ Supervision suspendue") + " pour « " + (partage ? "tenant partagé " + nomPrincipal : t.nom) + " »."); } }), "Supervision active"),
                React.createElement('label', { title: "Autorise la création des boîtes mail depuis les tickets « Arrivée collaborateur » (nécessite le consentement de l'app « DSI Hotel Provisioning » dans ce tenant)" + surTous, style: { fontSize: 12, color: t.provisioning_actif ? "#1F4E8C" : "#555", fontWeight: t.provisioning_actif ? 600 : 400, display: "flex", alignItems: "center", gap: 5, cursor: "pointer" } },
                  React.createElement('input', { type: "checkbox", checked: !!t.provisioning_actif, onChange: e => { if (partage && !window.confirm((e.target.checked ? "Activer" : "Désactiver") + " la création de comptes sur le tenant partagé ? Cela s'applique aux " + c.parts.length + " établissements.")) return; msMajTenant(t.tenant_id, { provisioning_actif: e.target.checked }, (e.target.checked ? "✅ Création de comptes activée" : "⏸ Création de comptes désactivée") + " pour « " + (partage ? "tenant partagé " + nomPrincipal : t.nom) + " »."); } }), "📧 Création de comptes"),
                // Consentement de l'app de supervision — un seul consentement par tenant : sur un tenant partagé, il vaut pour tous les établissements
                React.createElement('a', { href: lienConsent(t.tenant_id), target: "_blank", rel: "noopener noreferrer", title: "App « DSI Hotel – Supervision M365 » (lecture des alertes et licences). À ouvrir avec un compte administrateur global de ce tenant." + (partage ? " Un seul consentement vaut pour les " + c.parts.length + " établissements du tenant." : ""),
                  style: { fontSize: 12, textDecoration: "none", borderRadius: 7, padding: "4px 10px", fontWeight: manque ? 700 : 400, color: manque ? "white" : consentOk ? "#2F855A" : "#1F4E8C", background: manque ? "#C53030" : consentOk ? "#E9F6EE" : "white", border: "1px solid " + (manque ? "#C53030" : consentOk ? "#B7E0C6" : "#BFD5F2") } },
                  manque ? "⚠️ Consentement supervision" : consentOk ? "✓ Supervision accordée" + (partage ? " (tenant partagé)" : "") : "🔗 Consentement supervision"),
                M365_PROV_APP_ID && React.createElement('a', { href: lienConsentProv(t.tenant_id), target: "_blank", rel: "noopener noreferrer", title: "App « DSI Hotel Provisioning » (création de comptes). Avant le premier consentement, ajoutez l'ID de ce tenant dans « Allowed tenants » de l'app (Entra DSI Hotel → Authentication → Supported accounts), sinon erreur AADSTS7000119. À ouvrir avec un compte administrateur global de ce tenant." + (partage ? " Un seul consentement vaut pour les " + c.parts.length + " établissements du tenant." : ""), style: { fontSize: 12, textDecoration: "none", borderRadius: 7, padding: "4px 10px", color: consentProvOk ? "#2F855A" : "#1F4E8C", background: consentProvOk ? "#E9F6EE" : "white", border: "1px solid " + (consentProvOk ? "#B7E0C6" : "#BFD5F2") } }, (consentProvOk ? "✓ Création de comptes accordée" : "🔑 Consentement création de comptes") + (partage ? " (tenant partagé)" : "")),
                (typeof M365_BLOCAGE_APP_ID !== "undefined" && M365_BLOCAGE_APP_ID) && React.createElement('a', { href: lienConsentBlocage(t.tenant_id), target: "_blank", rel: "noopener noreferrer", title: "App « Bloquer expéditeur » (bouton 🚫 des tickets : liste de blocage Exchange). À ouvrir avec un compte administrateur global de ce tenant. Ensuite : donner à l'app le rôle Entra « Administrateur de la sécurité » dans ce tenant, et ajouter le tenant à la variable TENANTS du Worker dsi-hotel-blocage." + (partage ? " Un seul consentement vaut pour les " + c.parts.length + " établissements du tenant." : ""), style: { fontSize: 12, textDecoration: "none", borderRadius: 7, padding: "4px 10px", color: consentBlocOk ? "#2F855A" : "#1F4E8C", background: consentBlocOk ? "#E9F6EE" : "white", border: "1px solid " + (consentBlocOk ? "#B7E0C6" : "#BFD5F2") } }, (consentBlocOk ? "✓ Bloquer expéditeur accordé" : "🚫 Consentement Bloquer expéditeur") + (partage ? " (tenant partagé)" : "")),
                (typeof M365_LECTURE_APP_ID !== "undefined" && M365_LECTURE_APP_ID) && React.createElement('a', { href: lienConsentLecture(t.tenant_id), target: "_blank", rel: "noopener noreferrer", title: "App « DSI Hotel Lecture (Oscar) » : Oscar lit l'état des comptes Microsoft 365 (actif, dernier changement de mot de passe, erreurs de connexion, audit), en lecture seule. À ouvrir avec un compte administrateur global de ce tenant." + (partage ? " Un seul consentement vaut pour les " + c.parts.length + " établissements du tenant." : ""), style: { fontSize: 12, textDecoration: "none", borderRadius: 7, padding: "4px 10px", color: consentLecOk ? "#2F855A" : "#1F4E8C", background: consentLecOk ? "#E9F6EE" : "white", border: "1px solid " + (consentLecOk ? "#B7E0C6" : "#BFD5F2") } }, (consentLecOk ? "✓ Lecture Oscar accordée" : "🔎 Consentement Lecture Oscar") + (partage ? " (tenant partagé)" : "")),
                btn("Alertes" + (ouvT.length ? " (" + ouvT.length + ")" : ""), () => { setMsFiltre(c.filtre); setMsTab("alertes"); }, { style: { padding: "4px 10px" } }))
            );
          })
        )
      )
    );
  return content;
}
