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
      .select("id,occurred_at,actor_email,actor_role,action,resource_type,resource_ref,hotel_id,ip,details")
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

  const selS = { padding: "8px 10px", border: "1px solid #DDD", borderRadius: 7, fontSize: 13, background: "white", fontFamily: "inherit" };

  return React.createElement('div', null,
    // Bandeau d'information
    React.createElement('div', { style: { background: "#EBF8FF", border: "1px solid #BEE3F8", borderRadius: 8, padding: "10px 14px", fontSize: 12, color: "#2B6CB0", marginBottom: 14, lineHeight: 1.6 } },
      "Journal RGPD (article 32) : trace des acc\u00e8s et op\u00e9rations sur les donn\u00e9es personnelles (comptes, exports, cl\u00e9s, provisioning AD / Microsoft 365\u2026). En \u00e9criture seule et conserv\u00e9 12 mois. Cliquez une ligne pour voir le d\u00e9tail."
    ),

    // Barre de filtres
    React.createElement('div', { style: { display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap" } },
      React.createElement('input', { value: email, onChange: e => setEmail(e.target.value), onKeyDown: e => e.key === "Enter" && rechercher(), placeholder: "Filtrer par email de l'acteur\u2026", style: { flex: 1, minWidth: 180, ...selS } }),
      React.createElement('select', { value: hotelId, onChange: e => setHotelId(e.target.value), style: { ...selS, maxWidth: 220 } },
        React.createElement('option', { value: "" }, "Tous les h\u00f4tels"),
        [...hotels].sort((a, b) => (a.name || "").localeCompare(b.name || "", "fr")).map(h => React.createElement('option', { key: h.id, value: h.id }, h.name))
      ),
      React.createElement('select', { value: action, onChange: e => setAction(e.target.value), style: { ...selS, maxWidth: 170 } },
        React.createElement('option', { value: "" }, "Toutes les actions"),
        ["create", "update", "delete", "read", "export", "login", "security"].map(a => React.createElement('option', { key: a, value: a }, actCfg(a).label))
      ),
      React.createElement('button', { onClick: rechercher, style: { background: G, border: "none", color: "#111", borderRadius: 7, fontSize: 13, fontWeight: 500, cursor: "pointer", padding: "8px 16px" } }, "Rechercher"),
      (email || hotelId || action) && React.createElement('button', { onClick: reinitialiser, style: { background: "none", border: "1px solid #DDD", color: "#555", borderRadius: 7, fontSize: 13, cursor: "pointer", padding: "8px 14px" } }, "R\u00e9initialiser")
    ),

    erreur && React.createElement('div', { style: { background: "#FDE2E1", border: "1px solid #FBB6B0", color: "#C53030", borderRadius: 8, padding: "10px 14px", fontSize: 13, marginBottom: 14 } }, erreur),

    // Tableau
    React.createElement('div', { style: { background: "white", borderRadius: 10, border: "1px solid #E8E8F0", overflow: "hidden" } },
      // En-tête (desktop seulement)
      !isMobile && React.createElement('div', { style: { display: "grid", gridTemplateColumns: "150px 1fr 130px 1.4fr 150px", gap: 0, padding: "10px 14px", background: "#F7F7FB", borderBottom: "1px solid #E8E8F0", fontSize: 11, fontWeight: 600, color: "#777", textTransform: "uppercase", letterSpacing: ".4px" } },
        React.createElement('div', null, "Date / heure"),
        React.createElement('div', null, "Acteur"),
        React.createElement('div', null, "Action"),
        React.createElement('div', null, "Ressource"),
        React.createElement('div', null, "H\u00f4tel")
      ),

      rows.map((l, i) => {
        const ac = actCfg(l.action);
        const estOuvert = ouvert === l.id;
        const aDetails = l.details && Object.keys(l.details).length > 0;
        return React.createElement('div', { key: l.id || i, style: { borderBottom: i < rows.length - 1 ? "1px solid #F0F0F4" : "none" } },
          React.createElement('div', {
            onClick: () => setOuvert(estOuvert ? null : l.id),
            style: {
              display: "grid",
              gridTemplateColumns: isMobile ? "1fr auto" : "150px 1fr 130px 1.4fr 150px",
              gap: isMobile ? 6 : 0, padding: "11px 14px", fontSize: 13, alignItems: "center", cursor: "pointer"
            }
          },
            // Date
            React.createElement('div', { style: { color: "#666", fontSize: 12, order: isMobile ? 2 : 0, textAlign: isMobile ? "right" : "left" } }, fmt(l.occurred_at)),
            // Acteur
            React.createElement('div', { style: { minWidth: 0, order: isMobile ? 1 : 0 } },
              React.createElement('div', { style: { color: "#1a1a3e", fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, l.actor_email || (l.actor_role === "system" ? "Syst\u00e8me (Oscar)" : "\u2014")),
              l.actor_role && React.createElement('span', { style: { fontSize: 11, color: "#999" } }, l.actor_role)
            ),
            // Action
            React.createElement('div', { style: { order: isMobile ? 3 : 0 } },
              React.createElement('span', { style: { display: "inline-block", background: ac.bg, color: ac.fg, fontSize: 11, fontWeight: 600, padding: "3px 9px", borderRadius: 20 } }, ac.label)
            ),
            // Ressource
            React.createElement('div', { style: { minWidth: 0, order: isMobile ? 4 : 0, color: "#444", gridColumn: isMobile ? "1 / -1" : "auto" } },
              React.createElement('span', { style: { color: "#888", fontSize: 12 } }, (l.resource_type || "") + (l.resource_ref ? " : " : "")),
              React.createElement('span', { style: { overflow: "hidden", textOverflow: "ellipsis" } }, l.resource_ref || "")
            ),
            // Hôtel
            React.createElement('div', { style: { order: isMobile ? 5 : 0, color: "#666", fontSize: 12, gridColumn: isMobile ? "1 / -1" : "auto" } }, nomHotelDe(l.hotel_id))
          ),
          // Détails dépliés
          estOuvert && React.createElement('div', { style: { padding: "0 14px 12px", fontSize: 12, color: "#555" } },
            React.createElement('div', { style: { background: "#F7F7FB", border: "1px solid #ECECF3", borderRadius: 8, padding: "10px 12px" } },
              React.createElement('div', { style: { marginBottom: aDetails ? 8 : 0 } },
                l.ip && React.createElement('span', { style: { marginRight: 16 } }, "IP : ", React.createElement('b', null, l.ip)),
                React.createElement('span', null, "R\u00e9f\u00e9rence : ", React.createElement('b', null, l.resource_ref || "\u2014"))
              ),
              aDetails && React.createElement('pre', { style: { margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-word", fontFamily: "ui-monospace, Menlo, monospace", fontSize: 11.5, color: "#444" } }, JSON.stringify(l.details, null, 2))
            )
          )
        );
      }),

      loading && React.createElement('div', { style: { padding: 20, color: "#999", fontSize: 13, textAlign: "center" } }, "Chargement du journal\u2026"),
      !loading && rows.length === 0 && React.createElement('div', { style: { padding: 28, textAlign: "center", color: "#999", fontSize: 13 } }, "Aucune entr\u00e9e dans le journal pour ces crit\u00e8res.")
    ),

    // Charger plus
    !fin && rows.length > 0 && React.createElement('div', { style: { textAlign: "center", marginTop: 14 } },
      React.createElement('button', { onClick: () => charger(rows.length), disabled: loading, style: { background: "white", border: "1px solid #DDD", color: "#444", borderRadius: 7, fontSize: 13, cursor: loading ? "default" : "pointer", padding: "9px 20px" } }, loading ? "Chargement\u2026" : "Charger plus")
    )
  );
}
