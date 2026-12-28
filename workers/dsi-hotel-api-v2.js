/**
 * Worker DSI Hotel — API Admin sécurisée + Envoi d'emails (Resend) + Réception d'emails (Inbound)
 *
 * Routes :
 *   POST /send                         → envoie un email (texte + HTML, via Resend)
 *   POST /inbound                      → reçoit un email entrant (webhook Resend) et crée un ticket
 *   POST /notify-projet                → notifie team@dsihotel.fr de la création d'un projet
 *   POST /admin/create-client          → crée un hôtel + un compte superviseur (+ un compte standard optionnel)
 *   POST /admin/reset-password         → réinitialise le mot de passe d'un compte
 *   POST /admin/update-account-email   → change l'adresse email (et le mot de passe) d'un compte existant
 *   POST /admin/delete-client          → supprime l'hôtel et ses comptes de connexion
 *   POST /admin/list-admins            → liste les admins (super-admin uniquement)
 *   POST /admin/create-admin           → crée un admin avec permissions + email de bienvenue (super-admin uniquement)
 *   POST /admin/update-admin-permissions → modifie les permissions d'un admin (super-admin uniquement)
 *   POST /admin/delete-admin           → supprime un admin (super-admin uniquement)
 */

/* ═══════════════════════════════════════════════════════════════════════════
 * ENVOI D'EMAILS VIA MICROSOFT 365 (Microsoft Graph API)
 * ---------------------------------------------------------------------------
 * Remplace Resend. Envoie depuis support@dsihotel.fr (boîte M365, domaine
 * déjà vérifié dans le tenant) avec un Reply-To forcé sur support@dsihotel.com
 * afin que les réponses des clients arrivent sur Cloudflare Email Routing
 * (inbound .com) et non sur M365 — ce qui préserve le threading par sujet.
 *
 * VARIABLES CLOUDFLARE À CONFIGURER (Settings → Variables) :
 *   - MS_TENANT_ID       (Texte)   : ID du tenant Entra ID (Azure AD)
 *   - MS_CLIENT_ID       (Texte)   : Application (client) ID de l'App Registration
 *   - MS_CLIENT_SECRET   (Secret)  : valeur du client secret créé dans l'App
 *   - MS_SENDER          (Texte, optionnel) : boîte expéditrice.
 *       Défaut : support@dsihotel.fr
 *   - MS_REPLY_TO        (Texte, optionnel) : adresse de réponse forcée.
 *       Défaut : support@dsihotel.com
 *
 * PERMISSION AZURE REQUISE : Mail.Send (type Application) + consentement admin.
 * Restreindre de préférence via ApplicationAccessPolicy (PowerShell) à la
 * seule boîte support@dsihotel.fr.
 * ═══════════════════════════════════════════════════════════════════════════ */

const MS_SENDER_DEFAUT = "support@dsihotel.fr";
const MS_REPLY_TO_DEFAUT = "support@dsihotel.com";
const PLANNING_MAILBOX_DEFAUT = "info@dsihotel.fr"; // boîte dont le calendrier sert de planning d'équipe
const PLANNING_TZ = "Romance Standard Time";          // fuseau Paris / Madrid (nom Windows)

// Cache du token en mémoire du Worker (isolate). Évite de redemander un token
// à chaque envoi. Le token M365 dure ~3600 s ; on garde une marge de sécurité.
let _msTokenCache = { token: null, exp: 0 };

async function msGetToken(env) {
  const now = Math.floor(Date.now() / 1000);
  if (_msTokenCache.token && _msTokenCache.exp > now + 60) {
    return _msTokenCache.token;
  }
  const tenant = env.MS_TENANT_ID;
  const url = `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`;
  const params = new URLSearchParams({
    client_id: env.MS_CLIENT_ID,
    client_secret: env.MS_CLIENT_SECRET,
    scope: "https://graph.microsoft.com/.default",
    grant_type: "client_credentials",
  });
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error("Token M365 refusé (" + res.status + ") " + t.slice(0, 200));
  }
  const data = await res.json();
  _msTokenCache = {
    token: data.access_token,
    exp: now + (data.expires_in || 3600),
  };
  return data.access_token;
}

// Normalise une liste d'adresses (chaîne, tableau, séparateurs , ou ;) vers
// le format Graph : [{ emailAddress: { address } }].
function msRecipients(value) {
  if (!value) return [];
  const arr = Array.isArray(value) ? value : String(value).split(/[,;]/);
  return arr
    .map((a) => String(a).trim())
    .filter((a) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a))
    .map((a) => ({ emailAddress: { address: a } }));
}

/**
 * Envoie un email via Microsoft Graph.
 * @param {object} env
 * @param {object} msg
 *   - to          (string | string[])           destinataires (requis)
 *   - subject     (string)                        objet (requis)
 *   - text        (string)                        corps texte (fallback si pas de html)
 *   - html        (string, optionnel)             corps HTML
 *   - cc          (string | string[], optionnel)  copies
 *   - replyTo     (string, optionnel)             remplace le Reply-To par défaut
 *   - fromName    (string, optionnel)             nom affiché de l'expéditeur
 *   - attachments ([{ filename, content(base64) }], optionnel)
 * @returns {Promise<{ok:boolean, status:number, error?:string}>}
 */
async function sendViaGraph(env, msg) {
  const sender = (env.MS_SENDER || MS_SENDER_DEFAUT).trim();
  const replyToAddr = (msg.replyTo || env.MS_REPLY_TO || MS_REPLY_TO_DEFAUT).trim();

  const toList = msRecipients(msg.to);
  if (toList.length === 0) {
    return { ok: false, status: 400, error: "Aucun destinataire valide" };
  }

  const useHtml = !!msg.html;
  const body = {
    contentType: useHtml ? "HTML" : "Text",
    content: useHtml ? msg.html : (msg.text || ""),
  };

  const message = {
    subject: msg.subject || "(Sans objet)",
    body,
    toRecipients: toList,
  };

  const ccList = msRecipients(msg.cc);
  if (ccList.length > 0) message.ccRecipients = ccList;

  const replyList = msRecipients(replyToAddr);
  if (replyList.length > 0) message.replyTo = replyList;

  // Nom affiché de l'expéditeur (facultatif). L'adresse reste la boîte M365.
  const cleanName = String(msg.fromName || "").replace(/["<>\r\n]/g, "").trim();
  if (cleanName) {
    message.from = { emailAddress: { name: cleanName, address: sender } };
  }

  // Pièces jointes : Graph attend @odata.type + contentBytes (base64).
  // Si l'attachement porte un "cid" (Content-ID), on le marque inline : il est
  // alors référencé dans le HTML par <img src="cid:LE_CID"> et s'affiche DANS le
  // corps du mail (façon Outlook) au lieu d'apparaître en pièce jointe séparée.
  if (Array.isArray(msg.attachments) && msg.attachments.length > 0) {
    message.attachments = msg.attachments
      .filter((a) => a && a.content)
      .map((a) => {
        const att = {
          "@odata.type": "#microsoft.graph.fileAttachment",
          name: a.filename || "piece-jointe",
          contentBytes: a.content,
        };
        if (a.contentType) att.contentType = a.contentType;
        if (a.cid) {
          att.contentId = String(a.cid);
          att.isInline = true;
        }
        return att;
      });
  }

  let token;
  try {
    token = await msGetToken(env);
  } catch (e) {
    return { ok: false, status: 500, error: String((e && e.message) || e) };
  }

  const endpoint =
    `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(sender)}/sendMail`;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ message, saveToSentItems: true }),
  });

  // Graph renvoie 202 Accepted sans corps en cas de succès.
  if (res.status === 202) return { ok: true, status: 202 };

  const detail = await res.text().catch(() => "");
  return { ok: false, status: res.status, error: detail.slice(0, 300) };
}


const ALLOWED_ORIGINS = [
  "https://portail.dsihotel.com",
];

const SUPERADMIN_EMAIL = "support@dsihotel.com";

// ---- Sécurité (audit 10/12/2026) -------------------------------------------------
// Niveau d'authentification du jeton (aal1 = mot de passe seul, aal2 = MFA validée).
// Le jeton a déjà été validé par /auth/v1/user avant que l'on lise cette valeur.
function aalDuJeton(request) {
  try {
    const tk = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const part = tk.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(part + "=".repeat((4 - part.length % 4) % 4))).aal || "";
  } catch (e) { return ""; }
}
// MFA exigée pour les routes admin. Interrupteur de secours : variable EXIGER_MFA_ADMIN = "0".
const mfaAdminExigee = (env) => String(env.EXIGER_MFA_ADMIN || "1") !== "0";
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Identifiants qui finissent dans un filtre PostgREST (?id=eq.…) : on refuse tout ce qui n'est pas
// un UUID (ou un entier pour ninjaone_rapports). Sinon « not.is.null » viserait toute une table.
const CHAMPS_UUID = ["hotelId", "procedureId", "adminId", "deviceId", "ticketId"];
function idsInvalides(body) {
  const ko = CHAMPS_UUID.filter(k => body && body[k] != null && body[k] !== "" && !RE_UUID.test(String(body[k])));
  if (body && body.rapportId != null && !/^\d{1,18}$/.test(String(body.rapportId))) ko.push("rapportId");
  if (body && Array.isArray(body.hotelIds) && body.hotelIds.some(h => h && !RE_UUID.test(String(h)))) ko.push("hotelIds");
  return ko;
}
const echapperHtml = (x) => String(x == null ? "" : x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const ENTETES_PAGE = {
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Cache-Control": "no-store",
};
// -----------------------------------------------------------------------------------


let CURRENT_ORIGIN = ALLOWED_ORIGINS[0];

function corsHeaders() {
  const allowed = ALLOWED_ORIGINS.includes(CURRENT_ORIGIN) ? CURRENT_ORIGIN : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  };
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store", ...corsHeaders() } });
}

function sbHeaders(env) {
  return {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
  };
}

function sbJsonHeaders(env) {
  return { ...sbHeaders(env), "Content-Type": "application/json" };
}

// ===================== TOTP "maison" (RFC 6238) =====================
// Implémentation sans dépendance, via WebCrypto (disponible sur Workers).
const TOTP_B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

// Génère un secret base32 aléatoire (par défaut 20 octets -> 32 caractères).
function genTotpSecret(bytes = 20) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  let bits = 0, value = 0, out = "";
  for (let i = 0; i < buf.length; i++) {
    value = (value << 8) | buf[i];
    bits += 8;
    while (bits >= 5) {
      out += TOTP_B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += TOTP_B32[(value << (5 - bits)) & 31];
  return out;
}

// Décode un secret base32 en octets.
function b32Decode(secret) {
  const clean = String(secret || "").toUpperCase().replace(/=+$/g, "").replace(/\s/g, "");
  let bits = 0, value = 0;
  const out = [];
  for (const ch of clean) {
    const idx = TOTP_B32.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

// Calcule le code TOTP (6 chiffres) pour un secret et un "compteur" de fenêtre.
async function totpAt(secret, counter) {
  const key = b32Decode(secret);
  const msg = new Uint8Array(8);
  let c = counter;
  for (let i = 7; i >= 0; i--) { msg[i] = c & 0xff; c = Math.floor(c / 256); }
  const cryptoKey = await crypto.subtle.importKey(
    "raw", key, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]
  );
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, msg));
  const offset = sig[sig.length - 1] & 0x0f;
  const bin = ((sig[offset] & 0x7f) << 24) | ((sig[offset + 1] & 0xff) << 16) |
              ((sig[offset + 2] & 0xff) << 8) | (sig[offset + 3] & 0xff);
  return String(bin % 1000000).padStart(6, "0");
}

// Vérifie un code sur une fenêtre de +/- 1 pas (30 s) pour tolérer le décalage d'horloge.
async function totpVerify(secret, code, stepSeconds = 30, window = 1) {
  const clean = String(code || "").replace(/\s/g, "");
  if (!/^[0-9]{6}$/.test(clean)) return false;
  const counter = Math.floor(Date.now() / 1000 / stepSeconds);
  for (let w = -window; w <= window; w++) {
    if (await totpAt(secret, counter + w) === clean) return true;
  }
  return false;
}

// Construit l'URI otpauth:// (pour le QR code).
function otpauthUri(secret, label, issuer) {
  const l = encodeURIComponent(label);
  const i = encodeURIComponent(issuer);
  return `otpauth://totp/${i}:${l}?secret=${secret}&issuer=${i}&algorithm=SHA1&digits=6&period=30`;
}

// Récupère l'hôtel (id + emails) à partir de l'email de connexion fourni.
// Génère un PDF d'attestation minimal (sans dépendance) et le renvoie en base64.
function buildAttestationPdfBase64(lignes) {
  const esc = (s) => String(s == null ? "" : s).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  let content = "BT\n";
  // bandeau (rectangle bleu foncé)
  let pre = "0.10 0.10 0.24 rg\n0 800 595 42 re\nf\n";
  for (const ln of lignes) {
    const size = ln.size || 11;
    const font = ln.bold ? "F2" : "F1";
    const col = ln.white ? "1 1 1 rg" : (ln.gold ? "0.66 0.53 0.18 rg" : "0.15 0.15 0.20 rg");
    content += `${col}\n/${font} ${size} Tf\n1 0 0 1 ${ln.x || 55} ${ln.y} Tm\n(${esc(ln.text)}) Tj\n`;
  }
  content += "ET";
  const stream = pre + content;
  const objs = [];
  objs.push("<< /Type /Catalog /Pages 2 0 R >>");
  objs.push("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  objs.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>");
  objs.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  objs.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  objs.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>");
  let pdf = "%PDF-1.4\n";
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  offsets.forEach(off => { pdf += String(off).padStart(10, "0") + " 00000 n \n"; });
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  // Encode en base64 (latin1)
  let bin = "";
  for (let i = 0; i < pdf.length; i++) bin += String.fromCharCode(pdf.charCodeAt(i) & 0xff);
  return btoa(bin);
}

// Construit les lignes de l'attestation à partir d'une validation.
function attestationLignes(v) {
  const wrap = (s, n) => {
    const mots = String(s || "").split(/\s+/); const out = []; let cur = "";
    for (const m of mots) { if ((cur + " " + m).trim().length > n) { out.push(cur.trim()); cur = m; } else cur += " " + m; }
    if (cur.trim()) out.push(cur.trim()); return out;
  };
  const L = [
    { text: "ATTESTATION DE VALIDATION", size: 17, bold: true, white: true, y: 812 },
    { text: "Etablissement :", size: 11, bold: true, y: 760 }, { text: v.hotel_name || "-", size: 11, x: 200, y: 760 },
    { text: "Reference du ticket :", size: 11, bold: true, y: 742 }, { text: v.reference || "-", size: 11, x: 200, y: 742 },
    { text: "Demande :", size: 11, bold: true, y: 724 }, { text: v.titre || "-", size: 11, x: 200, y: 724 },
    { text: "Validee par :", size: 11, bold: true, y: 706 }, { text: v.validateur_email || "-", size: 11, x: 200, y: 706 },
    { text: "Date de validation :", size: 11, bold: true, y: 688 }, { text: (v.validated_at ? new Date(v.validated_at).toLocaleString("fr-FR") : "-"), size: 11, x: 200, y: 688 },
    { text: "Recapitulatif de la demande", size: 12, bold: true, gold: true, y: 656 },
  ];
  let y = 636;
  const recapLignes = String(v.recap || "").split("\n");
  for (const rl of recapLignes) {
    for (const sub of wrap(rl, 82)) { L.push({ text: sub, size: 9, y }); y -= 12; if (y < 60) break; }
    if (y < 60) break;
  }
  L.push({ text: "Document genere par le portail DSI Hotel - preuve de validation.", size: 8, y: 40 });
  return L;
}

async function hotelParEmailCompte(env, email) {
  const enc = encodeURIComponent(String(email || "").trim().toLowerCase());
  const res = await fetch(
    `${env.SUPABASE_URL}/rest/v1/hotels?or=(account_email.eq.${enc},standard_email.eq.${enc})&select=id,name,account_email,standard_email`,
    { headers: sbHeaders(env) }
  );
  const arr = await res.json().catch(() => []);
  return arr[0] || null;
}
// ===================================================================

