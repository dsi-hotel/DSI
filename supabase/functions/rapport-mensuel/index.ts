// @ts-nocheck
// =====================================================================
//  Supabase Edge Function « rapport-mensuel » — DSI Hotel
//  Envoi programmé du rapport de suivi des tickets (PDF) par email.
//  Déclenchée chaque heure par pg_cron ; envoie à 9 h (Paris) le jour prévu.
//  Secrets à définir (Edge Functions > Secrets) : CRON_SECRET, MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET
//  (SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont fournis automatiquement par Supabase.)
//  Le bloc « RAPPORT DE SUIVI DES TICKETS » est une copie de celui d'index.html :
//  le PDF envoyé est identique à celui du portail.
// =====================================================================
import { jsPDF } from "npm:jspdf@2.5.1";

// ====== RAPPORT DE SUIVI DES TICKETS : SLA, heures ouvrées, type, dessin du PDF ======
// Cibles SLA en HEURES OUVRÉES (lundi-vendredi, de SLA_H_DEBUT à SLA_H_FIN, heure de Paris).
// Ces valeurs apparaissent dans le rapport envoyé aux clients : à valider avec la direction.
const SLA_H_DEBUT = 8, SLA_H_FIN = 19;
const SLA_JOUR_H = SLA_H_FIN - SLA_H_DEBUT;
const SLA_PRIORITES = [
  { p: "Urgent",  code: "P1", rep: 1, res: 4 },
  { p: "Haute",   code: "P2", rep: 2, res: SLA_JOUR_H },
  { p: "Moyenne", code: "P3", rep: 4, res: 2 * SLA_JOUR_H },
  { p: "Basse",   code: "P4", rep: 8, res: 5 * SLA_JOUR_H },
];
// Langue du rapport client : "fr" (défaut) ou "en". Positionnée par dessinerRapportTicketsPdf.
let RT_LANG = "fr";
const tr = (fr, en) => RT_LANG === "en" ? en : fr;
const PRIO_EN = { "Urgent": "Urgent", "Haute": "High", "Moyenne": "Medium", "Basse": "Low" };
const prioLbl = (p) => tr(p, PRIO_EN[p] || p);
const slaDe = (prio) => SLA_PRIORITES.find(x => x.p === prio) || SLA_PRIORITES[2];
const fmtCibleSla = (h) => { if (h >= SLA_JOUR_H && h % SLA_JOUR_H === 0) { const j = h / SLA_JOUR_H; return j + tr(" j ouvré" + (j > 1 ? "s" : ""), " business day" + (j > 1 ? "s" : "")); } return h + " h"; };

// Heures ouvrées écoulées entre deux dates (jours fériés non déduits).
const _fmtParis = (() => { try { return new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }); } catch (e) { return null; } })();
function partiesParis(ms) {
  const p = {};
  if (_fmtParis) _fmtParis.formatToParts(new Date(ms)).forEach(x => { p[x.type] = x.value; });
  else { const d = new Date(ms); p.year = d.getFullYear(); p.month = d.getMonth() + 1; p.day = d.getDate(); p.hour = d.getHours(); p.minute = d.getMinutes(); p.second = d.getSeconds(); }
  return { y: +p.year, m: +p.month - 1, d: +p.day, h: (+p.hour) % 24, mi: +p.minute, s: +p.second };
}
function parisVersUtc(y, m, d, h) {
  const approx = Date.UTC(y, m, d, h);
  const q = partiesParis(approx);
  return approx - (Date.UTC(q.y, q.m, q.d, q.h, q.mi, q.s) - approx);
}
function heuresOuvrees(debut, fin) {
  const a = new Date(debut).getTime(), b = new Date(fin).getTime();
  if (isNaN(a) || isNaN(b) || b <= a) return 0;
  const pa = partiesParis(a), pb = partiesParis(b);
  let jour = Date.UTC(pa.y, pa.m, pa.d);
  const dernier = Date.UTC(pb.y, pb.m, pb.d);
  let total = 0, garde = 0;
  while (jour <= dernier && garde++ < 1200) {
    const dt = new Date(jour), dow = dt.getUTCDay();
    if (dow !== 0 && dow !== 6) {
      const y = dt.getUTCFullYear(), m = dt.getUTCMonth(), d = dt.getUTCDate();
      const lo = Math.max(a, parisVersUtc(y, m, d, SLA_H_DEBUT)), hi = Math.min(b, parisVersUtc(y, m, d, SLA_H_FIN));
      if (hi > lo) total += hi - lo;
    }
    jour += 86400000;
  }
  return total / 3600000;
}

