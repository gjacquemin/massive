# Guide du code de Massive

## Par où commencer

| Fichier                       | Responsabilité                                                                      |
| ----------------------------- | ----------------------------------------------------------------------------------- |
| `src/ui/index.html`           | Structure de la fenêtre et boutons de traitement                                    |
| `src/ui/style.css`            | Apparence, disposition et adaptations aux fenêtres plus petites                     |
| `src/ui/app.js`               | État de l’interface, sélection des médias, timecodes et recettes de lot             |
| `src/preload.cjs`             | Pont limité entre la page et Electron ; récupération des chemins déposés            |
| `src/main.cjs`                | Fenêtre, menus natifs, dialogues, IPC, aperçu et historique                         |
| `src/cli.cjs`                 | Mode terminal et menu interactif                                                    |
| `src/core/engine.cjs`         | Encodage, découpe, concaténation, renommage et orchestration du lot                 |
| `src/core/process.cjs`        | Exécution de FFmpeg/FFprobe, progression, annulation et logs                        |
| `src/core/csv.cjs`            | Construction du tableau CSV : colonnes, mesures, échappement et compatibilité Excel |
| `src/core/media.cjs`          | Collecte des fichiers, inspection et validation des segments                        |
| `src/core/media-response.cjs` | Lecture par plages d’octets pour la navigation dans l’aperçu                        |
| `src/core/metadata.cjs`       | Dates, tags, icônes et corbeille selon le système                                   |
| `src/core/rename.cjs`         | Prévisualisation des noms et résolution des collisions                              |
| `src/core/rename-worker.cjs`  | Exécution du script de renommage personnalisé                                       |
| `native/MassiveMac.swift`     | Fonctions Finder natives, via requêtes JSON                                         |
| `resources/presets.json`      | Tailles et ratios initiaux copiés dans la configuration utilisateur                 |

## Du bouton au fichier produit

1. `app.js` conserve les modifications dans `state.edits`, indexées par chemin. `options()` rassemble les options communes et les exceptions `perFile`.
2. Le pont `preload.cjs` transmet la recette à `main.cjs`. La page n’a pas accès directement à Node.js.
3. `Engine.batch()` inspecte chaque source, fusionne les options et appelle le traitement approprié. Il enregistre un journal de reprise.
4. Le moteur émet des événements (`start`, `progress`, `log`, `item`, `finished`). Le processus principal les transmet à la fenêtre et émet `idle` lorsqu’il est disponible.

## Les protections à conserver

- Les commandes utilisent des tableaux d’arguments et `spawn`, sans shell. La ligne échappée du journal sert uniquement à l’affichage.
- Un fichier résultat est produit dans un répertoire temporaire, contrôlé, puis reçoit les métadonnées d’origine avant sa publication.
- La publication utilise un lien physique exclusif : une sortie préexistante n’est pas écrasée.
- Pour réutiliser le même nom dans le même dossier avec mise à la corbeille, la source est d’abord renommée dans un répertoire privé. En cas d’erreur, elle est restaurée si son nom est libre ; sinon son chemin de récupération est signalé.
- La corbeille native n’est appelée qu’après validation et publication. Ne pas remplacer cela par un déplacement manuel dans un dossier Trash.
- Les tests utilisent une corbeille simulée pour ne pas toucher à la corbeille réelle. Le test macOS natif est distinct.

## Temps et encodage

Les valeurs `start` et `end` sont des secondes absolues dans la source. Le timecode est une représentation de ces mêmes valeurs. « Appliquer à toute la liste » propage les durées retirées aux deux extrémités, et non la même position de fin pour des vidéos de durées différentes.

`pendingSeek` mémorise une navigation demandée avant le chargement des métadonnées du lecteur. Les réponses HTTP partielles (`206`, `Content-Range`) permettent au lecteur d’accéder au bon endroit dans le fichier.

