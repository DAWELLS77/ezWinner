# ezWinner

Application web de pronostics sportifs, publiée avec GitHub Pages :
**https://dawells77.github.io/ezWinner/**

## Fonctionnalités

- Sections : Pronostics, Montantes, NBA, Correct score
- Filtres : En cours / Gagnés / Perdus
- Statistiques : pourcentage de réussite, tickets gagnés/perdus, bilan
- Votes 👍 / 👎 sur chaque pronostic
- Partage d'un ticket en texte ou en image
- Lien vers la communauté WhatsApp

## Comment ça marche

- `index.html` : toute l'application (HTML, CSS et JavaScript dans un seul fichier)
- Les pronostics sont lus depuis un Google Sheets publié en CSV,
  rafraîchis toutes les 2 minutes, avec un cache `localStorage` en secours
  hors ligne
- Les votes partagés passent par un Google Apps Script
  (voir `votes-apps-script.gs`, à déployer comme application web)
- `logo.png` : logo et icône · `fond.png` : image de fond

## Développement

Aucun build : ouvrir `index.html` dans un navigateur suffit pour tester.
Pour publier, pousser sur la branche `main` met à jour GitHub Pages.

## Avertissement

Les pronostics ne garantissent aucun gain. Les paris comportent des
risques : joue avec modération, 18 ans et plus.