// Incident ou demande : choix manuel du technicien (colonne type_ticket), sinon détection automatique.
const TYPE_DEMANDE_CATS = ["Création de compte", "Installation logiciel", "Problème Mot de Passe"];
const RE_INCIDENT = /probl[eè]me|panne|bloqu|erreur|ne (fonctionne|marche|s'allume|d[ée]marre|r[ée]pond)|n'arrive|impossible|bug|plant|lent(eur)?\b|coup[ée]|hors service|\bhs\b|souci|incident|ne re[çc]oi|plus d'acc[eè]s|plus de (connexion|r[ée]seau|wi-?fi|internet)|virus|phishing|hame[çc]on|frauduleu|piratage/i;
const RE_DEMANDE = /cr[ée]ation|cr[ée]er|nouve(l|lle|au|aux)\b|ajout|install|acc[eè]s|droits?\b|commande|devis|\brfq\b|demande|modifi|changement|mise en place|configur|param[eè]tr|besoin|d[ée]part|arriv[ée]e|transf[ée]r|r[ée]initialis|mot de passe|d[ée]m[ée]nagement|formation|mise [àa] jour|patch|planifi|reschedul|programm/i;
function typeTicket(t) {
  if (!t) return "incident";
  if (t.type_ticket === "incident" || t.type_ticket === "demande") return t.type_ticket;
  if (t.contact_role === "Demande interne" || /^\[Demande interne\]/i.test(t.subject || "")) return "demande";
  if (TYPE_DEMANDE_CATS.includes(t.category)) return "demande";
  if (t.category && t.category !== "Email entrant" && t.category !== "Autre") return "incident";
  const sujet = String(t.subject || "");
  const texte = sujet + " " + String(t.message || "").slice(0, 400);
  if (RE_INCIDENT.test(sujet)) return "incident";
  if (RE_DEMANDE.test(sujet)) return "demande";
  if (RE_INCIDENT.test(texte)) return "incident";
  if (RE_DEMANDE.test(texte)) return "demande";
  return "incident";
}

const medianeDe = (arr) => { const a = (arr || []).filter(v => v !== null && v !== undefined && !isNaN(v)).sort((x, y) => x - y); if (!a.length) return null; const k = Math.floor(a.length / 2); return a.length % 2 ? a[k] : (a[k - 1] + a[k]) / 2; };
const moyenneDe = (arr) => { const a = (arr || []).filter(v => v !== null && v !== undefined && !isNaN(v)); return a.length ? a.reduce((s, v) => s + v, 0) / a.length : null; };

// Une ligne par ticket : délais en heures ouvrées, respect des SLA, appartenance à la période.
function calculerRapportTickets(tks, msgsByTicket, bDuMs, bAuMs) {
  const refFin = Math.min(Date.now(), bAuMs);
  return (tks || []).map(t => {
    const ms = msgsByTicket[t.id] || [];
    const cree = new Date(t.created_at).getTime();
    const ferme = t.status === "closed";
    const fermeMs = t.closed_at ? new Date(t.closed_at).getTime() : null;
    const sla = slaDe(t.priority);
    const premiere = ms.find(m => m.sender_role === "admin");
    let delaiH = null;
    if (premiere) { const pm = new Date(premiere.created_at).getTime(); if (pm >= cree) delaiH = heuresOuvrees(cree, pm); }
    let resolH = null;
    if (ferme && fermeMs && fermeMs >= cree) resolH = heuresOuvrees(cree, fermeMs);
    const ecouleH = (!ferme && refFin > cree) ? heuresOuvrees(cree, refFin) : 0;
    const slaRep = delaiH !== null ? (delaiH > sla.rep ? "ko" : "ok") : (!ferme && ecouleH > sla.rep ? "ko" : null);
    // Résolution dépendant d'un autre prestataire : pas de SLA de résolution (la 1re réponse reste mesurée)
    const presta = t.prestataire ? String(t.prestataire) : null;
    const slaRes = presta ? null : resolH !== null ? (resolH > sla.res ? "ko" : "ok") : (!ferme && ecouleH > sla.res ? "ko" : null);
    const creeDansPeriode = cree >= bDuMs && cree <= bAuMs;
    const fermeDansPeriode = ferme && (fermeMs ? (fermeMs >= bDuMs && fermeMs <= bAuMs) : creeDansPeriode);
    const ouvertFin = cree <= bAuMs && !(ferme && (!fermeMs || fermeMs <= bAuMs));
    return {
      id: t.id,
      reference: t.reference || "—",
      subject: t.subject || t.category || "(sans objet)",
      category: t.category || "—",
      priority: sla.p,
      type: typeTicket(t),
      status: t.status,
      created_at: t.created_at,
      closed_at: t.closed_at || null,
      nbMessages: ms.length,
      prestataire: presta,
      delaiH, resolH, slaRep, slaRes,
      creeDansPeriode, fermeDansPeriode, ouvertFin,
    };
  });
}

// Indicateurs du tableau de bord (calculés sur les tickets créés pendant la période,
// sauf « fermés » et « en cours en fin de période »).
function statsRapportTickets(rows) {
  rows = rows || [];
  const crees = rows.filter(r => r.creeDansPeriode);
  const fermes = rows.filter(r => r.fermeDansPeriode);
  const evalues = crees.filter(r => r.slaRep || r.slaRes);
  const hors = evalues.filter(r => r.slaRep === "ko" || r.slaRes === "ko");
  return {
    total: rows.length,
    crees: crees.length,
    fermes: fermes.length,
    enCoursFin: rows.filter(r => r.ouvertFin).length,
    enCoursPresta: rows.filter(r => r.ouvertFin && r.prestataire).length,
    ouverts: rows.filter(r => r.status !== "closed").length,
    delaiMed: medianeDe(crees.map(r => r.delaiH)),
    delaiMoy: moyenneDe(crees.map(r => r.delaiH)),
    resolMed: medianeDe(fermes.map(r => r.resolH)),
    resolMoy: moyenneDe(fermes.map(r => r.resolH)),
    slaPct: evalues.length ? Math.round(100 * (evalues.length - hors.length) / evalues.length) : null,
    horsSla: hors.length,
    slaEvalues: evalues.length,
    incidents: crees.filter(r => r.type === "incident").length,
    demandes: crees.filter(r => r.type === "demande").length,
    parPrio: SLA_PRIORITES.map(s => {
      const l = crees.filter(r => r.priority === s.p);
      return { ...s, n: l.length, horsRep: l.filter(r => r.slaRep === "ko").length, horsRes: l.filter(r => r.slaRes === "ko").length, resolMed: medianeDe(l.map(r => r.resolH)) };
    }),
  };
}

// Dessin du PDF (jsPDF). opts = { hotelName, logo, periode, finPeriode, rows, stats, genereLe?, timeZone? }
// Définitions affichées sur la page de garde du rapport (et à l'écran)
const PRIORITE_DEFS = {
  "Urgent":  { titre: "Arrêt de l'activité", txt: "L'hôtel ou un service critique est à l'arrêt, sans solution de contournement.", ex: "PMS Opera, Internet, caisses (POS), encodeur de clés" },
  "Haute":   { titre: "Service fortement dégradé", txt: "Un service important ou un poste clé est bloqué ; l'activité continue avec difficulté.", ex: "poste de réception en panne, Wi-Fi clients instable" },
  "Moyenne": { titre: "Gêne pour un utilisateur", txt: "Problème ou demande courante qui ne bloque pas l'activité de l'hôtel.", ex: "boîte mail d'un collaborateur, accès à un dossier, logiciel à installer" },
  "Basse":   { titre: "Demande planifiable", txt: "Évolution, information ou intervention à programmer.", ex: "nouveau matériel à commander, mise à jour planifiée, devis" },
};
const PRIORITE_DEFS_EN = {
  "Urgent":  { titre: "Business stopped", txt: "The hotel or a critical service is down, with no workaround.", ex: "Opera PMS, Internet, POS, key encoder" },
  "Haute":   { titre: "Severely degraded service", txt: "An important service or key workstation is blocked; operations continue with difficulty.", ex: "front desk PC down, unstable guest Wi-Fi" },
  "Moyenne": { titre: "Single-user issue", txt: "Common issue or request that does not block hotel operations.", ex: "a staff mailbox, access to a folder, software to install" },
  "Basse":   { titre: "Plannable request", txt: "Change, information request or work to be scheduled.", ex: "new hardware to order, scheduled update, quote" },
};
const COLONNES_DEFS_EN = [
  ["Created / closed", "Tickets opened by the hotel during the period / tickets closed during the period (including older ones)."],
  ["Open at ...", "Tickets still open at the end of the period, including those followed up with a third-party provider."],
  ["SLA compliance", "Share of tickets handled within the target times for their priority (first response and resolution)."],
  ["Median times", "Time of the \"middle\" ticket: more representative than the average, which one exceptional case can skew."],
  ["Type", "Incident: something has stopped working. Request: a new need (account, hardware, access, quote)."],
  ["Priority", "P1 to P4, set by our technicians according to the business impact (see opposite)."],
  ["Status", "Open, Closed, or Third party: resolution depends on another provider and we follow it up."],
  ["First response", "Time between ticket creation and the first reply from a DSI Hotel technician."],
  ["Resolution", "Time between ticket creation and closure. \"open\": ticket not yet closed."],
  ["Colours", "Green: within the SLA target. Red / \"overdue\": target exceeded."],
];
const COLONNES_DEFS = [
  ["Créés / fermés", "Tickets ouverts par l'hôtel pendant la période / tickets clôturés pendant la période (y compris ouverts avant)."],
  ["En cours au ...", "Tickets encore ouverts à la date de fin de la période, dont ceux suivis chez un prestataire."],
  ["Respect des SLA", "Part des tickets traités dans les délais cibles de leur priorité (1re réponse et résolution)."],
  ["Délais médians", "Délai du ticket « du milieu » : plus représentatif que la moyenne, qu'un cas exceptionnel fausse."],
  ["Type", "Incident : quelque chose ne fonctionne plus. Demande : un besoin nouveau (compte, matériel, accès, devis)."],
  ["Priorité", "P1 à P4, fixée par nos techniciens selon l'impact sur l'activité (voir ci-contre)."],
  ["Statut", "Ouvert, Fermé, ou Prestataire : la résolution dépend d'un autre prestataire et nous assurons le suivi."],
  ["1re réponse", "Délai entre l'ouverture du ticket et la première réponse d'un technicien DSI Hotel."],
  ["Résolution", "Délai entre l'ouverture et la clôture du ticket. « en cours » : ticket non clôturé."],
  ["Couleurs", "Vert : dans la cible SLA. Rouge / « en retard » : cible dépassée."],
];

function dessinerPageGarde(doc, opts, k) {
  const { NAVY, GOLD, GOLD2, GRIS, VIOLET, fill, ink, pale, PRIO_C } = k;
  const pageW = 297, mL = 12, mR = 12;
  const gris = (v) => doc.setTextColor(v, v, v + 12);
  // Bandeau
  fill(NAVY); doc.rect(0, 0, pageW, 24, "F");
  fill(GOLD); doc.rect(0, 24, pageW, 1.2, "F");
  ink(GOLD); doc.setFont("helvetica", "bold"); doc.setFontSize(17); doc.text("DSI HOTEL", mL, 12);
  doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(185, 185, 205);
  doc.text("60 Rue François 1er, 75008 Paris  •  +33 1 84 18 02 23  •  support@dsihotel.com", mL, 18.5);
  doc.setTextColor(255, 255, 255); doc.setFontSize(10);
  doc.text(tr("Rapport de suivi des tickets", "Support ticket report"), pageW - mR, 14, { align: "right" });

  // ---- Bloc identité (gauche) : logo, hôtel, période ----
  const gx = mL, gw = 112, gy = 32, gh = 70;
  fill([247, 247, 251]); doc.roundedRect(gx, gy, gw, gh, 3, 3, "F");
  let logoBas = gy + 8;
  if (opts.logo && opts.logo.data) {
    try {
      let lw = opts.logo.w, lh = opts.logo.h;
      if (!lw || !lh) { const pr = doc.getImageProperties(opts.logo.data); lw = pr.width; lh = pr.height; }
      const r = lw / lh; let w = 64, h = w / r; if (h > 30) { h = 30; w = h * r; }
      doc.addImage(opts.logo.data, opts.logo.format || "PNG", gx + (gw - w) / 2, gy + 6, w, h);
      logoBas = gy + 6 + h + 3;
    } catch (e) {}
  }
  ink(NAVY); doc.setFont("helvetica", "bold"); doc.setFontSize(17);
  const nom = doc.splitTextToSize(opts.hotelName || "—", gw - 12).slice(0, 2);
  const yNom = Math.max(logoBas + 7, gy + 22);
  doc.text(nom, gx + gw / 2, yNom, { align: "center" });
  const yApres = yNom + (nom.length - 1) * 7;
  doc.setFont("helvetica", "normal"); doc.setFontSize(10); gris(90);
  doc.text(tr("Rapport de suivi des tickets de support", "Support ticket tracking report"), gx + gw / 2, yApres + 6.5, { align: "center" });
  const per = tr("Période : ", "Period: ") + (opts.periode || "—");
  doc.setFont("helvetica", "bold"); doc.setFontSize(9);
  const pw = doc.getTextWidth(per) + 10;
  fill(pale(GOLD, 0.2)); doc.roundedRect(gx + (gw - pw) / 2, yApres + 9.5, pw, 7.5, 3.7, 3.7, "F");
  ink(GOLD2); doc.text(per, gx + gw / 2, yApres + 14.4, { align: "center" });

  // ---- Bloc horaires / calcul (droite) ----
  const hx = gx + gw + 6, hw = pageW - mR - hx;
  fill(pale(NAVY, 0.06)); doc.roundedRect(hx, gy, hw, gh, 3, 3, "F");
  fill(GOLD); doc.rect(hx, gy + 4, 1.6, gh - 8, "F");
  ink(NAVY); doc.setFont("helvetica", "bold"); doc.setFontSize(10);
  doc.text(tr("Horaires du support et calcul des délais", "Support hours and how times are calculated"), hx + 7, gy + 8);
  const points = RT_LANG === "en" ? [
    ["Support open Monday to Friday, " + SLA_H_DEBUT + ":00 to " + SLA_H_FIN + ":00", " (Paris time)."],
    ["Business-hours timing: ", "nights, Saturdays and Sundays are not counted. A ticket opened on Friday at 18:00 and handled on Monday at 9:00 therefore has a 2 h response time. One business day = " + SLA_JOUR_H + " h."],
    ["Weekend emergencies: ", "we remain reachable at weekends for any P1 emergency (hotel operations stopped)."],
    ["Tickets followed up with a third party: ", "when resolution depends on another provider (software vendor, carrier, manufacturer...), we keep the ticket open and follow it up until it is fully resolved. As its resolution time is outside our control, it is not counted in the resolution SLA; the first response is still measured."],
  ] : [
    ["Support ouvert du lundi au vendredi, de " + SLA_H_DEBUT + " h à " + SLA_H_FIN + " h", " (heure de Paris)."],
    ["Délais en heures ouvrées : ", "les nuits, samedis et dimanches ne sont pas décomptés. Un ticket ouvert le vendredi à 18 h et traité le lundi à 9 h a ainsi un délai de 2 h. Un jour ouvré = " + SLA_JOUR_H + " h."],
    ["Urgences du week-end : ", "nous restons joignables le week-end pour toute urgence P1 (arrêt de l'activité de l'hôtel)."],
    ["Tickets suivis chez un prestataire : ", "quand la résolution dépend d'un autre prestataire (éditeur, opérateur, constructeur...), nous gardons le ticket ouvert pour en assurer le suivi jusqu'à la résolution complète. Son délai de résolution ne dépend pas de nous : il n'est pas compté dans le SLA de résolution, la 1re réponse reste mesurée."],
  ];
  let py = gy + 15.5;
  points.forEach(([gras, txt0]) => {
    let txt = txt0;
    doc.setFontSize(8.4);
    fill(GOLD); doc.circle(hx + 8.2, py - 1.1, 0.9, "F");
    doc.setFont("helvetica", "bold"); ink(NAVY);
    const gw2 = doc.getTextWidth(/\s$/.test(gras) ? gras : gras + " ");
    txt = txt.trim();
    // 1re ligne : début en gras, suite en normal ; lignes suivantes en normal
    doc.setFont("helvetica", "normal");
    const largeur = hw - 18;
    const premiere = doc.splitTextToSize(txt, largeur - gw2)[0] || "";
    const reste = txt.slice(premiere.length).trim();
    doc.setFont("helvetica", "bold"); ink(NAVY); doc.text(gras, hx + 11, py);
    doc.setFont("helvetica", "normal"); gris(60); doc.text(premiere, hx + 11 + gw2, py);
    const lignes = reste ? doc.splitTextToSize(reste, largeur) : [];
    if (lignes.length) doc.text(lignes, hx + 11, py + 4);
    py += 4 + lignes.length * 4 + 2.6;
  });

  // ---- Niveaux de priorité (bas gauche) ----
  const by = gy + gh + 6, bh = 210 - 14 - by, pxw = 163;
  fill([247, 247, 251]); doc.roundedRect(mL, by, pxw, bh, 3, 3, "F");
  ink(NAVY); doc.setFont("helvetica", "bold"); doc.setFontSize(10);
  doc.text(tr("Niveaux de priorité et délais cibles (SLA)", "Priority levels and target times (SLA)"), mL + 5, by + 7.5);
  doc.setFontSize(6.8); gris(120);
  doc.text(tr("1RE RÉPONSE", "1ST RESPONSE"), mL + pxw - 38, by + 7.5, { align: "center" });
  doc.text(tr("RÉSOLUTION", "RESOLUTION"), mL + pxw - 15, by + 7.5, { align: "center" });
  const rh = (bh - 12) / 4;
  SLA_PRIORITES.forEach((sp, i) => {
    const d = (RT_LANG === "en" ? PRIORITE_DEFS_EN : PRIORITE_DEFS)[sp.p] || {}, c = PRIO_C[sp.p] || GRIS;
    const yy = by + 11 + i * rh;
    if (i) { doc.setDrawColor(226, 226, 234); doc.setLineWidth(0.2); doc.line(mL + 4, yy - 1, mL + pxw - 4, yy - 1); }
    fill(pale(c, 0.16)); doc.roundedRect(mL + 5, yy + 1.2, 22, 7, 3.5, 3.5, "F");
    ink(c); doc.setFont("helvetica", "bold"); doc.setFontSize(9);
    doc.text(sp.code + " " + prioLbl(sp.p), mL + 16, yy + 5.9, { align: "center" });
    const tx = mL + 31, tw = pxw - 31 - 52;
    ink(NAVY); doc.setFontSize(8.6); doc.text(d.titre || "", tx, yy + 4.2);
    doc.setFont("helvetica", "normal"); doc.setFontSize(7.6); gris(70);
    const l1 = doc.splitTextToSize(d.txt || "", tw).slice(0, 2);
    doc.text(l1, tx, yy + 8);
    doc.setFont("helvetica", "italic"); doc.setFontSize(7); gris(125);
    doc.text(doc.splitTextToSize(tr("Ex. : ", "E.g.: ") + (d.ex || ""), tw).slice(0, 2), tx, yy + 8 + l1.length * 3.4);
    ink(NAVY); doc.setFont("helvetica", "bold"); doc.setFontSize(10);
    doc.text(fmtCibleSla(sp.rep), mL + pxw - 38, yy + 6.2, { align: "center" });
    doc.text(fmtCibleSla(sp.res), mL + pxw - 15, yy + 6.2, { align: "center" });
    if (sp.code === "P1") { doc.setFont("helvetica", "normal"); doc.setFontSize(6.4); ink(c); doc.text(tr("+ astreinte week-end", "+ weekend on-call"), mL + pxw - 26.5, yy + 10.5, { align: "center" }); }
  });

  // ---- Lecture du rapport (bas droite) ----
  const cx = mL + pxw + 6, cw = pageW - mR - cx;
  fill([247, 247, 251]); doc.roundedRect(cx, by, cw, bh, 3, 3, "F");
  ink(NAVY); doc.setFont("helvetica", "bold"); doc.setFontSize(10);
  doc.text(tr("Comment lire ce rapport", "How to read this report"), cx + 5, by + 7.5);
  let cy = by + 13.2;
  (RT_LANG === "en" ? COLONNES_DEFS_EN : COLONNES_DEFS).forEach(([t, d]) => {
    doc.setFont("helvetica", "bold"); doc.setFontSize(7.3); ink(NAVY);
    doc.text(t, cx + 5, cy);
    doc.setFont("helvetica", "normal"); doc.setFontSize(7); gris(75);
    const l = doc.splitTextToSize(d, cw - 36);
    doc.text(l, cx + 31, cy);
    cy += Math.max(1, l.length) * 3.15 + 1.75;
  });
}

function fmtDelaiHM(h) {
  if (h === null || h === undefined || isNaN(h)) return "—";
  const totalMin = Math.max(0, Math.round(h * 60));
  const jourMin = SLA_JOUR_H * 60;
  const j = Math.floor(totalMin / jourMin);
  const hh = Math.floor((totalMin % jourMin) / 60);
  const mm = String(totalMin % 60).padStart(2, "0");
  return j ? j + tr(" j ouvré" + (j > 1 ? "s" : ""), " bus. day" + (j > 1 ? "s" : "")) + " " + hh + " h " + mm : hh + " h " + mm + " min";
}
function dessinerRapportTicketsPdf(jsPDF, opts) {
  const langPrec = RT_LANG;
  RT_LANG = opts.lang === "en" ? "en" : "fr";
  try { return _dessinerRapportTicketsPdf(jsPDF, opts); } finally { RT_LANG = langPrec; }
}
function _dessinerRapportTicketsPdf(jsPDF, opts) {
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
  const pageW = 297, pageH = 210, mL = 12, mR = 12, W = pageW - mL - mR;
  const NAVY = [15, 15, 36], GOLD = [201, 168, 76], GOLD2 = [168, 135, 46];
  const BLEU = [43, 108, 176], VERT = [47, 133, 90], ORANGE = [221, 107, 32], ROUGE = [197, 48, 48], GRIS = [113, 128, 150], VIOLET = [107, 70, 193];
  const fill = (c) => doc.setFillColor(c[0], c[1], c[2]);
  const ink = (c) => doc.setTextColor(c[0], c[1], c[2]);
  const pale = (c, a) => [Math.round(255 - (255 - c[0]) * a), Math.round(255 - (255 - c[1]) * a), Math.round(255 - (255 - c[2]) * a)];
  const tzo = opts.timeZone ? { timeZone: opts.timeZone } : {};
  const fmtD = (d) => { try { const x = new Date(d); return x.toLocaleDateString(tr("fr-FR", "en-GB"), tzo) + " " + x.toLocaleTimeString(tr("fr-FR", "en-GB"), { ...tzo, hour: "2-digit", minute: "2-digit" }); } catch (e) { return "—"; } };
  const PRIO_C = { "Urgent": ROUGE, "Haute": ORANGE, "Moyenne": BLEU, "Basse": GRIS };
  const rows = opts.rows || [], st = opts.stats || statsRapportTickets(rows);
  // jsPDF (police standard) ne sait pas afficher les emojis : on les retire des titres
  const propre = (t) => String(t || "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/[^\u0000-ÿ•€]/g, "").replace(/\s+/g, " ").trim();
  let y = 0;

  dessinerPageGarde(doc, opts, { NAVY, GOLD, GOLD2, BLEU, VERT, ORANGE, ROUGE, GRIS, VIOLET, fill, ink, pale, PRIO_C, propre });
  doc.addPage();

  // ---- En-tête : bandeau bleu nuit + liseré or ----
  fill(NAVY); doc.rect(0, 0, pageW, 32, "F");
  fill(GOLD); doc.rect(0, 32, pageW, 1.2, "F");
  ink(GOLD); doc.setFont("helvetica", "bold"); doc.setFontSize(18);
  doc.text("DSI HOTEL", mL, 13);
  doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "normal"); doc.setFontSize(11);
  doc.text(tr("Rapport de suivi des tickets", "Support ticket report"), mL, 20.5);
  doc.setFontSize(7.5); doc.setTextColor(185, 185, 205);
  doc.text("60 Rue François 1er, 75008 Paris  •  +33 1 84 18 02 23  •  support@dsihotel.com", mL, 26.5);

  // Logo de l'hôtel : cadre blanc ajusté au logo (ou nom de l'hôtel à défaut)
  const PAD = 1.8, maxLW = 60, maxLH = 22, bandeH = 32;
  let logoOk = false;
  if (opts.logo && opts.logo.data) {
    try {
      let lw = opts.logo.w, lh = opts.logo.h;
      if (!lw || !lh) { const pr = doc.getImageProperties(opts.logo.data); lw = pr.width; lh = pr.height; }
      const r = lw / lh;
      let w = maxLW, h = w / r; if (h > maxLH) { h = maxLH; w = h * r; }
      const boxW = w + PAD * 2, boxH = h + PAD * 2, boxX = pageW - mR - boxW, boxY = (bandeH - boxH) / 2;
      doc.setFillColor(255, 255, 255); doc.roundedRect(boxX, boxY, boxW, boxH, 1.5, 1.5, "F");
      doc.addImage(opts.logo.data, opts.logo.format || "PNG", boxX + PAD, boxY + PAD, w, h);
      logoOk = true;
    } catch (e) {}
  }
  if (!logoOk) {
    const boxW = 58, boxH = 20, boxX = pageW - mR - boxW, boxY = (bandeH - boxH) / 2;
    doc.setFillColor(255, 255, 255); doc.roundedRect(boxX, boxY, boxW, boxH, 1.5, 1.5, "F");
    ink(NAVY); doc.setFont("helvetica", "bold"); doc.setFontSize(10);
    const l = doc.splitTextToSize(opts.hotelName || "—", boxW - 6).slice(0, 2);
    doc.text(l, boxX + boxW / 2, boxY + boxH / 2 + (l.length > 1 ? -1.2 : 1.5), { align: "center" });
  }

  // ---- Établissement + période ----
  y = 43;
  ink(NAVY); doc.setFont("helvetica", "bold"); doc.setFontSize(15);
  doc.text(opts.hotelName || "—", mL, y);
  const per = tr("Période : ", "Period: ") + (opts.periode || "—");
  doc.setFont("helvetica", "bold"); doc.setFontSize(9);
  const pw = doc.getTextWidth(per) + 10;
  fill(pale(GOLD, 0.18)); doc.roundedRect(pageW - mR - pw, y - 5.5, pw, 8, 4, 4, "F");
  ink(GOLD2); doc.text(per, pageW - mR - pw / 2, y - 0.3, { align: "center" });

  // ---- Tableau de bord, ligne 1 : 4 tuiles ----
  y = 49;
  const slaC = st.slaPct == null ? GRIS : st.slaPct >= 90 ? VERT : st.slaPct >= 75 ? ORANGE : ROUGE;
  const tuiles = [
    { l: tr("CRÉÉS SUR LA PÉRIODE", "CREATED IN PERIOD"), v: String(st.crees || 0), s: tr("nouvelles demandes de l'hôtel", "new tickets from the hotel"), c: NAVY },
    { l: tr("FERMÉS SUR LA PÉRIODE", "CLOSED IN PERIOD"), v: String(st.fermes || 0), s: tr("y compris tickets antérieurs", "including older tickets"), c: VERT },
    { l: tr("EN COURS AU ", "STILL OPEN AT ") + (opts.finPeriode || "").toUpperCase(), v: String(st.enCoursFin || 0), s: st.enCoursPresta ? tr("dont " + st.enCoursPresta + " suivi(s) chez un prestataire", "incl. " + st.enCoursPresta + " followed up with a third party") : tr("reste à traiter en fin de période", "remaining at the end of the period"), c: BLEU },
    { l: tr("RESPECT DES SLA", "SLA COMPLIANCE"), v: st.slaPct == null ? "—" : st.slaPct + " %", s: st.slaEvalues ? tr(st.horsSla + " ticket(s) hors SLA sur " + st.slaEvalues, st.horsSla + " ticket(s) outside SLA out of " + st.slaEvalues) : tr("aucun ticket évaluable", "no ticket to assess"), c: slaC },
  ];
  const gap = 5, tw = (W - gap * 3) / 4, th = 20;
  tuiles.forEach((t, i) => {
    const x = mL + i * (tw + gap);
    fill(pale(t.c, 0.09)); doc.roundedRect(x, y, tw, th, 2.5, 2.5, "F");
    fill(t.c); doc.rect(x, y + 2.5, 1.6, th - 5, "F");
    ink(t.c); doc.setFont("helvetica", "bold"); doc.setFontSize(7.3);
    doc.text(t.l, x + 6, y + 5.8);
    doc.setFontSize(16); doc.text(t.v, x + 6, y + 13.8);
    doc.setFont("helvetica", "normal"); doc.setFontSize(6.8); doc.setTextColor(110, 110, 125);
    doc.text(t.s, x + 6, y + 17.8);
  });
  y += th + 5;

  // ---- Ligne 2 à gauche : tableau par priorité ----
  const boxH = 36, Lw = 153, Rx = mL + Lw + gap, Rw = W - Lw - gap;
  fill([247, 247, 251]); doc.roundedRect(mL, y, Lw, boxH, 2.5, 2.5, "F");
  ink(NAVY); doc.setFont("helvetica", "bold"); doc.setFontSize(7.5);
  doc.text(tr("PAR PRIORITÉ (tickets créés sur la période)", "BY PRIORITY (tickets created in the period)"), mL + 4, y + 5.3);
  const pc = [{ t: tr("Priorité", "Priority"), w: 30 }, { t: tr("Cible 1re rép.", "1st resp. target"), w: 22 }, { t: tr("Cible résolution", "Resolution target"), w: 26 }, { t: "Tickets", w: 16, a: "center" }, { t: tr("Hors SLA réponse", "Response SLA missed"), w: 29, a: "center" }, { t: tr("Hors SLA résolution", "Resolution SLA missed"), w: 30, a: "center" }];
  let px = mL;
  doc.setFont("helvetica", "bold"); doc.setFontSize(6.6); doc.setTextColor(120, 120, 135);
  pc.forEach(c => { doc.text(c.t, c.a === "center" ? px + c.w / 2 : px + 4, y + 10.5, c.a === "center" ? { align: "center" } : undefined); px += c.w; });
  doc.setDrawColor(226, 226, 234); doc.setLineWidth(0.2); doc.line(mL + 3, y + 12, mL + Lw - 3, y + 12);
  const pctTxt = (n, tot) => n + (tot ? " (" + Math.round(100 * n / tot) + " %)" : "");
  (st.parPrio || []).forEach((p, i) => {
    const yy = y + 16.4 + i * 5;
    const c = PRIO_C[p.p] || GRIS;
    px = mL;
    doc.setFont("helvetica", "bold"); doc.setFontSize(7.2);
    const lab = p.code + " " + prioLbl(p.p), lw = doc.getTextWidth(lab) + 5;
    fill(pale(c, 0.16)); doc.roundedRect(px + 3, yy - 3.2, lw, 4.4, 2.2, 2.2, "F");
    ink(c); doc.text(lab, px + 5.5, yy); px += pc[0].w;
    doc.setFont("helvetica", "normal"); doc.setFontSize(7.6); doc.setTextColor(70, 70, 85);
    doc.text(fmtCibleSla(p.rep), px + 4, yy); px += pc[1].w;
    doc.text(fmtCibleSla(p.res), px + 4, yy); px += pc[2].w;
    doc.setFont("helvetica", "bold"); ink(NAVY); doc.text(String(p.n), px + pc[3].w / 2, yy, { align: "center" }); px += pc[3].w;
    ink(p.horsRep ? ROUGE : VERT); doc.text(pctTxt(p.horsRep, p.n), px + pc[4].w / 2, yy, { align: "center" }); px += pc[4].w;
    ink(p.horsRes ? ROUGE : VERT); doc.text(pctTxt(p.horsRes, p.n), px + pc[5].w / 2, yy, { align: "center" });
  });

  // ---- Ligne 2 à droite : délais + incidents / demandes ----
  const hh = (boxH - 3) / 2;
  fill([247, 247, 251]); doc.roundedRect(Rx, y, Rw, hh, 2.5, 2.5, "F");
  ink(NAVY); doc.setFont("helvetica", "bold"); doc.setFontSize(7.3);
  doc.text(tr("DÉLAIS MÉDIANS (heures ouvrées)", "MEDIAN TIMES (business hours)"), Rx + 4, y + 5.2);
  const demi = (Rw - 8) / 2;
  [[tr("1re réponse", "First response"), st.delaiMed, st.delaiMoy], [tr("Résolution", "Resolution"), st.resolMed, st.resolMoy]].forEach(([lbl, med, moy], i) => {
    const x = Rx + 4 + i * demi;
    doc.setFont("helvetica", "normal"); doc.setFontSize(6.8); doc.setTextColor(110, 110, 125);
    doc.text(lbl + (moy != null ? tr("  (moy. ", "  (avg. ") + fmtDelaiHM(moy) + ")" : ""), x, y + 9.6);
    ink(NAVY); doc.setFont("helvetica", "bold"); doc.setFontSize(12);
    doc.text(fmtDelaiHM(med), x, y + 15);
  });
  const y2 = y + hh + 3;
  fill([247, 247, 251]); doc.roundedRect(Rx, y2, Rw, hh, 2.5, 2.5, "F");
  ink(NAVY); doc.setFont("helvetica", "bold"); doc.setFontSize(7.3);
  doc.text(tr("INCIDENTS / DEMANDES", "INCIDENTS / REQUESTS"), Rx + 4, y2 + 5.2);
  const totT = (st.incidents || 0) + (st.demandes || 0);
  const bw = Rw - 8, bx = Rx + 4, by = y2 + 7.6;
  fill([226, 226, 234]); doc.roundedRect(bx, by, bw, 3.2, 1.6, 1.6, "F");
  if (totT) {
    const wi = bw * st.incidents / totT;
    if (st.incidents) { fill(ORANGE); doc.roundedRect(bx, by, Math.max(wi, 3.2), 3.2, 1.6, 1.6, "F"); }
    if (st.demandes) { fill(VIOLET); doc.roundedRect(bx + wi, by, Math.max(bw - wi, 3.2), 3.2, 1.6, 1.6, "F"); }
  }
  doc.setFont("helvetica", "bold"); doc.setFontSize(7.6);
  ink(ORANGE); doc.text(st.incidents + " incident(s)" + (totT ? " - " + Math.round(100 * st.incidents / totT) + " %" : ""), bx, y2 + 15);
  ink(VIOLET); doc.text(st.demandes + tr(" demande(s)", " request(s)") + (totT ? " - " + Math.round(100 * st.demandes / totT) + " %" : ""), bx + bw, y2 + 15, { align: "right" });
  y += boxH + 5;

  // ---- Tableau des tickets ----
  const cols = [
    { t: tr("Référence", "Reference"), w: 27 },
    { t: tr("Titre", "Subject"), w: 74 },
    { t: "Type", w: 20 },
    { t: tr("Priorité", "Priority"), w: 19 },
    { t: tr("Statut", "Status"), w: 20 },
    { t: tr("Ouvert le", "Opened"), w: 27 },
    { t: tr("Fermé le", "Closed"), w: 27 },
    { t: tr("1re réponse", "1st response"), w: 28 },
    { t: tr("Résolution", "Resolution"), w: 31 },
  ];
  const drawHeader = () => {
    fill(NAVY); doc.roundedRect(mL, y, W, 8.5, 1.5, 1.5, "F");
    ink(GOLD); doc.setFont("helvetica", "bold"); doc.setFontSize(8);
    let x = mL;
    cols.forEach(c => { doc.text(c.t, x + 2.5, y + 5.6); x += c.w; });
    y += 10;
  };
  drawHeader();

  if (!rows.length) {
    ink(GRIS); doc.setFont("helvetica", "italic"); doc.setFontSize(10);
    doc.text(tr("Aucun ticket sur cette période.", "No tickets in this period."), mL + 2.5, y + 6);
  }
  const pill = (txt, c, x, yy) => {
    doc.setFont("helvetica", "bold"); doc.setFontSize(7.3);
    const w = doc.getTextWidth(txt) + 5;
    fill(pale(c, 0.16)); doc.roundedRect(x, yy - 3.6, w, 5.2, 2.6, 2.6, "F");
    ink(c); doc.text(txt, x + 2.5, yy);
  };
  const cellDelai = (h, etat, x, yy, enCours) => {
    if (h === null || h === undefined) {
      if (etat === "ko") pill(tr("en retard", "overdue"), ROUGE, x, yy);
      else { ink(GRIS); doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.text(enCours ? tr("en cours", "open") : "—", x + 0.5, yy); }
      return;
    }
    pill(fmtDelaiHM(h), etat === "ko" ? ROUGE : VERT, x, yy);
  };
  rows.forEach((r, i) => {
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.3);
    const titreLines = doc.splitTextToSize(propre(r.subject) || tr("(sans objet)", "(no subject)"), cols[1].w - 4).slice(0, 3);
    const rowH = Math.max(8, titreLines.length * 3.7 + 4.2);
    if (y + rowH > pageH - 14) { doc.addPage(); y = 14; drawHeader(); }
    const ferme = r.status === "closed";
    if (i % 2 === 0) { doc.setFillColor(247, 247, 251); doc.rect(mL, y, W, rowH, "F"); }
    fill(ferme ? VERT : r.prestataire ? VIOLET : BLEU); doc.rect(mL, y, 1.2, rowH, "F");
    const yt = y + 5.2;
    let x = mL;
    ink(GOLD2); doc.setFont("helvetica", "bold"); doc.setFontSize(7.6);
    doc.text(String(r.reference || "—"), x + 3, yt); x += cols[0].w;
    ink([30, 30, 46]); doc.setFont("helvetica", "normal"); doc.setFontSize(8.3);
    doc.text(titreLines, x + 2, yt); x += cols[1].w;
    doc.setFont("helvetica", "bold"); doc.setFontSize(7.6);
    ink(r.type === "demande" ? VIOLET : ORANGE); doc.text(r.type === "demande" ? tr("Demande", "Request") : "Incident", x + 2.5, yt); x += cols[2].w;
    pill(r.priority ? prioLbl(r.priority) : "—", PRIO_C[r.priority] || GRIS, x + 1.5, yt); x += cols[3].w;
    if (!ferme && r.prestataire) pill(tr("Prestataire", "Third party"), VIOLET, x + 1.5, yt); else pill(ferme ? tr("Fermé", "Closed") : tr("Ouvert", "Open"), ferme ? VERT : BLEU, x + 1.5, yt); x += cols[4].w;
    doc.setFont("helvetica", "normal"); doc.setFontSize(7.6); doc.setTextColor(80, 80, 95);
    doc.text(r.created_at ? fmtD(r.created_at) : "—", x + 2, yt); x += cols[5].w;
    doc.text(r.closed_at ? fmtD(r.closed_at) : "—", x + 2, yt); x += cols[6].w;
    cellDelai(r.delaiH, r.slaRep, x + 1.5, yt, false); x += cols[7].w;
    if (r.prestataire) {
      if (r.resolH !== null) { ink(GRIS); doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.text(fmtDelaiHM(r.resolH), x + 1.5, yt); }
      ink(VIOLET); doc.setFont("helvetica", "bold"); doc.setFontSize(6.6);
      doc.text(doc.splitTextToSize(tr("Suivi ", "Follow-up ") + propre(r.prestataire), cols[8].w - 3)[0], x + 1.5, r.resolH !== null ? yt + 3.4 : yt);
    } else cellDelai(r.resolH, r.slaRes, x + 1.5, yt, !ferme);
    y += rowH;
  });

  // Légende + pied de page sur chaque page
  const cibles = SLA_PRIORITES.map(s => s.code + " " + fmtCibleSla(s.rep) + " / " + fmtCibleSla(s.res)).join("  ·  ");
  const pages = doc.internal.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 226, 234); doc.setLineWidth(0.3); doc.line(mL, pageH - 11, pageW - mR, pageH - 11);
    doc.setFont("helvetica", "normal"); doc.setFontSize(6.8); doc.setTextColor(150, 150, 160);
    if (p > 1) doc.text(tr("Délais en heures ouvrées (lun.-ven. " + SLA_H_DEBUT + " h-" + SLA_H_FIN + " h, 1 j ouvré = " + SLA_JOUR_H + " h). Vert : dans la cible SLA, rouge : hors SLA. Cibles 1re réponse / résolution : " + cibles + ". Définitions en page 1.",
      "Business hours (Mon-Fri " + SLA_H_DEBUT + ":00-" + SLA_H_FIN + ":00, 1 bus. day = " + SLA_JOUR_H + " h). Green: within SLA, red: SLA missed. Targets (1st resp. / resolution): " + cibles + ". See page 1."), mL, pageH - 7.3);
    doc.text(tr("Document généré le ", "Generated on ") + (opts.genereLe || new Date().toLocaleString(tr("fr-FR", "en-GB"))) + " - DSI Hotel", mL, pageH - 3.8);
    doc.text("Page " + p + " / " + pages, pageW - mR, pageH - 3.8, { align: "right" });
  }
  return doc;
}


