// Jeton Microsoft Graph (application Entra partagée avec les Workers). Valeurs lues dans les secrets de la fonction.
const MS_TENANT_ID = Deno.env.get("MS_TENANT_ID");
const MS_CLIENT_ID = Deno.env.get("MS_CLIENT_ID");
const MS_CLIENT_SECRET = Deno.env.get("MS_CLIENT_SECRET");

export async function jetonGraph() {
  const r = await fetch("https://login.microsoftonline.com/" + MS_TENANT_ID + "/oauth2/v2.0/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: MS_CLIENT_ID, client_secret: MS_CLIENT_SECRET, scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" }),
  });
  const d = await r.json();
  if (!d.access_token) throw new Error("Jeton Microsoft refusé : " + (d.error_description || d.error || r.status));
  return d.access_token;
}