// ---------- Vérification du webhook entrant /inbound ----------
// Signature Svix utilisée par Resend : HMAC-SHA256(base64(secret après "whsec_")),
// sur "svix-id.svix-timestamp.corps brut", en-tête svix-signature = "v1,<base64> v1,<base64>…".
function egaliteConstante(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
async function signatureResendValide(request, env, rawBody) {
  const secret = env.RESEND_WEBHOOK_SECRET;
  if (!secret) return false;
  const id = request.headers.get("svix-id");
  const ts = request.headers.get("svix-timestamp");
  const sigs = request.headers.get("svix-signature");
  if (!id || !ts || !sigs) return false;
  const tsNum = parseInt(ts, 10);
  if (!Number.isFinite(tsNum) || Math.abs(Date.now() / 1000 - tsNum) > 300) return false; // 5 min
  const keyB64 = String(secret).startsWith("whsec_") ? String(secret).slice(6) : String(secret);
  let keyBytes;
  try { keyBytes = Uint8Array.from(atob(keyB64), c => c.charCodeAt(0)); } catch (e) { return false; }
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}.${ts}.${rawBody}`));
  const attendu = btoa(String.fromCharCode(...new Uint8Array(mac)));
  return sigs.split(" ").some(s => {
    const [version, valeur] = s.split(",");
    return version === "v1" && egaliteConstante(valeur || "", attendu);
  });
}
async function inboundAutorise(request, url, env, rawBody) {
  if (await signatureResendValide(request, env, rawBody)) return true;
  if (env.INBOUND_SECRET) {
    const fourni = url.searchParams.get("secret") || request.headers.get("x-inbound-secret") || "";
    if (egaliteConstante(fourni, env.INBOUND_SECRET)) return true;
  }
  return false; // aucun secret configuré ou preuve invalide → refus
}

function extractEmail(raw) {
  if (!raw) return "";
  const m = String(raw).match(/<([^>]+)>/);
  if (m) return m[1].trim().toLowerCase();
  const m2 = String(raw).match(/[\w.+-]+@[\w.-]+\.\w+/);
  return m2 ? m2[0].trim().toLowerCase() : "";
}

function extractName(raw) {
  if (!raw) return "";
  const m = String(raw).match(/^\s*"?([^"<]+?)"?\s*</);
  return m ? m[1].trim() : "";
}

function stripHtml(html) {
  if (!html) return "";
  return String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Recherche fiable d'un utilisateur Auth par son email EXACT.
// Le paramètre ?email= de GoTrue (Supabase Auth) n'est pas fiable selon la
// version (souvent ignoré -> renvoie tous les users). On pagine donc la liste
// et on compare l'email nous-mêmes. Retourne l'objet user, ou null.
async function trouverUserParEmail(env, mail) {
  const cible = String(mail || "").trim().toLowerCase();
  if (!cible) return null;
  const PER_PAGE = 200;
  for (let page = 1; page <= 50; page++) {
    const res = await fetch(
      `${env.SUPABASE_URL}/auth/v1/admin/users?page=${page}&per_page=${PER_PAGE}`,
      { headers: sbHeaders(env) }
    );
    if (!res.ok) return null;
    const data = await res.json().catch(() => ({}));
    const users = data.users || [];
    if (users.length === 0) break; // vraie fin de liste (Supabase peut plafonner per_page)
    const trouve = users.find(u => String(u.email || "").trim().toLowerCase() === cible);
    if (trouve) return trouve;
  }
  return null;
}

// Retrouve le compte Auth d'un hôtel pour un niveau donné (supervisor / client)
// via son profil (profiles.hotel_id + role) : ne dépend pas de l'email.
// Repli sur la recherche par email si aucun profil n'est trouvé.
async function trouverUserDuCompteHotel(env, hotelId, level, email) {
  const cible = String(email || "").trim().toLowerCase();
  const pRes = await fetch(
    `${env.SUPABASE_URL}/rest/v1/profiles?hotel_id=eq.${hotelId}&role=eq.${level}&select=id`,
    { headers: sbHeaders(env) }
  );
  const profs = await pRes.json().catch(() => []);
  const liste = Array.isArray(profs) ? profs : [];
  for (const p of liste) {
    const uRes = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${p.id}`, { headers: sbHeaders(env) });
    if (!uRes.ok) continue;
    const u = await uRes.json().catch(() => null);
    if (!u || !u.id) continue;
    if (liste.length === 1 || String(u.email || "").trim().toLowerCase() === cible) return u;
  }
  return await trouverUserParEmail(env, cible);
}

// Adresse email valide pour Supabase Auth : pas d'accents, d'espaces ni de caractères spéciaux.
function emailValide(mail) {
  return /^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/.test(String(mail || ""));
}

// Session + profil (role, hotel_id) de l'appelant. Retourne null si non connecté.
async function sessionEtProfil(request, env) {
  const user = await verifySession(request, env);
  if (!user || !user.id) return null;
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/profiles?id=eq.${user.id}&select=role,hotel_id`, { headers: sbHeaders(env) });
  const arr = await r.json().catch(() => []);
  const prof = (Array.isArray(arr) && arr[0]) || {};
  // Sécurité (17/12/2026) : un admin sans double authentification (jeton aal1) n'a pas les droits admin.
  if (prof.role === "admin" && mfaAdminExigee(env) && aalDuJeton(request) !== "aal2") return null;
  return { user, role: prof.role || null, hotelId: prof.hotel_id || null };
}

// ---------- /send : destinataires autorisés pour un compte d'hôtel ----------
const ADRESSES_DSI = ["team@dsihotel.fr", "support@dsihotel.fr", "support@dsihotel.com", "soporte@dsihotel.com"];
function adressesMail(valeurs) {
  const brut = [].concat(...valeurs.map(v => Array.isArray(v) ? v : String(v || "").split(/[,;]/)));
  return [...new Set(brut.map(x => extractEmail(String(x || "").trim()) || String(x || "").trim().toLowerCase()).filter(Boolean))];
}
// Renvoie la liste des adresses refusées (vide = tout est autorisé).
async function destinatairesHorsHotel(env, appelant, valeurs) {
  const adresses = adressesMail(valeurs);
  const permis = new Set(ADRESSES_DSI);
  const domaines = new Set();
  if (appelant.user && appelant.user.email) permis.add(String(appelant.user.email).toLowerCase());
  const hid = appelant.hotelId;
  if (hid && /^[0-9a-f-]{36}$/i.test(String(hid))) {
    const lire = async (chemin) => {
      const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${chemin}`, { headers: sbHeaders(env) });
      const d = await r.json().catch(() => []);
      return Array.isArray(d) ? d : [];
    };
    // (01/12/2026, 2e version) plus de passe-droit pour le « validateur » d'une demande : il était
    // choisi librement par le compte hôtel via /creer-validation. Le validateur doit désormais
    // figurer sur la fiche de l'hôtel ou appartenir à un domaine de l'hôtel, comme tout destinataire.
    const [hotels, reco] = await Promise.all([
      lire(`hotels?id=eq.${hid}&select=account_email,standard_email,gm_email,rh_email,tech_email,fin_email`),
      lire(`hotel_reconnaissance_mail?hotel_id=eq.${hid}&type=eq.domaine&select=valeur`),
    ]);
    hotels.forEach(h => Object.values(h).forEach(v => { if (v) permis.add(String(v).trim().toLowerCase()); }));
    // Domaines propres à l'hôtel (un domaine partagé par plusieurs hôtels n'ouvre pas tout le domaine)
    const partages = await lire(`hotel_reconnaissance_mail?type=eq.domaine&valeur=in.(${reco.map(r => '"' + String(r.valeur).replace(/"/g, "") + '"').join(",")})&select=valeur,hotel_id`).catch(() => []);
    reco.forEach(r => {
      const d = String(r.valeur || "").trim().toLowerCase();
      if (d && partages.filter(p => String(p.valeur).toLowerCase() === d).every(p => p.hotel_id === hid)) domaines.add(d);
    });
  }
  return adresses.filter(a => !permis.has(a) && !domaines.has(a.split("@")[1] || ""));
}

async function deleteAuthUserByEmail(env, mail) {
  if (!mail) return;
  const targetUser = await trouverUserParEmail(env, mail);
  if (!targetUser) return;
  await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${targetUser.id}`, {
    method: "DELETE",
    headers: sbHeaders(env),
  });
}

// Envoie l'email de bienvenue à un nouvel administrateur
async function envoyerBienvenueAdmin(env, email, password, permissions) {
  const permLabels = {
    clients: "Gérer les clients",
    procedures: "Gérer les procédures",
    docs: "Documentation technique",
    tickets: "Tickets",
    projets: "Projets",
  };
  const listeAcces = (permissions || []).length
    ? (permissions || []).map(p => "• " + (permLabels[p] || p)).join("\n")
    : "• Aucun accès configuré pour le moment (contactez le super-administrateur)";

  try {
    await sendViaGraph(env, {
      fromName: "DSI Hotel",
      to: [email],
      subject: "Votre accès administrateur au portail DSI Hotel",
      text: `Bonjour,

Un compte administrateur vient d'être créé pour vous sur le portail DSI Hotel.

Adresse du portail : https://portail.dsihotel.com
Identifiant : ${email}
Mot de passe provisoire : communiqué séparément par le super-administrateur (jamais par e-mail).

Vos accès :
${listeAcces}

Lors de votre première connexion, il vous sera demandé de configurer la double authentification (MFA) : vous scannerez un QR code avec une application comme Google Authenticator ou Microsoft Authenticator sur votre téléphone. Conservez ensuite cet accès sur votre appareil.

Pour votre sécurité, nous vous recommandons de changer votre mot de passe après la première connexion.

Cordialement,
L'équipe DSI Hotel
support@dsihotel.com`,
    });
  } catch (e) {
    // On n'échoue pas la création si l'email ne part pas ; le compte reste créé.
  }
}

async function verifySession(request, env) {
  const authHeader = request.headers.get("Authorization") || "";
  const token = authHeader.replace("Bearer ", "");
  if (!token) return null;
  const userRes = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${token}`, apikey: env.SUPABASE_SERVICE_ROLE_KEY },
  });
  if (!userRes.ok) return null;
  return await userRes.json();
}

async function verifyAdmin(request, env) {
  const authHeader = request.headers.get("Authorization") || "";
  const token = authHeader.replace("Bearer ", "");
  if (!token) return null;

  const userRes = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${token}`, apikey: env.SUPABASE_SERVICE_ROLE_KEY },
  });
  if (!userRes.ok) return null;
  const user = await userRes.json();

  const profRes = await fetch(`${env.SUPABASE_URL}/rest/v1/profiles?id=eq.${user.id}&select=role`, {
    headers: sbHeaders(env),
  });
  if (!profRes.ok) return null;
  const profiles = await profRes.json();
  if (!profiles[0] || profiles[0].role !== "admin") return null;
  // Sécurité (10/12/2026) : un mot de passe admin seul (jeton aal1) ne suffit plus.
  if (mfaAdminExigee(env) && aalDuJeton(request) !== "aal2") return null;

  return user;
}

async function verifySuperAdmin(request, env) {
  const authHeader = request.headers.get("Authorization") || "";
  const token = authHeader.replace("Bearer ", "");
  if (!token) return null;

  const userRes = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${token}`, apikey: env.SUPABASE_SERVICE_ROLE_KEY },
  });
  if (!userRes.ok) return null;
  const user = await userRes.json();

  if ((user.email || "").toLowerCase() !== SUPERADMIN_EMAIL) return null;
  if (aalDuJeton(request) !== "aal2") return null; // super-admin : MFA toujours exigée
  return user;
}

// ═══════════════════════════════════════════════════════════════════════════
// RAPPORT DES LICENCES MICROSOFT 365  —  POST /licences-m365  { hotelId, forcer }
// ---------------------------------------------------------------------------
// Lit dans le tenant de l'hôtel (app « DSI Hotel – Supervision M365 »,
// variables M365_SUP_CLIENT_ID / M365_SUP_CLIENT_SECRET) : licences achetées /
// attribuées, comptes et dernière activité. Enregistre le résultat dans
// m365_licences_rapports (1 ligne par hôtel) et le renvoie au portail.
// Admin : n'importe quel hôtel. Superviseur / compte hôtel : son hôtel actif.
// Tenant partagé (m365_tenant_hotels) : seuls les comptes des domaines de l'hôtel.
// ═══════════════════════════════════════════════════════════════════════════
const LIC_CACHE_H = 24;          // sans « Actualiser », un rapport de moins de 24 h est réutilisé
const LIC_INACTIF_J = 90;        // compte licencié sans activité depuis 90 j → à revoir
const LIC_JAMAIS_J = 30;         // jamais connecté et créé il y a plus de 30 j → à revoir
const LIC_ECHEANCE_J = 30;       // renouvellement / fin dans les 30 j → point à vérifier
const LIC_MSG_CONSENT = "CONSENTEMENT : l'application de supervision n'est pas (ou plus) autorisée dans ce tenant. Refaites le consentement administrateur.";
const LIC_MSG_MASQUE = "Les noms sont masqués dans les rapports Microsoft 365 du tenant : dernière activité indisponible. Centre d'administration M365 → Paramètres → Paramètres de l'organisation → Rapports → décocher « Afficher les noms d'utilisateur, de groupe et de site masqués ».";

const LIC_NOMS = {
  SPB: "Microsoft 365 Business Premium", O365_BUSINESS_PREMIUM: "Microsoft 365 Business Standard",
  O365_BUSINESS_ESSENTIALS: "Microsoft 365 Business Basic", O365_BUSINESS: "Microsoft 365 Apps for business",
  OFFICESUBSCRIPTION: "Microsoft 365 Apps for enterprise", EXCHANGESTANDARD: "Exchange Online (Plan 1)",
  EXCHANGEENTERPRISE: "Exchange Online (Plan 2)", EXCHANGEDESKLESS: "Exchange Online Kiosk",
  EXCHANGEARCHIVE_ADDON: "Exchange Online Archiving", ATP_ENTERPRISE: "Defender pour Office 365 (Plan 1)",
  THREAT_INTELLIGENCE: "Defender pour Office 365 (Plan 2)", SPE_E3: "Microsoft 365 E3", SPE_E5: "Microsoft 365 E5",
  SPE_F1: "Microsoft 365 F3", M365_F1: "Microsoft 365 F1", ENTERPRISEPACK: "Office 365 E3",
  STANDARDPACK: "Office 365 E1", ENTERPRISEPREMIUM: "Office 365 E5", DESKLESSPACK: "Office 365 F3",
  AAD_PREMIUM: "Microsoft Entra ID P1", AAD_PREMIUM_P2: "Microsoft Entra ID P2", EMS: "Enterprise Mobility + Security E3",
  INTUNE_A: "Microsoft Intune Plan 1", POWER_BI_PRO: "Power BI Pro", MCOEV: "Teams Phone Standard",
  PROJECTPROFESSIONAL: "Project Plan 3", VISIOCLIENT: "Visio Plan 2", Microsoft_365_Copilot: "Microsoft 365 Copilot",
  DYN365_BUSCENTRAL_ESSENTIAL: "Dynamics 365 Business Central Essentials", SHAREPOINTSTORAGE: "Stockage SharePoint supplémentaire",
};
const LIC_GRATUITES = new Set(["FLOW_FREE", "POWER_BI_STANDARD", "STREAM", "WINDOWS_STORE", "Microsoft_Teams_Exploratory_Dept",
  "TEAMS_EXPLORATORY", "POWERAPPS_DEV", "POWERAPPS_VIRAL", "CCIBOTS_PRIVPREV_VIRAL", "PROJECT_MADEIRA_PREVIEW_IW_SKU",
  "RIGHTSMANAGEMENT_ADHOC", "Power_Pages_vTrial_for_Makers", "POWER_PAGES_VTRIAL_FOR_MAKERS", "MICROSOFT_BUSINESS_CENTER",
  "DEVELOPERPACK_E5", "Microsoft_Teams_Rooms_Basic", "MCOPSTNC", "FORMS_PRO", "DYN365_ENTERPRISE_P1_IW", "Teams_Premium_(for_Departments)_Trial"]);