// =====================================================================
//  ENVOI PROGRAMMÉ : logique de la fonction
// =====================================================================
const SB_URL = Deno.env.get("SUPABASE_URL");
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const CRON_SECRET = Deno.env.get("CRON_SECRET") || "";
const MS_TENANT_ID = Deno.env.get("MS_TENANT_ID");
const MS_CLIENT_ID = Deno.env.get("MS_CLIENT_ID");
const MS_CLIENT_SECRET = Deno.env.get("MS_CLIENT_SECRET");
const EXPEDITEUR = Deno.env.get("MAIL_FROM") || "support@dsihotel.fr";
const REPONDRE_A = "support@dsihotel.com";

// ---- Supabase REST (clé service : ignore les règles RLS) ----
async function sbGet(chemin) {
  const tout = [];
  for (let from = 0; from < 20000; from += 1000) {
    const r = await fetch(SB_URL + "/rest/v1/" + chemin, { headers: { apikey: SB_KEY, Authorization: "Bearer " + SB_KEY, Range: from + "-" + (from + 999), "Range-Unit": "items" } });
    if (!r.ok) throw new Error("Supabase " + r.status + " : " + (await r.text()).slice(0, 300));
    const d = await r.json();
    tout.push(...d);
    if (d.length < 1000) break;
  }
  return tout;
}
async function sbPatch(table, id, champs) {
  const r = await fetch(SB_URL + "/rest/v1/" + table + "?id=eq." + id, { method: "PATCH", headers: { apikey: SB_KEY, Authorization: "Bearer " + SB_KEY, "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify(champs) });
  if (!r.ok) throw new Error("Mise à jour " + table + " : " + r.status + " " + (await r.text()).slice(0, 200));
}

// ---- Mêmes exclusions que le rapport du portail (alertes automatiques) ----
const estAlerteAuto = (t) => /defender-noreply@/i.test(String(t.contact_email || "")) || ["m365", "sophos", "checkcentral"].includes(t.source);

// ---- Heure de Paris ----
const pad2 = (n) => String(n).padStart(2, "0");
function maintenantParis() { const p = partiesParis(Date.now()); return { ...p, iso: p.y + "-" + pad2(p.m + 1) + "-" + pad2(p.d) }; }
// Mois complet précédant la date donnée (heure de Paris)
function moisPrecedent(p) {
  const y = p.m === 0 ? p.y - 1 : p.y, m = p.m === 0 ? 11 : p.m - 1;
  const du = parisVersUtc(y, m, 1, 0), au = parisVersUtc(m === 11 ? y + 1 : y, (m + 1) % 12, 1, 0) - 1000;
  const fin = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return { cle: y + "-" + pad2(m + 1), du, au, libelle: "01/" + pad2(m + 1) + "/" + y + " to " + fin + "/" + pad2(m + 1) + "/" + y, fin: fin + "/" + pad2(m + 1) + "/" + y };
}

// ---- Logo de l'hôtel (PNG ou JPEG uniquement ; sinon le nom de l'hôtel est affiché) ----
async function chargerLogo(url) {
  if (!url) return null;
  try {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 6000);
    // Stockage « uploads » privé (déc. 2026) : lecture avec la clé service si le logo y est hébergé.
    const prive = String(url).includes("/storage/v1/object/public/uploads/");
    const r = await fetch(prive ? String(url).replace("/storage/v1/object/public/", "/storage/v1/object/authenticated/") : url,
      { signal: ctl.signal, headers: prive ? { apikey: SB_KEY, Authorization: "Bearer " + SB_KEY } : {} }); clearTimeout(tm);
    if (!r.ok) return null;
    const b = new Uint8Array(await r.arrayBuffer());
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) return { data: b, format: "PNG" };
    if (b[0] === 0xFF && b[1] === 0xD8) return { data: b, format: "JPEG" };
    return null;
  } catch (e) { return null; }
}

function base64(u8) {
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}

// ---- Fabrication du rapport d'un hôtel pour un mois ----
async function construireRapport(hotel, mois, langue) {
  const isoDu = new Date(mois.du).toISOString(), isoAu = new Date(mois.au).toISOString();
  const cols = "id,hotel_id,contact_email,contact_role,subject,message,category,priority,status,source,reference,created_at,closed_at,prestataire,type_ticket";
  const tks = (await sbGet("tickets?select=" + cols + "&hotel_id=eq." + hotel.id +
    "&created_at=lte." + encodeURIComponent(isoAu) +
    "&or=(" + encodeURIComponent("created_at.gte." + isoDu + ",closed_at.gte." + isoDu + ",status.neq.closed") + ")" +
    "&order=created_at.desc"))
    .filter(t => !estAlerteAuto(t) && t.category !== "Sauvegarde" && !/\[Sophos\]/i.test(String(t.subject || "")));
  const msgsByTicket = {};
  for (let i = 0; i < tks.length; i += 100) {
    const lot = tks.slice(i, i + 100).map(t => t.id).join(",");
    const msgs = await sbGet("ticket_messages?select=ticket_id,sender_role,created_at&ticket_id=in.(" + lot + ")&order=created_at.asc");
    msgs.forEach(m => { (msgsByTicket[m.ticket_id] = msgsByTicket[m.ticket_id] || []).push(m); });
  }
  const rows = calculerRapportTickets(tks, msgsByTicket, mois.du, mois.au);
  const stats = statsRapportTickets(rows);
  const logo = await chargerLogo(hotel.logo_url);
  const genereLe = new Date().toLocaleString(langue === "en" ? "en-GB" : "fr-FR", { timeZone: "Europe/Paris" });
  const doc = dessinerRapportTicketsPdf(jsPDF, {
    hotelName: hotel.name, logo, lang: langue, timeZone: "Europe/Paris", genereLe,
    periode: langue === "en" ? mois.libelle : mois.libelle.replace(" to ", " au "),
    finPeriode: mois.fin, rows, stats,
  });
  return { pdf: new Uint8Array(doc.output("arraybuffer")), stats };
}

// ---- Envoi Microsoft Graph (même application Entra que les Workers) ----
async function jetonGraph() {
  const r = await fetch("https://login.microsoftonline.com/" + MS_TENANT_ID + "/oauth2/v2.0/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: MS_CLIENT_ID, client_secret: MS_CLIENT_SECRET, scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" }),
  });
  const d = await r.json();
  if (!d.access_token) throw new Error("Jeton Microsoft refusé : " + (d.error_description || d.error || r.status));
  return d.access_token;
}
async function envoyerMail(destinataires, sujet, html, pj) {
  const jeton = await jetonGraph();
  const r = await fetch("https://graph.microsoft.com/v1.0/users/" + encodeURIComponent(EXPEDITEUR) + "/sendMail", {
    method: "POST", headers: { Authorization: "Bearer " + jeton, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: {
        subject: sujet,
        body: { contentType: "HTML", content: html },
        toRecipients: destinataires.map(a => ({ emailAddress: { address: a } })),
        replyTo: [{ emailAddress: { address: REPONDRE_A } }],
        attachments: [{ "@odata.type": "#microsoft.graph.fileAttachment", name: pj.nom, contentType: "application/pdf", contentBytes: pj.b64 }],
      },
      saveToSentItems: true,
    }),
  });
  if (!r.ok) throw new Error("Envoi Microsoft " + r.status + " : " + (await r.text()).slice(0, 300));
}

