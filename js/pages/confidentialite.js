// ===== Page « confidentialite » — Politique de confidentialité (tout public) =====
// Contenu statique d'information RGPD (art. 13-14), visible par tous les utilisateurs
// du portail (techniciens DSIHOTEL et contacts des hôtels). Aucune donnée chargée.
function Page_confidentialite(ctx) {
  const isMobile = ctx && ctx.isMobile;

  const H2 = (t) => React.createElement('h2', { style: { fontSize: 17, color: "#1a1a3e", margin: "22px 0 8px", fontWeight: 700 } }, t);
  const P = (...kids) => React.createElement('p', { style: { fontSize: 13.5, lineHeight: 1.65, color: "#444", margin: "0 0 10px" } }, ...kids);
  const B = (t) => React.createElement('b', null, t);
  const LI = (...kids) => React.createElement('li', { style: { fontSize: 13.5, lineHeight: 1.6, color: "#444", marginBottom: 5 } }, ...kids);

  const tdS = { padding: "8px 10px", fontSize: 13, color: "#444", borderBottom: "1px solid #F0F0F4", verticalAlign: "top" };
  const thS = { padding: "8px 10px", fontSize: 11.5, color: "#777", textTransform: "uppercase", letterSpacing: ".4px", textAlign: "left", borderBottom: "1px solid #E8E8F0", background: "#F7F7FB" };
  const ligne = (a, b) => React.createElement('tr', null,
    React.createElement('td', { style: { ...tdS, fontWeight: 600, color: "#1a1a3e", whiteSpace: isMobile ? "normal" : "nowrap" } }, a),
    React.createElement('td', { style: tdS }, b));

  return React.createElement('div', { style: { maxWidth: 820, margin: "0 auto" } },
    React.createElement('div', { style: { background: "white", borderRadius: 12, border: "1px solid #E8E8F0", padding: isMobile ? "18px 16px" : "28px 32px" } },

      React.createElement('div', { style: { fontSize: 12, color: "#999", marginBottom: 4 } }, "Derni\u00e8re mise \u00e0 jour : 31 d\u00e9cembre 2026"),
      React.createElement('h1', { style: { fontSize: 22, color: "#1a1a3e", margin: "0 0 6px", fontWeight: 700 } }, "Politique de confidentialit\u00e9"),
      P("Cette politique explique comment le portail DSI Hotel (", B("portail.dsihotel.com"), ") traite les donn\u00e9es \u00e0 caract\u00e8re personnel de ses utilisateurs : techniciens de DSIHOTEL et contacts des h\u00f4tels clients."),

      H2("1. Qui est responsable de vos donn\u00e9es ?"),
      P(B("DSIHOTEL"), ", SAS \u2014 SIREN 519 557 854, si\u00e8ge : 60 rue Fran\u00e7ois Ier, 75008 Paris."),
      P("R\u00e9f\u00e9rent protection des donn\u00e9es : Marc Pratlong \u2014 ", React.createElement('a', { href: "mailto:mp@dsihotel.fr", style: { color: "#2B6CB0" } }, "mp@dsihotel.fr"), ". Contact : ", React.createElement('a', { href: "mailto:support@dsihotel.fr", style: { color: "#2B6CB0" } }, "support@dsihotel.fr"), " \u2014 +33 1 84 18 02 23."),
      P("DSIHOTEL est ", B("responsable de traitement"), " pour les comptes du portail, ses tickets internes et ses journaux. Pour les donn\u00e9es trait\u00e9es \u00e0 la demande d'un h\u00f4tel (comptes Active Directory, bo\u00eetes Microsoft 365, sauvegardes, supervision, support), DSIHOTEL agit comme ", B("sous-traitant"), " : l'h\u00f4tel en est responsable et vous pouvez vous adresser \u00e0 lui."),

      H2("2. Quelles donn\u00e9es ?"),
      React.createElement('ul', { style: { margin: "0 0 10px", paddingLeft: 20 } },
        LI(B("Compte"), " : nom, adresse e-mail, t\u00e9l\u00e9phone utilis\u00e9 pour la double authentification, empreinte du mot de passe (jamais le mot de passe en clair), r\u00f4le, h\u00f4tel de rattachement."),
        LI(B("Tickets"), " : description, \u00e9changes, pi\u00e8ces jointes, historique."),
        LI(B("Donn\u00e9es techniques"), " : journaux de connexion et d'actions, adresse IP, navigateur."),
        LI(B("Exploitation"), " : inventaires, rapports de licences Microsoft 365."),
        LI(B("E-mails"), " \u00e9chang\u00e9s avec le support.")
      ),
      P("\u00c9vitez de joindre \u00e0 un ticket des donn\u00e9es sensibles (sant\u00e9, pi\u00e8ces d'identit\u00e9, coordonn\u00e9es bancaires, mots de passe)."),

      H2("3. Pourquoi et sur quelle base l\u00e9gale ?"),
      React.createElement('div', { style: { overflowX: "auto" } },
        React.createElement('table', { style: { width: "100%", borderCollapse: "collapse", minWidth: isMobile ? 0 : 520 } },
          React.createElement('thead', null, React.createElement('tr', null,
            React.createElement('th', { style: thS }, "Finalit\u00e9"), React.createElement('th', { style: thS }, "Base l\u00e9gale"))),
          React.createElement('tbody', null,
            ligne("Cr\u00e9er et g\u00e9rer votre compte, vous authentifier", "Contrat (techniciens) ; int\u00e9r\u00eat l\u00e9gitime pour les contacts des h\u00f4tels"),
            ligne("Traiter les demandes de support", "Int\u00e9r\u00eat l\u00e9gitime (ex\u00e9cution du contrat de service)"),
            ligne("S\u00e9curiser le portail, journaliser, d\u00e9tecter les abus", "Int\u00e9r\u00eat l\u00e9gitime ; obligation l\u00e9gale de s\u00e9curit\u00e9"),
            ligne("Suivre et am\u00e9liorer la qualit\u00e9 du service", "Int\u00e9r\u00eat l\u00e9gitime"),
            ligne("G\u00e9rer les demandes de droits et les violations", "Obligation l\u00e9gale")
          )
        )
      ),
      P(React.createElement('span', { style: { color: "#666", fontSize: 12.5 } }, "Aucune d\u00e9cision enti\u00e8rement automatis\u00e9e \u00e0 effet juridique n'est prise. Vos donn\u00e9es ne sont ni vendues ni utilis\u00e9es \u00e0 des fins publicitaires.")),

      H2("4. Qui y a acc\u00e8s ?"),
      P("Les techniciens et responsables habilit\u00e9s de DSIHOTEL ; les personnes habilit\u00e9es de votre h\u00f4tel pour ce qui le concerne ; nos prestataires techniques ; les autorit\u00e9s lorsque la loi l'impose."),

      H2("5. Prestataires et transferts hors UE"),
      P("Le portail s'appuie sur des prestataires techniques : ", B("Supabase"), " (base de donn\u00e9es et stockage), ", B("Cloudflare"), " (h\u00e9bergement, ex\u00e9cution, acheminement des e-mails), ", B("Microsoft 365"), " (messagerie, fichiers) et ", B("NinjaOne"), " (supervision du parc). Certains peuvent relever de groupes \u00e9tablis hors de l'Union europ\u00e9enne ; tout transfert est alors encadr\u00e9 par des garanties appropri\u00e9es (d\u00e9cision d'ad\u00e9quation ou clauses contractuelles types de la Commission europ\u00e9enne). Vous pouvez demander une copie de ces garanties au contact ci-dessus."),

      H2("6. Combien de temps ?"),
      React.createElement('div', { style: { overflowX: "auto" } },
        React.createElement('table', { style: { width: "100%", borderCollapse: "collapse", minWidth: isMobile ? 0 : 520 } },
          React.createElement('thead', null, React.createElement('tr', null,
            React.createElement('th', { style: thS }, "Donn\u00e9es"), React.createElement('th', { style: thS }, "Dur\u00e9e"))),
          React.createElement('tbody', null,
            ligne("Compte", "Dur\u00e9e d'utilisation ; d\u00e9sactiv\u00e9 apr\u00e8s 6 mois d'inactivit\u00e9, supprim\u00e9 apr\u00e8s 12 mois"),
            ligne("Tickets et pi\u00e8ces jointes", "3 ans apr\u00e8s cl\u00f4ture (pi\u00e8ces jointes : 1 an)"),
            ligne("Journaux", "12 mois (jusqu'\u00e0 3 ans si un incident le justifie)"),
            ligne("E-mails de support", "3 ans apr\u00e8s le dernier \u00e9change"),
            ligne("Sauvegardes", "30 jours")
          )
        )
      ),

      H2("7. Vos droits"),
      P("Vous disposez des droits d'", B("acc\u00e8s"), ", de ", B("rectification"), ", d'", B("effacement"), ", de ", B("limitation"), ", de ", B("portabilit\u00e9"), " et d'", B("opposition"), ", ainsi que du droit de d\u00e9finir des directives sur le sort de vos donn\u00e9es apr\u00e8s votre d\u00e9c\u00e8s."),
      P("Pour les exercer, \u00e9crivez \u00e0 ", React.createElement('a', { href: "mailto:support@dsihotel.fr?subject=RGPD", style: { color: "#2B6CB0" } }, "support@dsihotel.fr"), " (objet : \u00ab RGPD \u00bb) ou ouvrez un ticket sur le portail. Une preuve d'identit\u00e9 peut \u00eatre demand\u00e9e en cas de doute raisonnable. Nous r\u00e9pondons dans un d\u00e9lai d'", B("un mois"), " (prolongeable de deux mois pour les demandes complexes). C'est gratuit, sauf demande manifestement infond\u00e9e ou excessive."),

      H2("8. S\u00e9curit\u00e9"),
      P("L'acc\u00e8s est nominatif et limit\u00e9 selon les r\u00f4les. Les \u00e9changes sont chiffr\u00e9s (HTTPS), la double authentification est disponible, les pi\u00e8ces jointes sont servies par liens sign\u00e9s temporaires, et les actions sensibles sont journalis\u00e9es. Signalez imm\u00e9diatement toute activit\u00e9 suspecte au support."),

      H2("9. Cookies et traceurs"),
      P("Le portail est un outil professionnel : il n'utilise ", B("aucun traceur publicitaire"), " ni mesure d'audience. Seuls les \u00e9l\u00e9ments strictement n\u00e9cessaires \u00e0 votre session et \u00e0 la s\u00e9curit\u00e9 sont utilis\u00e9s ; ils ne requi\u00e8rent pas votre consentement."),

      H2("10. Contact et r\u00e9clamation"),
      P("Pour toute question : ", React.createElement('a', { href: "mailto:support@dsihotel.fr", style: { color: "#2B6CB0" } }, "support@dsihotel.fr"), " \u2014 +33 1 84 18 02 23."),
      P("Si vous estimez que vos droits ne sont pas respect\u00e9s, vous pouvez saisir la ", B("CNIL"), " : 3 place de Fontenoy, TSA 80715, 75334 Paris Cedex 07 \u2014 ", React.createElement('a', { href: "https://www.cnil.fr/fr/plaintes", target: "_blank", rel: "noopener noreferrer", style: { color: "#2B6CB0" } }, "www.cnil.fr/fr/plaintes"), ".")
    )
  );
}
