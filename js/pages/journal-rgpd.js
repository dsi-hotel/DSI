// ===== Page « journal-rgpd » — réservée au super-admin (condition dans app.js) =====
// Consultation du journal RGPD : lit la table Supabase public.audit_log (lecture seule,
// protégée par la RLS « admin / super-admin »). Filtres email / hôtel / action,
// pagination « Charger plus », détails (jsonb) dépliables au clic.
function Page_journal_rgpd(ctx) {
  const { hotels, isMobile } = ctx;
  return React.createElement(JournalRgpd, { hotels: hotels || [], isMobile });
}

function JournalRgpd({ hotels, isMobile }) {
  const PAGE = 200;
  const [rows, setRows] = React.useState([]);
  const [loading, setLoading] = React.useState(false);
  const [erreur, setErreur] = React.useState(null);
  const [fin, setFin] = React.useState(false);
  const [email, setEmail] = React.useState("");
  const [hotelId, setHotelId] = React.useState("");
  const [action, setAction] = React.useState("");
  const [ouvert, setOuvert] = React.useState(null);

  const nomHotelDe = (id) => { if (!id) return "\u2014"; const h = hotels.find(x => x.id === id); return h ? h.name : "?"; };

  const fmt = (iso) => {
    if (!iso) return "\u2014";
    try { return new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }); }
    catch (e) { return String(iso); }
  };

  // Libellés et couleurs par type d'action
  const ACT = {
    create:   { label: "Cr\u00e9ation",       bg: "#DEF7E6", fg: "#2F855A" },
    update:   { label: "Modification",    bg: "#E6F0FB", fg: "#2B6CB0" },
    delete:   { label: "Suppression",     bg: "#FDE2E1", fg: "#C53030" },
    read:     { label: "Consultation",    bg: "#EDEDF2", fg: "#555" },
    export:   { label: "Export",          bg: "#FEF0DA", fg: "#B7791F" },
    login:    { label: "Connexion",       bg: "#D7F5EF", fg: "#2C7A7B" },
    logout:   { label: "D\u00e9connexion",     bg: "#EDEDF2", fg: "#555" },
    security: { label: "S\u00e9curit\u00e9",        bg: "#EAE4FB", fg: "#6B46C1" },
  };
  const actCfg = (a) => ACT[a] || { label: a || "\u2014", bg: "#EDEDF2", fg: "#555" };

  const charger = async (from) => {
    setLoading(true); setErreur(null);
    let q = sb.from("audit_log")
      .select("id,occurred_at,actor_email,actor_role,action,resource_type,resource_ref,hotel_id,ip,user_agent,details")
      .order("occurred_at", { ascending: false }).order("id", { ascending: false })
      .range(from, from + PAGE - 1);
    const em = email.trim();
    if (em) q = q.ilike("actor_email", "%" + em + "%");
    if (hotelId) q = q.eq("hotel_id", hotelId);
    if (action) q = q.eq("action", action);
    const { data, error } = await q;
    if (error) { setErreur(error.message || "Erreur de lecture du journal"); setLoading(false); return; }
    const lot = data || [];
    setRows(from === 0 ? lot : (prev) => prev.concat(lot));
    setFin(lot.length < PAGE);
    setLoading(false);
  };

  React.useEffect(() => { charger(0); }, []); // chargement initial

  const rechercher = () => { setOuvert(null); charger(0); };
  const reinitialiser = () => { setEmail(""); setHotelId(""); setAction(""); setOuvert(null); setTimeout(() => charger(0), 0); };

  const selS = { padding: "0 12px", minHeight: 40, border: "1px solid #DADCE8", borderRadius: 10, fontSize: 13, background: "white", fontFamily: "inherit", color: "#1a1a3e", boxSizing: "border-box" };
  const e = React.createElement;

  // Présentation lisible d'une ligne
  const TYPES = { client_hotel: "Établissement client", hotel: "Établissement", profile: "Compte", compte: "Compte", ticket: "Ticket", export: "Export", test: "Test", m365: "Microsoft 365", ad: "Active Directory", cle: "Clé", bitlocker: "Clé BitLocker" };
  const VERBE = { create: "a créé", update: "a modifié", delete: "a supprimé", read: "a consulté", export: "a exporté", login: "s'est connecté", logout: "s'est déconnecté", security: "— événement sécurité :" };
  const DOT = { create: "#2F855A", update: "#2B6CB0", delete: "#C53030", read: "#8A90B0", export: "#B7791F", login: "#2C7A7B", logout: "#8A90B0", security: "#6B46C1" };
  const qui = (l) => l.actor_email ? (l.actor_email.split("@")[0].split(/[._-]/).filter(Boolean).map(x => x[0].toUpperCase() + x.slice(1)).join(" ")) : (l.actor_role === "system" ? "Oscar (système)" : "Inconnu");
  const typeLib = (t) => TYPES[t] || (t ? t.replace(/_/g, " ") : "");
  const phrase = (l) => {
    if (l.action === "login" || l.action === "logout") return qui(l) + " " + VERBE[l.action];
    const ART = { client_hotel: "l'établissement", hotel: "l'établissement", profile: "le compte", compte: "le compte", ticket: "le ticket", export: "l'export", test: "le test", cle: "la clé", bitlocker: "la clé BitLocker" };
    const objet = ART[l.resource_type] || (typeLib(l.resource_type) ? typeLib(l.resource_type).toLowerCase() : "");
    return qui(l) + " " + (VERBE[l.action] || l.action || "") + " " + (objet ? objet + " " : "") + (l.resource_ref || "");
  };
  const fmtLong = (iso) => { try { return new Date(iso).toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" }); } catch (x) { return fmt(iso); } };
  const fmtCourt = (iso) => { try { return new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); } catch (x) { return fmt(iso); } };
  const detailsTexte = (d) => {
    if (!d || typeof d !== "object") return null;
    const k = Object.keys(d); if (!k.length) return null;
    return k.map(x => x.replace(/_/g, " ") + " : " + (typeof d[x] === "object" ? JSON.stringify(d[x]) : String(d[x]))).join("\n");
  };

  const sel = rows.find(r => r.id === ouvert) || rows[0] || null;

  const exporterCsv = () => {
    const esc = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
    const lignes = [["Date", "Acteur", "Rôle", "Action", "Type", "Ressource", "Hôtel", "IP", "Détails"].map(esc).join(";")]
      .concat(rows.map(l => [fmt(l.occurred_at), l.actor_email || l.actor_role, l.actor_role, actCfg(l.action).label, typeLib(l.resource_type), l.resource_ref, l.hotel_id ? nomHotelDe(l.hotel_id) : "", l.ip, l.details ? JSON.stringify(l.details) : ""].map(esc).join(";")));
    const blob = new Blob(["\ufeff" + lignes.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "journal-rgpd-" + new Date().toISOString().slice(0, 10) + ".csv"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const copierRapport = (l) => {
    const t = fmtLong(l.occurred_at) + " — " + phrase(l) + "\nActeur : " + (l.actor_email || l.actor_role || "—") + " (" + (l.actor_role || "—") + ")" +
      "\nAction : " + actCfg(l.action).label + "\nRessource : " + (typeLib(l.resource_type) || "—") + " · " + (l.resource_ref || "—") +
      "\nHôtel : " + (l.hotel_id ? nomHotelDe(l.hotel_id) : "—") + "\nAdresse IP : " + (l.ip || "—") + (detailsTexte(l.details) ? "\nDétails : " + detailsTexte(l.details).replace(/\n/g, " · ") : "");
    try { navigator.clipboard.writeText(t); } catch (x) {}
  };
  const voirActeur = (l) => { if (!l.actor_email) return; setEmail(l.actor_email); setOuvert(null); setTimeout(() => charger(0), 0); };

  const champ = (lib, val) => e('div', { style: { minWidth: 0 } },
    e('div', { style: { fontSize: 11, color: "#5A6080", letterSpacing: ".04em", textTransform: "uppercase" } }, lib),
    e('div', { style: { marginTop: 3, fontSize: 13.5, color: "#1a1a3e", wordBreak: "break-word" } }, val || "—"));
  const btnS = { minHeight: 40, padding: "0 16px", border: "1px solid #DADCE8", background: "white", borderRadius: 10, fontSize: 13, fontWeight: 600, color: "#1a1a3e", cursor: "pointer", fontFamily: "inherit" };

  // Fiche détaillée de l'événement choisi
  const fiche = sel && (() => {
    const ac = actCfg(sel.action), dt = detailsTexte(sel.details);
    return e('div', { style: { flex: "1 1 420px", minWidth: 0, background: "white", borderRadius: 14, border: "1px solid #ECEEF5", boxShadow: "0 4px 14px rgba(26,26,62,.05)", padding: isMobile ? 16 : 24, display: "flex", flexDirection: "column", gap: 16, boxSizing: "border-box" } },
      e('div', { style: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } },
        e('span', { style: { fontSize: 12, fontWeight: 700, color: ac.fg, background: ac.bg, padding: "4px 11px", borderRadius: 12 } }, ac.label),
        e('span', { style: { fontSize: 13, color: "#5A6080" } }, fmtLong(sel.occurred_at))),
      e('div', { style: { fontSize: isMobile ? 17 : 20, fontWeight: 800, color: "#1a1a3e", lineHeight: 1.3 } }, phrase(sel)),
      e('div', { style: { display: "grid", gridTemplateColumns: "repeat(" + (isMobile ? 1 : 2) + ", minmax(0, 1fr))", gap: "14px 24px" } },
        champ("Acteur", sel.actor_email || (sel.actor_role === "system" ? "Oscar (système)" : null)),
        champ("Rôle", sel.actor_role === "admin" ? "Administrateur DSI" : sel.actor_role === "system" ? "Système" : sel.actor_role),
        champ("Ressource", (typeLib(sel.resource_type) || "—") + (sel.resource_ref ? " · " + sel.resource_ref : "")),
        champ("Hôtel", sel.hotel_id ? nomHotelDe(sel.hotel_id) : null),
        champ("Adresse IP", sel.ip),
        champ("Navigateur", sel.user_agent)),
      dt && e('div', null,
        e('div', { style: { fontSize: 11, color: "#5A6080", letterSpacing: ".04em", textTransform: "uppercase", marginBottom: 6 } }, "Détails"),
        e('div', { style: { background: "#F7F8FC", border: "1px solid #E8E9F2", borderRadius: 10, padding: "11px 14px", fontSize: 13, color: "#1a1a3e", whiteSpace: "pre-wrap", wordBreak: "break-word" } }, dt)),
      e('div', { style: { display: "flex", gap: 10, flexWrap: "wrap", marginTop: "auto" } },
        sel.actor_email && e('button', { type: "button", onClick: () => voirActeur(sel), style: btnS }, "Voir tous les événements de " + qui(sel)),
        e('button', { type: "button", onClick: () => copierRapport(sel), style: btnS }, "📋 Copier pour un rapport")));
  })();

  // Liste des événements
  const liste = e('div', { style: { flex: isMobile ? "1 1 auto" : "0 0 400px", minWidth: 0, background: "white", borderRadius: 14, border: "1px solid #ECEEF5", boxShadow: "0 4px 14px rgba(26,26,62,.05)", overflow: "hidden", alignSelf: "flex-start", width: isMobile ? "100%" : undefined } },
    e('div', { style: { padding: "12px 16px", fontSize: 12, color: "#5A6080", borderBottom: "1px solid #F0F1F6" } }, rows.length + " événement" + (rows.length > 1 ? "s" : "") + (fin ? "" : " (les plus récents)")),
    e('div', { style: { maxHeight: isMobile ? 420 : 640, overflowY: "auto" } },
      rows.map((l, i) => {
        const actif = sel && sel.id === l.id;
        return e('button', { key: l.id || i, type: "button", onClick: () => setOuvert(l.id),
          style: { width: "100%", textAlign: "left", display: "flex", gap: 12, padding: actif ? "13px 16px" : "13px 16px 13px 20px", border: 0, borderLeft: actif ? "4px solid " + G : "0", background: actif ? "#FBF7EA" : "white", borderBottom: "1px solid #F0F1F6", cursor: "pointer", fontFamily: "inherit", color: "#1a1a3e" } },
          e('span', { style: { width: 10, height: 10, borderRadius: 5, background: DOT[l.action] || "#8A90B0", marginTop: 5, flexShrink: 0 } }),
          e('span', { style: { flex: 1, minWidth: 0 } },
            e('b', { style: { display: "block", fontSize: 13.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, actCfg(l.action).label + " · " + (l.resource_ref || typeLib(l.resource_type) || "—")),
            e('span', { style: { display: "block", fontSize: 12, color: "#5A6080", marginTop: 2 } }, qui(l) + " · " + fmtCourt(l.occurred_at) + (l.hotel_id ? " · " + nomHotelDe(l.hotel_id) : ""))));
      }),
      loading && e('div', { style: { padding: 18, color: "#777", fontSize: 13, textAlign: "center" } }, "Chargement du journal…"),
      !loading && rows.length === 0 && e('div', { style: { padding: 26, textAlign: "center", color: "#777", fontSize: 13 } }, "Aucune entrée dans le journal pour ces critères."),
      !fin && rows.length > 0 && e('div', { style: { padding: 12, textAlign: "center" } },
        e('button', { type: "button", onClick: () => charger(rows.length), disabled: loading, style: { ...btnS, minHeight: 36 } }, loading ? "Chargement…" : "Charger plus"))));

  return e('div', null,
    // En-tête + filtres
    e('div', { style: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 6 } },
      e('div', { style: { flex: "1 1 220px", minWidth: 0 } },
        e('div', { style: { fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", color: "#8A6D1F" } }, "ARTICLE 32 · ÉCRITURE SEULE · CONSERVÉ 12 MOIS"),
        e('div', { style: { fontSize: 13, color: "#5A6080", marginTop: 2 } }, "Accès et opérations sur les données personnelles : comptes, exports, clés, provisioning AD / Microsoft 365…")),
      e('button', { type: "button", onClick: exporterCsv, disabled: !rows.length, style: btnS }, "⬇ Exporter (CSV)")),
    e('div', { style: { display: "flex", gap: 8, margin: "12px 0 16px", flexWrap: "wrap" } },
      e('input', { value: email, onChange: ev => setEmail(ev.target.value), onKeyDown: ev => ev.key === "Enter" && rechercher(), placeholder: "Rechercher une personne (email)…", "aria-label": "Rechercher une personne", style: { flex: "1 1 220px", ...selS } }),
      e('select', { value: hotelId, onChange: ev => setHotelId(ev.target.value), "aria-label": "Hôtel", style: { ...selS, maxWidth: 230 } },
        e('option', { value: "" }, "Tous les hôtels"),
        [...hotels].sort((a, b) => (a.name || "").localeCompare(b.name || "", "fr")).map(h => e('option', { key: h.id, value: h.id }, h.name))),
      e('select', { value: action, onChange: ev => setAction(ev.target.value), "aria-label": "Action", style: { ...selS, maxWidth: 190 } },
        e('option', { value: "" }, "Toutes les actions"),
        ["create", "update", "delete", "read", "export", "login", "security"].map(a => e('option', { key: a, value: a }, actCfg(a).label))),
      e('button', { type: "button", onClick: rechercher, style: { ...selS, background: G, border: "none", color: "#14142E", fontWeight: 700, cursor: "pointer", padding: "0 18px" } }, "Rechercher"),
      (email || hotelId || action) && e('button', { type: "button", onClick: reinitialiser, style: { ...selS, cursor: "pointer" } }, "Réinitialiser")),
    erreur && e('div', { style: { background: "#FDE2E1", border: "1px solid #FBB6B0", color: "#C53030", borderRadius: 10, padding: "10px 14px", fontSize: 13, marginBottom: 14 } }, erreur),
    // Liste + fiche
    e('div', { style: { display: "flex", gap: 16, alignItems: "stretch", flexDirection: isMobile ? "column" : "row" } },
      isMobile ? [fiche && e('div', { key: "f" }, fiche), e('div', { key: "l" }, liste)] : [e(React.Fragment, { key: "l" }, liste), fiche && e(React.Fragment, { key: "f" }, fiche)]));
}