const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function corpsMail(hotel, mois, st, langue) {
  const en = langue === "en";
  const ligne = en
    ? st.crees + " ticket(s) created and " + st.fermes + " closed during the month, " + st.enCoursFin + " still open at " + mois.fin + "." +
      (st.slaPct != null ? " SLA compliance: " + st.slaPct + " %." : "")
    : st.crees + " ticket(s) créé(s) et " + st.fermes + " fermé(s) sur le mois, " + st.enCoursFin + " en cours au " + mois.fin + "." +
      (st.slaPct != null ? " Respect des SLA : " + st.slaPct + " %." : "");
  const p = (t) => '<p style="margin:0 0 12px">' + t + "</p>";
  return '<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#1a1a3e;line-height:1.5">' +
    p(en ? "Hello," : "Bonjour,") +
    p(en ? "Please find attached the monthly service report for <b>" + esc(hotel.name) + "</b> covering " + mois.libelle + "."
         : "Veuillez trouver ci-joint le rapport mensuel de service de <b>" + esc(hotel.name) + "</b> pour la période du " + mois.libelle.replace(" to ", " au ") + ".") +
    p((en ? "Summary: " : "Synthèse : ") + esc(ligne)) +
    p(en ? "Please do not hesitate to contact us with any questions." : "Nous restons à votre disposition pour toute question.") +
    '<p style="margin:18px 0 0;font-size:13px;color:#555"><b style="color:#0F0F24">DSI Hotel</b> — ' + (en ? "Support" : "Support") +
    '<br>60 Rue François 1er, 75008 Paris • +33 1 84 18 02 23<br><a href="mailto:support@dsihotel.com" style="color:#A8872E">support@dsihotel.com</a></p></div>';
}

