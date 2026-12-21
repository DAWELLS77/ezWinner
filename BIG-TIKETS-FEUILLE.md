# ezWinner phase 5 — réorganisation PRONOAPP + feuille BIG TIKETS

Procédure à exécuter par le parent via le navigateur connecté (le
sous-agent n'a pas accès à Google Sheets). Rien de ceci n'est encore fait
dans la feuille au moment de l'écriture.

## État vérifié le 2026-12-21 (CSV publié, gid=0)

- Premier onglet (montante) : 19 colonnes, en-têtes exacts ligne 1 :
  `date, match1, prono1, match2, prono2, match3, prono3, match4, prono4,
  cote, betcode, Site, statut, Mise, palier, score1, score2, score3, score4`
- Lignes publiées : tickets football du 2026-12-15 au 2026-12-21
  (montantes), puis lignes dates vides 2026-12-22 → 2026-12-31.
- Aucune ligne NBA ni Correct score dans le CSV publié, et aucune
  colonne `type`. S'il existe d'autres onglets non publiés, les vérifier
  à l'étape 2.

## 1. Sauvegarde avant de toucher à quoi que ce soit

- Fichier → Créer une copie du classeur PRONOAPP, nommée
  `PRONOAPP sauvegarde 2026-12-21`. Ne pas publier la copie.

## 2. Supprimer NBA et Correct score

- Inspecter tous les onglets du classeur.
- Supprimer tout onglet dédié NBA ou Correct score (clic droit sur
  l'onglet → Supprimer), après confirmation visuelle qu'il ne contient
  que ça.
- Dans l'onglet montante : supprimer toute ligne dont les matchs sont
  des équipes NBA ou dont les pronos sont des scores exacts
  (ex. `2-1`) si de telles lignes existent hors du CSV publié.
  Dans l'état publié vérifié, il n'y en a aucune : ne rien supprimer
  des lignes 2026-12-15 → 2026-12-21.
- Ne supprimer AUCUNE des 19 colonnes A–S et ne pas renommer les
  en-têtes : le site et LiveScores lisent ces noms.

## 3. Réorganiser la feuille montante (sans changer sa structure)

- L'onglet montante doit rester le PREMIER onglet du classeur :
  LiveScores lit `getSheets()[0]`. Le renommer est permis
  (ex. `Montante`), le déplacer ne l'est pas.
- Ligne 1 : figer (Affichage → Figer → 1 ligne), mettre en gras,
  ajouter un filtre sur A1:S1.
- Colonne A (`date`) : format nombre `yyyy-mm-dd` pour que le tri et
  LiveScores lisent des dates propres.
- Colonne M (`statut`) : validation des données liste
  `En cours, Gagné, Perdu`.
- Garder les lignes dates vides futures si Dawells s'en sert comme
  gabarit ; sinon les supprimer, le site les ignore de toute façon.
- Ne pas toucher aux scores/statuts des tickets passés.

## 4. Créer l'onglet BIG TIKETS (même classeur, après la montante)

Recommandation : même classeur, nouvel onglet nommé exactement
`BIG TIKETS`, placé APRÈS l'onglet montante. Avantages : un seul
classeur à ouvrir pour Dawells, LiveScores adapté le trouve par nom,
publication CSV par onglet possible. Un classeur séparé n'apporte rien
et complique LiveScores (il faudrait un ID de classeur en propriété).

En-têtes exacts ligne 1, dans cet ordre (37 colonnes A–AK) :

```
date, titre,
match1, prono1, match2, prono2, match3, prono3, match4, prono4,
match5, prono5, match6, prono6, match7, prono7, match8, prono8,
cote, betcode, Site, statut, Mise,
score1, score2, score3, score4, score5, score6, score7, score8,
date1, date2, date3, date4, date5, date6, date7, date8
```

Règles de saisie :
- `date` : date du premier match (format `yyyy-mm-dd`).
- `titre` : ex. `Week-end`, `LDC`, `Europa League`.
- `matchN` : `Équipe A - Équipe B` ; `pronoN` : même format que la
  montante (`Pick: V1`, `Pick: V2 [2UP]`, etc.). Laisser vides les
  sélections inutilisées (4 à 8 matchs typiquement).
- `dateN` : seulement si le match N n'a pas lieu à la `date` de la
  ligne (combiné samedi/dimanche, LDC mardi/mercredi). Sinon vide.
- `statut` : `En cours` au départ ; LiveScores adapté le mettra à jour.
- `scoreN` : laisser vide, rempli automatiquement (heure de coup
  d'envoi, score en direct, FT).
- Figer la ligne 1, filtre, validation `statut` comme la montante.

## 5. Publier l'onglet en CSV et brancher le site

- Fichier → Partager → Publier sur le Web → choisir l'onglet
  `BIG TIKETS` (pas « Document entier »), format
  `Valeurs séparées par des virgules (.csv)` → Publier.
- Copier l'URL générée (elle contient `gid=<id de l'onglet>` et
  `output=csv`). Vérifier dans un onglet qu'elle renvoie bien les
  en-têtes ci-dessus.
- Dans `index.html`, remplacer `const BIG_TICKETS_CSV_URL = "";` par
  cette URL, republier sur GitHub. Tant que c'est vide, l'écran
  BIG TIKETS affiche « Aucun BIG TIKET pour le moment ».
- Vérifier aussi que l'URL CSV montante actuelle (gid=0) renvoie
  toujours la montante après réorganisation.

## 6. Installer LiveScores adapté (scores BIG TIKETS automatiques)

- Fichier de référence : `live-scores-big-tikets.gs` (dépôt ezWinner).
- Dans le projet Apps Script existant, remplacer le contenu de
  `LiveScores.gs` par ce fichier (méthode habituelle : raw GitHub).
- Ne toucher ni Code.gs, ni XgAnalyser.gs, ni XgHistory.gs, ni les
  propriétés de script. Le déclencheur 15 min existant continue.
- Exécuter `updateLiveScores()` une fois manuellement et lire le
  journal : aucune erreur, scores montante inchangés.
- Sans cette étape, les scores BIG TIKETS resteront à remplir à la
  main ; la montante, elle, continue de fonctionner avec l'ancien
  LiveScores tant que son onglet reste le premier et ses en-têtes
  inchangés.

## Impact LiveScores résumé

- Ancien code : premier onglet seulement, match1–match4. Aucun impact
  si on ne déplace pas la montante et qu'on ne renomme pas ses en-têtes.
- Nouveau code : premier onglet (4 matchs) + onglet `BIG TIKETS`
  (8 matchs, dates par match via date1–date8). Onglet absent = ignoré,
  donc installable avant même la création de la feuille.