`ffmpegDefaults` laisse FFmpeg choisir ses paramètres de qualité. Les codecs et transformations demandées restent explicites. `fast` copie les flux au lieu de les réencoder ; l’accélération matérielle n’intervient pas dans ce cas.

## Personnalisation

Pour les noms, modifier la copie utilisateur de `rename.custom.cjs` depuis l’interface. Ce script s’exécute dans un Worker avec un délai limite, mais reste du code local de confiance. Pour les tailles et ratios, modifier la copie utilisateur de `presets.json` ouverte depuis l’interface.

## Vérifications

- `npm test` : tests du moteur avec de petits médias générés, des erreurs simulées et la validation du service d’aperçu.
- `npm run test:mac` : intégration native sur un Mac équipé du helper compilé.
- `scripts/ui-smoke.cjs` : essais de l’interface dans Playwright, avec un pont Electron simulé.
- `scripts/preview-smoke.cjs` : navigation avant/arrière sur une vraie vidéo générée, via le service de plages d’octets.

Les scripts Playwright sont des outils de développement et demandent un environnement Playwright et Chromium. `MASSIVE_TEST_CHROME` permet de préciser le chemin du navigateur. L’exécution native macOS et Windows doit être vérifiée sur les systèmes correspondants.

## Présentation du code

JavaScript, HTML et CSS sont développés sur plusieurs lignes et formatés avec Prettier 3.6.2. Les commentaires décrivent le rôle des modules et les décisions importantes, notamment celles qui protègent les fichiers. Cette version vise la lisibilité sans modifier les traitements.

## Traitements parallèles

`src/core/pool.cjs` distribue les tâches avec une concurrence bornée et conserve l’ordre des résultats. Il attend la fin des tâches actives après une erreur ou une annulation. `scan.cjs` et l’export CSV utilisent ce même ordonnanceur. Le moteur crée un contexte par fichier pour isoler la progression, sérialise les écritures du journal et verrouille les noms de sortie homonymes. Les événements `batch-progress` et `csv-progress` alimentent le pied de fenêtre.

## Module doublons et cache médias

- `core/media-cache.cjs` : cache mémoire des métadonnées, vérifié par `stat` avant chaque lecture. Utilisé par l’import et le CSV ; transmis au Worker puis alimenté par ses résultats.
- `core/duplicates/fingerprint.cjs` : empreintes du projet fourni, retrait des bandes et recadrages multiples.
- `core/duplicates/extract.cjs` : captures ciblées, scènes ou 1 image/s avec FFmpeg partagé.
- `core/duplicates/match.cjs` et `sparse-match.cjs` : alignements décalés, stricts ou prudents.
- `core/duplicates/exact.cjs` : copies binaires vérifiées par SHA-256.
- `core/dialog-paths.cjs` : dernier dossier choisi, sauvegardé entre les lancements.
- `core/duplicates/compare.cjs` : candidats indexés, alignements décalés et couverture temporelle.
- `core/duplicates/search.cjs` : cache JSON versionné, extraction dans un dossier temporaire, reprise et session persistante.
- `core/duplicates/worker.cjs` : calcul hors du thread principal ; annulation relayée aux processus par AbortSignal.
- `core/duplicates/actions.cjs` : renommage exclusif et corbeille native injectée ; mise à jour des signatures et de la session.
- `ui/duplicates.js` : groupes, lecteurs utilisant le protocole média commun et actions manuelles.

Les événements `duplicate-file`, `duplicate-pair`, `duplicate-progress` et `duplicate-done` empruntent le pont existant. Le verrou de tâche et le contrôleur d’annulation sont ceux du processus principal. Les miniatures JPEG portent l’extension `.thumb` et sont servies par le protocole média avec le type MIME adapté.

- `core/image-size.cjs` : validation des dimensions image et modes de redimensionnement.
- `core/duplicates/image.cjs` : signatures et comparaison des images fixes.
- `core/finder.cjs` : lecture à la demande de la sélection Finder via JXA, URLs JSON puis chemins natifs (sans interpolation de chemins dans du code).
