// ===== Page « templates » — condition dans App : page === "templates" && (isSupervisor || isAdmin || !!myHotelId) =====
// Extrait de App (index.html). Les variables de App utilisées ici sont reçues dans ctx.
// Si vous utilisez une NOUVELLE variable de App dans cette page, ajoutez-la ici ET dans l'appel Page_templates({...}) de app.js.
function Page_templates(ctx) {
  let content = ctx.content;
  const {
    TEMPLATES, champVisible, creneauxPris, isMobile, ouvrirTemplate, setTplActif, setTplDemandeur,
    setTplValues, soumettreTemplate, tplActif, tplDemandeur, tplError, tplOk, tplSending, tplValues,
    tplChoix, setTplChoix, setPage, isAdmin
  } = ctx;
    const inputStyle = { width: "100%", padding: "10px 12px", border: "1px solid #DDD", borderRadius: 7, fontSize: 13, outline: "none", fontFamily: "inherit", boxSizing: "border-box" };
    const labelStyle = { display: "block", fontSize: 12, fontWeight: 500, color: "#444", marginBottom: 5 };

    if (!tplActif) {
      // ===== Présentation B : question guidée « Que souhaitez-vous faire ? » + encadré « À préparer » =====
      const LIBELLES = {
        arrivee: ["Une personne arrive dans l'hôtel", "Créer ses accès réseau, ses codes et sa boîte mail"],
        creationmail: ["Une adresse mail à créer", "Boîte nominative, boîte partagée ou adresse supplémentaire"],
        suppression: ["Une personne quitte l'hôtel", "Désactiver ou supprimer son compte"],
        modifmail: ["Un compte ou un mot de passe à changer", "Messagerie, session Windows, nom affiché"],
        mfa: ["Un nouveau téléphone pour la double authentification", "Changer le numéro qui reçoit les codes de connexion de la boîte mail"],
        installation: ["Un programme à installer", "Sur un ou plusieurs ordinateurs, au créneau souhaité"],
      };
      // Délai d'après la priorité de la demande (grille de priorités du support)
      const DELAIS = { Urgente: "action immédiate", Urgent: "action immédiate", Haute: "sous 2 h", Moyenne: "sous 24 h", Basse: "sous 48 h" };
      const choisi = TEMPLATES.find(t => t.key === tplChoix) || TEMPLATES[0];
      const aPreparer = (tpl) => (tpl.champs || []).filter(c => c.req && c.type !== "validation" && !c.showIf && !c.showIfEquals && !c.showIfNotEquals && !c.showIfIncludes && c.type !== "radio")
        .map(c => c.label.replace(/\s*\([^()]*\)\s*$/, ""));
      const avecValidation = (tpl) => (tpl.champs || []).some(c => c.type === "validation");
      const delaiDe = (tpl) => tpl.key === "installation" ? "au créneau choisi" : (DELAIS[tpl.prio] || null);
      const lib = (tpl) => LIBELLES[tpl.key] || [tpl.titre, tpl.desc];
      const prep = aPreparer(choisi);
      content = React.createElement('div', { style: { display: "flex", gap: 28, flexWrap: "wrap", alignItems: "flex-start", maxWidth: 1180 } },
        React.createElement('div', { style: { flex: "999 1 520px", minWidth: 0, display: "flex", flexDirection: "column", gap: 12 } },
          React.createElement('div', { style: { fontSize: 12.5, fontWeight: 700, color: G2, letterSpacing: ".06em", textTransform: "uppercase" } }, "Nouvelle demande"),
          React.createElement('h2', { style: { margin: "0 0 6px", fontSize: isMobile ? 24 : 30, fontWeight: 800, color: "#1a1a3e", lineHeight: 1.2 } }, "Que souhaitez-vous faire ?"),
          React.createElement('div', { role: "radiogroup", "aria-label": "Type de demande", style: { display: "flex", flexDirection: "column", gap: 10 } },
            TEMPLATES.map(tpl => {
              const on = tpl.key === choisi.key;
              const [titre, sous] = lib(tpl);
              return React.createElement('button', { key: tpl.key, type: "button", role: "radio", "aria-checked": on,
                  onClick: () => setTplChoix(tpl.key), onDoubleClick: () => ouvrirTemplate(tpl),
                  style: { display: "flex", alignItems: "center", gap: 16, padding: isMobile ? "14px 14px" : "17px 20px", borderRadius: 14, border: on ? "2px solid " + G : "1px solid #E2E4EE", background: on ? "#FFFBEB" : "white", cursor: "pointer", fontFamily: "inherit", textAlign: "left", width: "100%", color: "#1a1a3e", margin: on ? 0 : 1 } },
                React.createElement('span', { "aria-hidden": true, style: { width: 22, height: 22, borderRadius: 11, border: on ? "7px solid " + G : "2px solid #C9CED8", flexShrink: 0, boxSizing: "border-box", background: "white" } }),
                React.createElement('span', { style: { flex: 1, minWidth: 0 } },
                  React.createElement('b', { style: { fontSize: 16.5, display: "block" } }, titre),
                  React.createElement('span', { style: { display: "block", fontSize: 13.5, color: "#5A6172", marginTop: 3 } }, sous)));
            })),
          React.createElement('div', { style: { display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap", marginTop: 6 } },
            React.createElement('button', { type: "button", onClick: () => ouvrirTemplate(choisi), style: { height: 48, padding: "0 28px", borderRadius: 10, border: "none", background: "#14142E", color: "#E7C977", fontSize: 15, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" } }, "Continuer"),
            !isAdmin && setPage && React.createElement('button', { type: "button", onClick: () => setPage("contact"), style: { background: "none", border: "none", color: G2, fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", padding: "8px 4px" } }, "Autre chose ? Demande libre")),
          React.createElement('div', { style: { fontSize: 12.5, color: "#888", lineHeight: 1.6, marginTop: 4 } },
            "Une fois remplie, la demande est envoyée au support DSI Hotel (vous en gardez une trace dans vos demandes) et un PDF récapitulatif est téléchargé.")),
        React.createElement('div', { style: { flex: "1 1 300px", minWidth: 0, background: "#14142E", color: "white", borderRadius: 16, padding: 24, display: "flex", flexDirection: "column", gap: 14 } },
          React.createElement('div', { style: { fontSize: 12.5, fontWeight: 700, color: "#E7C977", letterSpacing: ".06em", textTransform: "uppercase" } }, "À préparer"),
          React.createElement('div', { style: { fontSize: 18, fontWeight: 700 } }, lib(choisi)[0]),
          React.createElement('ul', { style: { margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 8, fontSize: 14, color: "#D9D9E8", lineHeight: 1.5 } },
            prep.map((l, i) => React.createElement('li', { key: i }, l)),
            avecValidation(choisi) && React.createElement('li', { key: "val" }, "L'adresse e-mail du validateur (RH ou direction), qui confirmera la demande")),
          delaiDe(choisi) && React.createElement('div', { style: { borderTop: "1px solid rgba(255,255,255,.15)", paddingTop: 14, fontSize: 13.5, color: "#D9D9E8" } },
            "Délai habituel : ", React.createElement('b', { style: { color: "white" } }, delaiDe(choisi)), choisi.key === "installation" ? "" : " (du lundi au vendredi, 8 h – 19 h)"))
      );
    } else {
      content = React.createElement('div', { style: { maxWidth: 720 } },
        React.createElement('button', { onClick: () => setTplActif(null), style: { background: "none", border: "none", color: G2, fontSize: 13, cursor: "pointer", marginBottom: 14, padding: 0 } }, "\u2190 Retour aux modèles"),
        React.createElement('div', { style: { background: "white", borderRadius: 12, border: "1px solid #E8E8F0", padding: 26 } },
          React.createElement('div', { style: { display: "flex", gap: 12, alignItems: "center", marginBottom: 6 } },
            React.createElement('div', { style: { fontSize: 24 } }, tplActif.icon),
            React.createElement('h3', { style: { margin: 0, fontSize: 19, fontWeight: 600, color: "#1a1a3e" } }, tplActif.titre)
          ),
          React.createElement('div', { style: { fontSize: 13, color: "#777", marginBottom: 20, lineHeight: 1.6 } }, tplActif.desc),

          React.createElement('div', { style: { display: "grid", gridTemplateColumns: isMobile ? "minmax(0,1fr)" : "1fr 1fr", gap: 14, marginBottom: 14 } },
            React.createElement('div', null,
              React.createElement('label', { style: labelStyle }, "Votre nom *"),
              React.createElement('input', { value: tplDemandeur.name, onChange: e => setTplDemandeur({ ...tplDemandeur, name: e.target.value }), placeholder: "Prénom NOM", style: inputStyle })
            ),
            React.createElement('div', null,
              React.createElement('label', { style: labelStyle }, "Votre email *"),
              React.createElement('input', { value: tplDemandeur.email, onChange: e => setTplDemandeur({ ...tplDemandeur, email: e.target.value }), placeholder: "vous@hotel.com", style: inputStyle })
            )
          ),

          tplActif.champs.filter(ch => champVisible(ch, tplValues)).map(ch =>
            ch.type === "creneau"
            ? React.createElement('div', { key: ch.k, style: { marginBottom: 14, marginTop: 6, background: "#FBF7EA", border: "1px solid " + G, borderRadius: 10, padding: "14px 16px" } },
                React.createElement('div', { style: { display: "flex", alignItems: "center", gap: 8, marginBottom: 8 } },
                  React.createElement('span', { style: { fontSize: 18 } }, "📅"),
                  React.createElement('span', { style: { fontSize: 14, fontWeight: 700, color: "#8A6D1F" } }, ch.label)
                ),
                !tplValues.dateArrivee
                ? React.createElement('div', { style: { fontSize: 12.5, color: "#9A7B2F" } }, "Renseignez d'abord la « Date d'arrivée » ci-dessus pour voir les créneaux disponibles.")
                : (() => {
                    const jours = semaineOuvree(tplValues.dateArrivee);
                    const jourOk = jours.some(j => j.iso === tplValues.rdvJour);
                    return React.createElement('div', null,
                      React.createElement('div', { style: { fontSize: 11.5, color: "#8A6D1F", marginBottom: 6 } }, "Jour (semaine de l'arrivée) :"),
                      React.createElement('div', { style: { display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 } },
                        jours.map(j =>
                          React.createElement('button', { key: j.iso, type: "button", onClick: () => setTplValues({ ...tplValues, rdvJour: j.iso, [ch.k]: "" }), style: { padding: "7px 12px", borderRadius: 8, fontSize: 12.5, fontWeight: 600, cursor: "pointer", border: tplValues.rdvJour === j.iso ? "2px solid " + G2 : "1px solid #E0D6B0", background: tplValues.rdvJour === j.iso ? G : "white", color: tplValues.rdvJour === j.iso ? "#111" : "#6B5A1F" } }, j.label)
                        )
                      ),
                      !jourOk
                      ? React.createElement('div', { style: { fontSize: 12.5, color: "#9A7B2F" } }, "Choisissez un jour ci-dessus pour voir les créneaux.")
                      : React.createElement('div', { style: { display: "flex", flexWrap: "wrap", gap: 8 } },
                          RDV_CRENEAUX.map(cr => {
                            const pris = creneauxPris.includes(cr);
                            const sel = tplValues[ch.k] === cr;
                            return React.createElement('button', { key: cr, type: "button", disabled: pris, onClick: () => setTplValues({ ...tplValues, [ch.k]: sel ? "" : cr }), style: { padding: "9px 14px", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: pris ? "not-allowed" : "pointer", border: sel ? "2px solid " + G2 : "1px solid #E0D6B0", background: pris ? "#EEE" : (sel ? G : "white"), color: pris ? "#AAA" : (sel ? "#111" : "#6B5A1F"), textDecoration: pris ? "line-through" : "none" } }, pris ? (cr + " · complet") : cr);
                          })
                        )
                    );
                  })()
              )
            : ch.type === "validation"
            ? React.createElement('div', { key: ch.k, style: { marginBottom: 14, marginTop: 6, background: "#FFF8E6", border: "2px solid #E8C34A", borderRadius: 10, padding: "14px 16px" } },
                React.createElement('div', { style: { display: "flex", alignItems: "center", gap: 8, marginBottom: 8 } },
                  React.createElement('span', { style: { fontSize: 18 } }, "\u2705"),
                  React.createElement('span', { style: { fontSize: 14, fontWeight: 700, color: "#8A6D1F" } }, "Validation requise")
                ),
                React.createElement('div', { style: { fontSize: 12.5, color: "#6B5A1F", marginBottom: 10, lineHeight: 1.5 } }, "Cette demande doit être validée. Indiquez l'adresse email du validateur : il recevra un email avec un bouton pour valider en un clic."),
                React.createElement('label', { style: { display: "block", fontSize: 12, fontWeight: 600, color: "#6B5A1F", marginBottom: 5 } }, ch.label + " *"),
                React.createElement('input', { type: "email", value: tplValues[ch.k] || "", onChange: e => setTplValues({ ...tplValues, [ch.k]: e.target.value }), placeholder: "validateur@hotel.com", style: { ...inputStyle, border: "1px solid #E8C34A", background: "white" } })
              )
            : ch.type === "checkbox"
            ? React.createElement('div', { key: ch.k, style: { marginBottom: 14 } },
                React.createElement('label', { style: { display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "#333", cursor: "pointer" } },
                  React.createElement('input', { type: "checkbox", checked: tplValues[ch.k] === true, onChange: e => setTplValues({ ...tplValues, [ch.k]: e.target.checked }) }),
                  React.createElement('span', null, ch.label)
                )
              )
            : React.createElement('div', { key: ch.k, style: { marginBottom: 14 } },
              React.createElement('label', { style: labelStyle }, ch.label + (ch.req ? " *" : "")),
              ch.type === "textarea"
                ? React.createElement('textarea', { value: tplValues[ch.k] || "", onChange: e => setTplValues({ ...tplValues, [ch.k]: e.target.value }), rows: 3, style: { ...inputStyle, resize: "vertical" } })
              : ch.type === "select"
                ? React.createElement('select', { value: tplValues[ch.k] || "", onChange: e => setTplValues({ ...tplValues, [ch.k]: e.target.value }), style: inputStyle },
                    React.createElement('option', { value: "" }, "— Choisir —"),
                    (ch.options || []).map(opt => React.createElement('option', { key: opt, value: opt }, opt))
                  )
              : ch.type === "radio"
                ? React.createElement('div', { style: { display: "flex", flexWrap: "wrap", gap: 10, marginTop: 4 } },
                    (ch.options || []).map(opt => React.createElement('label', { key: opt, style: { display: "flex", alignItems: "center", gap: 7, fontSize: 13, color: "#333", background: tplValues[ch.k] === opt ? "#F3EFDA" : "#FAFAFC", border: "1px solid " + (tplValues[ch.k] === opt ? "#E8C34A" : "#E8E8F0"), borderRadius: 7, padding: "8px 14px", cursor: "pointer" } },
                      React.createElement('input', { type: "radio", name: ch.k, checked: tplValues[ch.k] === opt, onChange: () => setTplValues({ ...tplValues, [ch.k]: opt }) }),
                      React.createElement('span', null, opt)
                    ))
                  )
              : ch.type === "checkboxes"
                ? React.createElement('div', { style: { display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "1fr 1fr 1fr", gap: 8, marginTop: 4 } },
                    (ch.options || []).map(opt => {
                      const arr = Array.isArray(tplValues[ch.k]) ? tplValues[ch.k] : [];
                      const coche = arr.includes(opt);
                      return React.createElement('label', { key: opt, style: { display: "flex", alignItems: "center", gap: 7, fontSize: 13, color: "#333", background: "#FAFAFC", border: "1px solid #E8E8F0", borderRadius: 7, padding: "7px 10px", cursor: "pointer" } },
                        React.createElement('input', { type: "checkbox", checked: coche, onChange: e => {
                          const next = e.target.checked ? [...arr, opt] : arr.filter(x => x !== opt);
                          setTplValues({ ...tplValues, [ch.k]: next });
                        } }),
                        React.createElement('span', null, opt)
                      );
                    })
                  )
                : ch.type === "tel"
                ? (() => {
                    // Format Microsoft 365 : +33 612345678 (converti à la sortie du champ)
                    const v = tplValues[ch.k] || "";
                    const ok = telFormatMicrosoft(v);
                    return React.createElement('div', null,
                      React.createElement('input', { type: "tel", value: v, placeholder: "+33 612345678", onChange: e => setTplValues({ ...tplValues, [ch.k]: e.target.value }), onBlur: () => { if (ok && ok !== v) setTplValues({ ...tplValues, [ch.k]: ok }); }, style: { ...inputStyle, borderColor: v && !ok ? "#E53E3E" : inputStyle.borderColor } }),
                      React.createElement('div', { style: { fontSize: 11.5, marginTop: 4, color: v && !ok ? "#C53030" : "#888" } },
                        v && !ok ? "Numéro invalide. Format attendu : +33 612345678 (indicatif, espace, numéro sans le 0)." : "Format Microsoft : +33 612345678 — indicatif du pays, une espace, puis le numéro sans le 0 (un 06… est converti automatiquement).")
                    );
                  })()
                : React.createElement('input', { type: ch.type || "text", value: tplValues[ch.k] || "", onChange: e => setTplValues({ ...tplValues, [ch.k]: e.target.value }), style: inputStyle })
            )
          ),

          tplError && React.createElement('div', { style: { fontSize: 12.5, color: "#C53030", background: "#FDECEC", border: "1px solid #F5B5B5", borderRadius: 7, padding: "9px 12px", marginBottom: 12 } }, tplError),
          tplOk && React.createElement('div', { style: { fontSize: 12.5, color: "#256029", background: "#EAF6EC", border: "1px solid #B5DBB9", borderRadius: 7, padding: "9px 12px", marginBottom: 12 } }, tplOk),

          React.createElement('button', { onClick: soumettreTemplate, disabled: tplSending, style: { background: G, border: "none", color: "#111", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer", padding: "10px 18px", opacity: tplSending ? 0.6 : 1 } }, tplSending ? "Envoi..." : "Envoyer la demande + PDF")
        )
      );
    }
  return content;
}
