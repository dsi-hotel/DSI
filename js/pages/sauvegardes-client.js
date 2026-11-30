// ===== Page « sauvegardes-client » — condition dans App : page === "sauvegardes-client" && isSupervisor =====
// Extrait de App (index.html). Les variables de App utilisées ici sont reçues dans ctx.
// Si vous utilisez une NOUVELLE variable de App dans cette page, ajoutez-la ici ET dans l'appel Page_sauvegardes_client({...}) de app.js.
// Données : fonction Supabase public.sauvegardes_hotel() (supabase/sauvegardes_client.sql), qui ne renvoie
// que les tâches Veeam de l'hôtel actif du superviseur et les exécutions des 30 derniers jours.
function Page_sauvegardes_client(ctx) {
  let content = ctx.content;
  const {
    svcData, svcErr, svcJob, svcLoading, loadSauvegardesClient, setSvcJob
  } = ctx;
  const jobs = (svcData && svcData.jobs) || [];
  const runs = (svcData && svcData.runs) || [];
  const fmtDT = (iso) => { try { return iso ? new Date(iso).toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—"; } catch (e) { return "—"; } };
  const fmtJ = (d) => d.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit" });
  const cleJour = (d) => d.toLocaleDateString("fr-CA", { timeZone: "Europe/Paris" }); // AAAA-MM-JJ

  // État d'une tâche : en retard si la dernière réussite est plus ancienne que l'intervalle prévu + la marge.
  const etatJob = (j) => {
    const lim = (Number(j.intervalle_h) || 24) + (Number(j.marge_h) || 6);
    const ref = j.derniere_reussite_at ? new Date(j.derniere_reussite_at).getTime() : 0;
    const enRetard = !ref || (Date.now() - ref) > lim * 3600 * 1000;
    if (j.dernier_statut === "Failure") return { k: "ko", txt: "Échec", c: "#C53030", bg: "#FDECEC", i: "🔴" };
    if (enRetard) return { k: "ko", txt: "En retard", c: "#C53030", bg: "#FDECEC", i: "🔴" };
    if (j.dernier_statut === "Warning") return { k: "warn", txt: "Avertissement", c: "#B7791F", bg: "#FFF6E5", i: "🟠" };
    return { k: "ok", txt: "OK", c: "#2F855A", bg: "#E6F6EC", i: "🟢" };
  };
  const couleurRun = { Success: "#38A169", Warning: "#DD6B20", Failure: "#E53E3E" };
  const libRun = { Success: "Réussie", Warning: "Avertissement", Failure: "Échec" };

  const etats = jobs.map(j => ({ j, e: etatJob(j) }));
  const nbOk = etats.filter(x => x.e.k === "ok").length;
  const nbWarn = etats.filter(x => x.e.k === "warn").length;
  const nbKo = etats.filter(x => x.e.k === "ko").length;
  const total30 = runs.length;
  const reussies30 = runs.filter(r => r.statut === "Success").length;
  const taux = total30 ? Math.round(reussies30 * 1000 / total30) / 10 : null;

  // 30 derniers jours (le plus ancien à gauche)
  const jours = [];
  for (let i = 29; i >= 0; i--) jours.push(new Date(Date.now() - i * 86400000));
  // Pire statut du jour par tâche
  const rang = { Success: 1, Warning: 2, Failure: 3 };
  const parJobJour = {};
  runs.forEach(r => {
    const k = r.job_id + "|" + cleJour(new Date(r.recu_le));
    const prev = parJobJour[k];
    if (!prev || (rang[r.statut] || 0) > (rang[prev] || 0)) parJobJour[k] = r.statut;
  });

  const tuile = (lbl, val, coul, sous) => React.createElement('div', { style: { flex: "1 1 140px", background: "white", border: "1px solid #E8E8F0", borderRadius: 10, padding: "12px 15px" } },
    React.createElement('div', { style: { fontSize: 11, color: "#888", marginBottom: 5 } }, lbl),
    React.createElement('div', { style: { fontSize: 22, fontWeight: 700, color: coul } }, String(val == null ? "—" : val)),
    sous && React.createElement('div', { style: { fontSize: 10.5, color: "#999", marginTop: 3 } }, sous));
  const pastille = (e) => React.createElement('span', { style: { fontSize: 10.5, fontWeight: 700, color: e.c, background: e.bg, padding: "2px 8px", borderRadius: 20, whiteSpace: "nowrap" } }, e.i + " " + e.txt);
  const th = { textAlign: "left", padding: "9px 10px", fontSize: 11, color: "#888", fontWeight: 600, borderBottom: "1px solid #EEE", whiteSpace: "nowrap" };
  const td = { padding: "9px 10px", fontSize: 12.5, color: "#333", borderBottom: "1px solid #F3F3F7", verticalAlign: "middle" };
  const carte = (titre, ...enfants) => React.createElement('div', { style: { background: "white", border: "1px solid #E8E8F0", borderRadius: 10, padding: "14px 16px", marginBottom: 16, overflowX: "auto" } },
    React.createElement('div', { style: { fontSize: 13.5, fontWeight: 700, color: "#1a1a3e", marginBottom: 10 } }, titre), ...enfants);

  const jobSel = svcJob ? jobs.find(j => j.id === svcJob) : null;
  const runsSel = jobSel ? runs.filter(r => r.job_id === jobSel.id) : [];

  content = React.createElement('div', null,
    React.createElement('div', { style: { display: "flex", alignItems: "center", gap: 10, marginBottom: 16, flexWrap: "wrap" } },
      React.createElement('div', { style: { fontSize: 12.5, color: "#888", lineHeight: 1.6, flex: 1, minWidth: 220 } },
        "État des sauvegardes de votre établissement, mis à jour automatiquement à chaque exécution. Historique des 30 derniers jours."),
      React.createElement('button', { onClick: loadSauvegardesClient, disabled: svcLoading, style: { padding: "7px 13px", background: "white", border: "1px solid #DDD", color: "#555", borderRadius: 7, fontSize: 12, cursor: svcLoading ? "default" : "pointer", opacity: svcLoading ? 0.6 : 1 } }, svcLoading ? "Chargement…" : "↻ Actualiser")
    ),
    svcErr && React.createElement('div', { style: { padding: "12px 14px", background: "#FDECEC", color: "#C53030", borderRadius: 8, fontSize: 12.5, marginBottom: 14 } }, "Impossible de charger les sauvegardes : " + svcErr),
    svcLoading && !svcData && React.createElement('div', { style: { padding: 20, color: "#999", fontSize: 13 } }, "Chargement…"),
    !svcLoading && svcData && jobs.length === 0 && React.createElement('div', { style: { padding: 28, textAlign: "center", color: "#999", fontSize: 13, background: "white", borderRadius: 10, border: "1px solid #E8E8F0" } }, "Aucune sauvegarde suivie pour cet établissement."),
    jobs.length > 0 && React.createElement('div', { style: { display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16 } },
      tuile("Tâches de sauvegarde", jobs.length, "#1a1a3e"),
      tuile("🟢 OK", nbOk, "#2F855A"),
      tuile("🟠 Avertissement", nbWarn, "#B7791F"),
      tuile("🔴 Échec ou en retard", nbKo, nbKo ? "#C53030" : "#2F855A"),
      tuile("Taux de réussite (30 j)", taux == null ? "—" : String(taux).replace(".", ",") + " %", taux != null && taux < 95 ? "#B7791F" : "#2F855A", total30 + " exécutions")
    ),
    jobs.length > 0 && carte("Tâches de sauvegarde",
      React.createElement('table', { style: { width: "100%", borderCollapse: "collapse", minWidth: 760 } },
        React.createElement('thead', null, React.createElement('tr', null,
          ["Tâche", "État", "Dernière réussite", "Planification", "30 derniers jours", ""].map(h => React.createElement('th', { key: h, style: th }, h)))),
        React.createElement('tbody', null, etats.map(({ j, e }) => React.createElement('tr', { key: j.id, style: { background: svcJob === j.id ? "#FAFAFD" : "white" } },
          React.createElement('td', { style: { ...td, fontWeight: 600 } }, j.nom),
          React.createElement('td', { style: td }, pastille(e)),
          React.createElement('td', { style: { ...td, whiteSpace: "nowrap" } }, fmtDT(j.derniere_reussite_at)),
          React.createElement('td', { style: { ...td, fontSize: 11.5, color: "#666" } }, j.planif_desc || "—"),
          React.createElement('td', { style: td },
            React.createElement('div', { style: { display: "flex", gap: 2 } }, jours.map(d => {
              const s = parJobJour[j.id + "|" + cleJour(d)];
              return React.createElement('span', { key: cleJour(d), title: fmtJ(d) + " : " + (s ? libRun[s] || s : "aucune exécution"),
                style: { width: 7, height: 18, borderRadius: 2, background: s ? (couleurRun[s] || "#A0AEC0") : "#EDF0F5", display: "inline-block" } });
            }))),
          React.createElement('td', { style: { ...td, textAlign: "right" } },
            React.createElement('button', { onClick: () => setSvcJob(svcJob === j.id ? null : j.id), style: { padding: "5px 10px", background: "white", border: "1px solid #DDD", color: "#555", borderRadius: 6, fontSize: 11.5, cursor: "pointer", whiteSpace: "nowrap" } }, svcJob === j.id ? "Masquer" : "Historique"))
        )))
      ),
      React.createElement('div', { style: { display: "flex", gap: 14, marginTop: 10, fontSize: 11, color: "#888", flexWrap: "wrap" } },
        [["#38A169", "Réussie"], ["#DD6B20", "Avertissement"], ["#E53E3E", "Échec"], ["#EDF0F5", "Aucune exécution"]].map(([c, l]) =>
          React.createElement('span', { key: l, style: { display: "inline-flex", alignItems: "center", gap: 5 } },
            React.createElement('span', { style: { width: 10, height: 10, borderRadius: 2, background: c, display: "inline-block" } }), l)))
    ),
    jobSel && carte("Historique — " + jobSel.nom + " (30 derniers jours)",
      runsSel.length === 0
        ? React.createElement('div', { style: { fontSize: 12.5, color: "#999" } }, "Aucune exécution sur les 30 derniers jours.")
        : React.createElement('table', { style: { width: "100%", borderCollapse: "collapse", minWidth: 560 } },
          React.createElement('thead', null, React.createElement('tr', null,
            ["Date", "Résultat", "Début", "Fin", "Durée", "Taille", "Éléments"].map(h => React.createElement('th', { key: h, style: th }, h)))),
          React.createElement('tbody', null, runsSel.map((r, i) => React.createElement('tr', { key: i },
            React.createElement('td', { style: { ...td, whiteSpace: "nowrap" } }, fmtDT(r.recu_le)),
            React.createElement('td', { style: { ...td, color: couleurRun[r.statut] || "#333", fontWeight: 600 } }, libRun[r.statut] || r.statut || "—"),
            React.createElement('td', { style: td }, r.debut || "—"),
            React.createElement('td', { style: td }, r.fin || "—"),
            React.createElement('td', { style: td }, r.duree || "—"),
            React.createElement('td', { style: td }, r.taille_backup || "—"),
            React.createElement('td', { style: td }, r.nb_objets == null ? "—" : r.nb_objets)
          )))
        )
    )
  );
  return content;
}