const licNom = (code) => LIC_NOMS[code] || String(code || "").replace(/_/g, " ");
const licJours = (iso) => iso ? Math.floor((Date.now() - Date.parse(iso)) / 864e5) : null;
const licDateFr = (iso) => { try { return new Date(iso).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" }); } catch (e) { return iso; } };

async function licSb(env, chemin, init = {}) {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${chemin}`, { ...init, headers: { ...sbJsonHeaders(env), ...(init.headers || {}) } });
  if (!r.ok) throw new Error(`Supabase ${r.status} ${chemin.split("?")[0]} : ${(await r.text()).slice(0, 200)}`);
  if (r.status === 204) return null;
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

async function licJeton(env, tenantId) {
  const r = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: String(env.M365_SUP_CLIENT_ID || "").trim(), client_secret: String(env.M365_SUP_CLIENT_SECRET || "").trim(),
      scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) {
    const e = new Error("Jeton Microsoft : " + (d.error_description || d.error || r.status));
    if (/AADSTS700016|AADSTS650052|AADSTS65001|AADSTS500011|AADSTS7000229|AADSTS50020/.test(d.error_description || "")) e.code = "CONSENTEMENT";
    else if (/AADSTS90002|AADSTS900023/.test(d.error_description || "")) e.code = "TENANT";
    else if (/AADSTS7000215|AADSTS7000222/.test(d.error_description || "")) e.code = "SECRET";
    throw e;
  }
  return d.access_token;
}

async function licGraph(token, chemin, opt = {}) {
  const url = chemin.startsWith("http") ? chemin : "https://graph.microsoft.com" + chemin;
  const r = await fetch(url, { headers: { Authorization: "Bearer " + token, ...(opt.headers || {}) } });
  if (!r.ok) {
    const t = await r.text();
    const e = new Error(`Graph ${r.status} ${url.split("?")[0].replace("https://graph.microsoft.com", "")} : ${t.slice(0, 250)}`);
    e.status = r.status; e.corps = t;
    throw e;
  }
  return opt.texte ? r.text() : r.json();
}

async function licToutesPages(token, chemin, max = 10) {
  const out = []; let suiv = chemin;
  for (let i = 0; suiv && i < max; i++) { const d = await licGraph(token, suiv); out.push(...(d.value || [])); suiv = d["@odata.nextLink"] || null; }
  return out;
}

// CSV simple (guillemets doublés gérés)
function licCsv(txt) {
  const lignes = []; let champ = "", ligne = [], q = false;
  txt = String(txt || "").replace(/^﻿/, "");
  for (let i = 0; i < txt.length; i++) {
    const c = txt[i];
    if (q) { if (c === '"') { if (txt[i + 1] === '"') { champ += '"'; i++; } else q = false; } else champ += c; }
    else if (c === '"') q = true;
    else if (c === ",") { ligne.push(champ); champ = ""; }
    else if (c === "\n") { ligne.push(champ.replace(/\r$/, "")); lignes.push(ligne); ligne = []; champ = ""; }
    else champ += c;
  }
  if (champ || ligne.length) { ligne.push(champ); lignes.push(ligne); }
  if (!lignes.length) return [];
  const ent = lignes[0];
  return lignes.slice(1).filter(l => l.length > 1).map(l => Object.fromEntries(ent.map((h, i) => [h, l[i] || ""])));
}

async function licConstruire(env, tenantId, domaines) {
  const token = await licJeton(env, tenantId);
  const avertissements = [];
  const skus = (await licGraph(token, "/v1.0/subscribedSkus")).value || [];
  // Abonnements : essai et prochaine échéance (facultatif : permission Directory.Read.All)
  const subsParSku = {};
  try {
    for (const s of await licToutesPages(token, "/v1.0/directory/subscriptions", 3)) {
      if (!s.skuId || (s.status && s.status !== "Enabled" && s.status !== "Warning")) continue;
      const x = (subsParSku[s.skuId] ??= { essai: false, echeance: null });
      if (s.isTrial) x.essai = true;
      if (s.nextLifecycleDateTime && (!x.echeance || s.nextLifecycleDateTime < x.echeance)) x.echeance = s.nextLifecycleDateTime;
    }
  } catch (e) { /* lecture des abonnements non autorisée : pas d'échéance */ }

  // Comptes, avec la dernière connexion si le tenant le permet (Entra ID P1)
  const champs = "id,displayName,userPrincipalName,mail,accountEnabled,userType,jobTitle,department,createdDateTime,assignedLicenses";
  let users, sourceActivite = "connexion";
  try {
    users = await licToutesPages(token, `/v1.0/users?$select=${champs},signInActivity&$top=500`, 10);
  } catch (e) {
    if (e.status !== 403 && e.status !== 400) throw e;
    users = await licToutesPages(token, `/v1.0/users?$select=${champs}&$top=999`, 10);
    sourceActivite = "rapport";
  }
  const derniere = {};
  if (sourceActivite === "connexion") {
    for (const u of users) {
      const a = u.signInActivity || {};
      const d = [a.lastSuccessfulSignInDateTime, a.lastSignInDateTime, a.lastNonInteractiveSignInDateTime].filter(Boolean).sort().pop();
      if (d) derniere[u.id] = d;
    }
  } else {
    // Sans P1 : rapport d'activité Microsoft 365 (180 j)
    try {
      const csv = licCsv(await licGraph(token, "/v1.0/reports/getOffice365ActiveUserDetail(period='D180')", { texte: true }));
      const masque = csv.length > 0 && !csv.some(l => String(l["User Principal Name"] || "").includes("@"));
      if (masque) { sourceActivite = "aucune"; avertissements.push(LIC_MSG_MASQUE); }
      else {
        const parUpn = {};
        for (const l of csv) {
          const d = Object.keys(l).filter(k => /Last Activity Date$/i.test(k)).map(k => l[k]).filter(Boolean).sort().pop();
          if (d) parUpn[String(l["User Principal Name"]).toLowerCase()] = d + "T00:00:00Z";
        }
        for (const u of users) { const d = parUpn[String(u.userPrincipalName || "").toLowerCase()]; if (d) derniere[u.id] = d; }
      }
    } catch (e) {
      sourceActivite = "aucune";
      avertissements.push("Dernière activité indisponible : le rapport d'activité Microsoft 365 n'a pas pu être lu (permission Reports.Read.All).");
    }
  }

  // Tenant partagé : on ne garde que les comptes des domaines de l'hôtel
  const doms = (domaines || []).map(d => String(d).toLowerCase());
  const duDomaine = (u) => !doms.length || [u.userPrincipalName, u.mail].filter(Boolean).some(x => doms.includes(String(x).toLowerCase().split("@").pop()));
  const ceux = users.filter(duDomaine);

  const skuParId = Object.fromEntries(skus.map(s => [s.skuId, s]));
  const estGratuite = (s) => LIC_GRATUITES.has(s.skuPartNumber) || (s.prepaidUnits?.enabled || 0) >= 10000;
  const attribDomaine = {};
  const alertes = [];
  const utilisateurs = ceux.map(u => {
    const ids = (u.assignedLicenses || []).map(l => l.skuId);
    ids.forEach(id => { attribDomaine[id] = (attribDomaine[id] || 0) + 1; });
    const lic = ids.map(id => skuParId[id]).filter(Boolean);
    const payantes = lic.filter(s => !estGratuite(s));
    const d = derniere[u.id] || null;
    const jours = licJours(d);
    const invite = u.userType === "Guest";
    const nomsLic = lic.map(s => licNom(s.skuPartNumber));
    const al = [];
    const qui = `${u.displayName || u.userPrincipalName} (${u.userPrincipalName})`;
    const txtLic = payantes.map(s => licNom(s.skuPartNumber)).join(", ");
    if (payantes.length) {
      if (u.accountEnabled === false) {
        al.push("desactive");
        alertes.push({ type: "desactive", niveau: "haut", texte: `Compte désactivé qui garde une licence payante : ${qui} — ${txtLic}` });
      } else if (invite) {
        al.push("invite");
        alertes.push({ type: "invite", niveau: "moyen", texte: `Invité externe avec une licence payante : ${qui} — ${txtLic}` });
      } else if (sourceActivite !== "aucune") {
        if (jours != null && jours > LIC_INACTIF_J) {
          al.push("inactif");
          alertes.push({ type: "inactif", niveau: "moyen", texte: `Aucune activité depuis ${jours} jours : ${qui} — ${txtLic}` });
        } else if (!d && (licJours(u.createdDateTime) || 0) > LIC_JAMAIS_J) {
          al.push("inactif");
          alertes.push({ type: "inactif", niveau: "moyen", texte: `Aucune activité enregistrée : ${qui} — ${txtLic}` });
        }
      }
    }
    return {
      nom: u.displayName || u.userPrincipalName, upn: u.userPrincipalName, cree: u.createdDateTime || null,
      actif: u.accountEnabled !== false, poste: u.jobTitle || "", invite, alertes: al, service: u.department || "",
      licences: nomsLic, nbPayantes: payantes.length, joursInactif: d ? jours : null, derniereActivite: d,
    };
  });

  const licences = [];
  for (const s of skus) {
    const total = s.prepaidUnits?.enabled || 0, attr = s.consumedUnits || 0;
    if (!total && !attr) continue;
    const sub = subsParSku[s.skuId] || {};
    const base = {
      nom: licNom(s.skuPartNumber), code: s.skuPartNumber, skuId: s.skuId, statut: s.capabilityStatus,
      essai: !!sub.essai, gratuite: estGratuite(s), prochaineEcheance: sub.echeance || null,
      suspendues: s.prepaidUnits?.suspended || 0, avertissement: s.prepaidUnits?.warning || 0,
    };
    if (doms.length) {
      const n = attribDomaine[s.skuId] || 0;
      if (!n) continue;
      licences.push({ ...base, total: n, attribuees: n, disponibles: 0, depassement: 0,
        tenant: { total, attribuees: attr, disponibles: Math.max(0, total - attr) } });
    } else {
      licences.push({ ...base, total, attribuees: attr, disponibles: Math.max(0, total - attr), depassement: Math.max(0, attr - total), tenant: null });
    }
  }
  licences.sort((a, b) => (a.gratuite - b.gratuite) || (b.total - a.total) || a.nom.localeCompare(b.nom));

  // Points à vérifier côté licences
  const tri = { haut: 0, moyen: 1, info: 2 };
  const alLic = [];
  for (const l of licences.filter(x => !x.gratuite)) {
    if (l.statut === "Warning") alLic.push({ type: "expiree", niveau: "haut", texte: `« ${l.nom} » : abonnement expiré, en période de grâce — à renouveler` });
    if (l.statut === "Suspended") alLic.push({ type: "suspendue", niveau: "haut", texte: `« ${l.nom} » : abonnement suspendu` });
    if (l.depassement > 0) alLic.push({ type: "depassement", niveau: "haut", texte: `« ${l.nom} » : ${l.depassement} licence(s) attribuée(s) au-delà de l'achat` });
    if (l.prochaineEcheance && !l.essai) {
      const j = -licJours(l.prochaineEcheance);
      if (j >= 0 && j <= LIC_ECHEANCE_J) alLic.push({ type: "echeance", niveau: "moyen", texte: `« ${l.nom} » : renouvellement ou fin le ${licDateFr(l.prochaineEcheance)}` });
    }
    if (l.essai && l.prochaineEcheance) alLic.push({ type: "essai", niveau: "info", texte: `« ${l.nom} » : licence d'essai, fin le ${licDateFr(l.prochaineEcheance)}` });
    if (!doms.length && l.disponibles > 0 && !l.essai) alLic.push({ type: "dispo", niveau: "info", texte: `${l.disponibles} licence(s) « ${l.nom} » payée(s) mais non attribuée(s)` });
    if (doms.length && l.tenant && l.tenant.disponibles > 0) alLic.push({ type: "dispo", niveau: "info", texte: `${l.tenant.disponibles} licence(s) « ${l.nom} » libre(s) dans le tenant partagé (utilisables par cet établissement)` });
  }
  const toutes = [...alLic, ...alertes].sort((a, b) => tri[a.niveau] - tri[b.niveau]);

  const payantes = licences.filter(l => !l.gratuite);
  const totaux = {
    achetees: payantes.reduce((s, l) => s + l.total, 0),
    attribuees: payantes.reduce((s, l) => s + l.attribuees, 0),
    disponibles: payantes.reduce((s, l) => s + l.disponibles, 0),
    utilisateursLicencies: utilisateurs.filter(u => u.nbPayantes > 0).length,
    aRevoir: utilisateurs.filter(u => u.alertes.length).length,
  };
  utilisateurs.sort((a, b) => (b.alertes.length - a.alertes.length) || (b.nbPayantes - a.nbPayantes) || String(a.nom).localeCompare(String(b.nom), "fr"));
  return { version: 1, genereLe: new Date().toISOString(), sourceActivite, partage: doms.length ? { domaines: doms } : null,
    avertissements, alertes: toutes, totaux, licences, utilisateurs };
}

async function routeLicencesM365(request, env) {
  const ctx = await sessionEtProfil(request, env);
  if (!ctx) return json({ error: "Non authentifié" }, 401);
  const b = await request.json().catch(() => ({}));
  const estAdmin = ctx.role === "admin";
  if (!estAdmin && ctx.role !== "supervisor") return json({ error: "Accès réservé" }, 403);
  const hotelId = estAdmin ? b.hotelId : ctx.hotelId;   // un superviseur ne lit que son hôtel actif
  if (!hotelId || !/^[0-9a-f-]{36}$/i.test(hotelId)) return json({ error: "Établissement manquant" }, 400);
  const appId = String(env.M365_SUP_CLIENT_ID || "").trim() || null;

  // Tenant de l'hôtel : partagé (m365_tenant_hotels) ou dédié (m365_tenants.hotel_id)
  let tenantId = null, domaines = null;
  const th = await licSb(env, `m365_tenant_hotels?hotel_id=eq.${hotelId}&select=tenant_id,domaines`).catch(() => []);
  if (th && th[0]) { tenantId = th[0].tenant_id; domaines = th[0].domaines || []; }
  else {
    const t = await licSb(env, `m365_tenants?hotel_id=eq.${hotelId}&actif=eq.true&select=tenant_id&limit=1`).catch(() => []);
    if (t && t[0]) tenantId = t[0].tenant_id;
  }
  const exist = await licSb(env, `m365_licences_rapports?hotel_id=eq.${hotelId}&select=*`).catch(() => []);
  const ancien = (exist && exist[0]) || null;
  if (!tenantId) return json({ error: "Aucun tenant Microsoft 365 n'est rattaché à cet établissement.", code: "PAS_DE_TENANT", rapport: ancien && ancien.donnees ? ancien : null }, 404);

  const frais = ancien && ancien.donnees && !ancien.erreur && ancien.tenant_id === tenantId && (Date.now() - Date.parse(ancien.genere_le)) / 36e5 < LIC_CACHE_H;
  if (!b.forcer && frais) return json({ success: true, rapport: ancien });

  if (!appId || !env.M365_SUP_CLIENT_SECRET) return json({ error: "Variables M365_SUP_CLIENT_ID / M365_SUP_CLIENT_SECRET absentes du Worker.", rapport: ancien && ancien.donnees ? ancien : null }, 500);
  try {
    const donnees = await licConstruire(env, tenantId, domaines);
    const ligne = { hotel_id: hotelId, tenant_id: tenantId, genere_le: donnees.genereLe, genere_par: ctx.user.email || null, donnees, erreur: null };
    await licSb(env, "m365_licences_rapports?on_conflict=hotel_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(ligne) });
    return json({ success: true, rapport: ligne });
  } catch (e) {
    let code = e.code || null;
    if (!code && e.status === 403) code = "PERMISSION";
    if (!code && e.status === 401) code = "CONSENTEMENT";
    const msg = code === "CONSENTEMENT" ? LIC_MSG_CONSENT
      : code === "PERMISSION" ? "Microsoft refuse la lecture : une permission manque à l'application de supervision dans ce tenant (refaire le consentement après ajout des permissions). Détail : " + e.message
      : code === "SECRET" ? "Secret de l'application de supervision invalide ou expiré (M365_SUP_CLIENT_SECRET). " + e.message
      : code === "TENANT" ? "ID de tenant introuvable chez Microsoft. " + e.message
      : "Lecture Microsoft 365 impossible : " + e.message;
    if (code === "PERMISSION") code = "CONSENTEMENT";
    // On garde le dernier rapport valable ; on note seulement l'erreur
    try {
      if (ancien) await licSb(env, `m365_licences_rapports?hotel_id=eq.${hotelId}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ erreur: msg.slice(0, 500) }) });
      else await licSb(env, "m365_licences_rapports", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ hotel_id: hotelId, tenant_id: tenantId, genere_le: new Date().toISOString(), genere_par: ctx.user.email || null, donnees: null, erreur: msg.slice(0, 500) }) });
    } catch (e2) { /* sans incidence */ }
    return json({ error: msg, code, tenantId, appId, rapport: ancien && ancien.donnees ? ancien : null }, 502);
  }
}
// ═══════════════════════════════════════════════════════════════════════════

const app = {
  async fetch(request, env) {
    const url = new URL(request.url);
    CURRENT_ORIGIN = request.headers.get("Origin") || ALLOWED_ORIGINS[0];

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders() });
    }

    // ---------- ROUTE : rapport des licences Microsoft 365 (admin + superviseur) ----------
    if (url.pathname === "/licences-m365" && request.method === "POST") {
      return await routeLicencesM365(request, env);
    }

    // ---------- ROUTE PUBLIQUE (GET) : validation d'une demande via lien email ----------
    // Le validateur clique sur le bouton "Valider" reçu par email. On marque la
    // validation, on affiche une page de confirmation et on notifie DSI.
    if (url.pathname === "/valider" && (request.method === "GET" || request.method === "POST")) {
      const token = url.searchParams.get("token") || "";
      const pageHtml = (titre, corps, couleur) => new Response(
        `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
        <title>${titre}</title><style>body{font-family:system-ui,-apple-system,sans-serif;background:#F0F2F8;margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh}
        .card{background:#fff;border-radius:14px;box-shadow:0 8px 30px rgba(0,0,0,.08);padding:36px 40px;max-width:440px;text-align:center}
        .ic{font-size:46px;margin-bottom:8px}h1{color:#1a1a3e;font-size:21px;margin:6px 0 10px}p{color:#555;font-size:14px;line-height:1.6}
        .b{display:inline-block;margin-top:6px;font-size:12px;color:#888}.acc{color:${couleur};font-weight:700}</style></head>
        <body><div class="card">${corps}<div class="b">DSI Hotel • www.dsihotel.com</div></div></body></html>`,
        { headers: { "Content-Type": "text/html; charset=utf-8", ...ENTETES_PAGE } }
      );

      if (!token) return pageHtml("Lien invalide", '<div class="ic">\u26A0\uFE0F</div><h1>Lien invalide</h1><p>Ce lien de validation est incomplet.</p>', "#B03A2E");

      const vRes = await fetch(`${env.SUPABASE_URL}/rest/v1/ticket_validations?token=eq.${encodeURIComponent(token)}&select=*`, { headers: sbHeaders(env) });
      const vArr = await vRes.json().catch(() => []);
      const v = vArr[0];
      if (!v) return pageHtml("Lien inconnu", '<div class="ic">\u26A0\uFE0F</div><h1>Lien inconnu</h1><p>Cette demande de validation est introuvable ou a expiré.</p>', "#B03A2E");

      // Sécurité (10/12/2026) : un simple GET ne change plus rien. Les antivirus de messagerie
      // (Safe Links, Mimecast…) ouvrent les liens des mails : ils validaient la demande à la place du validateur.
      if (v.expire_le && new Date(v.expire_le).getTime() < Date.now()) return pageHtml("Lien expiré", '<div class="ic">\u23F3</div><h1>Lien expiré</h1><p>Ce lien a expiré. Demandez une nouvelle validation à l\'établissement.</p>', "#B03A2E");
      if (request.method === "GET" && (v.status === "pending" || !v.status)) {
        const action = url.pathname === "/valider" ? "Valider" : "Refuser";
        const coul = url.pathname === "/valider" ? "#2E7D32" : "#B03A2E";
        return pageHtml(action + " la demande", `<div class="ic">${url.pathname === "/valider" ? "\u2705" : "\u26D4"}</div><h1>${action} la demande ?</h1><p>Demande <span class="acc">${echapperHtml(v.reference)}</span> pour <b>${echapperHtml(v.hotel_name)}</b><br>${echapperHtml(v.titre)}</p><form method="POST" action="${url.pathname}?token=${encodeURIComponent(token)}"><button type="submit" style="background:${coul};color:#fff;border:0;border-radius:8px;padding:12px 26px;font-weight:600;font-size:15px;cursor:pointer">${action}</button></form>`, coul);
      }

      if (v.status === "refused") {
        return pageHtml("Demande refusée", `<div class="ic">\u26D4</div><h1>Demande déjà refusée</h1><p>La demande <span class="acc">${echapperHtml(v.reference)}</span> a été refusée : elle ne peut plus être validée. Une nouvelle demande doit être faite si besoin.</p>`, "#B03A2E");
      }
      if (v.status === "validated") {
        return pageHtml("Déjà validée", `<div class="ic">\u2705</div><h1>Demande déjà validée</h1><p>La demande <span class="acc">${echapperHtml(v.reference)}</span> pour <b>${echapperHtml(v.hotel_name)}</b> a déjà été validée.</p>`, "#256029");
      }

      const ip = request.headers.get("CF-Connecting-IP") || "";
      // Sécurité (29/12/2026) : seule une demande encore en attente peut être validée (jamais une demande refusée)
      const upd = await fetch(`${env.SUPABASE_URL}/rest/v1/ticket_validations?token=eq.${encodeURIComponent(token)}&or=(status.eq.pending,status.is.null)`, {
        method: "PATCH",
        headers: { ...sbJsonHeaders(env), Prefer: "return=representation" },
        body: JSON.stringify({ status: "validated", validated_at: new Date().toISOString(), validated_ip: ip }),
      });
      const updLignes = upd.ok ? await upd.json().catch(() => []) : [];
      if (upd.ok && !(Array.isArray(updLignes) && updLignes.length)) return pageHtml("Déjà traitée", '<div class="ic">\u2139\uFE0F</div><h1>Demande déjà traitée</h1><p>Cette demande a déjà été validée ou refusée.</p>', "#5A6B85");
      if (!upd.ok) return pageHtml("Erreur", '<div class="ic">\u26A0\uFE0F</div><h1>Erreur</h1><p>La validation n\'a pas pu être enregistrée. Réessayez ou contactez DSI Hotel.</p>', "#B03A2E");

      const dateValid = new Date().toLocaleString("fr-FR");

      // Trace : ajoute un message horodaté dans le fil du ticket (preuve dans le ticket).
      if (v.ticket_id) {
        try {
          const preuve = `\u2705 DEMANDE VALIDÉE\nValidée par : ${v.validateur_email}\nDate : ${dateValid}\nAdresse IP : ${ip || "non disponible"}\nRéférence : ${v.reference || "-"}`;
          await fetch(`${env.SUPABASE_URL}/rest/v1/ticket_messages`, {
            method: "POST",
            headers: sbJsonHeaders(env),
            body: JSON.stringify({
              ticket_id: v.ticket_id,
              sender_role: "admin",
              sender_name: "Validation",
              body: preuve,
            }),
          });
        } catch (e) {}
      }

      // Confirmation au validateur (preuve de son côté aussi) AVEC l'attestation PDF jointe.
      try {
        let attB64 = null;
        try { attB64 = buildAttestationPdfBase64(attestationLignes({ ...v, validated_at: new Date().toISOString() })); } catch (e) {}
        await sendViaGraph(env, {
          to: v.validateur_email,
          subject: `\u2705 Confirmation de validation ${v.reference || ""} — ${v.hotel_name || ""}`,
          text:
            `Vous avez validé la demande interne suivante.\n\n` +
            `Établissement : ${v.hotel_name || "-"}\n` +
            `Référence : ${v.reference || "-"}\n` +
            `Demande : ${v.titre || "-"}\n` +
            `Validée le : ${dateValid}\n\n` +
            `Vous trouverez ci-joint l'attestation de validation. Conservez-la comme preuve.\n\n` +
            `--- Récapitulatif ---\n${v.recap || ""}`,
          fromName: "DSI Hotel — Validations",
          attachments: attB64 ? [{ filename: `Attestation_${v.reference || "validation"}.pdf`, content: attB64 }] : undefined,
        });
      } catch (e) {}

      // Notifie DSI de la validation
      try {
        await sendViaGraph(env, {
          to: env.MS_REPLY_TO || "support@dsihotel.com",
          subject: `\u2705 Demande VALIDÉE ${v.reference || ""} — ${v.hotel_name || ""}`,
          text:
            `La demande interne a été validée.\n\n` +
            `Établissement : ${v.hotel_name || "-"}\n` +
            `Référence ticket : ${v.reference || "-"}\n` +
            `Demande : ${v.titre || "-"}\n` +
            `Validée par : ${v.validateur_email}\n` +
            `Le : ${new Date().toLocaleString("fr-FR")}\n\n` +
            `--- Récapitulatif ---\n${v.recap || ""}`,
          fromName: "DSI Hotel — Validations",
        });
      } catch (e) {}

      return pageHtml("Demande validée", `<div class="ic">\u2705</div><h1>Demande validée</h1><p>Merci. La demande <span class="acc">${echapperHtml(v.reference)}</span> pour <b>${echapperHtml(v.hotel_name)}</b> est maintenant validée.<br>L'équipe DSI Hotel en est informée.</p>`, "#256029");
    }

    // ---------- ROUTE PUBLIQUE (GET) : refus d'une demande via lien email ----------
    if (url.pathname === "/refuser" && (request.method === "GET" || request.method === "POST")) {
      const token = url.searchParams.get("token") || "";
      const pageHtml = (titre, corps, couleur) => new Response(
        `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
        <title>${titre}</title><style>body{font-family:system-ui,-apple-system,sans-serif;background:#F0F2F8;margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh}
        .card{background:#fff;border-radius:14px;box-shadow:0 8px 30px rgba(0,0,0,.08);padding:36px 40px;max-width:440px;text-align:center}
        .ic{font-size:46px;margin-bottom:8px}h1{color:#1a1a3e;font-size:21px;margin:6px 0 10px}p{color:#555;font-size:14px;line-height:1.6}
        .b{display:inline-block;margin-top:6px;font-size:12px;color:#888}.acc{color:${couleur};font-weight:700}</style></head>
        <body><div class="card">${corps}<div class="b">DSI Hotel • www.dsihotel.com</div></div></body></html>`,
        { headers: { "Content-Type": "text/html; charset=utf-8", ...ENTETES_PAGE } }
      );
      if (!token) return pageHtml("Lien invalide", '<div class="ic">\u26A0\uFE0F</div><h1>Lien invalide</h1><p>Ce lien est incomplet.</p>', "#B03A2E");

      const vRes = await fetch(`${env.SUPABASE_URL}/rest/v1/ticket_validations?token=eq.${encodeURIComponent(token)}&select=*`, { headers: sbHeaders(env) });
      const vArr = await vRes.json().catch(() => []);
      const v = vArr[0];
      if (!v) return pageHtml("Lien inconnu", '<div class="ic">\u26A0\uFE0F</div><h1>Lien inconnu</h1><p>Cette demande est introuvable ou a expiré.</p>', "#B03A2E");

      // Sécurité (10/12/2026) : un simple GET ne change plus rien. Les antivirus de messagerie
      // (Safe Links, Mimecast…) ouvrent les liens des mails : ils validaient la demande à la place du validateur.
      if (v.expire_le && new Date(v.expire_le).getTime() < Date.now()) return pageHtml("Lien expiré", '<div class="ic">\u23F3</div><h1>Lien expiré</h1><p>Ce lien a expiré. Demandez une nouvelle validation à l\'établissement.</p>', "#B03A2E");
      if (request.method === "GET" && (v.status === "pending" || !v.status)) {
        const action = url.pathname === "/valider" ? "Valider" : "Refuser";
        const coul = url.pathname === "/valider" ? "#2E7D32" : "#B03A2E";
        return pageHtml(action + " la demande", `<div class="ic">${url.pathname === "/valider" ? "\u2705" : "\u26D4"}</div><h1>${action} la demande ?</h1><p>Demande <span class="acc">${echapperHtml(v.reference)}</span> pour <b>${echapperHtml(v.hotel_name)}</b><br>${echapperHtml(v.titre)}</p><form method="POST" action="${url.pathname}?token=${encodeURIComponent(token)}"><button type="submit" style="background:${coul};color:#fff;border:0;border-radius:8px;padding:12px 26px;font-weight:600;font-size:15px;cursor:pointer">${action}</button></form>`, coul);
      }
      if (v.status === "validated") return pageHtml("Déjà validée", `<div class="ic">\u2705</div><h1>Déjà validée</h1><p>La demande <span class="acc">${echapperHtml(v.reference)}</span> a déjà été validée et ne peut plus être refusée.</p>`, "#256029");
      if (v.status === "refused") return pageHtml("Déjà refusée", `<div class="ic">\u26D4</div><h1>Déjà refusée</h1><p>La demande <span class="acc">${echapperHtml(v.reference)}</span> a déjà été refusée.</p>`, "#B03A2E");

      const ip = request.headers.get("CF-Connecting-IP") || "";
      const dateRef = new Date().toLocaleString("fr-FR");
      await fetch(`${env.SUPABASE_URL}/rest/v1/ticket_validations?token=eq.${encodeURIComponent(token)}`, {
        method: "PATCH", headers: sbJsonHeaders(env),
        body: JSON.stringify({ status: "refused", validated_at: new Date().toISOString(), validated_ip: ip }),
      });

      // Trace dans le ticket
      if (v.ticket_id) {
        try {
          const preuve = `\u26D4 DEMANDE REFUSÉE\nRefusée par : ${v.validateur_email}\nDate : ${dateRef}\nAdresse IP : ${ip || "non disponible"}\nRéférence : ${v.reference || "-"}`;
          await fetch(`${env.SUPABASE_URL}/rest/v1/ticket_messages`, {
            method: "POST", headers: sbJsonHeaders(env),
            body: JSON.stringify({ ticket_id: v.ticket_id, sender_role: "admin", sender_name: "Validation", body: preuve }),
          });
        } catch (e) {}
      }

      // Email à DSI + au demandeur
      try {
        await sendViaGraph(env, {
          to: env.MS_REPLY_TO || "support@dsihotel.com",
          subject: `\u26D4 Demande REFUSÉE ${v.reference || ""} — ${v.hotel_name || ""}`,
          text: `La demande interne a été REFUSÉE.\n\nÉtablissement : ${v.hotel_name || "-"}\nRéférence : ${v.reference || "-"}\nDemande : ${v.titre || "-"}\nRefusée par : ${v.validateur_email}\nLe : ${dateRef}\n\n--- Récapitulatif ---\n${v.recap || ""}`,
          fromName: "DSI Hotel — Validations",
        });
      } catch (e) {}
      if (v.demandeur_email) {
        try {
          await sendViaGraph(env, {
            to: v.demandeur_email,
            subject: `\u26D4 Votre demande ${v.reference || ""} a été refusée`,
            text: `Bonjour,\n\nVotre demande interne (${v.titre || "-"}) pour ${v.hotel_name || "-"} a été refusée par ${v.validateur_email} le ${dateRef}.\n\nRapprochez-vous de votre responsable pour connaître les raisons du refus.\n\nRéférence : ${v.reference || "-"}`,
            fromName: "DSI Hotel — Validations",
          });
        } catch (e) {}
      }

      return pageHtml("Demande refusée", `<div class="ic">\u26D4</div><h1>Demande refusée</h1><p>La demande <span class="acc">${echapperHtml(v.reference)}</span> pour <b>${echapperHtml(v.hotel_name)}</b> a été refusée.<br>Le demandeur et l'équipe DSI Hotel en sont informés.</p>`, "#B03A2E");
    }

    if (request.method !== "POST") {
      return json({ error: "Méthode non autorisée" }, 405);
    }

    // ---------- ROUTE : créer une demande de validation (génère le token) ----------
    // ---------- ROUTE : statut des validations d'un hôtel (pour le portail) ----------
    if (url.pathname === "/validations-hotel") {
      const ctx = await sessionEtProfil(request, env);
      if (!ctx) return json({ error: "Non authentifié" }, 401);
      const b = await request.json().catch(() => ({}));
      const estAdmin = ctx.role === "admin";
      // Un compte hôtel ne voit QUE les validations de son hôtel, quoi qu'il envoie.
      const hotelId = estAdmin ? b.hotelId : ctx.hotelId;
      const all = estAdmin && b.all;
      if (!estAdmin && !hotelId) return json({ success: true, validations: [] });
      let query = `${env.SUPABASE_URL}/rest/v1/ticket_validations?select=ticket_id,reference,hotel_id,titre,validateur_email,status,created_at,validated_at&order=created_at.desc`;
      if (!all && hotelId) query += `&hotel_id=eq.${hotelId}`;
      const res = await fetch(query, { headers: sbHeaders(env) });
      const validations = await res.json().catch(() => []);
      return json({ success: true, validations });
    }

    if (url.pathname === "/creer-validation") {
      const ctx = await sessionEtProfil(request, env);
      if (!ctx) return json({ error: "Non authentifié" }, 401);
      const b = await request.json().catch(() => ({}));
      const { ticketId, demandeurEmail, validateurEmail } = b;
      let { reference, hotelName, titre, recap } = b;
      // Un compte hôtel ne peut créer une validation que pour son propre hôtel.
      const hotelId = ctx.role === "admin" ? b.hotelId : ctx.hotelId;
      if (!validateurEmail) return json({ error: "Email du validateur requis" }, 400);
      if (ctx.role !== "admin") {
        // (01/12/2026) Le validateur doit être une adresse de l'hôtel (fiche ou domaine de l'hôtel)…
        if (String(validateurEmail).trim().toLowerCase() === String((ctx.user && ctx.user.email) || "").toLowerCase()) return json({ error: "Le validateur doit être une autre personne que le compte qui fait la demande" }, 403);
        const refus = await destinatairesHorsHotel(env, ctx, [validateurEmail]);
        if (refus.length) return json({ error: "Le validateur doit avoir une adresse de l'établissement (fiche hôtel ou domaine de l'hôtel) : " + refus.join(", ") }, 403);
        // … et le ticket, s'il est indiqué, doit appartenir à l'hôtel du demandeur.
        if (ticketId) {
          const tr = await fetch(`${env.SUPABASE_URL}/rest/v1/tickets?id=eq.${encodeURIComponent(ticketId)}&select=hotel_id`, { headers: sbHeaders(env) });
          const ta = await tr.json().catch(() => []);
          if (!Array.isArray(ta) || !ta[0] || String(ta[0].hotel_id) !== String(ctx.hotelId)) return json({ error: "Ticket inconnu pour cet établissement" }, 403);
        }
        // Nom de l'hôtel et référence pris dans la base, pas dans la requête (ils apparaissent dans le mail et la page de validation)
        const hr = await fetch(`${env.SUPABASE_URL}/rest/v1/hotels?id=eq.${encodeURIComponent(ctx.hotelId)}&select=name`, { headers: sbHeaders(env) });
        const ha = await hr.json().catch(() => []);
        hotelName = (Array.isArray(ha) && ha[0] && ha[0].name) || null;
        if (ticketId) {
          const rr = await fetch(`${env.SUPABASE_URL}/rest/v1/tickets?id=eq.${encodeURIComponent(ticketId)}&select=reference`, { headers: sbHeaders(env) });
          const ra = await rr.json().catch(() => []);
          reference = (Array.isArray(ra) && ra[0] && ra[0].reference) || null;
        }
      }
      titre = String(titre || "").replace(/[\r\n]+/g, " ").slice(0, 150) || null;
      recap = String(recap || "").slice(0, 8000) || null;
      // Token aléatoire (URL-safe)
      const rnd = new Uint8Array(24); crypto.getRandomValues(rnd);
      const token = btoa(String.fromCharCode(...rnd)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      const insRes = await fetch(`${env.SUPABASE_URL}/rest/v1/ticket_validations`, {
        method: "POST",
        headers: { ...sbJsonHeaders(env), Prefer: "return=representation" },
        body: JSON.stringify({
          token, ticket_id: ticketId || null, reference: reference || null,
          hotel_id: hotelId || null, hotel_name: hotelName || null,
          titre: titre || null, recap: recap || null,
          demandeur_email: demandeurEmail || null, validateur_email: validateurEmail,
          status: "pending",
        }),
      });
      if (!insRes.ok) { const e = await insRes.json().catch(() => ({})); return json({ error: "Erreur création validation", details: e }, 500); }
      // Sécurité (01/12/2026) : le mail de validation est envoyé ICI, directement au validateur.
      // Le lien (jeton) n'est plus jamais renvoyé au navigateur du demandeur, qui ne peut donc
      // plus valider sa propre demande.
      const lien = `${url.origin}/valider?token=${encodeURIComponent(token)}`;
      const lienRefus = `${url.origin}/refuser?token=${encodeURIComponent(token)}`;
      const h = (x) => String(x == null ? "" : x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
      const htmlValid =
        `<div style="font-family:system-ui,-apple-system,sans-serif;max-width:560px;margin:auto;color:#333">` +
        `<div style="background:#1a1a3e;color:#fff;padding:16px 20px;border-radius:10px 10px 0 0"><b>${h(hotelName || "Établissement")}</b> — Demande à valider</div>` +
        `<div style="border:1px solid #E8E8F0;border-top:none;border-radius:0 0 10px 10px;padding:20px">` +
        `<p>Bonjour,</p><p>Une demande interne <b>${h(titre || "")}</b> a été soumise` +
        (reference ? ` (référence <b>${h(reference)}</b>)` : "") + ` et requiert votre validation.</p>` +
        `<pre style="background:#F7F7FB;border:1px solid #ECECF3;border-radius:8px;padding:12px;white-space:pre-wrap;font-family:inherit;font-size:13px">${h(recap || "")}</pre>` +
        `<p style="text-align:center;margin:24px 0">` +
        `<a href="${lien}" style="display:inline-block;background:#2E7D32;color:#fff;text-decoration:none;font-weight:600;padding:12px 26px;border-radius:8px;margin:0 6px">\u2705 Valider la demande</a>` +
        `<a href="${lienRefus}" style="display:inline-block;background:#B03A2E;color:#fff;text-decoration:none;font-weight:600;padding:12px 26px;border-radius:8px;margin:0 6px">\u26D4 Refuser</a></p>` +
        `<p style="font-size:12px;color:#888">Si les boutons ne fonctionnent pas, copiez ce lien pour valider :<br>${lien}<br>Ou pour refuser :<br>${lienRefus}</p>` +
        `</div></div>`;
      const demandeurOk = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(demandeurEmail || "").trim());
      const envoi = await sendViaGraph(env, {
        to: validateurEmail,
        subject: (reference ? `[${reference}] ` : "") + `Demande à valider — ${hotelName || "Établissement"} — ${titre || ""}`,
        text: `Une demande interne (${titre || ""}) requiert votre validation. Ouvrez ce lien pour valider : ${lien}`,
        html: htmlValid,
        replyTo: demandeurOk ? String(demandeurEmail).trim() : undefined,
        fromName: "DSI Hotel — Validations",
      }).catch((e) => ({ ok: false, error: String((e && e.message) || e) }));
      return json({ success: true, envoye: !!(envoi && envoi.ok), erreurEnvoi: envoi && !envoi.ok ? String(envoi.error || "").slice(0, 200) : undefined });
    }

    // ========== TOTP : enrôlement et vérification (compte hôtel partagé) ==========
    // Démarrer l'enrôlement d'un nouvel appareil : génère un secret + QR.
    // Nécessite une session valide (mot de passe déjà saisi).
    if (url.pathname === "/totp/enroll-start") {
      return json({ error: "Route désactivée : la MFA passe par Supabase Auth" }, 410);
      const user = await verifySession(request, env);
      if (!user) return json({ error: "Session requise" }, 401);
      const body = await request.json();
      const email = (user.email || "").toLowerCase();
      const deviceName = String(body.deviceName || "").trim();
      if (!deviceName) return json({ error: "Nom de l'appareil requis" }, 400);
      const hotel = await hotelParEmailCompte(env, email);
      if (!hotel) return json({ error: "Hôtel introuvable pour ce compte" }, 404);

      const secret = genTotpSecret();
      const label = `${hotel.name} (${deviceName})`;
      const uri = otpauthUri(secret, label, "DSI Hotel");
      // On renvoie le secret au front UNIQUEMENT le temps de l'enrôlement ;
      // il ne sera stocké qu'après vérification du 1er code (enroll-verify).
      return json({ success: true, secret, otpauth: uri, hotelId: hotel.id, deviceName });
    }

    // Vérifier le 1er code et enregistrer l'appareil EN ATTENTE de validation DSI.
    if (url.pathname === "/totp/enroll-verify") {
      return json({ error: "Route désactivée : la MFA passe par Supabase Auth" }, 410);
      const user = await verifySession(request, env);
      if (!user) return json({ error: "Session requise" }, 401);
      const body = await request.json();
      const email = (user.email || "").toLowerCase();
      const { secret, code, deviceName } = body;
      if (!secret || !code || !deviceName) return json({ error: "Champs manquants" }, 400);
      const hotel = await hotelParEmailCompte(env, email);
      if (!hotel) return json({ error: "Hôtel introuvable pour ce compte" }, 404);

      const ok = await totpVerify(secret, code);
      if (!ok) return json({ error: "Code incorrect ou expiré. Vérifiez l'heure de votre téléphone." }, 400);

      const insRes = await fetch(`${env.SUPABASE_URL}/rest/v1/hotel_totp_devices`, {
        method: "POST",
        headers: { ...sbJsonHeaders(env), Prefer: "return=representation" },
        body: JSON.stringify({
          hotel_id: hotel.id,
          device_name: String(deviceName).trim(),
          secret,
          status: "pending",
        }),
      });
      if (!insRes.ok) {
        const e = await insRes.json().catch(() => ({}));
        return json({ error: "Erreur enregistrement de l'appareil", details: e }, 500);
      }
      return json({ success: true, status: "pending" });
    }

    // Vérifier un code à la connexion : teste contre TOUS les appareils APPROUVÉS de l'hôtel.
    if (url.pathname === "/totp/verify") {
      return json({ error: "Route désactivée : la MFA passe par Supabase Auth" }, 410);
      const user = await verifySession(request, env);
      if (!user) return json({ error: "Session requise" }, 401);
      const body = await request.json();
      const email = (user.email || "").toLowerCase();
      const code = String(body.code || "").replace(/\s/g, "");
      const hotel = await hotelParEmailCompte(env, email);
      if (!hotel) return json({ error: "Hôtel introuvable pour ce compte" }, 404);

      const devRes = await fetch(
        `${env.SUPABASE_URL}/rest/v1/hotel_totp_devices?hotel_id=eq.${hotel.id}&status=eq.approved&select=id,device_name,secret`,
        { headers: sbHeaders(env) }
      );
      const devices = await devRes.json().catch(() => []);
      if (!devices.length) {
        // Aucun appareil approuvé : la personne doit s'enrôler (ou attendre la validation DSI).
        return json({ ok: false, reason: "no_approved_device" });
      }
      for (const d of devices) {
        if (await totpVerify(d.secret, code)) {
          // Traçabilité : on note quel appareil a validé.
          await fetch(`${env.SUPABASE_URL}/rest/v1/hotel_totp_devices?id=eq.${d.id}`, {
            method: "PATCH",
            headers: sbJsonHeaders(env),
            body: JSON.stringify({ last_used_at: new Date().toISOString() }),
          });
          return json({ ok: true, deviceId: d.id, deviceName: d.device_name });
        }
      }
      return json({ ok: false, reason: "bad_code" });
    }

    // Statut des appareils pour le compte courant (pour la page "Mes téléphones" côté client).
    if (url.pathname === "/totp/my-devices") {
      return json({ error: "Route désactivée : la MFA passe par Supabase Auth" }, 410);
      const user = await verifySession(request, env);
      if (!user) return json({ error: "Session requise" }, 401);
      const email = (user.email || "").toLowerCase();
      const hotel = await hotelParEmailCompte(env, email);
      if (!hotel) return json({ error: "Hôtel introuvable pour ce compte" }, 404);
      const devRes = await fetch(
        `${env.SUPABASE_URL}/rest/v1/hotel_totp_devices?hotel_id=eq.${hotel.id}&select=id,device_name,status,created_at,last_used_at&order=created_at.desc`,
        { headers: sbHeaders(env) }
      );
      const devices = await devRes.json().catch(() => []);
      return json({ success: true, devices });
    }
    // ============================================================================

    // ---------- ROUTE : envoi d'email (Resend) ----------
    if (url.pathname === "/send") {
      // Envoi réservé aux utilisateurs connectés au portail : sans ce contrôle,
      // n'importe qui pouvait envoyer des mails au nom de support@dsihotel.fr.
      // Sécurité (01/12/2026) : un compte d'hôtel (Superviseur / Standard) ne peut écrire qu'à DSI Hotel,
      // aux adresses de SON hôtel (fiche hôtel, domaines rattachés) et au validateur d'une demande que son
      // hôtel vient de créer. Seuls les administrateurs écrivent à n'importe qui.
      const appelant = await sessionEtProfil(request, env);
      if (!appelant) return json({ error: "Non authentifié" }, 401);
      try {
        const body = await request.json();
        const { to, subject, text, html, replyTo, attachments, fromName, cc } = body;
        if (!to || !subject || !text) return json({ error: "Champs manquants" }, 400);
        if (appelant.role !== "admin") {
          const refus = await destinatairesHorsHotel(env, appelant, [to, cc]);
          if (refus.length) {
            return json({ error: "Destinataire non autorisé pour un compte hôtel : " + refus.join(", ") }, 403);
          }
          const internes = adressesMail([to, cc]).every(a => ADRESSES_DSI.includes(a));
          if (Array.isArray(attachments) && attachments.length && !internes) {
            return json({ error: "Pièces jointes réservées aux envois vers DSI Hotel pour un compte hôtel" }, 403);
          }
        }

        // Libellé d'expéditeur : nom fourni (Prénom Nom de l'admin) ou repli générique.
        // On nettoie les caractères qui casseraient l'en-tête From.
        let cleanFrom = String(fromName || "").replace(/["<>\r\n]/g, "").trim();
        if (appelant.role !== "admin" && !adressesMail([to, cc]).every(a => ADRESSES_DSI.includes(a))) cleanFrom = "DSI Hotel Support";

        // Envoi via Microsoft 365 (Graph). Expéditeur : boîte M365 support@dsihotel.fr.
        // Reply-To par défaut : support@dsihotel.com (préserve le fil côté client via
        // Cloudflare Email Routing). Un replyTo explicite du portail reste prioritaire.
        const r = await sendViaGraph(env, {
          to,
          subject,
          text,
          html: html || undefined,
          cc: cc || undefined,
          replyTo: replyTo || undefined,
          fromName: cleanFrom || "DSI Hotel Support",
          attachments: (attachments || []).map((a) => ({ filename: a.filename, content: a.content })),
        });
        if (!r.ok) return json({ error: "Erreur M365", details: r.error }, r.status || 502);
        return json({ success: true });
      } catch (err) {
        return json({ error: "Erreur serveur", message: err.message }, 500);
      }
    }

    // ---------- ROUTE : réception d'email entrant (webhook Resend) → crée un ticket ----------
    if (url.pathname === "/inbound") {
      try {
        // Sécurité (30/11/2026) : refus par défaut. Le webhook doit être signé par Resend
        // (RESEND_WEBHOOK_SECRET = « Signing secret » whsec_… du webhook) ou porter
        // INBOUND_SECRET (ancien mode). Si aucun des deux n'est configuré, tout est refusé.
        // NB : route inutilisée à ce jour (aucun webhook Resend ; les mails entrants passent par
        // Cloudflare Email Routing → Worker dsi-hotel-email). Sans secret, elle refuse donc tout.
        const rawBody = await request.text();
        const autorise = await inboundAutorise(request, url, env, rawBody);
        if (!autorise) {
          return json({ error: "Non autorisé" }, 401);
        }

        const payload = JSON.parse(rawBody);
        const data = payload.data || payload;

        const fromRaw = data.from || (data.envelope && data.envelope.from) || "";
        const fromEmail = extractEmail(fromRaw);
        const fromName = extractName(fromRaw) || fromEmail || "Expéditeur inconnu";

        // Ignore nos propres emails sortants (formulaire du portail envoyé via Resend,
        // ou support/team internes). Le ticket est déjà créé en base par le portail ;
        // les laisser passer créerait un doublon dont le contact_email serait une
        // adresse technique injoignable (…@send.dsihotel.com).
        const fromLc = String(fromRaw).toLowerCase();
        const emailLc = String(fromEmail || "").toLowerCase();
        const IGNORER = ["send.dsihotel.com", "support@dsihotel.com", "soporte@dsihotel.com", "team@dsihotel.fr"];
        if (IGNORER.some(x => fromLc.includes(x) || emailLc.includes(x))) {
          return json({ success: true, ignored: true });
        }
        const subject = data.subject || "(Sans objet)";
        const bodyText = data.text || stripHtml(data.html || "") || "(Message vide)";
        const inboundId = data.email_id || data.id || null;

        if (inboundId) {
          const dupRes = await fetch(
            `${env.SUPABASE_URL}/rest/v1/tickets?inbound_id=eq.${encodeURIComponent(inboundId)}&select=id`,
            { headers: sbHeaders(env) }
          );
          const dup = await dupRes.json().catch(() => []);
          if (Array.isArray(dup) && dup.length > 0) {
            return json({ success: true, duplicate: true });
          }
        }

        let hotelId = null;
        if (fromEmail) {
          const enc = encodeURIComponent(fromEmail);
          const hotelRes = await fetch(
            `${env.SUPABASE_URL}/rest/v1/hotels?or=(account_email.eq.${enc},standard_email.eq.${enc})&select=id`,
            { headers: sbHeaders(env) }
          );
          const hotelMatch = await hotelRes.json().catch(() => []);
          if (Array.isArray(hotelMatch) && hotelMatch.length > 0) {
            hotelId = hotelMatch[0].id;
          }
        }

        const ticket = {
          hotel_id: hotelId,
          contact_name: fromName,
          contact_role: "Email",
          contact_email: fromEmail,
          contact_phone: null,
          category: "Autre",
          priority: "Moyenne",
          message: bodyText.slice(0, 5000),
          subject: subject,
          status: "open",
          source: "email",
          inbound_id: inboundId,
        };

        const insertRes = await fetch(`${env.SUPABASE_URL}/rest/v1/tickets`, {
          method: "POST",
          headers: { ...sbJsonHeaders(env), Prefer: "return=representation" },
          body: JSON.stringify(ticket),
        });

        if (!insertRes.ok) {
          const errText = await insertRes.text().catch(() => "");
          return json({ error: "Création du ticket échouée", detail: errText.slice(0, 300) }, 500);
        }

        const created = await insertRes.json().catch(() => null);
        return json({ success: true, ticket: created });
      } catch (err) {
        return json({ error: "Erreur serveur", message: err.message }, 500);
      }
    }

    // ---------- ROUTE : notification de création d'un projet → team@dsihotel.fr ----------
    // Appelée par le portail (React) juste après un INSERT réussi dans `projets`.
    // Protégée par l'auth admin (même mécanisme que les routes /admin/*).
    if (url.pathname === "/notify-projet") {
      try {
        const admin = await verifyAdmin(request, env);
        if (!admin) return json({ error: "Non autorisé : connexion admin avec double authentification requise" }, 401);

        const body = await request.json();
        const idsKo = idsInvalides(body);
        if (idsKo.length) return json({ error: "Identifiant invalide : " + idsKo.join(", ") }, 400);
        const {
          titre,
          description,
          statut,
          priorite,
          hotelName,
          responsable,
          technicien,
          budget,
          dateDebut,
          dateEcheance,
          taches,      // [{ libelle, done }]
          createurEmail,
        } = body;

        if (!titre) return json({ error: "Titre manquant" }, 400);

        const OR = "#C9A84C";

        // Libellés lisibles pour le statut (les valeurs stockées sont des slugs).
        const STATUT_LABELS = {
          todo: "À faire",
          doing: "En cours",
          waiting: "En attente",
          done: "Terminé",
        };
        const statutLabel = STATUT_LABELS[statut] || statut;

        // — Helpers d'affichage —
        const val = (v) => (v === undefined || v === null || v === "" ? "—" : String(v));
        const fmtDate = (d) => {
          if (!d) return "—";
          try {
            const dt = new Date(d);
            if (isNaN(dt)) return String(d);
            return dt.toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" });
          } catch (e) { return String(d); }
        };
        const fmtBudget = (b) => {
          if (b === undefined || b === null || b === "") return "—";
          const n = Number(b);
          if (isNaN(n)) return String(b);
          return n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
        };
        const esc = (s) => String(s === undefined || s === null ? "" : s)
          .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
        const nl2br = (s) => esc(s).replace(/\r?\n/g, "<br>");

        const listeTaches = Array.isArray(taches) ? taches : [];
        const nbTaches = listeTaches.length;
        const nbFaites = listeTaches.filter(t => t && t.done).length;

        const lienPortail = "https://portail.dsihotel.com/?page=projets";

        // ---------- Version TEXTE (fallback) ----------
        const lignesTexteTaches = nbTaches
          ? listeTaches.map(t => `  ${t && t.done ? "[x]" : "[ ]"} ${t ? (t.libelle || "") : ""}`).join("\n")
          : "  (aucune tâche)";

        const texte =
`Nouveau projet créé sur le portail DSI Hotel

Titre        : ${val(titre)}
Hôtel        : ${val(hotelName)}
Statut       : ${val(statutLabel)}
Priorité     : ${val(priorite)}
Responsable  : ${val(responsable)}
Technicien   : ${val(technicien)}
Budget       : ${fmtBudget(budget)}
Date début   : ${fmtDate(dateDebut)}
Échéance     : ${fmtDate(dateEcheance)}
Créé par     : ${val(createurEmail)}

Description :
${description ? String(description) : "(aucune description)"}

Checklist (${nbFaites}/${nbTaches}) :
${lignesTexteTaches}

—————————————————————
Accéder aux projets : ${lienPortail}`;

        // ---------- Version HTML (brandée) ----------
        const ligneInfo = (label, value) =>
          `<tr>
             <td style="padding:7px 14px;font-size:13px;color:#777;white-space:nowrap;vertical-align:top;border-bottom:1px solid #F0F0F4;">${esc(label)}</td>
             <td style="padding:7px 14px;font-size:13px;color:#1a1a3e;font-weight:600;border-bottom:1px solid #F0F0F4;">${esc(value)}</td>
           </tr>`;

        const htmlTaches = nbTaches
          ? `<ul style="margin:8px 0 0;padding-left:18px;font-size:13px;color:#333;line-height:1.7;">` +
            listeTaches.map(t => {
              const done = t && t.done;
              return `<li style="color:${done ? "#8a8a8a" : "#333"};${done ? "text-decoration:line-through;" : ""}">${esc(t ? (t.libelle || "") : "")}</li>`;
            }).join("") +
            `</ul>`
          : `<p style="margin:8px 0 0;font-size:13px;color:#999;">Aucune tâche.</p>`;

        const html =
`<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #E8E8F0;border-radius:12px;overflow:hidden;">
  <div style="background:#1a1a3e;padding:20px 24px;">
    <img src="https://www.dsihotel.com/dsi-logo-gold.png" alt="DSI Hotel" style="height:34px;display:block;">
  </div>
  <div style="padding:24px;">
    <div style="display:inline-block;background:${OR};color:#111;font-size:11px;font-weight:bold;letter-spacing:.5px;text-transform:uppercase;padding:4px 10px;border-radius:20px;margin-bottom:14px;">Nouveau projet</div>
    <h1 style="margin:0 0 4px;font-size:19px;color:#1a1a3e;">${esc(titre)}</h1>
    <p style="margin:0 0 18px;font-size:13px;color:#888;">Créé par ${esc(val(createurEmail))}</p>

    <table style="width:100%;border-collapse:collapse;border:1px solid #F0F0F4;border-radius:8px;overflow:hidden;">
      ${ligneInfo("Hôtel", val(hotelName))}
      ${ligneInfo("Statut", val(statutLabel))}
      ${ligneInfo("Priorité", val(priorite))}
      ${ligneInfo("Responsable", val(responsable))}
      ${ligneInfo("Technicien", val(technicien))}
      ${ligneInfo("Budget", fmtBudget(budget))}
      ${ligneInfo("Date de début", fmtDate(dateDebut))}
      ${ligneInfo("Échéance", fmtDate(dateEcheance))}
    </table>

    <div style="margin-top:20px;">
      <div style="font-size:12px;font-weight:bold;color:#777;text-transform:uppercase;letter-spacing:.5px;margin-bottom:6px;">Description</div>
      <div style="font-size:13px;color:#333;line-height:1.6;">${description ? nl2br(description) : '<span style="color:#999;">(aucune description)</span>'}</div>
    </div>

    <div style="margin-top:20px;">
      <div style="font-size:12px;font-weight:bold;color:#777;text-transform:uppercase;letter-spacing:.5px;margin-bottom:2px;">Checklist (${nbFaites}/${nbTaches})</div>
      ${htmlTaches}
    </div>

    <div style="margin-top:26px;padding-top:18px;border-top:1px solid #E8E8F0;">
      <a href="${lienPortail}" style="display:inline-block;background:${OR};color:#111;text-decoration:none;font-weight:bold;font-size:14px;padding:11px 22px;border-radius:6px;">Accéder aux projets</a>
    </div>
  </div>
  <div style="background:#FAFAFA;padding:14px 24px;border-top:1px solid #E8E8F0;">
    <p style="margin:0;font-size:11px;color:#AAA;">Portail DSI Hotel — notification automatique. www.dsihotel.com</p>
  </div>
</div>`;

        const r = await sendViaGraph(env, {
          fromName: (String(body.createurNom || "").replace(/["<>\r\n]/g, "").trim()) || "Portail DSI Hotel",
          to: ["team@dsihotel.fr"],
          subject: `Nouveau projet : ${titre}${hotelName ? " — " + hotelName : ""}`,
          text: texte,
          html: html,
        });
        if (!r.ok) return json({ error: "Erreur M365", details: r.error }, r.status || 502);
        return json({ success: true });
      } catch (err) {
        return json({ error: "Erreur serveur", message: err.message }, 500);
      }
    }

    // ---------- ROUTES ADMIN ----------
    if (url.pathname.startsWith("/admin/")) {
      try {
        if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
          return json({ error: "Configuration manquante sur le Worker : vérifiez les variables SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY." }, 500);
        }

        const admin = await verifyAdmin(request, env);
        if (!admin) return json({ error: "Non autorisé : connexion admin avec double authentification requise" }, 401);

        const body = await request.json();
        const idsKo = idsInvalides(body);
        if (idsKo.length) return json({ error: "Identifiant invalide : " + idsKo.join(", ") }, 400);

        // ================= PLANNING D'ÉQUIPE (calendrier Outlook partagé) =================
        // Lit / écrit le calendrier de la boîte PLANNING_MAILBOX (défaut info@dsihotel.fr)
        // via Microsoft Graph. Nécessite la permission d'application Calendars.ReadWrite
        // (consentement administrateur) sur l'app Entra utilisée pour l'envoi des mails.
        // Affectation d'un RDV à un technicien : catégorie Outlook = nom du technicien
        // (+ invitation Outlook facultative).
        if (url.pathname.startsWith("/admin/planning-")) {
          const boite = (env.PLANNING_MAILBOX || PLANNING_MAILBOX_DEFAUT).trim();
          const base = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(boite)}`;
          let token;
          try { token = await msGetToken(env); }
          catch (e) { return json({ error: "Connexion Microsoft impossible : " + e.message }, 502); }
          const gh = { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Prefer: `outlook.timezone="${PLANNING_TZ}"` };
          const erreurGraph = async (r, quoi) => {
            const d = await r.json().catch(() => ({}));
            const m = (d.error && (d.error.message || d.error.code)) || ("statut " + r.status);
            const aide = (r.status === 403 || r.status === 401)
              ? " — vérifiez la permission Calendars.ReadWrite (application) + consentement administrateur dans Entra."
              : "";
            return json({ error: quoi + " : " + m + aide }, r.status === 404 ? 404 : 502);
          };

          // Équipe = profils admin (nom + email)
          if (url.pathname === "/admin/planning-list") {
            const { start, end } = body; // "YYYY-MM-DD"
            if (!start || !end) return json({ error: "start et end requis" }, 400);
            const profRes = await fetch(`${env.SUPABASE_URL}/rest/v1/profiles?role=eq.admin&select=id,full_name`, { headers: sbHeaders(env) });
            const profs = await profRes.json().catch(() => []);
            const equipe = [];
            for (const p of (Array.isArray(profs) ? profs : [])) {
              const uRes = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${p.id}`, { headers: sbHeaders(env) });
              const u = uRes.ok ? await uRes.json().catch(() => ({})) : {};
              const email = String(u.email || "").toLowerCase();
              const nom = (p.full_name || "").trim() || (email.split("@")[0] || "Admin");
              if (email) equipe.push({ id: p.id, nom, email });
            }
            equipe.sort((a, b) => a.nom.localeCompare(b.nom, "fr"));

            const evts = [];
            let next = `${base}/calendarView?startDateTime=${encodeURIComponent(start + "T00:00:00")}&endDateTime=${encodeURIComponent(end + "T23:59:59")}` +
              `&$top=200&$orderby=start/dateTime&$select=id,subject,start,end,isAllDay,location,categories,attendees,bodyPreview,webLink`;
            for (let i = 0; next && i < 10; i++) {
              const r = await fetch(next, { headers: gh });
              if (!r.ok) return await erreurGraph(r, "Lecture du calendrier " + boite);
              const d = await r.json();
              for (const e of (d.value || [])) {
                evts.push({
                  id: e.id,
                  titre: e.subject || "(sans titre)",
                  debut: e.start && e.start.dateTime ? e.start.dateTime.slice(0, 16) : null,
                  fin: e.end && e.end.dateTime ? e.end.dateTime.slice(0, 16) : null,
                  journee: !!e.isAllDay,
                  lieu: (e.location && e.location.displayName) || "",
                  categories: e.categories || [],
                  participants: (e.attendees || []).map(a => String((a.emailAddress && a.emailAddress.address) || "").toLowerCase()).filter(Boolean),
                  notes: e.bodyPreview || "",
                  lien: e.webLink || null,
                });
              }
              next = d["@odata.nextLink"] || null;
            }
            return json({ success: true, boite, equipe, evenements: evts });
          }

          // Construit le corps Graph d'un événement à partir du formulaire portail
          const corpsEvenement = (b) => {
            const { titre, date, dateFin, heureDebut, heureFin, journee, lieu, notes, techniciens, inviter, autresCategories } = b;
            const techs = Array.isArray(techniciens) ? techniciens.filter(t => t && t.email) : [];
            const autres = Array.isArray(autresCategories) ? autresCategories.map(String) : [];
            const ev = {
              subject: String(titre || "").trim() || "Intervention",
              isAllDay: !!journee,
              location: { displayName: String(lieu || "") },
              // Catégories = techniciens affectés + catégories Outlook existantes conservées
              categories: [...new Set([...techs.map(t => String(t.nom || t.email)), ...autres])],
            };
            // Le corps n'est envoyé que s'il a été modifié (le portail ne reçoit qu'un aperçu tronqué).
            if (notes !== undefined) ev.body = { contentType: "text", content: String(notes || "") };
            if (journee) {
              const fin = new Date((dateFin || date) + "T00:00:00Z"); fin.setUTCDate(fin.getUTCDate() + 1);
              ev.start = { dateTime: date + "T00:00:00", timeZone: PLANNING_TZ };
              ev.end = { dateTime: fin.toISOString().slice(0, 10) + "T00:00:00", timeZone: PLANNING_TZ };
            } else {
              ev.start = { dateTime: `${date}T${heureDebut || "09:00"}:00`, timeZone: PLANNING_TZ };
              ev.end = { dateTime: `${dateFin || date}T${heureFin || "10:00"}:00`, timeZone: PLANNING_TZ };
            }
            if (inviter) ev.attendees = techs.map(t => ({ emailAddress: { address: t.email, name: t.nom || t.email }, type: "required" }));
            return ev;
          };
          const valider = (b) => {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.date || ""))) return "Date invalide";
            if (b.dateFin && !/^\d{4}-\d{2}-\d{2}$/.test(String(b.dateFin))) return "Date de fin invalide";
            if (!b.journee) {
              const hd = String(b.heureDebut || ""), hf = String(b.heureFin || "");
              if (!/^\d{2}:\d{2}$/.test(hd) || !/^\d{2}:\d{2}$/.test(hf)) return "Heures invalides";
              if (`${b.dateFin || b.date}T${hf}` <= `${b.date}T${hd}`) return "L'heure de fin doit être après l'heure de début";
            } else if (b.dateFin && b.dateFin < b.date) return "La date de fin doit être après la date de début";
            return null;
          };

          if (url.pathname === "/admin/planning-create") {
            const err = valider(body); if (err) return json({ error: err }, 400);
            const r = await fetch(`${base}/events`, { method: "POST", headers: gh, body: JSON.stringify(corpsEvenement(body)) });
            if (!r.ok) return await erreurGraph(r, "Création du RDV");
            const d = await r.json();
            return json({ success: true, id: d.id });
          }

          if (url.pathname === "/admin/planning-update") {
            if (!body.id) return json({ error: "id requis" }, 400);
            const err = valider(body); if (err) return json({ error: err }, 400);
            const ev = corpsEvenement(body);
            if (!body.inviter) delete ev.attendees; // ne touche pas aux invités existants
            const r = await fetch(`${base}/events/${encodeURIComponent(body.id)}`, { method: "PATCH", headers: gh, body: JSON.stringify(ev) });
            if (!r.ok) return await erreurGraph(r, "Modification du RDV");
            return json({ success: true });
          }

          if (url.pathname === "/admin/planning-delete") {
            if (!body.id) return json({ error: "id requis" }, 400);
            const r = await fetch(`${base}/events/${encodeURIComponent(body.id)}`, { method: "DELETE", headers: gh });
            if (!r.ok && r.status !== 404) return await erreurGraph(r, "Suppression du RDV");
            return json({ success: true });
          }

          return json({ error: "Route planning inconnue" }, 404);
        }

        // --- Créer un client ---
        if (url.pathname === "/admin/create-client") {
          const {
            email, password, hotelName, city, stars, phone, logoUrl,
            standardEmail, standardPassword,
          } = body;
          if (!email || !password || !hotelName) return json({ error: "Champs manquants" }, 400);

          const supRes = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users`, {
            method: "POST",
            headers: sbJsonHeaders(env),
            body: JSON.stringify({ email, password, email_confirm: true }),
          });
          const supData = await supRes.json();
          if (!supRes.ok) return json({ error: "Erreur création compte superviseur", details: supData }, supRes.status);

          let stdData = null;
          if (standardEmail && standardPassword) {
            const stdRes = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users`, {
              method: "POST",
              headers: sbJsonHeaders(env),
              body: JSON.stringify({ email: standardEmail, password: standardPassword, email_confirm: true }),
            });
            const parsed = await stdRes.json();
            if (!stdRes.ok) {
              await deleteAuthUserByEmail(env, email);
              return json({ error: "Erreur création compte standard", details: parsed }, stdRes.status);
            }
            stdData = parsed;
          }

          const hotelRes = await fetch(`${env.SUPABASE_URL}/rest/v1/hotels`, {
            method: "POST",
            headers: { ...sbJsonHeaders(env), Prefer: "return=representation" },
            body: JSON.stringify({
              name: hotelName,
              city,
              stars,
              phone,
              logo_url: logoUrl || null,
              account_email: email,
              standard_email: stdData ? standardEmail : null,
            }),
          });
          const hotelData = await hotelRes.json();
          if (!hotelRes.ok) {
            await deleteAuthUserByEmail(env, email);
            if (stdData) await deleteAuthUserByEmail(env, standardEmail);
            return json({ error: "Erreur création hôtel", details: hotelData }, hotelRes.status);
          }
          const hotel = hotelData[0];

          const profiles = [{ id: supData.id, role: "supervisor", hotel_id: hotel.id }];
          if (stdData) profiles.push({ id: stdData.id, role: "client", hotel_id: hotel.id });

          const profRes = await fetch(`${env.SUPABASE_URL}/rest/v1/profiles`, {
            method: "POST",
            headers: sbJsonHeaders(env),
            body: JSON.stringify(profiles),
          });
          if (!profRes.ok) {
            const profErrData = await profRes.json().catch(() => ({}));
            return json({ error: "Erreur liaison profil", details: profErrData }, 500);
          }

          return json({ success: true, hotel });
        }

        // --- Ajouter un compte à un hôtel existant (situation B) ---
        // --- TOTP : lister les appareils (tous hôtels ou un hôtel) pour validation DSI ---
        if (url.pathname.startsWith("/admin/totp-")) return json({ error: "Route désactivée" }, 410);
        if (url.pathname === "/admin/totp-list") {
          const { hotelId, onlyPending } = body;
          let query = `${env.SUPABASE_URL}/rest/v1/hotel_totp_devices?select=id,hotel_id,device_name,status,created_at,approved_at,approved_by,last_used_at&order=created_at.desc`;
          if (hotelId) query += `&hotel_id=eq.${hotelId}`;
          if (onlyPending) query += `&status=eq.pending`;
          const res = await fetch(query, { headers: sbHeaders(env) });
          const devices = await res.json().catch(() => []);
          return json({ success: true, devices });
        }

        // --- TOTP : approuver un appareil en attente ---
        if (url.pathname === "/admin/totp-approve") {
          const { deviceId } = body;
          if (!deviceId) return json({ error: "deviceId manquant" }, 400);
          const res = await fetch(`${env.SUPABASE_URL}/rest/v1/hotel_totp_devices?id=eq.${deviceId}`, {
            method: "PATCH",
            headers: sbJsonHeaders(env),
            body: JSON.stringify({
              status: "approved",
              approved_at: new Date().toISOString(),
              approved_by: (admin.email || "").toLowerCase(),
            }),
          });
          if (!res.ok) { const e = await res.text().catch(() => ""); return json({ error: "Erreur validation", detail: e.slice(0, 200) }, 500); }
          return json({ success: true });
        }

        // --- TOTP : rejeter / supprimer un appareil ---
        if (url.pathname === "/admin/totp-remove") {
          const { deviceId } = body;
          if (!deviceId) return json({ error: "deviceId manquant" }, 400);
          const res = await fetch(`${env.SUPABASE_URL}/rest/v1/hotel_totp_devices?id=eq.${deviceId}`, {
            method: "DELETE",
            headers: sbHeaders(env),
          });
          if (!res.ok) { const e = await res.text().catch(() => ""); return json({ error: "Erreur suppression", detail: e.slice(0, 200) }, 500); }
          return json({ success: true });
        }

        // --- Forcer le changement de mot de passe à la prochaine connexion ---
        // Pose un drapeau must_change_password sur le compte choisi (supervisor ou client).
        // Le portail le lit à la connexion et impose le changement, puis le désarme.
        if (url.pathname === "/admin/force-password-change") {
          const { hotelId, level } = body;
          if (!hotelId || !level) return json({ error: "Champs manquants (hotelId, level)" }, 400);
          if (level !== "supervisor" && level !== "client") return json({ error: "Niveau invalide" }, 400);

          const hRes = await fetch(`${env.SUPABASE_URL}/rest/v1/hotels?id=eq.${hotelId}&select=id,name,account_email,standard_email`, {
            headers: sbHeaders(env),
          });
          const hArr = await hRes.json().catch(() => []);
          if (!hArr[0]) return json({ error: "Hôtel introuvable" }, 404);
          const hotel = hArr[0];

          // Garde-fou : jamais pour VOCO ni Sheraton.
          const nomLc = String(hotel.name || "").toLowerCase();
          if (nomLc.includes("voco") || nomLc.includes("sheraton")) {
            return json({ error: "Action non autorisée pour cet établissement." }, 403);
          }

          const email = level === "supervisor" ? hotel.account_email : hotel.standard_email;
          if (!email) return json({ error: "Aucun compte de ce niveau sur cet hôtel." }, 400);

          const targetUser = await trouverUserParEmail(env, email);
          if (!targetUser) return json({ error: "Compte introuvable dans Auth." }, 404);

          // Fusionne avec les métadonnées existantes pour ne rien écraser.
          const meta = { ...(targetUser.user_metadata || {}), must_change_password: true };
          const updRes = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${targetUser.id}`, {
            method: "PUT",
            headers: sbJsonHeaders(env),
            body: JSON.stringify({ user_metadata: meta }),
          });
          if (!updRes.ok) {
            const e = await updRes.json().catch(() => ({}));
            return json({ error: "Erreur mise à jour du compte", details: e }, 500);
          }
          return json({ success: true, email, level });
        }

        if (url.pathname === "/admin/add-hotel-account") {
          const { hotelId, email, password, level } = body;
          if (!hotelId || !email || !password || !level) return json({ error: "Champs manquants (hotelId, email, password, level)" }, 400);
          if (level !== "supervisor" && level !== "client") return json({ error: "Niveau invalide" }, 400);

          // Récupère l'hôtel et vérifie qu'un compte de ce niveau n'existe pas déjà
          const hRes = await fetch(`${env.SUPABASE_URL}/rest/v1/hotels?id=eq.${hotelId}&select=id,account_email,standard_email`, {
            headers: sbHeaders(env),
          });
          const hArr = await hRes.json().catch(() => []);
          if (!hArr[0]) return json({ error: "Hôtel introuvable" }, 404);
          const hotel = hArr[0];

          if (level === "supervisor" && hotel.account_email) {
            return json({ error: "Cet hôtel a déjà un compte administrateur." }, 400);
          }
          if (level === "client" && hotel.standard_email) {
            return json({ error: "Cet hôtel a déjà un compte standard." }, 400);
          }

          // Crée le compte auth
          const uRes = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users`, {
            method: "POST",
            headers: sbJsonHeaders(env),
            body: JSON.stringify({ email, password, email_confirm: true }),
          });
          const uData = await uRes.json();
          if (!uRes.ok) return json({ error: "Erreur création compte", details: uData }, uRes.status);

          // Crée le profil lié à l'hôtel
          const pRes = await fetch(`${env.SUPABASE_URL}/rest/v1/profiles`, {
            method: "POST",
            headers: sbJsonHeaders(env),
            body: JSON.stringify({ id: uData.id, role: level, hotel_id: hotelId }),
          });
          if (!pRes.ok) {
            await deleteAuthUserByEmail(env, email);
            const e = await pRes.json().catch(() => ({}));
            return json({ error: "Erreur création profil", details: e }, 500);
          }

          // Met à jour l'email correspondant sur la fiche hôtel
          const patchField = level === "supervisor" ? { account_email: email } : { standard_email: email };
          await fetch(`${env.SUPABASE_URL}/rest/v1/hotels?id=eq.${hotelId}`, {
            method: "PATCH",
            headers: sbJsonHeaders(env),
            body: JSON.stringify(patchField),
          });

          return json({ success: true, email, level });
        }

        // --- Modifier l'adresse email (et éventuellement le mot de passe) d'un compte ---
        // Le portail ne permettait pas de changer l'email d'un compte existant
        // (Auth impose 1 seul ADMIN et 1 seul STD par hôtel). Cette route met à jour
        // l'email côté Supabase Auth ET le champ correspondant de la fiche hôtel,
        // sans supprimer le compte (l'ID, le profil et les tickets sont conservés).
        if (url.pathname === "/admin/update-account-email") {
          const { hotelId, level, oldEmail, newEmail, newPassword } = body;
          if (!hotelId || !level || !oldEmail || !newEmail) {
            return json({ error: "Champs manquants (hotelId, level, oldEmail, newEmail)" }, 400);
          }
          if (level !== "supervisor" && level !== "client") return json({ error: "Niveau invalide" }, 400);

          const emailNorm = String(newEmail).trim().toLowerCase();
          const ancienNorm = String(oldEmail).trim().toLowerCase();
          if (!emailValide(emailNorm)) {
            return json({ error: "Adresse invalide : pas d'accents, d'espaces ni de caractères spéciaux (ex. cezanne_admin@dsihotel.fr)." }, 400);
          }

          // 1) Vérifie que l'hôtel existe et que le compte de ce niveau correspond bien à oldEmail.
          const hRes = await fetch(`${env.SUPABASE_URL}/rest/v1/hotels?id=eq.${hotelId}&select=id,account_email,standard_email`, {
            headers: sbHeaders(env),
          });
          const hArr = await hRes.json().catch(() => []);
          if (!hArr[0]) return json({ error: "Hôtel introuvable" }, 404);
          const hotel = hArr[0];
          const emailActuel = level === "supervisor" ? hotel.account_email : hotel.standard_email;
          if (!emailActuel) {
            return json({ error: "Aucun compte de ce niveau sur cet hôtel." }, 400);
          }
          if (String(emailActuel).trim().toLowerCase() !== ancienNorm) {
            return json({ error: "L'ancienne adresse fournie ne correspond pas au compte enregistré." }, 400);
          }

          // 2) Si l'adresse ne change pas, on peut quand même mettre à jour le mot de passe.
          //    Sinon, on vérifie que la nouvelle adresse n'est pas déjà utilisée par un autre compte.
          if (emailNorm !== ancienNorm) {
            // NB : le paramètre ?email= de GoTrue (Supabase Auth) n'est pas fiable
            // (souvent ignoré -> renvoie tous les users). On filtre donc nous-mêmes
            // sur l'adresse exacte, via l'helper trouverUserParEmail.
            const existant = await trouverUserParEmail(env, emailNorm);
            if (existant) {
              return json({ error: "Cette adresse email est déjà utilisée par un autre compte." }, 400);
            }
          }

          // 3) Retrouve le compte auth via le profil de l'hôtel (fiable), sinon par l'ancienne adresse.
          const targetUser = await trouverUserDuCompteHotel(env, hotelId, level, ancienNorm);
          if (!targetUser) return json({ error: "Compte introuvable dans Auth pour l'ancienne adresse." }, 404);

          // 4) Met à jour l'email (+ mot de passe si fourni) côté Supabase Auth.
          const updatePayload = { email: emailNorm, email_confirm: true };
          if (newPassword) updatePayload.password = newPassword;
          const updRes = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${targetUser.id}`, {
            method: "PUT",
            headers: sbJsonHeaders(env),
            body: JSON.stringify(updatePayload),
          });
          if (!updRes.ok) {
            const updErr = await updRes.json().catch(() => ({}));
            const raison = updErr.msg || updErr.message || updErr.error_description || updErr.error || ("statut " + updRes.status);
            return json({ error: "Erreur mise à jour du compte Auth : " + raison, details: updErr }, 500);
          }

          // 5) Met à jour l'email correspondant sur la fiche hôtel (cohérence portail + rattachement tickets).
          const patchField = level === "supervisor" ? { account_email: emailNorm } : { standard_email: emailNorm };
          const patchRes = await fetch(`${env.SUPABASE_URL}/rest/v1/hotels?id=eq.${hotelId}`, {
            method: "PATCH",
            headers: sbJsonHeaders(env),
            body: JSON.stringify(patchField),
          });
          if (!patchRes.ok) {
            const pErr = await patchRes.text().catch(() => "");
            return json({ error: "Compte modifié mais mise à jour de la fiche hôtel échouée", detail: pErr.slice(0, 200) }, 500);
          }

          return json({ success: true, email: emailNorm, level, passwordChanged: !!newPassword });
        }

        // --- Réinitialiser un mot de passe ---
        if (url.pathname === "/admin/reset-password") {
          const { userEmail, newPassword } = body;
          if (!userEmail || !newPassword) return json({ error: "Champs manquants" }, 400);

          // Recherche sur l'adresse EXACTE (l'ancien ?email= pouvait renvoyer un autre compte).
          const targetUser = await trouverUserParEmail(env, userEmail);
          if (!targetUser) return json({ error: "Utilisateur introuvable" }, 404);
          // Sécurité (10/12/2026) : un admin ne peut plus changer le mot de passe d'un autre admin
          // ni du super-admin — sinon un seul compte admin compromis prend le contrôle de tout.
          if (String(targetUser.email || "").toLowerCase() === SUPERADMIN_EMAIL) return json({ error: "Le mot de passe du super-admin se change depuis son propre compte" }, 403);
          const cibleProf = await fetch(`${env.SUPABASE_URL}/rest/v1/profiles?id=eq.${targetUser.id}&select=role`, { headers: sbHeaders(env) }).then(r => r.json()).catch(() => []);
          const cibleAdmin = Array.isArray(cibleProf) && cibleProf[0] && cibleProf[0].role === "admin";
          if (cibleAdmin && !(await verifySuperAdmin(request, env))) return json({ error: "Mot de passe d'un administrateur : réservé au super-admin" }, 403);
          if (String(newPassword).length < 12) return json({ error: "Mot de passe trop court (12 caractères minimum)" }, 400);

          const updateRes = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${targetUser.id}`, {
            method: "PUT",
            headers: sbJsonHeaders(env),
            body: JSON.stringify({ password: newPassword }),
          });
          if (!updateRes.ok) {
            const updErrData = await updateRes.json().catch(() => ({}));
            return json({ error: "Erreur réinitialisation", details: updErrData }, 500);
          }
          return json({ success: true });
        }

        // --- Supprimer un client ---
        if (url.pathname === "/admin/delete-client") {
          const { hotelId, userEmail, standardEmail } = body;
          if (!hotelId) return json({ error: "Champ manquant : hotelId" }, 400);

          const delHotelRes = await fetch(`${env.SUPABASE_URL}/rest/v1/hotels?id=eq.${hotelId}`, {
            method: "DELETE",
            headers: sbHeaders(env),
          });
          if (!delHotelRes.ok) return json({ error: "Erreur suppression hôtel" }, 500);

          // Sécurité (29/12/2026) : jamais un compte administrateur DSI Hotel, quelle que soit l'adresse envoyée
          for (const mail of [userEmail, standardEmail].filter(Boolean)) {
            const cible = await trouverUserParEmail(env, mail).catch(() => null);
            if (!cible) continue;
            const pr = await fetch(`${env.SUPABASE_URL}/rest/v1/profiles?id=eq.${cible.id}&select=role,hotel_id`, { headers: sbHeaders(env) });
            const prof = pr.ok ? ((await pr.json().catch(() => []))[0] || null) : null;
            if (!prof || prof.role === "admin" || String(mail).toLowerCase() === SUPERADMIN_EMAIL) continue;
            if (prof.hotel_id && String(prof.hotel_id) !== String(hotelId)) continue;
            await deleteAuthUserByEmail(env, mail);
          }

          return json({ success: true });
        }

        // --- Lister les admins (super-admin uniquement) ---
        if (url.pathname === "/admin/list-admins") {
          if (!(await verifySuperAdmin(request, env))) return json({ error: "Réservé au super-admin" }, 403);

          const profRes = await fetch(
            `${env.SUPABASE_URL}/rest/v1/profiles?role=eq.admin&select=id,permissions`,
            { headers: sbHeaders(env) }
          );
          const profs = await profRes.json();

          const admins = [];
          for (const p of profs) {
            const uRes = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${p.id}`, { headers: sbHeaders(env) });
            const u = uRes.ok ? await uRes.json() : {};
            admins.push({
              id: p.id,
              email: u.email || "?",
              permissions: p.permissions || [],
              is_superadmin: (u.email || "").toLowerCase() === SUPERADMIN_EMAIL,
            });
          }
          return json({ success: true, admins });
        }

        // --- Rattacher un rapport NinjaOne à un hôtel (admin) ---
        if (url.pathname === "/admin/rattacher-rapport") {
          const { rapportId, hotelId } = body;
          if (!rapportId || !hotelId) return json({ error: "rapportId et hotelId requis" }, 400);
          const upRes = await fetch(`${env.SUPABASE_URL}/rest/v1/ninjaone_rapports?id=eq.${rapportId}`, {
            method: "PATCH",
            headers: sbJsonHeaders(env),
            body: JSON.stringify({ hotel_id: hotelId, a_rattacher: false }),
          });
          if (!upRes.ok) {
            const e = await upRes.text().catch(() => "");
            return json({ error: "Erreur rattachement", detail: e.slice(0, 200) }, 500);
          }
          return json({ success: true });
        }

        // --- Définir les hôtels d'une procédure (remplace toutes les liaisons) ---
        if (url.pathname === "/admin/set-procedure-hotels") {
          const { procedureId, hotelIds } = body;
          if (!procedureId || !Array.isArray(hotelIds)) {
            return json({ error: "procedureId et hotelIds (tableau) requis" }, 400);
          }

          // 1. Supprime toutes les liaisons existantes de cette procédure
          const delRes = await fetch(`${env.SUPABASE_URL}/rest/v1/procedure_hotels?procedure_id=eq.${procedureId}`, {
            method: "DELETE",
            headers: sbHeaders(env),
          });
          if (!delRes.ok) {
            const e = await delRes.text().catch(() => "");
            return json({ error: "Erreur suppression des liaisons", detail: e.slice(0, 200) }, 500);
          }

          // 2. Réinsère une liaison par hôtel coché
          const uniqueIds = [...new Set(hotelIds.filter(Boolean))];
          if (uniqueIds.length > 0) {
            const rows = uniqueIds.map(hid => ({ procedure_id: procedureId, hotel_id: hid }));
            const insRes = await fetch(`${env.SUPABASE_URL}/rest/v1/procedure_hotels`, {
              method: "POST",
              headers: sbJsonHeaders(env),
              body: JSON.stringify(rows),
            });
            if (!insRes.ok) {
              const e = await insRes.text().catch(() => "");
              return json({ error: "Erreur insertion des liaisons", detail: e.slice(0, 200) }, 500);
            }

            // 3. Compatibilité : hotel_id d'origine = 1er hôtel coché
            await fetch(`${env.SUPABASE_URL}/rest/v1/procedures?id=eq.${procedureId}`, {
              method: "PATCH",
              headers: sbJsonHeaders(env),
              body: JSON.stringify({ hotel_id: uniqueIds[0] }),
            }).catch(() => {});
          }

          return json({ success: true, count: uniqueIds.length });
        }

        // --- Supprimer un rapport NinjaOne (ligne + fichier Storage) ---
        if (url.pathname === "/admin/supprimer-rapport") {
          const { rapportId } = body;
          if (!rapportId) return json({ error: "rapportId requis" }, 400);

          // Récupère l'URL du fichier pour en déduire le chemin Storage
          const getRes = await fetch(`${env.SUPABASE_URL}/rest/v1/ninjaone_rapports?id=eq.${rapportId}&select=file_url`, {
            headers: sbHeaders(env),
          });
          const rows = await getRes.json().catch(() => []);
          const fileUrl = rows[0] && rows[0].file_url ? rows[0].file_url : null;

          // Supprime le fichier du bucket "uploads" si on peut extraire le chemin
          if (fileUrl) {
            const marker = "/object/public/uploads/";
            const idx = fileUrl.indexOf(marker);
            if (idx !== -1) {
              const objectPath = fileUrl.slice(idx + marker.length);
              await fetch(`${env.SUPABASE_URL}/storage/v1/object/uploads/${objectPath}`, {
                method: "DELETE",
                headers: sbHeaders(env),
              }).catch(() => {});
            }
          }

          // Supprime la ligne
          const delRes = await fetch(`${env.SUPABASE_URL}/rest/v1/ninjaone_rapports?id=eq.${rapportId}`, {
            method: "DELETE",
            headers: sbHeaders(env),
          });
          if (!delRes.ok) {
            const e = await delRes.text().catch(() => "");
            return json({ error: "Erreur suppression", detail: e.slice(0, 200) }, 500);
          }
          return json({ success: true });
        }

        // --- Journal de connexions (super-admin uniquement) ---
        if (url.pathname === "/admin/login-logs") {
          if (!(await verifySuperAdmin(request, env))) return json({ error: "Réservé au super-admin" }, 403);

          const { limit, email } = body || {};
          const lim = Math.min(Math.max(parseInt(limit || 200, 10) || 200, 1), 1000);
          let query = `login_logs?select=id,email,role,logged_at&order=email.asc&limit=${lim}`;
          if (email && String(email).trim()) {
            query += `&email=ilike.*${encodeURIComponent(String(email).trim())}*`;
          }

          const res = await fetch(`${env.SUPABASE_URL}/rest/v1/${query}`, {
            headers: sbHeaders(env),
          });
          if (!res.ok) {
            const e = await res.text().catch(() => "");
            return json({ error: "Erreur lecture journal", detail: e.slice(0, 300) }, 500);
          }
          const logs = await res.json().catch(() => []);
          return json({ success: true, logs });
        }

        // --- Créer un admin (super-admin uniquement) + email de bienvenue ---
        if (url.pathname === "/admin/create-admin") {
          if (!(await verifySuperAdmin(request, env))) return json({ error: "Réservé au super-admin" }, 403);

          const { email, password, permissions, fullName } = body;
          if (!email || !password) return json({ error: "Email et mot de passe requis" }, 400);

          const uRes = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users`, {
            method: "POST",
            headers: sbJsonHeaders(env),
            body: JSON.stringify({ email, password, email_confirm: true }),
          });
          const uData = await uRes.json();
          if (!uRes.ok) return json({ error: "Erreur création compte", details: uData }, uRes.status);

          const profRes = await fetch(`${env.SUPABASE_URL}/rest/v1/profiles`, {
            method: "POST",
            headers: sbJsonHeaders(env),
            body: JSON.stringify({ id: uData.id, role: "admin", hotel_id: null, permissions: permissions || [], full_name: fullName || null }),
          });
          if (!profRes.ok) {
            await deleteAuthUserByEmail(env, email);
            const e = await profRes.json().catch(() => ({}));
            return json({ error: "Erreur création profil", details: e }, 500);
          }

          // Email de bienvenue avec les accès (n'échoue pas la création si l'envoi rate)
          await envoyerBienvenueAdmin(env, email, password, permissions || []);

          return json({ success: true, admin: { id: uData.id, email, permissions: permissions || [] } });
        }

        // --- Modifier les permissions (super-admin uniquement) ---
        if (url.pathname === "/admin/update-admin-permissions") {
          if (!(await verifySuperAdmin(request, env))) return json({ error: "Réservé au super-admin" }, 403);

          const { adminId, permissions } = body;
          if (!adminId) return json({ error: "adminId requis" }, 400);

          const upRes = await fetch(`${env.SUPABASE_URL}/rest/v1/profiles?id=eq.${adminId}`, {
            method: "PATCH",
            headers: sbJsonHeaders(env),
            body: JSON.stringify({ permissions: permissions || [] }),
          });
          if (!upRes.ok) return json({ error: "Erreur mise à jour" }, 500);
          return json({ success: true });
        }

        // --- Téléphones MFA d'un administrateur (super-admin uniquement) ---
        // Supabase ne permet pas d'enrôler un téléphone pour un autre compte : on liste,
        // retire un téléphone, ou réinitialise la MFA. À sa prochaine connexion, l'admin
        // concerné voit automatiquement un nouveau QR code à scanner.
        if (["/admin/list-admin-factors", "/admin/delete-admin-factor", "/admin/reset-admin-mfa"].includes(url.pathname)) {
          const sup = await verifySuperAdmin(request, env);
          if (!sup) return json({ error: "Réservé au super-admin" }, 403);
          // Exige une session validée par la double authentification (AAL2)
          let aal = "";
          try {
            const tk = (request.headers.get("Authorization") || "").replace("Bearer ", "");
            const part = tk.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
            aal = JSON.parse(atob(part + "=".repeat((4 - part.length % 4) % 4))).aal || "";
          } catch (e) {}
          if (aal !== "aal2") return json({ error: "Double authentification requise pour cette action." }, 403);

          const adminId = String(body.adminId || "");
          if (!/^[0-9a-f-]{36}$/i.test(adminId)) return json({ error: "adminId invalide" }, 400);
          if (adminId === sup.id) return json({ error: "Gérez vos propres téléphones depuis la page « Double authentification »." }, 400);
          const pRes = await fetch(`${env.SUPABASE_URL}/rest/v1/profiles?id=eq.${adminId}&select=role`, { headers: sbHeaders(env) });
          const prof = pRes.ok ? await pRes.json() : [];
          if (!prof[0] || prof[0].role !== "admin") return json({ error: "Ce compte n'est pas un administrateur" }, 400);

          const listerFacteurs = async () => {
            const r = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${adminId}`, { headers: sbHeaders(env) });
            if (!r.ok) throw new Error("Lecture du compte impossible (" + r.status + ")");
            const u = await r.json();
            return (u.factors || []).map(f => ({ id: f.id, friendly_name: f.friendly_name || "", factor_type: f.factor_type, status: f.status, created_at: f.created_at }));
          };
          const supprimerFacteur = async (factorId) => {
            const r = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${adminId}/factors/${factorId}`, { method: "DELETE", headers: sbHeaders(env) });
            if (!r.ok && r.status !== 404) throw new Error("Suppression refusée (" + r.status + ") : " + (await r.text()).slice(0, 200));
          };

          if (url.pathname === "/admin/list-admin-factors") {
            return json({ success: true, factors: await listerFacteurs() });
          }
          if (url.pathname === "/admin/delete-admin-factor") {
            const factorId = String(body.factorId || "");
            const facteurs = await listerFacteurs();
            if (!facteurs.some(f => f.id === factorId)) return json({ error: "Téléphone introuvable pour ce compte" }, 404);
            await supprimerFacteur(factorId);
            return json({ success: true });
          }
          // /admin/reset-admin-mfa : retire tous les téléphones
          const facteurs = await listerFacteurs();
          for (const f of facteurs) await supprimerFacteur(f.id);
          return json({ success: true, supprimes: facteurs.length });
        }

        // --- Supprimer un admin (super-admin uniquement) ---
        if (url.pathname === "/admin/delete-admin") {
          if (!(await verifySuperAdmin(request, env))) return json({ error: "Réservé au super-admin" }, 403);

          const { adminId, adminEmail } = body;
          if (adminEmail && adminEmail.toLowerCase() === SUPERADMIN_EMAIL) {
            return json({ error: "Impossible de supprimer le super-admin" }, 400);
          }
          if (adminEmail) await deleteAuthUserByEmail(env, adminEmail);
          if (adminId) {
            await fetch(`${env.SUPABASE_URL}/rest/v1/profiles?id=eq.${adminId}`, {
              method: "DELETE", headers: sbHeaders(env),
            });
          }
          return json({ success: true });
        }

        return json({ error: "Route admin inconnue" }, 404);
      } catch (err) {
        return json({ error: "Erreur serveur inattendue", message: err.message }, 500);
      }
    }

    return json({ error: "Route inconnue" }, 404);
  },
};

// Point d'entrée : nettoie les variables (espaces / retours à la ligne collés par erreur
// dans Cloudflare, qui font planter fetch() avec "Invalid header value") et garantit
// une réponse JSON avec en-têtes CORS même en cas d'erreur inattendue.
export default {
  async fetch(request, env, ctx) {
    const envPropre = { ...env };
    for (const k of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "MS_CLIENT_ID", "MS_CLIENT_SECRET", "MS_TENANT_ID"]) {
      if (typeof envPropre[k] === "string") envPropre[k] = envPropre[k].trim();
    }
    try {
      return await app.fetch(request, envPropre, ctx);
    } catch (e) {
      CURRENT_ORIGIN = request.headers.get("Origin") || ALLOWED_ORIGINS[0];
      return json({ error: "Erreur interne du Worker : " + String((e && e.message) || e) }, 500);
    }
  },
};
