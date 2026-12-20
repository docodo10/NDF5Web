# NDF Vault — mise en ligne sur Cloudflare

Ce guide met en ligne le Vault **avec son serveur d'accès** : demandes d'accès, licences, connexion par code, salle de documents pour les invités. Tant que ces étapes ne sont pas faites, le Vault fonctionne en **démonstration** : la page est son propre serveur, rien ne quitte le navigateur et aucun courriel n'est envoyé.

> **État au 2026-12-20.** Le Vault est en ligne à l'adresse https://vault.ndf5.com, sur le compte Cloudflare du propriétaire. La base, le stockage, le domaine et les deux secrets de départ sont en place. Reste : le ménage périodique (à poser une fois le sous-domaine `workers.dev` du compte créé), la clé du service de courriels, la première connexion du propriétaire. Les limites des offres gratuites citées ici viennent de la documentation publique. Les étapes ci-dessous servent à refaire la mise en ligne ailleurs ou à comprendre ce qui a été fait.
>
> La page voyage maintenant **dans** le Worker (`worker/standalone.ts`) : il n'y a plus de téléversement séparé de ses fichiers, et `OWNER_EMAIL` se pose comme un secret (`wrangler secret put OWNER_EMAIL`), pas dans `wrangler.jsonc`, parce que ce dépôt est public.

## Ce qu'il faut