// ---- Traitement d'une planification ----
async function traiter(plan, hotel, mois, test) {
  const langue = plan.langue === "fr" ? "fr" : "en";
  const dest = String(plan.destinataires || "").split(/[\s,;]+/).map(a => a.trim().toLowerCase()).filter(a => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a));
  if (!dest.length) throw new Error("aucun destinataire valide");
  const { pdf, stats } = await construireRapport(hotel, mois, langue);
  const sujet = "DSI Hotel - Monthly Service Report - " + mois.cle + (test ? " [TEST]" : "");
  const nom = "DSI_Hotel_Monthly_Service_Report_" + mois.cle + "_" + hotel.name.replace(/[^\w]+/g, "_") + ".pdf";
  await envoyerMail(dest, sujet, corpsMail(hotel, mois, stats, langue), { nom, b64: base64(pdf) });
  return dest;
}

async function executer({ force, id }) {
  const now = maintenantParis();
  const plans = await sbGet("rapports_planifies?select=*" + (id ? "&id=eq." + id : "&actif=eq.true"));
  const hotels = {};
  (await sbGet("hotels?select=id,name,logo_url")).forEach(h => { hotels[h.id] = h; });
  const mois = moisPrecedent(now);
  const journal = [];
  for (const plan of plans) {
    const hotel = hotels[plan.hotel_id];
    const heure = plan.heure ?? 9;
    const dueMensuel = now.d === (plan.jour || 5) && now.h >= heure && plan.dernier_mois !== mois.cle;
    const dueTest = plan.test_le === now.iso && now.h >= heure && plan.test_envoye_le !== now.iso;
    if (!force && !dueMensuel && !dueTest) continue;
    const test = force || (!dueMensuel && dueTest);
    try {
      if (!hotel) throw new Error("établissement introuvable");
      const dest = await traiter(plan, hotel, mois, test);
      const maj = { dernier_envoi: new Date().toISOString(), dernier_statut: "OK " + (test ? "test " : "") + mois.cle + " → " + dest.join(", ") };
      if (dueMensuel && !force) maj.dernier_mois = mois.cle;
      if (dueTest && !force) maj.test_envoye_le = now.iso;
      await sbPatch("rapports_planifies", plan.id, maj);
      journal.push({ hotel: hotel.name, ok: true, dest, mois: mois.cle, test });
    } catch (e) {
      const msg = String(e && e.message || e).slice(0, 400);
      try { await sbPatch("rapports_planifies", plan.id, { dernier_statut: "ERREUR " + now.iso + " " + pad2(now.h) + "h : " + msg }); } catch (e2) {}
      journal.push({ hotel: hotel ? hotel.name : plan.hotel_id, ok: false, erreur: msg });
    }
  }
  return { heureParis: now.iso + " " + pad2(now.h) + ":" + pad2(now.mi), mois: mois.cle, traites: journal };
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const cle = req.headers.get("x-cron-secret") || url.searchParams.get("key") || "";
  if (!CRON_SECRET || cle !== CRON_SECRET) return new Response("Non autorisé", { status: 401 });
  try {
    // ?envoyer=<id de la planification> : envoi immédiat (test), sans tenir compte de la date
    const id = url.searchParams.get("envoyer");
    if (id !== null && !/^[0-9a-f-]{36}$/i.test(id)) return new Response("Identifiant de planification invalide", { status: 400 });
    const res = await executer({ force: id !== null, id });
    return new Response(JSON.stringify(res, null, 2), { headers: { "Content-Type": "application/json; charset=utf-8" } });
  } catch (e) {
    return new Response(JSON.stringify({ erreur: String(e && e.message || e) }), { status: 500, headers: { "Content-Type": "application/json" } });
  }
});