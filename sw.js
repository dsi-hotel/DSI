// DSI Hotel — service worker de l'appli installable (PWA)
// Rôle volontairement minimal :
//  - rendre le portail installable sur téléphone (écran d'accueil) ;
//  - afficher une page « Pas de connexion » quand le réseau est coupé.
// SÉCURITÉ : on ne met JAMAIS en cache les données (tickets, fiches hôtels, Supabase,
// Workers). Seule la page hors ligne et l'icône sont gardées. Tout le reste passe
// directement par le réseau, comme avant : les mises à jour du portail sont donc
// visibles immédiatement (DSI_VERSION reste la seule gestion de version des JS).

var CACHE = "dsi-appli-v1";
var HORS_LIGNE = "/offline.html";

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (c) {
      return c.addAll([HORS_LIGNE, "/img/app/icon-192.png"]);
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (noms) {
      return Promise.all(noms.filter(function (n) { return n !== CACHE; }).map(function (n) { return caches.delete(n); }));
    }).then(function () { return self.clients.claim(); })
  );
});

// Seules les navigations (ouverture d'une page) sont interceptées, et uniquement pour
// afficher la page hors ligne en cas d'échec réseau. Les appels API, scripts et images
// ne sont pas touchés.
self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.mode !== "navigate") return;
  event.respondWith(
    fetch(req).catch(function () { return caches.match(HORS_LIGNE); })
  );
});
