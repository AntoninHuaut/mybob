/** Content of the « À propos » dialog: purpose, author, licence, local data, stats opt-out and hosting. */
export function aboutHtml(statsDisabled = false): string {
  return [
    '<h2>MyBob</h2>',
    '<p>Dessinez votre maison à partir d’un plan, essayez vos meubles à l’échelle et visitez-la en 3D, dans votre navigateur.</p>',
    '<h3>Auteur et contact</h3>',
    '<p>Créé par Antonin Huaut · <a href="https://github.com/AntoninHuaut/mybob" target="_blank" rel="noopener noreferrer">Code source sur GitHub</a> · <a href="mailto:mybob@antoninhuaut.fr">mybob@antoninhuaut.fr</a></p>',
    '<h3>Licence</h3>',
    '<p>Gratuit pour un usage non commercial (<a href="https://github.com/AntoninHuaut/mybob/blob/main/LICENCE.md" target="_blank" rel="noopener noreferrer">PolyForm Noncommercial 1.0.0</a>). Pour un usage professionnel, contactez-moi.</p>',
    '<h3>Données et vie privée</h3>',
    '<p>Aucun compte et aucun serveur pour vos plans : vos projets, vos meubles et vos réglages restent enregistrés dans votre navigateur.</p>',
    '<p>Une mesure d’audience anonyme (Umami auto-hébergé, sans cookie publicitaire, conservée 13 mois) compte uniquement les visites de l’accueil et quelques actions génériques (ouverture de la démo, visite, partage). Aucun plan, nom de projet, dimension ou lien partagé n’est envoyé.</p>',
    `<label class="mt-2 flex items-center gap-2 text-sm"><input id="stats-opt-out" class="input" type="checkbox"${statsDisabled ? ' checked' : ''} /> Ne pas mesurer mes visites</label>`,
    '<h3>Hébergement</h3>',
    '<p>Hébergé par Cloudflare, Inc., 101 Townsend St., San Francisco, CA 94107, États-Unis.</p>',
    '<p><a href="/">Revoir la page d’accueil</a></p>',
  ].join('');
}