| Quoi | Pourquoi | Coût annoncé |
|---|---|---|
| Un compte Cloudflare | Héberge la page, le serveur, la base (D1) et les documents (R2) | Gratuit aux volumes visés (50 à 200 personnes). R2 demande d'enregistrer une carte, même pour rester dans les 10 Go gratuits |
| Un service d'envoi de courriels (Resend) | Les codes de connexion et les avis partent par courriel. **Sans lui, personne ne peut entrer**. Pourquoi pas celui de Cloudflare : son envoi de courriels n'est pas offert sur le plan gratuit (documentation d'août 2026) | Offre gratuite annoncée : 100 courriels par jour, 3 000 par mois |
| L'accès aux réglages DNS de `ndf5.com` | Pour l'adresse `vault.ndf5.com` et pour autoriser l'envoi de courriels au nom du domaine | — |
| Une application d'authentification (téléphone) | Deuxième étape de connexion du propriétaire | Gratuit |

### Ce que l'offre gratuite permet, et où elle s'arrête

Les limites qui comptent ici (documentation de Cloudflare, à revérifier le jour de la mise en ligne) :

| Limite de l'offre gratuite | Ce que le Vault en fait |
|---|---|
| 50 appels à la base, au stockage ou au courriel **par requête** | Mesuré par un test (`tests/unit/server/budget.test.ts`) sur une salle pleine — 60 dossiers, 40 documents, 150 licences, 30 demandes en attente : la requête la plus coûteuse en fait 28. Le test échoue si une requête dépasse 40 |
| 10 ms de calcul par requête | **Non mesuré** : cela ne se mesure que sur un vrai compte. Rien de lourd n'est calculé sur le serveur (l'empreinte d'un document publié est vérifiée par le stockage lui-même, les comptages sont faits par la base), mais c'est le premier point à surveiller. Symptôme : une erreur « 1102 ». Remède : l'offre payante de Cloudflare (5 $ US par mois), qui lève cette limite |
| 100 000 requêtes et 100 000 écritures en base par jour | Très au-dessus de ce que 200 personnes produisent |
| 100 Mo par envoi | Un document publié fait au plus 95 Mo |
| 10 Go de documents (R2) | À surveiller dans le tableau de bord de Cloudflare |

Le ménage (fin des licences échues, rappels, oubli de ce qui est trop vieux) passe toutes les cinq minutes et fait **un peu à chaque passage** : trois licences au plus, pour rester dans les 50 appels. Si cinquante licences se terminent à la même heure, les courriels « votre accès a pris fin » partent sur environ une heure et demie. **L'accès, lui, s'arrête à l'instant prévu** : chaque requête vérifie la licence, que le ménage soit passé ou non.

L'adresse peut d'abord être celle que Cloudflare fournit (`ndf-vault.<compte>.workers.dev`), sans toucher au DNS. `vault.ndf5.com` demande de confier le DNS de `ndf5.com` à Cloudflare (gratuit, mais c'est un changement chez le registraire).

## Étapes

Depuis le dossier `ndf-vault/` :

```bash
npm install
npx wrangler login                                   # ouvre le navigateur pour autoriser

# 1. La base et le stockage
npx wrangler d1 create ndf-vault                     # affiche un database_id
npx wrangler r2 bucket create ndf-vault-documents
```

Dans `worker/wrangler.jsonc` :

- coller le `database_id` affiché ;
- `ORIGIN` : l'adresse publique, sans barre finale (`https://vault.ndf5.com`) ;
- `OWNER_EMAIL` : **l'adresse du propriétaire**. Quiconque reçoit le courrier de cette adresse possède la salle ;
- `MAIL_FROM` : l'adresse d'expédition, déjà réglée sur `vault@mail.ndf5.com`. Le domaine `mail.ndf5.com` est vérifié chez Resend depuis le 2026-12-20 (région North Virginia), et un envoi d'essai par le code du Vault y a été accepté.

```bash
# 2. Les tables
npx wrangler d1 migrations apply ndf-vault --remote --config worker/wrangler.jsonc

# 3. Les secrets (jamais dans un fichier, jamais dans le dépôt)
openssl rand -base64 48                              # génère le secret du Vault
npx wrangler secret put VAULT_SECRET   --config worker/wrangler.jsonc    # coller la valeur générée
npx wrangler secret put RESEND_API_KEY --config worker/wrangler.jsonc    # la clé fournie par Resend

# 4. Construire la page et mettre en ligne
npm run deploy
```

`VAULT_SECRET` scelle tout : les codes, les sessions, les clés de licence, le journal. **Le conserver hors ligne.** Le changer déconnecte tout le monde, invalide les clés de licence non utilisées et rompt la chaîne du journal.

### Première connexion du propriétaire

1. Ouvrir l'adresse, choisir « Sign in », entrer `OWNER_EMAIL`.
2. Taper le code reçu par courriel.
3. Ajouter l'application d'authentification (la clé s'affiche), confirmer avec un code.
4. **Noter les huit codes de secours** : ils ne sont affichés qu'une fois.

À faire tout de suite après la mise en ligne : tant que l'application d'authentification n'est pas ajoutée, la boîte courriel du propriétaire est la seule clé.

Téléphone perdu et codes de secours perdus : la personne qui a accès au compte Cloudflare peut retirer la deuxième étape, qui sera redemandée à la connexion suivante :

```bash
npx wrangler d1 execute ndf-vault --remote --config worker/wrangler.jsonc --command "DELETE FROM owner_auth"
```

### Avant d'inviter qui que ce soit

La console (`Access` → `Overview`) affiche une liste « Before going live ». En particulier :

- remplacer les **conditions d'accès** et l'**entente de confidentialité** d'exemple par les vrais textes (`Access` → `Settings` → `Agreements`) ;
- vérifier qu'un courriel arrive vraiment (se connecter une première fois suffit à le prouver) ;
- publier au moins un document dans la salle (menu d'un fichier → « Publish to the room »).

### Lier le site

Le bouton « Vault » du site pointe vers l'adresse du Vault : `…/` depuis le côté anglais, `…/?lang=fr` depuis le côté français. **Le site n'a pas été modifié** : ce lien reste à poser.

## L'IA (facultatif)

| Réglage | Effet |
|---|---|
| Rien à faire | L'IA de Cloudflare (Workers AI) lit chaque nouvelle demande. Allocation gratuite quotidienne annoncée ; à ces volumes, quelques dizaines de lectures par jour y tiennent |
| `AI_PROVIDER = "claude"` dans `vars`, puis `npx wrangler secret put ANTHROPIC_API_KEY` | Claude lit les demandes. Facturé à l'usage par Anthropic. Le modèle par défaut est le plus capable de la gamme Opus ; `AI_MODEL` permet d'en choisir un autre, par exemple un modèle plus petit et beaucoup moins cher : c'est un choix de coût qui revient au propriétaire |
| `AI_PROVIDER = "none"`, ou retirer la ligne `"ai"` | Aucune IA. L'importance des demandes suit les règles seules |

Dans tous les cas l'IA **conseille et ne décide de rien** : elle n'approuve aucune demande, n'émet aucune licence, et ne peut déplacer une demande dans la file que de la part que le propriétaire a réglée (`Access` → `Settings` → `AI`). Ce qu'un demandeur a écrit est envoyé au fournisseur de l'IA au moment de la lecture.

## Ce que le serveur protège, et ce qu'il ne protège pas

**Fait, et vérifié par les tests (`npm test`, `npm run test:e2e`) :**

- personne n'a de mot de passe ; un code à usage unique, lié au navigateur qui l'a demandé, quelques essais, dix minutes ;
- la réponse à « envoyez-moi un code » est la même que l'adresse ait un accès ou non ;
- des inconnus ne peuvent ni épuiser l'allocation de courriels (budget quotidien pour les adresses non prouvées), ni empêcher le propriétaire de recevoir son code en en demandant à sa place ;
- un code d'invitation ne fait jamais rentrer quelqu'un que le propriétaire a refusé, suspendu ou retiré ;
- remplacer ou retirer l'application d'authentification demande un code de cette application, ou un code de secours ;
- les codes, les sessions et les clés de licence ne sont stockés que hachés avec un secret que la base ne contient pas ;
- la session est un cookie illisible par les scripts (`HttpOnly`, `Secure`, `__Host-`) ; elle est vérifiée contre la licence **à chaque requête** et prend fin à l'instant où la licence est suspendue, retirée ou terminée ;
- chaque document est filtré **sur le serveur** par le niveau et les dossiers de la licence ; un document hors de portée répond exactement comme un document inexistant ;
- chaque ouverture est consignée avec un code repris dans le filigrane ; le journal est scellé entrée par entrée : une entrée modifiée ou retirée se voit ;
- la page interdit tout script qui ne vient pas d'elle (CSP), tout affichage dans un cadre, toute requête vers un autre site ;
- limites de tentatives par adresse et par origine, comptées de façon atomique en base ;
- aucune requête ne dépasse ce que l'offre gratuite de Cloudflare autorise en appels à la base (voir plus haut).

**Limites à connaître :**

- **« Consultation seule » ralentit, n'empêche pas.** Les octets d'un document ouvert arrivent dans le navigateur de l'invité ; une personne déterminée et outillée peut les récupérer, et rien n'empêche de photographier un écran. Le filigrane personnel et le code d'ouverture servent à remonter à l'origine d'une fuite, pas à la rendre impossible.
- **Les documents publiés sont lisibles par Cloudflare** (chiffrés au repos par Cloudflare, pas de bout en bout). Le Vault personnel du propriétaire, lui, reste chiffré dans son navigateur.
- **Journal.** Une entrée modifiée, ou retirée au début, à la fin ou en totalité, se voit à la vérification. Quelqu'un qui pourrait à la fois réécrire la base et y remettre une ancienne copie de la « marque de fin » ne serait pas détecté : il faudrait pour cela un témoin hors de la base.
- **Service de courriel.** L'offre gratuite de Resend est annoncée à 100 courriels par jour. Le Vault garde 40 messages par jour au plus pour des adresses non prouvées ; au-delà, les nouvelles demandes d'accès attendent le lendemain, et les codes des personnes connues continuent de partir.
- **Pas de CAPTCHA.** Le formulaire de demande est protégé par la confirmation de l'adresse, un champ piège et des limites de fréquence. Cloudflare Turnstile (gratuit) pourra s'y ajouter si des robots insistent.
- **Listes d'adresses gratuites ou jetables incomplètes** : elles pèsent dans l'importance d'une demande, elles ne sont pas un filtre.
- **Journal et vie privée** : le journal garde nom et adresse des personnes jusqu'à l'échéance réglée (`Settings` → `Security`) ; effacer une personne retire ses données des autres tables, pas ses entrées de journal.
- **Sauvegarde de la base** : à mettre en place (`npx wrangler d1 export ndf-vault --remote --output sauvegarde.sql`, à conserver hors ligne).

## Mettre à jour

```bash
npm run test:all     # tout doit passer
npm run deploy
```

Un changement de tables ajoute un fichier dans `worker/migrations/` ; l'appliquer avec `wrangler d1 migrations apply` **avant** `npm run deploy`. Le fichier `0001_init.sql` est généré depuis `src/server/db.ts` (`node scripts/write-migration.mjs`) et un test vérifie qu'ils concordent.
