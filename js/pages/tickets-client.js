// ===== Page « tickets-client » — condition dans App : page === "tickets-client" && isSupervisor =====
// Extrait de App (index.html). Les variables de App utilisées ici sont reçues dans ctx.
// Si vous utilisez une NOUVELLE variable de App dans cette page, ajoutez-la ici ET dans l'appel Page_tickets_client({...}) de app.js.
function Page_tickets_client(ctx) {
  let content = ctx.content;
  const {
    badgeValidation, closeMode, closeSel, go, loadTickets, mergeMode, mergeSel, msgsSansDoublon,
    nettoyerSignature, openTicketId, openViewer, replyBusy, replyFiles, replyNote, replyText, sendReply,
    setReplyFiles, setReplyText, ticketFiles, ticketMsgs, tickets, ticketsLoading, toggleCloseSel,
    toggleMergeSel, toggleTicket, isMobile, tcFiltre, setTcFiltre
  } = ctx;
    const statusColor = (s) => s === "closed" ? "#999" : "#2F855A";
    const statusLabel = (s) => s === "closed" ? "Fermé" : "Ouvert";
    const prioColor = (p) => ({ "Urgent": "#E53E3E", "Haute": "#DD6B20", "Moyenne": "#3182CE", "Basse": "#718096" }[p] || "#718096");

    // ===== Présentation B : liste à gauche, demande ouverte façon messagerie à droite =====
    // Titre court lisible : l'objet nettoyé (références, Fw/RE, [Demande interne]), sinon le début du message
    const titreDe = (t) => {
      let x = String(t.subject || "").replace(/\[[^\]]*\]/g, " ").replace(/^\s*((fw|fwd|tr|re|réf)\s*:\s*)+/i, "").replace(/\s+/g, " ").trim();
      if (!x) x = String(t.message || "").replace(/\s+/g, " ").trim();
      x = x.replace(/^[A-Z0-9][A-Z0-9 '&.-]{2,}\s+Demande interne\s*:\s*/, "").replace(/^Demande interne\s*:\s*/i, "").replace(/\s+Demand[ée] par\s*:.*$/i, "");
      return x.length > 90 ? x.slice(0, 88).replace(/\s+\S*$/, "") + "…" : (x || "Demande");
    };
    const fmtCourt = (d) => { try { return new Date(d).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" }); } catch (e) { return ""; } };
    const nbOuv = tickets.filter(t => t.status !== "closed").length;
    const liste = tickets.filter(t => tcFiltre === "encours" ? t.status !== "closed" : tcFiltre === "terminees" ? t.status === "closed" : true);
    const t = tickets.find(x => x.id === openTicketId) || null;
    const choisir = (id) => { if (closeMode) return toggleCloseSel(id); if (mergeMode) return toggleMergeSel(id); if (openTicketId !== id) toggleTicket(id); };
    const pill = (txt, bg, col) => React.createElement('span', { style: { fontSize: 11.5, fontWeight: 700, padding: "3px 9px", borderRadius: 10, background: bg, color: col, whiteSpace: "nowrap" } }, txt);
    const statut = (x) => x.status === "closed" ? pill("Terminée", "#E9F6EE", "#276749") : pill("En cours", "#FFF6E5", "#8A4B08");
    const filtreBtn = (k, lib) => React.createElement('button', { key: k, type: "button", onClick: () => setTcFiltre(k),
      style: { fontSize: 12, fontWeight: 700, padding: "5px 11px", borderRadius: 12, border: "none", cursor: "pointer", fontFamily: "inherit", background: tcFiltre === k ? "#14142E" : "#EEF0F5", color: tcFiltre === k ? "#E7C977" : "#5A6172" } }, lib);

    // --- Colonne de gauche : la liste ---
    const colListe = React.createElement('div', { style: { flex: "1 1 320px", minWidth: 0, background: "white", border: "1px solid #E2E4EE", borderRadius: 14, overflow: "hidden", alignSelf: "flex-start" } },
      React.createElement('div', { style: { padding: "12px 14px", display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", borderBottom: "1px solid #EEF0F5" } },
        filtreBtn("toutes", "Toutes · " + tickets.length), filtreBtn("encours", "En cours · " + nbOuv), filtreBtn("terminees", "Terminées · " + (tickets.length - nbOuv)),
        React.createElement('button', { type: "button", onClick: loadTickets, title: "Actualiser", "aria-label": "Actualiser", style: { marginLeft: "auto", border: "1px solid #DDE0EA", background: "white", borderRadius: 8, padding: "4px 9px", cursor: "pointer", fontSize: 13 } }, "🔄")),
      ticketsLoading && React.createElement('div', { style: { padding: 18, color: "#999", fontSize: 13 } }, "Chargement…"),
      !ticketsLoading && liste.length === 0 && React.createElement('div', { style: { padding: 22, color: "#888", fontSize: 13, textAlign: "center" } }, tickets.length ? "Aucune demande dans ce filtre." : "Vous n'avez pas encore de demande."),
      React.createElement('div', { style: { maxHeight: isMobile ? "none" : 640, overflowY: "auto" } },
        liste.map(x => {
          const sel = openTicketId === x.id;
          const coche = (mergeMode && mergeSel.includes(x.id)) || (closeMode && closeSel.includes(x.id));
          return React.createElement('button', { key: x.id, type: "button", onClick: () => choisir(x.id),
              style: { display: "flex", gap: 10, alignItems: "flex-start", width: "100%", textAlign: "left", padding: "13px 15px", border: "none", borderTop: "1px solid #EEF0F5", cursor: "pointer", fontFamily: "inherit", color: "#1a1a3e",
                background: coche ? (closeMode ? "#FFF5F5" : G + "18") : sel ? "#FFFBEB" : "white", boxShadow: sel ? "inset 3px 0 0 " + G : "none" } },
            (mergeMode || closeMode) && React.createElement('input', { type: "checkbox", readOnly: true, checked: coche, tabIndex: -1, style: { width: 16, height: 16, marginTop: 2, accentColor: closeMode ? "#E53E3E" : undefined } }),
            React.createElement('span', { style: { flex: 1, minWidth: 0 } },
              React.createElement('span', { style: { display: "flex", justifyContent: "space-between", gap: 8 } },
                React.createElement('b', { style: { fontSize: 13.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, titreDe(x)),
                React.createElement('span', { style: { fontSize: 11.5, color: "#5A6172", whiteSpace: "nowrap" } }, fmtCourt(x.created_at))),
              React.createElement('span', { style: { display: "flex", gap: 6, alignItems: "center", marginTop: 5, fontSize: 12, color: "#5A6172", flexWrap: "wrap" } },
                x.category && React.createElement('span', null, x.category), x.category && "·", x.status === "closed" ? "Terminée" : React.createElement('span', { style: { color: "#8A4B08", fontWeight: 600 } }, "En cours"),
                badgeValidation(x.reference))));
        })));

    // --- Colonne de droite : la demande ouverte ---
    const msgs = t ? msgsSansDoublon(ticketMsgs[t.id] || [], t).slice().reverse() : [];
    const bulle = (cle, auteur, date, corps, admin, extra) => React.createElement('div', { key: cle, style: { alignSelf: admin ? "flex-start" : "flex-end", maxWidth: "82%", background: admin ? "#14142E" : "#F4F5F9", color: admin ? "white" : "#1a1a3e", border: admin ? "none" : "1px solid #E2E4EE", borderRadius: 14, padding: "11px 14px" } },
      React.createElement('div', { style: { fontSize: 11.5, fontWeight: 600, color: admin ? "#E7C977" : "#5A6172", marginBottom: 4 } }, auteur + (date ? " · " + new Date(date).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "")),
      extra, corps);
    const colDetail = !t
      ? React.createElement('div', { style: { flex: "999 1 520px", minWidth: 0, background: "white", border: "1px dashed #DDE0EA", borderRadius: 14, padding: 40, textAlign: "center", color: "#888", fontSize: 14, alignSelf: "flex-start" } },
          tickets.length ? "Choisissez une demande dans la liste pour voir les échanges avec le support." : "Vos demandes apparaîtront ici.")
      : React.createElement('div', { style: { flex: "999 1 520px", minWidth: 0, background: "white", border: "1px solid #E2E4EE", borderRadius: 14, display: "flex", flexDirection: "column", alignSelf: "flex-start" } },
          React.createElement('div', { style: { padding: "16px 20px", borderBottom: "1px solid #EEF0F5", display: "flex", gap: 10, alignItems: "flex-start", flexWrap: "wrap" } },
            isMobile && React.createElement('button', { type: "button", onClick: () => toggleTicket(t.id), style: { flexBasis: "100%", textAlign: "left", background: "none", border: "none", color: G2, fontSize: 13, fontWeight: 600, padding: 0, cursor: "pointer" } }, "← Toutes mes demandes"),
            React.createElement('div', { style: { flex: "1 1 280px", minWidth: 0 } },
              React.createElement('div', { style: { fontSize: 12, color: "#5A6172" } }, [t.reference && "Réf. " + t.reference, t.category, "envoyée le " + new Date(t.created_at).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })].filter(Boolean).join(" · ")),
              React.createElement('h2', { style: { margin: "4px 0 0", fontSize: isMobile ? 18 : 20, fontWeight: 800, color: "#1a1a3e", lineHeight: 1.3 } }, titreDe(t))),
            React.createElement('div', { style: { display: "flex", gap: 6, alignItems: "center" } }, badgeValidation(t.reference), statut(t))),
          React.createElement('div', { style: { padding: "18px 20px", display: "flex", flexDirection: "column", gap: 12 } },
            // La demande d'origine
            bulle("dem", "Vous", t.created_at,
              React.createElement('div', { style: { fontSize: 13.5, lineHeight: 1.55, whiteSpace: "pre-wrap" } }, nettoyerSignature(t.message)), false,
              (() => { const prem = (ticketMsgs[t.id] || [])[0]; return prem && (prem.destinataires || prem.cc) ? React.createElement('div', { style: { fontSize: 11, color: "#888", marginBottom: 4 } }, [prem.destinataires && "À : " + prem.destinataires, prem.cc && "Cc : " + prem.cc].filter(Boolean).join(" · ")) : null; })()),
            React.createElement(FileList, { files: (ticketFiles[t.id] || []).filter(f => !f.message_id), title: "📎 VOS PIÈCES JOINTES", onOpenImage: openViewer }),
            msgs.length === 0 && React.createElement('div', { style: { fontSize: 13, color: "#888", fontStyle: "italic" } }, t.status === "closed" ? "Aucun message supplémentaire." : "Pas encore de réponse. Notre équipe traite votre demande."),
            msgs.map(m => {
              const admin = m.sender_role === "admin";
              return bulle(m.id, admin ? "Support DSI Hotel" : "Vous", m.created_at,
                React.createElement(React.Fragment, null,
                  m.body_html ? React.createElement(RichHtml, { html: m.body_html, style: { fontSize: 13.5, color: admin ? "white" : "#1a1a3e", lineHeight: 1.6 } }) : React.createElement('div', { style: { fontSize: 13.5, whiteSpace: "pre-wrap", lineHeight: 1.55 } }, nettoyerSignature(m.body)),
                  React.createElement(FileList, { files: (ticketFiles[t.id] || []).filter(f => f.message_id === m.id && !(m.body_html && m.body_html.includes(f.file_url))), onOpenImage: openViewer }),
                  admin && !/^(Sauvegarde relancée|📞 Appel reçu)/.test(String(m.body || "")) && React.createElement('div', { style: { marginTop: 8, background: "white", borderRadius: 8, padding: 6 } }, React.createElement(SignatureBlock, { key: "sig" }))),
                admin,
                (m.destinataires || m.cc) ? React.createElement('div', { style: { fontSize: 11, color: admin ? "#C9C9DC" : "#888", marginBottom: 4 } }, [m.destinataires && "À : " + m.destinataires, m.cc && "Cc : " + m.cc].filter(Boolean).join(" · ")) : null);
            })),
          t.status !== "closed"
            ? React.createElement('div', { style: { padding: "14px 20px", borderTop: "1px solid #EEF0F5", display: "flex", flexDirection: "column", gap: 8 } },
                React.createElement('textarea', { value: replyText, onChange: e => setReplyText(e.target.value), placeholder: "Répondre au support…", "aria-label": "Votre message", style: { width: "100%", minHeight: 70, padding: "10px 12px", border: "1px solid #DDE0EA", borderRadius: 10, fontSize: 13.5, resize: "vertical", fontFamily: "inherit", boxSizing: "border-box" } }),
                replyFiles.length > 0 && React.createElement('div', { style: { display: "flex", flexDirection: "column", gap: 5 } },
                  replyFiles.map((f, i) => React.createElement('div', { key: i, style: { display: "flex", alignItems: "center", gap: 7, background: "#F8F9FC", border: "1px solid #E8E8F0", borderRadius: 6, padding: "5px 9px", fontSize: 11.5 } },
                    React.createElement('span', { style: { flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, "📎 " + f.name),
                    React.createElement('span', { style: { color: "#AAA" } }, f.size ? Math.round(f.size / 1024) + " Ko" : ""),
                    React.createElement('button', { type: "button", "aria-label": "Retirer " + f.name, onClick: () => setReplyFiles(prev => prev.filter((_, idx) => idx !== i)), style: { background: "none", border: "none", color: "#E53E3E", cursor: "pointer", fontSize: 12 } }, "✕")))),
                replyNote && React.createElement('div', { style: { fontSize: 12, color: replyNote.startsWith("Erreur") ? "#C53030" : "#2F855A" } }, replyNote),
                React.createElement('div', { style: { display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" } },
                  React.createElement('label', { style: { fontSize: 12.5, color: G2, fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6 } }, "📎 Joindre des fichiers",
                    React.createElement('input', { type: "file", multiple: true, accept: ".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.gif,.webp", onChange: e => setReplyFiles(prev => [...prev, ...Array.from(e.target.files)]), style: { display: "none" } })),
                  React.createElement('button', { type: "button", onClick: () => sendReply(t), disabled: replyBusy, style: { marginLeft: "auto", height: 40, padding: "0 18px", borderRadius: 9, border: "none", background: "#14142E", color: "#E7C977", fontSize: 13.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", opacity: replyBusy ? 0.6 : 1 } }, replyBusy ? "Envoi…" : "Envoyer")))
            : React.createElement('div', { style: { padding: "14px 20px", borderTop: "1px solid #EEF0F5", fontSize: 12.5, color: "#888", textAlign: "center" } }, "Cette demande est terminée. Pour un nouveau besoin, créez une nouvelle demande."));

    content = React.createElement('div', null,
      React.createElement('div', { style: { display: "flex", alignItems: "center", gap: 12, marginBottom: 16, flexWrap: "wrap" } },
        React.createElement('div', { style: { fontSize: 13, color: "#5A6172", flex: "1 1 300px" } }, "Vos demandes au support DSI Hotel et les réponses de notre équipe."),
        React.createElement('a', { href: lienPage("contact"), onClick: (e) => { if (clicNouvelOnglet(e)) return; e.preventDefault(); go("contact"); },
          style: { height: 40, padding: "0 16px", borderRadius: 10, background: G, color: "#14142E", fontWeight: 700, fontSize: 13.5, textDecoration: "none", display: "inline-flex", alignItems: "center" } }, "+ Nouvelle demande")),
      React.createElement('div', { style: { display: "flex", gap: 18, flexWrap: "wrap", alignItems: "flex-start" } },
        // Sur mobile : la liste, ou la demande ouverte (avec un retour)
        (!isMobile || !t) && colListe,
        (!isMobile || t) && colDetail));
  return content;
}
