# NDF VAULT — Handoff pour Claude Code

Date : 2026-11-14 · Projet : `ndf-vault/` · Stack : Next.js 16.4.6, React 19, TypeScript, Tailwind v4, Radix, Lucide, Phosphor, PDF.js, pdf-lib, @noble/hashes · Tests : Vitest, Playwright

## 1. Objectif

Construire **NDF Vault** (« The New Drago Family — Production & Document Management »), une application web de gestion de fichiers pour NDF5 Productions. Le brief complet est dans `docs/brief.txt` et les trois captures de référence dans `docs/reference/` :

| Fichier | Rôle |
|---|---|
| `image-1-file-table.webp` | Table de fichiers avancée (onglets, statuts, menu trois-points, pagination) |
| `image-2-preview-modal.webp` | Modal de preview de document (vignettes, zoom, barre d'outils) |
| `image-3-dashboard.jpg` | Dashboard principal et sidebar (référence visuelle principale) |

Ces trois captures viennent d'applications tierces : elles sont ignorées par git (`docs/reference/` dans `.gitignore`) et ne sont donc pas dans le dépôt. Les redemander à l'utilisateur si le dossier est vide.

## 1 bis. Contexte ajouté le 2026-11-14 : le Vault est une data room pour invités

L'utilisateur a fourni un plan (« NDF5 Vault — Virtual Data Room Plan », confidentiel, **ne pas le mettre dans le dépôt**). Ce qu'il change pour le produit :

- **Public visé** : des invités externes (talents et agents, producteurs, studios, financiers, partenaires), en plus de l'administrateur. Expérience simple, une action par écran, utilisable au téléphone, en français et en anglais.
- **Index numéroté** : dossiers 00 à 10 (Start Here, Saga Overview, Screenplays, Story Development, Production, Business and Finance, Legal and Chain of Title, Talent and Packaging, To Sign, Signed, Q&A), chacun avec un accès par défaut. **Déjà appliqué** dans `sample-data.ts` (`Folder.index`, `Folder.access`) ; l'accès n'est qu'un libellé « Planned access » tant que la connexion des invités n'existe pas.
- **Niveaux d'accès** : 0 public, 1 invité (Terms of Access à accepter), 2 affaires (NDA), 3 deal room privée par contrepartie.
- **Fonctions attendues côté invité** : connexion par code envoyé par courriel, écran Terms of Access, « What's new », filigrane personnel (nom, société, courriel, date) sur chaque page, consultation seule par défaut, date d'expiration et révocation, bouton « Ask a question », documents à signer et copies signées.
- **Côté administrateur** : invitations, groupes, journal « qui a ouvert quoi, quand ».
- **Backend** : le plan recommande Cloudflare (Workers, R2, D1) plutôt que Supabase. **Décidé le 2026-11-28** : l'utilisateur a demandé un conseil (« je n'ai pas de budget, 50 personnes les 18 premiers mois, moins de 200 ensuite ») ; recommandation Cloudflare (offre gratuite qui ne s'endort pas, 10 Go de documents), sans le produit Cloudflare Access (gratuit jusqu'à 50 personnes seulement) : la connexion est écrite dans le Vault. Il a ensuite demandé de construire. Le serveur est écrit pour Cloudflare (voir « Le serveur d'accès ») ; **le compte Cloudflare reste à créer par l'utilisateur** et la première mise en ligne reste à faire (`DEPLOY.md`). L'interface ne nomme plus aucun fournisseur.
- **Aucun vrai document dans ce dépôt**, jamais : il est public.
- Le plan évoque un habillage sombre pour l'espace invité ; l'utilisateur a par ailleurs demandé de coller aux trois captures claires. **L'interface reste claire** tant qu'il n'a pas tranché.

## 2. Consignes de l'utilisateur (à respecter)

- **Étape par étape.** Finir **toute l'interface d'abord**, la faire valider, et seulement ensuite coder les grosses fonctions (upload, IndexedDB, PDF.js, Supabase).
- **Logo et watermark NDF5** partout où c'est pertinent (déjà intégrés, voir section 5).
- **Écrire dans le chat pendant le travail** : donner l'avancement au fur et à mesure, ne pas rester silencieux jusqu'à la fin.
- Répondre **en français**. **L'interface est bilingue, l'anglais d'abord** (demande du 2026-11-21 : la plupart des utilisateurs seront anglophones ; le Vault s'ouvre en anglais, en français quand on arrive du côté français du site, et chacun peut changer à tout moment). Le français garde le vocabulaire québécois (téléverser, courriel). **Un seul type de dossier** : pas de dossiers par langue, un document en français se reconnaît à son nom. Le code, les noms de fichiers et les commits restent en anglais américain.
- **Ne rien inventer** : pas de chiffres financiers, de contrats, d'approbations ou de contenu de documents. Tout contenu d'exemple est étiqueté « Sample ».
- **Ne jamais écrire les titres des parties des films NDF** dans l'interface ou les données. Utiliser seulement « FS1 Film Part 1 », « FS1 Film Part 2 », etc.
- Pas de bouton mort ni de fausse action : ce qui n'est pas branché doit le dire clairement (voir `notReady()` dans le store).
- Tables : fond blanc sur toutes les lignes, pas de zébrures ; fond gris seulement sur la ligne d'en-tête.

## 3. État actuel

**Interface bilingue (anglais par défaut, français), vraies fonctions, protection par phrase secrète, tests automatisés, page hébergée.** `npx tsc --noEmit`, `npm run build`, `npm test` (contrôle des traductions puis 240 tests unitaires) et `npm run test:e2e` (144 tests dans un vrai navigateur) passent.

### Sécurité (2026-11-14)

Tout est local : le Vault n'a pas encore de serveur. La protection couvre donc **ce qui est stocké sur l'appareil**, pas l'accès des invités (section 1 bis).

| Fonction | Où | Notes |
|---|---|---|
| Chiffrement au repos | `src/lib/crypto.ts`, `src/lib/db.ts` | Phrase secrète → **scrypt** (N = 2^16, r = 8, p = 2 : 64 Mio de mémoire par essai, réglage recommandé par l'OWASP ; implémentation auditée `@noble/hashes`) → clé qui enveloppe une clé de données AES-GCM 256 bits aléatoire et **non extractible** (`KeyEnvelope` v2). Les Vaults protégés par une version antérieure (enveloppe v1, PBKDF2 600 000 itérations) s'ouvrent toujours et **passent à scrypt d'eux-mêmes au premier déverrouillage** (`isLegacyEnvelope`, `db.unlock`). Une enveloppe qui demande plus de travail ou de mémoire que ce code n'en écrirait est refusée (`envelopeKdf`, `UnsupportedEnvelopeError`). Le code de récupération, déjà aléatoire sur 120 bits, garde PBKDF2 : l'étirer n'apporterait rien. Chaque enregistrement (état et chaque original) est chiffré avec un nonce aléatoire de 96 bits et son emplacement comme données associées (`"state"`, `` `blob:<id>` ``) : un enregistrement déplacé ou échangé ne se déchiffre pas |
| Écran de verrouillage | `components/security/LockScreen.tsx` | Tant que le Vault est verrouillé, **rien de déchiffré n'est monté** : `VaultProvider` rend seulement l'écran (`Boot` : `loading` → `locked` → `ready`). Aucun nom de fichier ou de dossier n'y apparaît |
| Délai après erreurs | `LockScreen.delayFor`, `Meta.failed` | Rien avant 3 erreurs, puis 5, 10, 20, 30 s. Le compteur est sur disque (`lastFailedAt`) : recharger la page ne l'efface pas |
| Verrouillage | store `lockNow`, effet d'auto-verrouillage dans `store.tsx` | Bouton dans la barre du haut et dans Réglages ; automatique après inactivité (réglable, 15 min par défaut), y compris quand l'onglet revient au premier plan après le délai. Chaque verrouillage est écrit au journal juste avant que la clé soit oubliée, en disant s'il était manuel ou automatique |
| Phrase redemandée | `db.verifyPassphrase`, `ExportVaultDialog`, `ResetDialog`, `RestoreDialog` | Dans un Vault protégé, la phrase secrète est redemandée avant ce qui sort le contenu de la protection ou l'efface : export ZIP complet (non chiffré), réinitialisation, restauration d'une sauvegarde. Un Vault non protégé n'est pas interrogé |
| Écran de confidentialité | `security/PrivacyVeil.tsx`, `Persisted.privacy` | Option (désactivée par défaut) : le contenu est masqué dès que la fenêtre n'est plus active. Le voile se met au-dessus de tout, visionneuse comprise |
| Phrase proposée | `crypto.generatePassphrase`, `security/parts.tsx` (`NewPassphrase`) | « Proposer une phrase forte » : cinq groupes de trois syllabes tirés au hasard (`vafomo-jegonu-…`), environ 93 bits. Elle remplit le premier champ ; le second reste à retaper, pour prouver qu'elle a été notée. Copie possible, effacée du presse-papiers une minute plus tard (aussi pour le code de récupération) |
| Session ouverte | store `judge`, `MAX_STRIKES`, `REAUTH_MS`, `UnlockDocDialog` | Cinq phrases secrètes refusées d'affilée dans une session (dialogues d'export, de réinitialisation, de protection…) **verrouillent le Vault**. Un document en haute protection redemande la phrase secrète si elle n'a pas été donnée depuis cinq minutes |
| Activer, changer, désactiver | `components/security/SecurityDialogs.tsx` | Phrase de 10 caractères minimum, indicateur de force (`passphraseStrength`, il faut au moins « Moyenne »), case « j'ai compris qu'elle ne peut pas être récupérée ». Changer la phrase ré-enveloppe la clé sans re-chiffrer les fichiers |
| Conversion reprenable | `db.convertAll`, `Meta.pending` | Chiffrer ou déchiffrer tout le Vault est idempotent : un enregistrement se lit selon sa forme (`{enc}` ou `Blob`), donc une conversion interrompue reste lisible et reprend au déverrouillage suivant |
| Code de récupération | `crypto.createRecovery`, `recoverEnvelope`, `db.createRecoveryCode`, `db.recoverWithCode`, `security/parts.tsx` (`RecoveryCodeCard`) | 24 caractères en base 32 sans lettres ambiguës (120 bits), remis **une seule fois** à l'activation de la protection. C'est une deuxième enveloppe de la même clé de données (`Meta.recovery`) : le code n'est jamais stocké. Sur l'écran de verrouillage, « Phrase secrète oubliée ? » demande le code et une nouvelle phrase ; le code utilisé est **remplacé** par un nouveau. Un mauvais code compte comme une tentative échouée (même délai). Remplaçable dans Réglages avec la phrase secrète |
| Phrase et code perdus | `LockScreen` (mode `wipe`) → `db.wipeEverything` | Seule issue : taper `EFFACER` pour tout effacer |
| Sauvegarde chiffrée | `src/lib/backup.ts`, store `createBackup`, `restoreBackup`, `BackupDialog`, `RestoreDialog` | Un fichier `.ndfvault` : tout l'état et tous les originaux (versions comprises), chiffrés sous une phrase choisie pour la sauvegarde. Seuls la date et les paramètres de dérivation sont en clair ; noms, tailles et ordre sont dans le manifeste chiffré, et chaque enregistrement est lié à sa position. La restauration **remplace** le Vault : tout est déchiffré une première fois avant de toucher à quoi que ce soit, l'état restauré passe par `validateState` (formes vérifiées, noms nettoyés, références réparées, boucles de dossiers coupées), puis la session est remontée (`reload`) |
| Empreintes et intégrité | `sha256Hex`, store `readOriginal`, `auditVault`, `AuditDialog` | SHA-256 calculé au téléversement, revérifié à **chaque** ouverture et téléchargement. Un original altéré est refusé (`altered`) et consigné dans le journal de sécurité. Bloc « Empreinte SHA-256 » (copier, vérifier) dans Modifier les détails. Réglages → « Intégrité des fichiers » vérifie **tous** les originaux, versions comprises, et liste ceux qui sont altérés ou introuvables |
| Contrôle du contenu | `uploads.detectContent`, `inspectUpload`, `office.inspectOffice` | Les premiers octets doivent correspondre à l'extension (un exécutable renommé en `.pdf` est refusé). Exécutables et binaires inconnus refusés. Un fichier Office doit être un vrai conteneur du bon type (un ZIP quelconque renommé `.docx` est refusé) et **sans macros ni contrôles ActiveX**. 100 Mo par fichier. Doublons signalés par empreinte |
| Lecture défensive des fichiers Office | `src/lib/unzip.ts`, `src/lib/xml.ts`, `src/lib/office.ts` | Écrits pour l'aperçu, sans librairie. ZIP : nombre d'entrées plafonné, jamais plus de 24 Mo décompressés par partie ni 96 Mo par document quelle que soit la taille annoncée (bombe de décompression), somme de contrôle vérifiée. XML : toute déclaration `<!DOCTYPE` est refusée (donc ni entités externes ni expansion exponentielle), profondeur et nombre de nœuds plafonnés, analyse en une seule passe (pas d'expression régulière à temps quadratique). Les liens externes d'un document ne sont jamais suivis. Tout ce qui sort est du texte, affiché par React : rien ne peut agir comme du balisage |
| Noms sûrs | `format.sanitizeName` | Retire caractères de contrôle, marques de direction (usurpation `‮`), séparateurs de chemin, points en tête ; 120 caractères maximum. Appliqué aux fichiers, dossiers et projets |
| Exports sûrs | `src/lib/csv.ts`, `src/lib/zip.ts` | CSV : les cellules commençant par `= + - @` sont neutralisées (injection de formules). ZIP : chemins nettoyés segment par segment (pas de `..`, pas de chemin absolu), noms en double numérotés |
| Filigrane personnel | `lib/stamp.ts`, `brand/Brand.tsx` (`PersonalWatermark`) | « Nom · Société · courriel · date, heure · Confidentiel – NDF5 » sur chaque page consultée, et **incrusté dans le fichier** avec « Télécharger avec filigrane » (PDF via pdf-lib, images via canvas) |
| Journal de sécurité | `ActivityItem.kind = "security"` | Activation, changement et retrait de la protection, création, remplacement et utilisation du code de récupération, sauvegardes créées et restaurées, déverrouillages (avec le nombre d'essais refusés avant), fichiers altérés. Onglet « Sécurité » dans Activité, export CSV. Les verrouillages eux-mêmes ne sont pas consignés |
| Stockage durable | `db.requestPersistence`, Réglages → Stockage | Demande au navigateur de ne pas évincer les données |

**Limites à dire à l'utilisateur, sans les enjoliver :** la protection vaut contre quelqu'un qui accède à l'appareil ou au profil du navigateur pendant que le Vault est verrouillé. Elle ne protège pas d'un logiciel malveillant sur une session déverrouillée, ni ne remplace l'authentification des invités, les permissions par dossier et le journal côté serveur, qui restent à construire. Sans la phrase secrète **et** sans le code de récupération, le contenu est irrécupérable. Le code de récupération vaut la phrase secrète : il ne doit pas rester sur l'appareil.

### Protection des documents (2026-11-15)

Demande de l'utilisateur : rendre un document « impossible à hacker », même par des professionnels qui lisent le code, et flouter les photos prises au téléphone. **Ce n'est pas réalisable et il ne faut jamais le lui promettre** : ce qu'un écran affiche, un appareil photo le capture, et tout ce qui s'exécute dans le navigateur peut y être observé. Ce qui a été construit freine la copie, n'en montre qu'un fragment à la fois et désigne son auteur. La vraie garantie viendra du serveur : un invité ne recevra jamais le fichier d'origine, seulement des pages rendues côté serveur avec le filigrane incrusté.

| Fonction | Où | Notes |
|---|---|---|
| Niveaux de protection | `src/lib/protection.ts`, `VaultFile.protection`, store `setProtection`, `ProtectionDialog`, menu du fichier → « Protection » | `standard`, `view` (consultation seule) et `high` (haute protection). Monter un niveau est libre ; **le baisser dans un Vault protégé demande la phrase secrète**. Niveau par défaut des nouveaux fichiers dans Réglages (`Persisted.defaultProtection`). Cadenas à côté du nom dans les tables |
| Consultation seule | store `downloadFile`, `downloadVersion`, `exportEntries` | Téléchargement, téléchargement filigrané, versions et export ZIP refusés (le fichier est laissé de côté et le message le dit) ; la tentative va au journal de sécurité. La sauvegarde chiffrée, elle, contient tout |
| Visionneuse durcie | `PreviewModal` (`guarded`) | Pas de sélection, de copie, de clic droit, de glisser-déposer ; Ctrl/Cmd + S, P, C, A, X avalés ; filigrane personnel imposé même si le réglage est éteint ; voile de confidentialité imposé quand la fenêtre n'est plus active |
| Filigrane dans les pixels | `protection.bakeWatermark`, `PdfPage` (`bake`), `BakedImage` | Pour un document protégé, le filigrane est dessiné **dans le canevas** (PDF et images), plus dans un élément posé par-dessus : le retirer de l'arbre de la page ne suffit plus. Une image protégée n'a jamais d'URL `blob:` : elle n'existe que dessinée. Les aperçus texte et Office gardent un filigrane en surimpression (limite connue) |
| Lecture protégée | `Fence` dans `PreviewModal`, styles `.fence-*` dans `globals.css` | Le document est flouté sauf une bande (19 % de la hauteur, 104 à 190 px) qui suit le pointeur ou le doigt, et entièrement quand ni l'un ni l'autre n'est dessus. Une photo ne capture que quelques lignes. Imposée au niveau `high`, proposée par un bouton pour tout document. Les vignettes sont masquées dans ce mode. La bande se déplace par variable CSS, sans re-rendu React |
| Code de consultation | `protection.consultationCode`, `PreviewState.code`, `ActivityItem.code` | Chaque ouverture d'un vrai document reçoit un code (`K7Q-2M9`) imprimé dans le filigrane et écrit au journal. Activité → recherche : taper le code lu sur une photo retrouve l'ouverture (qui, quand, quel document). Colonne dans l'export CSV |
| Capture d'écran | effet `PrintScreen` dans `PreviewModal`, store `reportCapture` | La touche ne peut pas être bloquée : sur un document protégé elle couvre le document 4 s, tente de vider le presse-papiers et écrit l'événement au journal avec le code de consultation |
| Impression | `@media print` dans `globals.css` | Tout est masqué à l'impression |
| Effacement après tentatives | `Meta.wipeAfter`, `db.setWipeAfter`, `db.refuse` | Option (éteinte par défaut) : après 10 phrases ou codes refusés d'affilée, `wipeEverything`. L'écran de verrouillage annonce le nombre de tentatives restantes. Minimum de 3 imposé par `setWipeAfter` |
| Verrouillage d'urgence | effet dans `store.tsx` | Trois appuis sur Échap en 1,2 s verrouillent, où que l'on soit (écouté en phase de capture) |
| Bilan de sécurité | `SettingsView` (`checks`), `Persisted.lastBackupAt`, `lastAuditAt` | Six points (protection, code de récupération, verrouillage ≤ 15 min, sauvegarde et intégrité de moins de 30 jours, stockage durable), chacun avec son état et le bouton qui le règle |

**À surveiller pour la suite :** la recherche dans le contenu montre des extraits de tous les documents, protégés compris. C'est correct pour le propriétaire, pas pour un futur invité : à restreindre par niveau d'accès quand le serveur existera.

### Comme un gestionnaire de fichiers familier (2026-11-15)

Demande de l'utilisateur : que l'application ressemble à Dropbox dans ses gestes, pour qu'on s'y retrouve.

| Geste | Où | Notes |
|---|---|---|
| Glisser un fichier vers un dossier | `src/lib/dnd.ts`, `components/files/drop.ts` (`useFolderDrop`), lignes de `FileTable`, tuiles de `FileGrid` | Cibles : dossiers de la barre latérale et tuiles de sous-dossiers (`data-drop-folder`). Glisser un fichier d'une sélection emporte toute la sélection. Même annulation que « Déplacer ». Un dépôt sur le dossier d'origine ne fait rien |
| Clic droit | `FileContextMenu`, `FileMenuItems` dans `FileTable.tsx` | Le même menu que le bouton « ⋯ », écrit une seule fois pour les deux (`MenuKit`) |
| Vue grille ou liste | `components/files/view-mode.tsx`, `FileGrid.tsx`, `ExplorerToolbar` | Choix gardé dans `localStorage` (`ndf-vault-view`). Vignettes pour les images **non protégées** seulement : une image protégée n'apparaît que dans la visionneuse. La corbeille reste en liste |
| Téléverser un dossier entier | `uploads.pickedFromInput`, `pickedFromDrop`, `UploadCheck.path`, store `uploadFiles` | Bouton « Choisir un dossier » ou dépôt d'un dossier (sur le dialogue ou n'importe où). Les sous-dossiers sont retrouvés ou créés sous la destination ; fichiers système (`.DS_Store`, `Thumbs.db`, `~$…`) écartés ; 1000 fichiers et 12 niveaux au plus |
| Noms en double | store `uploadFiles` (`freeName`) | Un deuxième « Notes.txt » dans le même dossier devient « Notes (2).txt » |
| Corbeille de 30 jours | `VaultFile.deletedAt`, `BIN_DAYS`, effet dans `store.tsx`, `FilesView` | Un fichier supprimé reste 30 jours, puis est effacé à l'ouverture du Vault, original, versions et index compris (entrée au journal). Bandeau explicatif et bouton « Vider la corbeille » |
| Espace utilisé | `StorageMeter` dans `Shell.tsx` | Jauge au pied de la barre latérale, d'après l'estimation du navigateur |

Pas fait, parce que cela demande le serveur : liens de partage, demandes de fichiers, commentaires entre personnes.

### Le serveur d'accès (2026-11-28)

Demande de l'utilisateur : « ajoute des sécurités, design, facilité à utiliser, des connexions, des trucs admin, système de licence, un système pour apply et avoir accès au vault qui envoie un courriel au owner et le place dans une file d'attente selon l'importance, un système AI qui analyse tout, crée des licences pour avoir accès au vault dépendant du temps de l'accès, tout personnalisable ».

**Deux façons de tourner, décidées à la construction de la page :**

| | Démonstration | Connecté |
|---|---|---|
| Commande | `npm run build:page` → `dist/ndf-vault.html` (la page hébergée pour revue) | `npm run build:server` → `worker/public/` ; `npm run deploy` |
| Serveur | **La page est son propre serveur** : le même code que le vrai, dans le navigateur. Rien ne quitte l'appareil, aucun courriel n'est envoyé (ils s'affichent dans une boîte) | Un Worker Cloudflare, D1 (données), R2 (documents), Resend (courriels) |
| Qui est qui | La personne à l'écran est le propriétaire ; l'entrée des visiteurs s'essaie depuis la même page (`#enter`) | Personne n'est rien avant de s'être connecté ; le propriétaire arrive dans le Vault, les autres dans l'entrée puis leur salle |
| Drapeau | `process.env.NEXT_PUBLIC_VAULT_SERVER` vide | `"same-origin"` (posé par `--server`) |

| Sujet | Où | Notes |
|---|---|---|
| Contrat | `src/access/contract.ts` | Tous les types qui passent entre le serveur et les écrans. À lire en premier |
| Serveur (portable) | `src/server/` : `app.ts` (routes et gardes), `core.ts`, `auth.ts`, `applications.ts`, `licenses.ts`, `room.ts`, `admin.ts`, `analysis.ts`, `log.ts`, `mail.ts`, `priority.ts`, `settings.ts`, `check.ts`, `crypto.ts` | N'utilise que la plateforme web standard : tourne sur Cloudflare, dans Node (tests) et dans le navigateur (démonstration). **Imports relatifs seulement** (pas de `@/`), pour que Cloudflare le compile sans réglage |
| Données | `src/server/db.ts` (`SCHEMA`, interface `Db`), `db-memory.ts`, `db-sql.ts` | Deux moteurs derrière une interface : mémoire (démonstration) et SQL (D1 ; SQLite dans les tests). **Les mêmes tests tournent sur les deux.** Aucune valeur ne devient du texte SQL ; les noms de colonnes sont vérifiés contre le schéma. La migration `worker/migrations/0001_init.sql` est générée du schéma (`node scripts/write-migration.mjs`) et un test vérifie qu'ils concordent |
| Cloudflare | `worker/index.ts`, `worker/mail.ts`, `worker/llm.ts`, `worker/wrangler.jsonc`, `DEPLOY.md` | Le Worker sert la page (avec ses en-têtes de sécurité, dont une CSP sans script en ligne) et l'API. R2 vérifie lui-même l'empreinte de chaque document reçu. **Testé dans le moteur Cloudflare local (`miniflare@4`, vraie D1, vrai R2), jamais encore sur un vrai compte** |
| Demandes d'accès | `applications.ts`, `priority.ts` | Formulaire public (champs réglables, questions du propriétaire, champ piège, délai minimal) → code de confirmation par courriel → file d'attente triée par une **importance de 0 à 100 dont chaque point est expliqué** (catégorie, domaine prioritaire ou exclu, adresse d'entreprise / gratuite / jetable, recommandation, demande complète, code d'invitation, refus antérieur, jours d'attente) → courriel au propriétaire → approuver (avec un type de licence, ajustable pour la personne) / refuser / poser une question / régler l'importance à la main. Une seconde demande de quelqu'un qui attend met à jour la première |
| Licences | `licenses.ts` | **Types** définis par le propriétaire (niveau 1–3, dossiers, protection, téléchargement, appareils, conditions, entente, inactivité, durée, départ à l'émission ou à la première connexion, délai pour s'en servir) ; une **licence** est la copie d'un type pour une personne, ajustable. Émise à une adresse ou en **clés** (`NDF5-XXXXX-XXXXX-XXXXX`, montrées une fois, stockées hachées, une personne par clé). Prolonger, suspendre, reprendre, retirer, rappeler. **Le temps est vérifié à chaque requête**, pas seulement au ménage périodique |
| Connexion | `auth.ts` | Aucun mot de passe. Code à 8 chiffres (réglable de 6 à 10) lié au navigateur qui l'a demandé, 5 essais comptés de façon atomique, 10 minutes, 20 codes par adresse et par jour. Un navigateur qui s'est déjà connecté avec une adresse a son propre compteur (cookie `…-known`, qui n'ouvre rien) : des inconnus qui demandent des codes au nom du propriétaire n'épuisent pas le sien. Même réponse que l'adresse ait un accès ou non. Session : jeton aléatoire, haché en base, cookie `HttpOnly` / `Secure` / `__Host-`, inactivité et durée maximale, limite d'appareils. **Propriétaire** : `OWNER_EMAIL` + application d'authentification (TOTP) obligatoire en connecté, 8 codes de secours |
| Salle de documents | `room.ts`, `src/lib/access/publish.ts`, `components/access/PublishDialog.tsx` | Le Vault reste l'espace privé du propriétaire ; rien n'est visible d'un invité avant **publication** (menu d'un fichier → « Publier dans la salle »), à un niveau et avec une protection. Filtrage par niveau et dossiers **sur le serveur** ; un document hors de portée répond comme un document inexistant. Chaque ouverture est consignée avec un code repris dans le filigrane. En démonstration, la salle lit le document dans le Vault (pas de copie) |
| Journal | `core.ts` (`logEvent`, `sealHead`, `markChain`), `log.ts` | Chaque entrée est scellée (HMAC) sur son contenu — provenance comprise — et sur le sceau de la précédente ; le début de la chaîne (après un élagage) et sa fin sont notés et scellés eux aussi. Modifier une entrée, en retirer au début, à la fin, ou toutes, se voit (`POST /api/admin/log/verify`, par tranches de 150). Limite : quelqu'un qui peut réécrire la base **et** y remettre une ancienne copie de la marque de fin n'est pas détectable sans témoin extérieur. Les adresses IP ne sont jamais stockées, seulement une empreinte (un réseau IPv6 /64 compte pour une origine) |
| Offre gratuite de Cloudflare | `db.ts` (`upsert`, `group`, `MAX_BOUND`), `app.ts` (`tick`), `tests/unit/server/budget.test.ts` | **50 appels à la base par requête** sur l'offre gratuite. Un test compte les appels de chaque route sur une salle pleine et échoue au-delà de 40 (pire cas mesuré : 28). Conséquences dans le code : écritures groupées (`upsert`), comptages faits par la base (`group`) au lieu de lire le journal, clés émises 10 par requête (le client enchaîne), ménage périodique en tranches (`app.tick()` : 3 licences au plus par passage, toutes les 5 minutes ; `app.sweep()` fait tout d'un coup, pour la démonstration et les tests). `SqlDb` refuse une requête de plus de 100 valeurs liées, comme D1. **Les 10 ms de calcul par requête ne sont pas mesurées** (impossible hors d'un vrai compte) |
| Protections réglables (2026-12-12) | `settings.ts` (`security`), `core.ts` (`placeAllowed`), `auth.ts` (`authenticate`), `app.ts` (`newBrowserNotice`), `room.ts`, `tests/unit/server/shield.test.ts` | **Fermeture d'urgence** (`lockdown` : plus aucun invité n'entre ni ne reste, rien n'est retiré, bouton « Close the room » dans l'en-tête de la console et bandeau à l'entrée) ; **pays** acceptés ou refusés et réseau Tor (`cf-ipcountry` ; le propriétaire n'y est jamais soumis ; un VPN le contourne) ; **session liée au navigateur** qui l'a ouverte (autre navigateur → session coupée + alerte) ; **plafond de documents par jour** et par licence ; **avis par courriel d'une connexion depuis un nouveau navigateur** (seulement en mode connecté : il faut des cookies pour reconnaître un navigateur). Les fichiers de la page hébergée portent leur empreinte (`integrity`), posée par `build:server` |
| Présentation (2026-12-12) | `visitor/frame.tsx` (`VisitorPage`), `visitor/portal/parts.tsx`, `views/Home.tsx` | Entrée en deux panneaux : à gauche le fond sombre et l'or du site (`#0B0806`, `#C5A065`) avec trois affirmations vraies sur la salle, à droite le formulaire ; même barre sombre en haut de la salle des invités. L'accueil du Vault affiche d'abord les demandes en attente (`data-home-waiting`). **Le site public ndf5.com ne doit pas être converti en React** : décision de l'utilisateur du 2026-12-20 (« seulement le Vault maintenu en React »). Ne pas y toucher |
| Numéros (2026-12-20) | `crypto.ts` (`randomSuffix`), `lang.ts` (`roomDay`, `ROOM_TIME_ZONE`), `licenses.ts` (`writeLicense`), `applications.ts` | Demandes de l'utilisateur, mot pour mot dans l'esprit : un numéro ne doit pas révéler combien de personnes ont un accès ; il veut y lire le jour d'octroi ; **aucun trait d'union dans la date**, un seul avant quatre caractères tirés au hasard ; même forme pour les demandes d'accès. Licences `NDF5-L-20261219-7K3M`, demandes `R-20261219-7K3M`. Le jour est celui du propriétaire (fuseau `America/Toronto`), pas celui de Greenwich. Nouveau tirage si le numéro existe déjà. Plus aucun compteur `seq:` en base. **Ne pas revenir à une numérotation dans l'ordre, ne pas ajouter de traits d'union dans la date** |
| Hébergement décidé (2026-12-20) | `DEPLOY.md` | Cloudflare (l'utilisateur s'y connecte avec son compte Google), offre gratuite, quelques usagers par mois. **Pas de Supabase** : inutile, tout tient sur Cloudflare. Courriels : **Resend**, offre gratuite (l'envoi de courriels de Cloudflare n'est pas offert sur son plan gratuit, selon sa documentation d'août 2026). Les comptes sont à ouvrir par l'utilisateur lui-même. **Fait le 2026-12-20** : compte Resend créé par l'utilisateur, domaine `mail.ndf5.com` ajouté et vérifié (configuration automatique ; le DNS de ndf5.com est géré chez **Cloudflare**, pas Namecheap), expéditeur `vault@mail.ndf5.com` (réglé dans `worker/wrangler.jsonc`), envoi d'essai accepté par l'API réelle avec `resendMailer`. La session de ce jour avait une clé Resend limitée à l'envoi dans l'environnement « NDF5Web » (jamais dans le dépôt). Reste : compte Cloudflare (R2, jeton d'API), clé d'envoi à poser comme secret `RESEND_API_KEY`, première mise en ligne |
| **En ligne depuis le 2026-12-20** | `worker/standalone.ts`, `worker/embedded.ts`, `worker/wrangler.jsonc`, `tests/e2e/packed-worker.spec.ts` | **https://vault.ndf5.com** répond (page, en-têtes de sécurité, API, empreintes des fichiers vérifiées en direct). Compte Cloudflare de l'utilisateur (connexion Google), base D1 `ndf-vault` (région ENAM, tables créées), compartiment R2 `ndf-vault-documents`, domaine personnalisé, adresses `workers.dev` et d'aperçu coupées. **La page voyage dans le Worker lui-même** (`embedded.ts`, fichiers écrits par `build:server` dans `worker/embedded/`) : le téléversement séparé des fichiers d'un Worker demande un laissez-passer que la session infonuagique ne peut pas porter (son mandataire remplace l'en-tête `Authorization`). Secrets posés chez Cloudflare, jamais dans le dépôt : `VAULT_SECRET` (tiré au hasard à la mise en ligne, connu de personne) et `OWNER_EMAIL` (une adresse choisie par l'utilisateur ; ne pas l'écrire dans le dépôt, qui est public). Publication : `npm run build:server` puis `npx wrangler deploy --config worker/wrangler.jsonc` avec un jeton d'API Cloudflare (celui du 2026-12-20 expire au bout de 7 jours). Ménage périodique posé (`*/5 * * * *`) une fois le sous-domaine `workers.dev` du compte créé ; l'adresse `workers.dev` du Worker reste coupée. **Reste à faire au 2026-12-20** : (2) l'utilisateur colle une clé d'envoi Resend comme secret `RESEND_API_KEY` : sans elle aucun courriel ne part et personne ne peut se connecter ; (3) première connexion du propriétaire et application d'authentification ; (4) remplacer les textes d'exemple (conditions, entente) |
| Lien depuis le site (2026-12-20) | racine du dépôt : `index.html` et ses copies générées, `business-finance-L2-assets/`, `creator-L2-assets/`, `vault/`, `sitemap.xml` | **Seule modification du site public autorisée à ce jour**, à la demande expresse de l'utilisateur : les boutons « Vault » du site mènent à `https://vault.ndf5.com` (en français pour qui lit le site en français), et l'ancienne page `vault/Vault-L2*.html` (mot de passe écrit dans son propre script, note de développeur visible) ne fait plus que renvoyer vers le Vault. Fait sur la branche de travail après fusion de `main` ; **en ligne seulement une fois fusionné dans `main`**. Pièges : plusieurs fichiers du site ont des fins de ligne Windows, à conserver (lire et écrire en octets) ; les copies de langue d'`index.html` sont générées par `tools/build-language-pages.py`, ne pas les modifier à la main. Pour tout le reste du site, la consigne tient : ne pas y toucher sans demande |
| Nom français, logo et fond de l'entrée (2026-12-20) | `src/server/settings.ts`, `src/server/mail.ts`, `src/components/brand/Brand.tsx`, `src/visitor/frame.tsx`, `src/components/LanguageSwitch.tsx`, `src/lib/journal.ts`, `src/lib/i18n.ts` | Choix de l'utilisateur : en français le Vault s'appelle **« Coffre NFD »** (NFD = la Nouvelle Famille Drago), et « le Coffre » comme nom commun ; en anglais rien ne change (« NDF Vault », « the Vault »). Le logo NDF5 reste le logo officiel dans les deux langues ; seul le mot à côté change (VAULT / COFFRE). Titre de l'onglet, titre de l'entrée, courriels et interface suivent. Ce qui reste volontairement « NDF Vault » : le nom d'expéditeur des courriels (`mail.fromName`, un seul réglage, modifiable dans Accès → Réglages), le nom montré par l'application d'authentification (le changer désynchroniserait l'entrée déjà enregistrée), les noms de fichiers exportés. **Le journal reste stocké tel qu'écrit** (« a verrouillé le Vault ») : `journal.ts` l'affiche sous le nom français sans réécrire l'enregistrement. Un réglage enregistré avant ce changement (titre français « NDF Vault ») prend le nom français à la lecture (`mergeSettings`). À l'entrée, **le logo en haut à gauche mène à l'accueil du site** (`https://www.ndf5.com/`, ou `index.fr.html` en français ; nouvel onglet dans la démonstration, même onglet en ligne) et **le fond autour de la fenêtre centrale est le noir du site avec son or** (lueurs, filet et halo dorés, sélecteur de langue sombre). Le salon de l'invité et la console du propriétaire gardent leur fond clair |
| Retour au site depuis l'intérieur (2026-12-20) | `src/lib/site.ts`, `src/components/Shell.tsx`, `src/visitor/portal/parts.tsx` | Demande de l'utilisateur : une fois dans le Vault, rien ne ramenait au site. Le logo en haut du menu du propriétaire et de la barre du salon de l'invité mène maintenant à l'accueil du site (`siteHome()`, côté français pour qui lit en français), **dans un nouvel onglet** pour ne pas fermer ni verrouiller le Vault ; une ligne « Retour au site ndf5.com » le dit en clair au bas du menu du propriétaire et dans le menu du compte de l'invité. L'accueil du Vault reste la première ligne du menu (« Accueil ») |
| Textes à accepter à l'entrée (**installés le 2026-12-20**, version `2026-12-20`) | Document Claude « NDF Vault guest agreements (draft) » (hors dépôt) : la copie de référence des textes | Conditions d'accès et Entente de confidentialité, en anglais et en français, relues et approuvées par l'utilisateur puis installées sur le serveur en ligne. **Installées par une écriture directe dans la base D1** (`json_set` sur la seule section `agreements` du réglage `access`), faute de session de propriétaire : validées avant par `readSettings`/`mergeSettings`, relues après (section identique, autres sections intactes), et l'écran d'acceptation vérifié dans la démonstration avec les mêmes textes. Conséquence à connaître : **ce changement n'apparaît pas au journal du Vault** (pas d'entrée `settings.changed`), le journal ne consignant que ce qui passe par le Vault. Aucune licence n'existait à ce moment : personne n'a accepté l'ancien texte d'exemple. Points que l'utilisateur sait ouverts : rédigés sans avocat (relecture par un avocat du Québec recommandée), durée de confidentialité sans nombre d'années, pas de durée de conservation ni de responsable nommé pour les renseignements personnels. Pour modifier : Accès → Réglages → Ententes ; changer le nom de version fait accepter de nouveau tous les invités |
| Adresses jetables refusées (2026-12-21) | `src/server/disposable.ts`, `src/server/disposable-domains.ts` (généré), `scripts/update-disposable.mjs` | Après une demande faite avec une adresse jetable (domaine absent de l'ancienne petite liste de 25, qui ne faisait que retirer 40 points), l'utilisateur a demandé de les bloquer. **Le formulaire de demande et l'usage d'une clé refusent ouvertement** une adresse de la liste publique disposable-email-domains (CC0, 11 752 domaines, sous-domaines compris) : erreur `disposable` sous le champ courriel, aucun courriel envoyé, rien d'enregistré. Utilisée seulement par les vérifications du serveur, mais la page embarque le code du serveur (mode démonstration) : la liste y ajoute environ 184 Ko sur 3,8 Mo. Mettre à jour : `node scripts/update-disposable.mjs`. Dans Réglages → Importance, la ligne « Adresse jetable » dit « Refusée » au lieu de proposer des points ; la règle de points (`disposableEmailPoints`) reste dans le calcul, sans effet tant que le refus passe avant |
| Relecture de sécurité | `tests/unit/server/probe-*.test.ts` | 28 tests écrits par une relecture indépendante (2026-11-29), chacun échouait avant sa correction : budget quotidien pour le courriel vers des adresses non prouvées (`unprovenMail`), « aucune licence pour cette adresse » désactivé par défaut, codes d'invitation scellés au repos et incapables d'annuler un retrait ou un refus, lien de suivi masqué dans la boîte d'envoi, limite d'appareils tenue sous concurrence, remplacement ou retrait de l'authentificateur seulement avec un code (application ou secours), mauvais codes TOTP comptés par jour, adresses à caractères invisibles refusées, texte cité préfixé ligne à ligne dans les courriels, lectures d'IA sans surveillance plafonnées à 30 par jour |
| IA | `analysis.ts`, `worker/llm.ts`, `src/lib/access/llm.ts` | **Conseille, ne décide rien.** Lit une demande (résumé, catégorie, importance, signaux, type suggéré) et la situation d'ensemble. Ce qu'écrit un demandeur lui arrive dans un bloc délimité, avec consigne de ne pas y obéir ; sa réponse est vérifiée champ par champ ; elle ne déplace l'importance que de la part réglée (0–50 %), moitié moins si elle se dit peu sûre, jamais contre un domaine exclu ni contre le réglage manuel. Fournisseurs : Workers AI (défaut, allocation gratuite), Claude par l'API d'Anthropic (clé, facturé), et en démonstration le Claude de la personne qui regarde la page (capacité `sample` de l'hébergeur, sur clic seulement) |
| Vue d'ensemble | `admin.ts` | Chiffres, liste « ce qui demande votre attention » (règles, bilingue), activité sur 14 jours, personnes les plus engagées, liste « avant d'ouvrir » |
| Réglages | `settings.ts` | Un seul objet, validé champ par champ : entrée, formulaire, règles d'importance, licences, conditions et entente (texte d'exemple tant que le propriétaire ne les a pas écrits), courriels (dont l'objet et l'introduction de ceux que reçoivent les invités), sécurité, IA |
| Courriels | `mail.ts` | 20 messages, chacun dans la langue de son destinataire. Toujours consignés dans la boîte d'envoi ; sur un vrai serveur les codes y sont masqués |
| Client | `src/lib/access/client.ts`, `provider.tsx`, `demo.ts`, `texts.ts` | `useOwnerApi()`, `useVisitorApi()`, `useSession()`, `useLoad()`, `useAct()`. Les écrans n'appellent que le client ; ils ne savent pas où est le serveur. `texts.ts` : libellés communs et refus du serveur en mots |
| Écrans du propriétaire | `src/views/access/` : `OverviewTab` (+ `overview/`), `RequestsTab` (+ `requests/`), `LicensesTab` (+ `licenses/`), `PeopleTab`, `DocumentsTab`, `QuestionsTab`, `LogTab`, `MailTab` (+ `records/`), `SettingsTab` (+ `settings/`) | Console `#access`, un onglet par adresse (`#access-requests`…). Repères de test : `data-access-console`, `data-request`, `data-band`, `data-license`, `data-document`, `data-readiness`, `#approve-type`, `#issue-count`, `#owner-add-app`, `#owner-replace-app`… |
| Écrans des visiteurs | `src/visitor/` : `Entrance`, `Apply`, `Status`, `SignIn`, `Redeem`, `Agreements`, `Portal` (+ `entrance/`, `portal/`), `DemoBar` | Entrée `#enter`, demande `#apply` (en trois étapes), suivi `#status`, connexion `#signin` (code, puis deuxième étape pour le propriétaire), clé `#key`, conditions, salle `#portal` (accueil, dossier, licence, questions). Le même visualiseur que le Vault (`ViewerProvider` dans `store.tsx`, `visitor/viewer.tsx`). En démonstration, une barre en haut donne la boîte de courriels (`#demo-mailbox`) et le retour à la console (`#demo-to-console`). Repères : `#apply-name`…`#apply-next`, `#apply-code`, `#signin-email`, `#signin-code`, `#agree-terms`, `#agree-continue`, `data-folder`, `data-open`, `data-request-status` |
| Écrans essayés un par un (2026-12-12) | `tests/e2e/access-screens.spec.ts`, `remote.spec.ts` (« through the screens ») | Clés de licence (émission, affichage unique, utilisation, refus de la même clé à quelqu'un d'autre), question au demandeur et réponse depuis la page de suivi, refus, question d'un invité et réponse du propriétaire, vérification du journal, lecture d'un courriel, blocage d'une personne, réglages enregistrés et repris après rechargement. En mode connecté, **par les écrans** : première connexion du propriétaire, installation de l'application d'authentification, codes de secours, émission d'une licence, entrée d'un invité, retour du propriétaire avec son code. Les courriels ont une version habillée (bandeau sombre et or, code en grand, texte cité dans un bloc) : `mail.ts`, `renderMail` |
| Tests du système d'accès | `tests/unit/server/` (dont `budget`, `probe-*`, `worker`), `tests/e2e/access.spec.ts`, `access-flow.spec.ts`, `remote.spec.ts` | `access-flow` : tout le parcours **par les écrans** en démonstration. `remote` : le mode connecté dans de vrais navigateurs, propriétaire et invité séparés, contre `scripts/serve-server.mjs` (port 4174, vraie base SQLite, horloge déplaçable, adresses `/__test/*` qui n'existent que là) : en-têtes et CSP, script injecté bloqué, cookie illisible, deuxième étape, publication, demande, décision, salle, octets et en-têtes d'un document, retrait, échéance et rappel. **Piège : le formulaire de demande rempli en moins de 1,5 s est traité comme un robot** (réponse factice, rien n'est enregistré) : un test attend avant d'envoyer |
| Données de démonstration | `store.tsx` (`accessSnapshot`), `db.ts` (`Persisted.access`) | Gardées avec le Vault, donc chiffrées avec lui. **Non reprises dans une sauvegarde `.ndfvault`** |

**Limites dites à l'utilisateur, à ne pas enjoliver :** « consultation seule » ralentit la copie mais les octets d'un document ouvert arrivent dans le navigateur de l'invité ; les documents publiés sont lisibles par Cloudflare (pas de chiffrement de bout en bout) ; pas de CAPTCHA ; les listes d'adresses gratuites ou jetables sont incomplètes ; le journal garde nom et adresse jusqu'à l'échéance réglée. Détail dans `DEPLOY.md`.

### Deux langues (2026-11-21)

| Sujet | Où | Notes |
|---|---|---|
| Mécanisme | `src/lib/i18n.ts` : `t(fr, en)`, `localized({ k: [fr, en] })`, `getLang`, `setLang`, `subscribeLang`, `initLang` | Pas de dictionnaire ni de clés : chaque texte est écrit dans les deux langues là où il sert, **le français en premier, l'anglais en second**. `VaultApp` et `VaultSession` s'abonnent à la langue (`useSyncExternalStore`) : tout se redessine au changement, sans recharger, sans verrouiller et sans perdre ce qui était en cours |
| Règle à ne pas oublier | — | **Jamais de `t()` au niveau du module** (dans un `const` hors fonction) : la langue serait figée à celle du chargement. Pour une table de libellés : `localized({...})` ou un accesseur (`get label() { return t(…) }`) |
| Langue de départ | `initLang()` | Dans l'ordre : `?lang=fr` ou `?lang=en` dans l'adresse (le côté du site d'où l'on arrive), sinon le choix déjà fait sur cet appareil (`localStorage["ndf-vault-lang"]`), sinon **l'anglais**. Une valeur inconnue est ignorée. Quand l'adresse porte `?lang=`, le bouton la met à jour : recharger ne défait pas le choix |
| Lien depuis le site | — | Côté français du site : `…/vault/?lang=fr`. Côté anglais : `…/vault/` ou `…/vault/?lang=en`. **Le site lui-même n'a pas été touché** : ces liens restent à poser quand le Vault y sera rattaché |
| Bouton EN / FR | `components/LanguageSwitch.tsx` | Dans la barre du haut, dans Réglages → Langue, sur l'écran de verrouillage, et dans le menu latéral au téléphone (la barre du haut n'a pas la place). Nommé dans les deux langues (« Language / Langue ») |
| Données intégrées | `src/lib/builtin.ts`, vues `files` / `folders` / `projects` du store | L'index 00–10, les deux projets, les 42 fichiers d'exemple et leurs étiquettes sont **stockés une seule fois, en français**, et montrés en anglais tant que le nom est encore celui d'origine. Un dossier renommé, un fichier téléversé gardent leur nom dans les deux langues. Un formulaire qui montre un nom d'origine en anglais et qu'on enregistre sans y toucher ne change pas le nom stocké |
| Journal | `src/lib/journal.ts` (`journalText`) | Le journal est **stocké en français** (les arguments de `log()` ne se traduisent pas) et traduit à l'affichage et à l'export CSV. Tout nouveau verbe passé à `log()` doit avoir son anglais dans `journal.ts` : un test unitaire lit `store.tsx` et échoue sinon |
| Dates, heures, tailles | `src/lib/format.ts` | « 14 nov. 2026 », « 15 h 04 », « 2,4 Mo » / “Nov 14, 2026”, “3:04 PM”, “2.4 MB” ; `count()` accorde le pluriel selon la langue |
| Garde-fou | `scripts/check-i18n.mjs`, lancé par `npm test` | Parcourt l'arbre syntaxique : échoue si un texte français est hors d'une traduction, ou dans la moitié anglaise d'une traduction. Une exception voulue s'annonce par `i18n-ok: raison` sur la ligne ou la précédente |
| Laissé en français exprès | `store.tsx` (export ZIP) | Les clés du manifeste d'export (`manifeste.json`, `chemin`…) : c'est un format de fichier, pas de l'interface. Le mot `EFFACER` à taper pour confirmer un effacement est le même dans les deux langues |

### Travailler sur un document (2026-11-21)

| Fonction | Où | Notes |
|---|---|---|
| Panneau d'informations | `components/files/InfoPanel.tsx`, store `infoFileId`, `openInfo`, `closeInfo` ; menu du fichier → « Informations » | Détails, échéance, commentaires et activité du fichier dans un volet à droite. **À côté du contenu** à partir de 1280 px (rendu dans `Shell`, le contenu se resserre) ; par-dessus en dessous. Échap le ferme, sauf si cette touche vient de fermer un dialogue ou la visionneuse (`defaultPrevented`). Il disparaît avec son fichier |
| Commentaires | `VaultFile.comments`, store `addComment`, `deleteComment` | Notes datées et signées du nom du profil, gardées avec le fichier (200 au plus), affichées telles qu'écrites |
| Échéances | `src/lib/due.ts`, `VaultFile.dueAt` / `dueLabel`, store `setDue`, `components/files/DueChip.tsx` | Une date qui compte pour un document (expiration d'une option, renouvellement). Pastille dans les tables et le panneau : rouge une fois passée, ambre à 30 jours ou moins. Section « Échéances » sur l'accueil (60 jours). Les jours sont comptés en dates de calendrier, pas en heures (changement d'heure sans effet) |
| Notifications | `src/lib/notices.ts`, `Notifications` dans `Shell.tsx` | La cloche liste ce qui demande attention, calculé à partir de l'état et jamais stocké : échéances passées ou proches, Vault non protégé, pas de code de récupération, sauvegarde absente ou vieille de plus de 30 jours, fichiers sur le point de quitter la corbeille. Chaque ligne mène à ce qui la règle |
| Comparer deux versions | `src/lib/diff.ts` (algorithme de Myers), store `compareVersion`, `CompareDialog` ; historique des versions → « Comparer » | Texte de l'ancienne version et de l'actuelle (même extraction que la recherche), comparé mot à mot ; ligne par ligne au-delà de 12 000 mots ; les longs passages inchangés sont repliés. Dit quand le texte est identique, quand les versions n'ont rien en commun, et quand il n'y a pas de texte à comparer. Pas proposé pour les images |
| Importer une archive ZIP | `uploads.pickedFromZip`, `useZipImport` dans `views/shared.tsx` ; menus « Ajouter » et « ⋯ » d'un dossier | L'archive est dépaquetée dans le navigateur (lecteur ZIP défensif existant, 300 Mo dépaquetés au plus) et ses fichiers passent par le dialogue de téléversement habituel, donc par **les mêmes contrôles** ; ses dossiers sont recréés ; un chemin qui tente de sortir de la destination y est ramené ; `__MACOSX` et fichiers système écartés |
| Colonnes selon la place réelle | `FileTable.tsx` (`@container`, variantes `@min-[…]`) | Les colonnes de la table suivent la largeur de la table, plus celle de la fenêtre : nécessaire depuis que le panneau d'informations peut en prendre un tiers |

### Fonctions réelles

| Fonction | Où | Notes |
|---|---|---|
| Téléversement | `UploadDialog` dans `Dialogs.tsx`, `src/lib/uploads.ts` | Plusieurs fichiers, glisser-déposer dans le dialogue **ou n'importe où dans la fenêtre** (`useWindowDrop` dans `Shell.tsx`), vérification asynchrone (format, taille, contenu, doublon) |
| Stockage persistant | `src/lib/db.ts` | IndexedDB (`ndf-vault` : `state`, `blobs`, et `meta` en clair pour l'état de la protection). Rien ne quitte l'appareil. `SCHEMA = 4` ; `migrate()` accepte encore le schéma 3 |
| Sauvegarde immédiate | `saveNow()` dans `store.tsx` | File d'écritures ordonnée, déclenchée à chaque changement et à `pagehide`. **Ne pas remettre de délai (debounce)** : un rechargement juste après un téléversement perdait la liste des fichiers |
| Téléchargement | `saveToDisk` dans `uploads.ts` | Capacité `downloads` de l'hébergeur quand elle existe, sinon téléchargement normal. Les fichiers d'exemple n'ont pas d'original et le disent |
| Aperçu réel | `viewer/PreviewModal.tsx`, `viewer/pdf.ts`, `viewer/OfficePreview.tsx` | PDF (PDF.js sur le fil principal), images, TXT, CSV |
| Aperçu Office | `src/lib/office.ts`, `viewer/OfficePreview.tsx` | **Aperçu simplifié, annoncé comme tel à l'écran** : le contenu, pas la mise en page. Word : titres (d'après la feuille de styles du document, donc aussi « Titre 1 » d'un Word français), gras, italique, souligné, listes, tableaux, sauts de page ; le texte supprimé en suivi des modifications est écarté. Excel : feuilles en onglets, valeurs et derniers résultats des formules, dates et pourcentages, 300 lignes × 40 colonnes par feuille ; **les feuilles masquées sont montrées et signalées**. PowerPoint : diapositives dans l'ordre du diaporama, titres, puces et niveaux, **notes du présentateur et diapositives masquées signalées**. Non reproduits : images, graphiques, en-têtes, zones de texte, cellules fusionnées |
| Recherche dans le contenu | `src/lib/search.ts`, `src/lib/extract.ts`, index dans `store.tsx` (`textIndex`, `searchContent`), `CommandPalette` | Le texte des PDF (PDF.js), des fichiers Word, Excel, PowerPoint (notes comprises) et des fichiers texte est lu en arrière-plan, un document à la fois, puis gardé sous `t-<id du fichier>` à côté des originaux, **chiffré comme eux**. Recherche sans tenir compte de la casse ni des accents, tous les mots exigés, extrait avec le passage trouvé ; le résultat ouvre le document à la bonne page, diapositive ou feuille. Seul un original qui correspond à son empreinte est indexé. L'index suit les nouvelles versions et disparaît avec le fichier. Pas de reconnaissance de caractères : un PDF numérisé n'a pas de texte |
| Historique des versions | `VersionsDialog`, store `addVersion`, `restoreVersion`, `deleteVersion`, `downloadVersion` | Même format exigé, version identique refusée (empreinte), anciennes versions téléchargeables, restaurables, supprimables |
| Dossiers | `FolderMenu` dans `views/shared.tsx`, `selectors.folderRules` | Renommer, déplacer, supprimer, exporter en ZIP. Règles : racine intouchable ; dossiers numérotés 00–10 renommables mais ni déplaçables ni supprimables ; dossier d'un projet non supprimable ; un dossier non vide (fichiers archivés ou supprimés compris) ne se supprime pas. Une action bloquée reste au menu et dit pourquoi |
| Projets | `ProjectMenu`, `EditProjectDialog` | Modifier (nom, code, période, résumé), archiver, restaurer ; onglets Actifs / Archivés |
| Exports | store `exportZip`, `exportVault`, `exportJournal` | Sélection ou dossier en ZIP ; Vault complet en ZIP avec `manifeste.json` (empreintes) ; journal en CSV |
| Profil | Réglages → Profil | Nom, société, courriel : alimentent le filigrane personnel |
| Suppression définitive, réinitialisation | store `purgeFiles`, `resetVault` | Avec confirmation. La réinitialisation garde la protection (`db.clearData`) |
| Visite guidée | `src/components/Tour.tsx` | 8 étapes avec « Compris », dont « Protégez le Vault ». Clé `localStorage` `ndf-vault-tour-done`. Cibles : attribut `data-tour` |

### Tests

| Suite | Commande | Contenu |
|---|---|---|
| Unitaires (491) | `npm test` | `tests/unit/` : `crypto` (dérivation, mauvaise phrase, altération, échange d'emplacements, force), `db` (protection, verrouillage, conversion interrompue, migration, compteur d'erreurs) avec `fake-indexeddb`, `recovery` (code, récupération, remplacement, tentatives), `backup` (aller-retour, rien en clair, fichier altéré, enregistrements échangés, validation de l'état restauré), `uploads` (octets magiques, exécutables déguisés, faux fichiers Office, macros), `unzip` (bombe de décompression, somme de contrôle, archives tronquées), `xml` (DOCTYPE refusé, entrées hostiles en temps linéaire), `office` (Word, Excel, PowerPoint, limites), `search` (casse et accents, extraits, limites), `protection` (niveaux, codes, filigrane dessiné, effacement après tentatives), `familiar` (glisser-déposer, dossiers téléversés, corbeille), `diff` (comparaison de textes), `due` (échéances, notifications, import d'archive), `format` (noms), `csv` (injection de formules), `zip` (chemins, CRC), `rules` (règles de dossiers, routes, texte du filigrane) |
| Navigateur (168) | `npm run test:e2e` | `tests/e2e/` : panneau d'informations, commentaires, échéances, notifications, comparaison de versions et import ZIP (`workspace`), dérivation de clé, phrase proposée, redemande de la phrase et verrouillage après refus (`passphrase`), gestes familiers (`familiar` : glisser-déposer, clic droit, grille, dossier entier, doublons, corbeille, jauge), protection des documents (consultation seule, filigrane dans les pixels, lecture protégée, code de consultation, touche de capture, effacement, verrouillage d'urgence, bilan), visite guidée, fichiers, téléversement, aperçus Office, recherche dans le contenu, vérification d'intégrité, actions sensibles, journal des verrouillages, écran de confidentialité, versions, dossiers et projets, exports, sécurité (rien en clair sur disque, écran de verrouillage muet, délai, verrouillage automatique, original altéré…), code de récupération, sauvegarde et restauration (dont la restauration dans un second profil de navigateur, comme sur un autre appareil), téléphone |

**Les suites existantes s'exécutent sur l'interface française** : `openVault` arrive avec `?lang=fr` et `tests/unit/setup.ts` règle la langue sur le français. L'anglais a ses propres tests : `tests/unit/i18n.test.ts` et `tests/e2e/language.spec.ts` (langue de départ, arrivée de chaque côté du site, changement en cours de travail, écran de verrouillage, téléphone, journal dans les deux langues, et un **balayage de chaque page, menu, dialogue et visionneuse** qui échoue s'il reste du français à l'écran en anglais). Pour ouvrir en anglais dans un test : `openVault(page, hash, { lang: "" })` ou `{ lang: "en" }`.

`npm run test:e2e` reconstruit d'abord `dist/` puis sert ce dossier (`scripts/serve-dist.mjs`, port 4173) : les tests s'exécutent sur **la page réellement publiée**, pas sur le serveur de développement. `tests/e2e/helpers.ts` contient les aides (`openVault`, `upload`, `protect` qui rend le code de récupération, `noteRecoveryCode`, `unlock`, `diskDump`, `tamperFirstOriginal`, `readZip`…). `tests/fixtures/office.ts` fabrique de vrais fichiers Word, Excel et PowerPoint compressés, pour les deux suites.

### Page hébergée

`npm run build:page` produit `dist/ndf-vault.html` : toute l'app en un seul fichier (JS via esbuild depuis `standalone/main.tsx`, CSS via la CLI Tailwind, police en data URI), au format attendu par un Artifact claude.ai (pas de `<html>`/`<head>`). `dist/preview.html` est le même contenu dans un document complet, pour l'ouvrir en local. Contraintes de cet hébergeur à respecter dans le code : pas d'impression, téléchargements seulement via `claude.use("downloads")`, routage par `#nom` simple.

### Fichiers

| Fichier | Contenu |
|---|---|
| `src/lib/types.ts` | `VaultFile` (avec `sha256`, `versions`), `FileVersion`, `Folder`, `Project`, `Profile`, `ActivityItem`, `Route`, statuts |
| `src/lib/sample-data.ts` | 42 fichiers d'exemple en français, index numéroté 00–10 (PB1/PB2 et FS1–FS5 sous 04 Production), projets PB1/PB2, 5 services, activité |
| `src/lib/crypto.ts`, `db.ts`, `backup.ts`, `uploads.ts`, `unzip.ts`, `xml.ts`, `office.ts`, `search.ts`, `extract.ts`, `diff.ts`, `due.ts`, `notices.ts`, `protection.ts`, `dnd.ts`, `pdf.ts`, `stamp.ts`, `csv.ts`, `zip.ts` | Voir les tableaux ci-dessus |
| `src/lib/format.ts` | Dates et tailles dans la langue courante, `KIND_LABEL`, `STATUS_LABEL`, `count()`, `sanitizeName` |
| `src/lib/i18n.ts`, `builtin.ts`, `journal.ts` | Les deux langues : voir « Deux langues » plus haut |
| `src/lib/selectors.ts` | `activeFiles`, tris, `fileCategory`, `folderRules` |
| `src/lib/routes.ts` | `routeToHash`, `hashToRoute` |
| `src/lib/store.tsx` | `VaultProvider` (démarrage, verrouillage) → `VaultSession` (tout l'état) ; `useVault()` : routage, toasts, dialogues, aperçu, mutations, sécurité, exports |
| `src/components/brand/` | Logo NDF5 vectorisé, `VaultLockup`, `AppWatermark`, `PageWatermark`, `PersonalWatermark` |
| `src/components/ui.tsx`, `dialog-kit.tsx` | Boutons, onglets, badges… ; `Modal`, `Field`, `Note`, `Toggle`, `PassphraseInput` |
| `src/components/security/` | `LockScreen` (déverrouiller, récupérer, effacer), `SecurityDialogs` (`ProtectDialog`, `PassphraseDialog`, `UnprotectDialog`, `RecoveryDialog`, `BackupDialog`, `RestoreDialog`, `AuditDialog`, `ExportVaultDialog`), `parts.tsx` (pièces sans état du Vault, utilisables quand il est verrouillé), `PrivacyVeil` |
| `src/components/Shell.tsx` | Sidebar, topbar (verrou, aide), tiroir mobile, dépôt de fichiers sur toute la fenêtre |
| `src/components/files/` | `FileTable` (complète, compacte, corbeille, actions groupées, menu partagé avec le clic droit), `FileGrid`, `InfoPanel`, `DueChip`, `view-mode`, `drop`, `Explorer` (filtres, recherche) |
| `src/components/Dialogs.tsx` | Tous les dialogues de fichiers, dossiers et projets, `ToastHost` |
| `src/components/viewer/` | `PreviewModal`, `OfficePreview` (le chargeur PDF est dans `src/lib/pdf.ts`) |
| `src/components/CommandPalette.tsx`, `Tour.tsx` | Recherche globale ⌘K / Ctrl+K / « / » ; visite guidée |
| `src/views/` | `Home`, `FilesView`, `FolderView`, `ProjectsView`, `ProjectView`, `ActivityView`, `SettingsView`, `shared.tsx` |

### Choix faits pendant la vérification (à confirmer par l'utilisateur)

- **Colonnes de la table complète selon la largeur** : les 8 colonnes à partir de 1420 px ; à 1280 px, le type passe dans la deuxième ligne du nom pour que les noms restent lisibles ; le bouton de téléchargement avec texte apparaît à partir de 1600 px.
- **Watermark de l'espace de travail** réduit à 230 px : en grand il recouvrait les lignes de la table. Opacité 0,035, désactivable dans Réglages.
- **« Épingler à l'accueil »** ajouté au menu trois-points ; 3 fichiers épinglés dans les données d'exemple, comme sur l'image 3.
- **Police et icônes refaites après retour de l'utilisateur** : Geist medium et icônes pleines, voir section 6.
- **Arborescence du brief remplacée par l'index 00–10 du plan** (section 1 bis).
- **La protection est proposée, pas imposée** : le Vault s'ouvre sans phrase secrète tant que l'utilisateur ne l'active pas (visite guidée, bouton bouclier, Réglages).

### Suite prévue

Le serveur : authentification des invités par code, permissions par dossier et par niveau (0 à 3), Terms of Access et NDA, journal « qui a ouvert quoi » côté serveur, expiration et révocation, questions, signature. Fournisseur à confirmer avec l'utilisateur (section 1 bis).

## 4. Architecture et décisions

- **Une seule page, vues pilotées par l'état.** `route` vit dans le store et se synchronise avec `location.hash`. Noms de hash simples : `#home`, `#files`, `#projects`, `#private`, `#shared`, `#favorites`, `#recent`, `#archived`, `#activity`, `#preferences`, `#project-<id>`, `#folder-<id>`. La vue Settings s'appelle `preferences` dans le code (le hash `#settings` est réservé par l'hébergeur d'aperçu).
- **Le store est la seule couture vers la persistance.** Les composants n'appellent que `useVault()`. Pour le serveur, brancher le nouveau stockage derrière les mutations du store (ou extraire une interface `VaultRepository`), sans toucher aux composants.
- **Lire l'état stocké, pas l'état du rendu, dans une action qui en suit une autre.** `ProtectDialog` appelle `enableProtection` puis `createRecoveryCode` dans le même geste : la seconde fonction vient encore du rendu précédent, où le Vault n'était pas protégé. Elle interroge donc `db.readMeta()`. Même piège pour toute action enchaînée.
- **Après une restauration, la session en mémoire est périmée** : `frozen` bloque ses sauvegardes et `reload()` en remonte une nouvelle sur ce qui est stocké.
- **Deux étages dans le store** : `VaultProvider` gère le démarrage et le verrouillage ; `VaultSession` (remonté avec une nouvelle `key` à chaque déverrouillage) porte l'état déchiffré. Verrouiller démonte la session : rien de déchiffré ne survit en mémoire React.
- **La clé de données ne vit qu'en mémoire** (`dataKey` dans `db.ts`, non extractible) et disparaît au verrouillage ou au rechargement.
- **Retirés plutôt que simulés** : imprimer et chercher dans le document (boutons enlevés de la visionneuse), créer un document ou un tableur dans l'app (cartes remplacées par Téléverser et Visite guidée).
- **Menu trois-points** : « Open » ouvre le modal en plein écran, « Preview » en fenêtre.
- **Utilisateurs d'exemple** : des services (NDF5 Admin, Production Office, Legal Affairs, Finance Office, Story Department), avatars à initiales. Pas de fausses personnes ni de photos.

## 5. Marque NDF5

- Source : le vrai logo du site, `https://raw.githubusercontent.com/docodo10/NDF5Web/main/assets/home/Logo_NDF5_Red_png_noline.png` (rouge, « NDF5 PRODUCTIONS »).
- Il a été vectorisé avec potrace en chemins SVG dans `logo-paths.ts` : `NDF5_MARK` (« NDF5 » seul) et `NDF5_FULL` (avec « PRODUCTIONS »). La couleur suit `currentColor`.
- Usages : marque rouge + « VAULT » en haut de la sidebar ; logo complet gris pâle en pied de sidebar ; watermark très pâle (opacité 0,035) en bas à droite de la zone de contenu ; watermark en diagonale (opacité 0,05) sur chaque page de document.
- Le rouge `#F51000` (`text-brand`) est **réservé au logo**. Le reste de l'interface est monochrome.

## 6. Design system (extrait des trois captures)

| Élément | Valeur |
|---|---|
| Police | Geist variable (locale, `--font-geist`), base 14 px / 20 px ; libellés de navigation et noms en graisse 500, élément actif en 600 |
| Icônes | Deux familles, par rôle. **Objets et navigation** (sidebar, fichiers, dossiers, cartes d'action) : Phosphor en `weight="fill"`, dans une tuile `bg-fill` sans bordure, comme l'image 3. **Actions** (barres d'outils, menus, boutons) : Lucide en contour, comme les images 1 et 2 |
| Encre, boutons primaires | `#0A0A0A` (`ink`) |
| Bordures | `#E8E8E8` (`line`), filets de lignes `#F0F0F0` (`hair`) |
| Surfaces | blanc, `#FAFAFA` (`subtle` : sidebar, en-tête de table, barre d'outils), `#F5F5F5` (`fill` : rails d'onglets, survol) |
| Rayons | 6 (items de menu), 8 (contrôles), 10 (cartes, menus), 12 (tables), 16 (modals) |
| Hauteurs | boutons 36 et 32, champs 36, ligne de table 60, en-tête de table 44, topbar 56 |
| Sidebar | 264 px |
| Modal de preview | min(1280 px, 100vw − 64) × min(820 px, 100dvh − 64), barre de titre 64, barre d'outils 48, panneau de vignettes 272 |
| Statuts (contour seulement) | Draft gris, In Review ambre, Approved vert, Final noir, Archived gris pointillé |
| Animations | 150–200 ms (`animate-pop`, `animate-fade`, `animate-rise`) |

Mesures prises dans les références : fond de sidebar `#F6F6F6`–`#F9F9F9`, en-tête de table `#F6F6F6`, bouton noir `#0C0505`, barre d'outils du viewer `#FAFAFA`, fond flouté du modal `#E9E9E9`.

Note de fidélité : on reprend le langage visuel (layout, densité, composants), pas les logos, photos ni textes des captures d'origine. L'accent bleu de l'image 2 est remplacé par l'encre noire.

## 7. Pièges connus

- **Next.js 16.4.6 n'est pas le Next.js habituel.** Lire `AGENTS.md` et le guide concerné dans `node_modules/next/dist/docs/` avant d'écrire du code Next.
- `next.config.ts` (scaffold) active `cacheComponents` et `partialPrefetching`. Lire l'heure courante ou `window` pendant le prerender peut échouer : d'où le garde « monté » dans `VaultApp`.
- Tailwind v4 passe par le loader `@tailwindcss/turbopack` déclaré dans `next.config.ts` ; les tokens sont dans `@theme inline` de `globals.css`, il n'y a pas de `tailwind.config`.
- **Ne pas combiner `hidden` (ou une autre classe `display`) avec `Button` / `IconButton`** : ils posent déjà `inline-flex`, qui l'emporte. Utiliser `max-sm:hidden`, `max-md:hidden`, ou un `<span>` englobant.
- Dossiers et projets partagent des identifiants (`pb1`, `pb2`) : préfixer toute clé React qui mélange les deux.
- `@phosphor-icons/react` 2.x : les composants portent le suffixe `Icon` (`HouseIcon`, `FolderIcon`…).
- Le serveur de production s'appelle `next-server` : `pkill -f "next start"` ne le tue pas. Vérifier que le port est libre avant de relancer, sinon on regarde l'ancienne version.
- `lucide-react` est en v1.x : vérifier qu'une icône existe avant de l'importer (toutes celles déjà utilisées ont été vérifiées).
- `FileTable` : les seuils de colonnes tiennent compte des 264 px de sidebar (`sm`, `md`, `min-[1140px]`, `xl`, `min-[1420px]`, `min-[1600px]`). Les revoir si la sidebar ou les marges changent.
- Pour un aperçu statique hébergé (export `output: "export"`), les chemins `/_next/...` sont absolus : prévoir un `assetPrefix` ou un post-traitement.
- **Après `next dev`, faire `rm -rf .next` avant `next build`**, sinon la feuille de style peut être périmée.
- **Styles globaux dans `@layer base`** : une règle CSS hors couche l'emporte sur toutes les classes utilitaires de Tailwind v4.
- **Playwright est épinglé à 1.63.0**, la version du Chromium préinstallé. Ne pas lancer `playwright install`.
- **Tests : locale UTF-8 obligatoire pour le navigateur.** Sans elle, un téléchargement au nom accentué s'appelle « download ». `playwright.config.ts` force `C.UTF-8` quand l'environnement n'en a pas.
- **Pas d'expression régulière sur du contenu venu d'un fichier sans borne de longueur.** Un motif comme `[^=]+\s*=` ou `\[[^\]]*\]` prend un temps quadratique sur une entrée piégée et gèle la page. `xml.ts` lit les attributs en une passe ; `classifyFormat` tronque son entrée. Les tests `hostile input` le vérifient au chronomètre.
- **Un écouteur ajouté pendant qu'un événement se propage peut encore le recevoir.** Échap ferme la visionneuse ; React remonte aussitôt l'écouteur du panneau d'informations sur `window`, qui reçoit le même appui. Radix marque l'événement `defaultPrevented` : c'est ce que le panneau vérifie.
- **Un volet posé par-dessus le contenu cache les actions des lignes et la barre du haut.** Le panneau d'informations est dans le flux sur grand écran ; toute colonne de table doit alors utiliser les variantes de conteneur (`@min-[…]`), pas `md:` ou `xl:`.
- **Le premier déverrouillage d'un ancien Vault est plus long** : il ré-enveloppe la clé avec scrypt. Dans les tests, une enveloppe PBKDF2 à faible coût (`createEnvelope(phrase, 1000)`) n'est pas mise à niveau, pour qu'ils restent rapides.
- **Lire une entrée de dossier déposé tout de suite** : `webkitGetAsEntry()` doit être appelé dans le gestionnaire de dépôt, avant tout `await` ; le navigateur vide le dépôt dès que le gestionnaire rend la main (`pickedFromDrop`).
- **Tests : l'arbre des dossiers et la jauge d'espace sont dans `<aside>`, pas dans la navigation principale.**
- **Tests : plusieurs boutons portent le même nom dans Réglages** depuis le bilan de sécurité (« Activer », « Vérifier », « Sauvegarder ») : cibler le panneau voulu (`[data-checkup]`) ou prendre `.last()`.
- **Tests : `row(page, "Entente")` attrape aussi un fichier d'exemple** (« Modèle d'entente… ») : choisir des noms de test qui n'existent pas dans les données d'exemple.
- **Un dialogue Radix ouvert coupe les clics sur le reste de la page** (`pointer-events: none` sur `body`). Tout ce qui doit rester cliquable par-dessus un dialogue sans en faire partie (le voile de confidentialité) doit poser `pointer-events-auto`.
- **Tests : ne pas mesurer un élément pendant son animation d'ouverture** (`animate-rise` change sa taille pendant 200 ms) ; utiliser `expect.poll`.
- **Tests : attendre la fin d'une action qui navigue** (la réinitialisation revient à l'accueil) avant de changer de vue, sinon la navigation de l'app passe après celle du test.
- **Tests de verrouillage automatique** : avec l'horloge simulée de Playwright le verrou tombe environ 2 s après l'échéance ; utiliser des attentes avec délai (`expect.poll`, `toBeVisible({ timeout })`), pas une vérification immédiate.
- **`crypto.getRandomValues` refuse plus de 65 536 octets** par appel : générer les gros tampons de test autrement.
- **Tests téléphone** : utiliser un profil d'appareil (`devices["Pixel 7"]`), pas seulement une petite fenêtre, sinon le survol de la souris est émulé et les clics tombent sur les boutons de survol.

## 8. Commandes

```bash
npm install
npm run dev         # http://localhost:3000
npx tsc --noEmit    # doit rester sans erreur
npm run build       # build Next.js
npm run build:page  # dist/ndf-vault.html (page hébergée) et dist/preview.html
npm run build:server # worker/public/ : la page qu'un vrai serveur héberge
npm run deploy      # construit puis met en ligne sur Cloudflare (voir DEPLOY.md)
npm test            # contrôle des traductions (scripts/check-i18n.mjs) puis tests unitaires (Vitest)
npm run test:e2e    # reconstruit la page puis lance les tests navigateur (Playwright)
npm run test:all    # les deux
```

## 9. Prompt de démarrage pour Claude Code

```
Lis HANDOFF.md en entier, puis docs/brief.txt. Lis aussi AGENTS.md et les guides
Next concernés dans node_modules/next/dist/docs/.

L'interface est bilingue : anglais par défaut, français par ?lang=fr ou par le bouton
EN / FR. Tout texte s'écrit t("français", "anglais") ; jamais de t() au niveau du module.
Fonctionnent déjà : téléversement, stockage chiffré dans
le navigateur (phrase secrète, verrouillage, code de récupération), sauvegarde chiffrée
et restauration, aperçus (PDF, images, texte, Word, Excel, PowerPoint), recherche dans
le contenu, vérification d'intégrité, protection des documents (consultation seule,
lecture protégée, filigrane incrusté, code de consultation), gestes d'un gestionnaire
de fichiers (glisser-déposer, clic droit, grille, dossier entier, corbeille de 30 jours),
panneau d'informations, commentaires, échéances et notifications, comparaison de
versions, import d'archives ZIP, versions,
dossiers, projets, exports, filigrane personnel, journal de sécurité, visite guidée,
et deux suites de tests.
Demande à l'utilisateur ses ajustements après son essai sur PC, puis la suite :
l'accès des invités et le serveur (fournisseur à confirmer, voir section 1 bis).

Après chaque changement : npx tsc --noEmit, npm test, npm run test:e2e.
Toute nouvelle fonction arrive avec ses tests.
Écris-moi l'avancement dans le chat pendant que tu travailles, en français.
```
