# Massive 2 — atelier de médias pour macOS

Réécriture Node.js + Electron. Traitements locaux, sans compte ni serveur distant.

## Démarrage sur le Mac

Prérequis : macOS récent compatible avec Electron 45, Node.js 22 ou ultérieur, FFmpeg/FFprobe et les outils de compilation Apple. La version créée correspond à l’architecture du Mac utilisé (Apple Silicon ou Intel).

Si Homebrew est déjà installé :

```bash
brew install node ffmpeg
xcode-select --install
```

La seconde commande ouvre l’installateur Apple si nécessaire. Attendre la fin de l’installation.

1. Décompresser le dossier Massive à un emplacement durable.
2. Ouvrir **Installer-macOS.command** (clic droit → Ouvrir si nécessaire). Le script télécharge les dépendances npm verrouillées, compile le petit composant macOS et construit l’application.
3. Dans `dist/mac` ou `dist/mac-arm64`, déplacer **Massive.app** dans Applications.
4. Ouvrir l’application, puis garder son icône dans le Dock. Déposer des médias ou dossiers sur cette icône.

Si les fichiers `.command` ne s’ouvrent pas, depuis le Terminal dans le dossier Massive :

```bash
chmod +x Installer-macOS.command Lancer-macOS.command
./Installer-macOS.command
```

L’application est construite localement, non signée et non notarisée. FFmpeg reste installé séparément par Homebrew ; il n’est pas embarqué. Le bouton **Installation** vérifie les outils disponibles. Les vidéos ne quittent pas le Mac.

Pour travailler depuis les sources :

```bash
npm ci
npm run setup:mac
npm start
```

`Lancer-macOS.command` lance également cette version. Pour obtenir le dépôt sur l’icône du Dock avec les types de fichiers déclarés, utiliser l’application construite dans `dist`.

## Dans l’interface

- **Fichiers / Dossiers** ou glisser-déposer dans la fenêtre. Les fichiers cachés et liens symboliques sont ignorés. La récursivité est décochée par défaut et s’applique lors de l’ajout : pour changer la profondeur, vider puis recharger le dossier.
- La colonne de gauche définit l’ordre du lot. Flèches ou glisser-déposer des lignes pour réordonner.
- Le clic sur un fichier choisit le média à prévisualiser et à éditer ; **Lancer** traite tous les médias de la liste compatibles avec l’action.
- Si le lecteur ne reconnaît pas un codec/conteneur, cliquer sur **Créer un aperçu compatible**. Une copie basse résolution est calculée dans le cache, sans changer le fichier source. Elle conserve l’échelle temporelle du média. Le résultat final utilise toujours la source.
- Les aperçus restent dans `~/Library/Application Support/Massive/previews`. Ce dossier peut être supprimé lorsque l’application est fermée.
- La case **Mettre les originaux à la corbeille après réussite** est cochée par défaut dans l’interface pour les traitements qui la prennent en charge. La décocher pour conserver les sources. Le mode Terminal conserve son option explicite `--trash`.
- Chaque commande FFmpeg complète, avec ses chemins et options, est affichée dans le journal avant exécution (également pour les aperçus et dans le Terminal).
- Choisir éventuellement un dossier de sortie. Sinon les résultats sont créés à côté des sources.
- Si la sortie est dans le dossier source, conserve la même extension et que la corbeille est cochée, elle reprend exactement le nom de l’original, sans `(2)`. Avant la conversion, l’original est renommé dans un dossier temporaire privé situé à côté. Son nom est ainsi libéré ; après validation et publication de la sortie à ce nom, l’original rejoint la corbeille. Un autre fichier déjà présent n’est jamais écrasé : les véritables collisions utilisent `Film (2).mp4`, etc. Pour les noms par date, les collisions incrémentent les secondes dans le nom.

### Raccourcir

Les champs **Début conservé / Fin conservée** sont des positions absolues dans la vidéo. Entrer des secondes (`12.5`, `12,5`), `MM:SS` ou `HH:MM:SS.mmm`.

Déplacer les curseurs, lire la vidéo, puis utiliser **Début ici [I] / Fin ici [O]**. **Lire la sélection** lit seulement la zone conservée. Les modifications visuelles concernent le fichier sélectionné.

Les champs « s au début / s à la fin » actualisent immédiatement la sélection et la durée conservée du fichier affiché, sans clic sur un bouton. Les virgules décimales sont acceptées (par exemple `2,5`). Une saisie vide, invalide ou trop longue empêche le lancement tant qu’elle n’est pas corrigée.

Pour appliquer une règle identique à tout le lot, renseigner **s au début / s à la fin**, puis **Appliquer à toute la liste**. Chaque vidéo reçoit sa propre fin, calculée à partir de sa durée. Sans modification, la totalité du fichier est conservée.

Dans l’interface, « Coupe rapide » et « Accélération matérielle macOS » sont cochées par défaut pour Raccourcir. En copie rapide, l’accélération matérielle ne sert pas ; elle intervient si la coupe rapide est décochée. Les choix restent mémorisés par action pendant la session.

Le mode précis réencode. Le mode rapide copie les flux et peut décaler les coupes aux images clés : il ne garantit pas une coupe à l’image près. L’aperçu marque la zone demandée, pas une simulation des décalages du mode rapide.

### Découper en scènes

Trois sources de segments : **manuels**, **chapitres**, **noirs**.

- Choisir chapitres ou noirs puis **Charger / détecter les segments** pour le fichier sélectionné.
- Les champs de chaque segment sont éditables directement.
- **Éditer** charge un segment dans les curseurs. Après ajustement, cliquer **Mettre à jour le segment**.
- **Ajouter cette sélection** crée un extrait ; **Scinder ici** coupe le segment contenant la position de lecture. Sans segment initial, il crée d’abord la plage entière.
- Les segments peuvent comporter des trous ou se chevaucher : chacun devient un fichier distinct. L’ordre de la liste est l’ordre de numérotation.
- La détection de noir coupe au milieu de chaque plage noire ; elle ne retire pas automatiquement tous les noirs.
- Les segments chargés/édités d’un fichier sont prioritaires. Pour les autres fichiers, le mode chapitres/noirs sélectionné est calculé au lancement. En mode manuel, tous les fichiers doivent disposer de segments.

Chaque extrait hérite des dates et tags de sa source. Les anciens chapitres sont retirés des extraits plutôt que conservés avec des timecodes incorrects.

### Concaténer

Ordre affiché à gauche. Deux modes :

- **Harmoniser** : dimensions choisies, bandes centrées, 30 i/s, audio stéréo 48 kHz. Les clips sans audio reçoivent du silence. La première piste audio de chaque clip est utilisée ; les sous-titres ne sont pas concaténés.
- Sans harmonisation : copie des flux, avec vérification préalable des principales caractéristiques. Même lorsque ce contrôle passe, FFmpeg peut refuser des combinaisons incompatibles. Aucun original n’est alors mis à la corbeille.

La sortie reçoit les dates et l’icône personnalisée du premier fichier ainsi que l’union des tags Finder. Les chapitres sont retirés, car leurs positions ne correspondraient plus à la nouvelle durée.

### Formats et qualité

- **Vidéo** : MP4 H.264/H.265 ; CRF logiciel ou encodage matériel VideoToolbox (débit réglable). L’option « Changer seulement le conteneur » évite le réencodage, si les flux sont compatibles.
- **Redimensionner / recadrer** : bandes, recadrage centré ou étirement ; largeur et hauteur paires.
- **Ratio d’affichage** : corrige le ratio déclaré, sans recadrage.
- **Audio** : MP3, WAV PCM 24 bits, FLAC, AAC/M4A ; piste choisie par indice à partir de 0. La copie sans réencodage choisit un conteneur compatible avec le codec reconnu.
- **Images** : JPEG, PNG, WebP, TIFF, AVIF. Fond configurable pour la transparence vers JPEG. Orientation appliquée ; métadonnées compatibles conservées. Les images multipages/animées sont refusées. HEIC/HEIF dépend de la prise en charge du build Sharp/libvips installé ; RAW non pris en charge.
- **Vignettes** : timecode choisi dans le lecteur ou saisi, JPEG optionnel, icône Finder optionnelle. Aucun ancien recadrage de 50 %.

La conversion vidéo conserve les pistes audio et les sous-titres textuels reconnus compatibles avec MP4 (convertis en mov_text). Les autres flux vidéo, pièces jointes et sous-titres image ne sont pas conservés. En concaténation, voir les règles spécifiques ci-dessus. Les métadonnées internes sont copiées dans la limite du format cible ; aucune conversion entre formats ne peut garantir tous les champs propriétaires.

## Mon script de renommage

L’application copie au premier lancement l’exemple dans :

`~/Library/Application Support/Massive/rename.custom.cjs`

Cliquer **Éditer mon script**, ou sélectionner un autre fichier `.cjs`. Le script exporte une fonction qui renvoie un nom **sans extension** :

```js
module.exports = function (file, { formatDate }) {
  return file.basename
    .replace(/^VID[_ -]?/i, "")
    .replace(/_/g, " ")
    .trim();
};
```

Champs disponibles : `path`, `name`, `basename`, `ext`, `index`, `mtime`, `birthtime` ; les informations médias déjà analysées peuvent aussi être présentes.

Exemple avec date : `return 'Expo ' + formatDate(file.mtime);`

L’aperçu exécute le script sans appliquer les changements de noms. Le script est du **code local de confiance**, avec les droits Node.js de l’utilisateur, exécuté dans un worker et interrompu après 10 secondes. Ce n’est pas un bac à sable : garder une fonction pure, sans écriture ni effet de bord. Elle est recalculée lors du lancement.

Les noms ne peuvent pas contenir de chemin. L’extension est conservée. Pour les collisions du mode date, les secondes de la date du nom sont incrémentées. Pour un nom personnalisé en collision, un horodatage dérivé de la date de modification est ajouté, puis ses secondes sont incrémentées. Les dates des fichiers restent inchangées.

La convention `#` de l’ancien programme a été supprimée : ce caractère est désormais conservé tel quel.

## Terminal : même moteur, même comportement

Pour disposer de la commande `massive`, depuis le dossier du projet :

```bash
npm link
```

Si l’installation globale npm est interdite, utiliser `node /chemin/vers/Massive/src/cli.cjs` à la place de `massive`, ou définir un alias dans `~/.zshrc` :

```bash
alias massive='node "/chemin/vers/Massive/src/cli.cjs"'
```

Depuis le dossier contenant les médias :

```bash
massive                       # menu, dossier courant, sans récursivité
massive --recursive           # menu, inclut les sous-dossiers
massive --action convert --codec h265
massive --action trim --start 5 --trim-end 3
massive --action trim --start 00:05 --end 01:30
massive --action audio --format mp3 --bitrate 192
massive --action image --format jpg
massive --action split --split-mode chapters
massive --action split --split-mode black
massive --action split --segments '0-10;00:15-00:25'
massive --action concat --normalize /chemin/01.mp4 /chemin/02.mp4
massive --action rename --date-source modified --prefix 'Expo ' --dry-run
massive --action rename --script /chemin/rename.custom.cjs --dry-run
massive --action thumbnail --thumbnail-time 5 --set-icon --keep-thumbnail
```

`--trash` demande explicitement la corbeille après succès ; sinon les originaux restent présents. `--full-validate` ajoute un décodage complet de contrôle. `--help` liste toutes les options. Les chemins explicites sont traités dans l’ordre fourni ; le contenu d’un dossier est trié naturellement par nom.

Une recette JSON est possible : `massive --recipe examples/convert-h265.json /chemin/videos`. Le menu Terminal couvre les réglages courants ; les réglages complets sont disponibles en options ou recette.

## Dates, tags, icônes et intégrité

1. Snapshot des dates et attributs Finder.
2. Encodage dans un dossier temporaire unique à côté des sorties.
3. Contrôle du format, des flux et de la durée ; contrôle de décodage complet en option.
4. Application et contrôle des dates de création/modification, tags colorés et commentaire Finder. L’icône personnalisée existante est réappliquée ; une nouvelle vignette peut la remplacer.
5. Publication exclusive de la sortie, sans écraser un fichier existant.
6. Corbeille des sources uniquement si demandée, après contrôles et vérification que les sources n’ont pas changé. Pour une sortie dans le même dossier avec corbeille, l’original est renommé AVANT l’encodage dans un dossier `.massive-original-*` privé, en gardant son nom de base. Si l’encodage ou la validation échoue, il est restauré à son emplacement initial. Si le nom initial est déjà occupé par le résultat ou un autre fichier, l’original reste à l’abri et son chemin de récupération apparaît dans le journal. La corbeille n’est appelée qu’après publication de la sortie validée.

L’intégration utilise Foundation/AppKit : `NSWorkspace.setIcon`, `FileManager.trashItem`. Dans Electron, la corbeille passe par `shell.trashItem`. **Aucun déplacement manuel vers `~/.Trash` ou `.Trashes`.** Aucun appel à `seticon.sh`, `Rez`, `DeRez`, `SetFile` ou `tag`.

Le module Swift est compilé et embarqué avec l’application. Il gère les attributs de tags avec leurs suffixes de couleur. Seuls les attributs pertinents sont restaurés, pas tous les attributs étendus arbitraires ni les permissions/ACL. Le `ctime` système est exclu de la promesse de conservation. La lecture peut mettre à jour la date d’accès de la source selon le système ; les sorties reçoivent celle mémorisée au début du traitement.

La publication exclusive utilise un lien physique puis retire le nom temporaire. **APFS/HFS+ local est la cible**. Un volume sans attributs macOS ou sans liens physiques (notamment exFAT) peut refuser la finalisation : le traitement signale l’erreur et conserve l’original. Préférer alors une sortie sur un volume APFS/HFS+.

Une conversion valide techniquement ne garantit pas une qualité perceptuelle identique : les réglages d’encodage restent déterminants. Lors d’un incident après publication (ex. corbeille refusée), la sortie validée peut rester disponible ; son chemin est inscrit dans le journal. Un incident au milieu de plusieurs mises à la corbeille d’une concaténation peut laisser certains originaux encore présents. La vidéo concaténée a déjà été validée et publiée.

## Annulation, historique et reprise

**Annuler** arrête FFmpeg ; aucun original du traitement interrompu n’est mis à la corbeille avant validation. Les fichiers déjà terminés restent acquis. Un traitement d’image ou une opération native courte peut finir avant de prendre en compte l’annulation.

Les journaux sont dans `~/Library/Application Support/Massive/job-*.json`. Le cache est donc hors du dossier source. L’historique propose de reprendre les fichiers non terminés. Les résultats déjà publiés, même suivis d’une erreur de corbeille, ne sont pas recalculés automatiquement.

La reprise est par fichier, pas au milieu d’un encodage. Elle ne reprend pas automatiquement les concaténations ni les renommages : vérifier leurs résultats et recharger la sélection. Un arrêt forcé peut laisser des dossiers cachés près des sorties. Les dossiers `.massive-original-*` contiennent les originaux renommés : les récupérer à l’aide du fichier `recovery.json`, sans supprimer ces dossiers au préalable. Les autres dossiers de travail `.massive-*` ne contiennent que des sorties provisoires ; ne les nettoyer qu’après vérification des sources et des résultats, application arrêtée.

## Tests et état de validation

```bash
npm test
npm run test:mac
```

Le moteur a été testé sous Linux avec FFmpeg sur des médias synthétiques : H.264, coupe précise, segments, extraction AAC, WAV→MP3, WebP→JPEG, dimensions/ratio/vignette, concaténation directe et harmonisée, noirs, collisions, script custom, annulation et erreurs empêchant la corbeille. Le test macOS est automatiquement ignoré hors macOS.

Le test `test:mac` vérifie réellement création/modification, tags colorés, icône native et corbeille avec des fichiers temporaires. Il laisse uniquement son fichier de test mis à la corbeille. **La compilation Swift, Finder, le dépôt Dock et VideoToolbox ne sont pas exécutables dans l’environnement Linux de préparation : validation locale macOS encore nécessaire.**

Le test d’interface a également réussi dans Chromium avec une API locale simulée. Le script `scripts/ui-smoke.cjs` teste l’interface avec une API simulée (ajout, ordre, timecodes, segments, lot et aperçu des noms). Il nécessite Playwright et son Chromium ; il ne remplace pas le test de l’intégration Electron sur Mac.

## Organisation du code

- `src/core` : inspection, moteur, métadonnées, exécution, renommage.
- `src/main.cjs` / `src/preload.cjs` : Electron, Dock, IPC isolé, corbeille, aperçu local.
- `src/ui` : interface française, sans framework.
- `src/cli.cjs` : commande et menu Terminal.
- `native/MassiveMac.swift` : intégration macOS native, sans commande shell.
- `examples` : script custom et recette JSON.
- `test` : tests sur médias et tests macOS.

Les versions npm sont fixées dans `package-lock.json`. `MASSIVE_FFMPEG` et `MASSIVE_FFPROBE` permettent d’indiquer des binaires spécifiques si les emplacements Homebrew habituels ne conviennent pas.

### Mise à jour 2.0.4

Quitter Massive, lancer `Installer-macOS.command`, puis **remplacer l’ancienne Massive.app dans Applications par celle nouvellement créée dans dist**. Relancer depuis Applications. La mention **v2.0.6** sous le logo permet de vérifier que le Dock ouvre bien la nouvelle version. Reconstruire dans dist seul ne met pas à jour la copie déjà placée dans Applications.

Pendant le traitement, le nom source est temporairement libéré. En cas d’arrêt brutal, le dossier `.massive-original-*` contient l’original et un `recovery.json` indiquant son emplacement initial ; ne pas supprimer ce dossier tant que son original n’a pas été récupéré. Les fichiers déjà créés avec « (2) » par une ancienne version ne sont pas renommés automatiquement.

### Correctifs 2.0.6

Suppression de l’option FFmpeg `-avoid_negative_ts make_zero` pour raccourcir et découper. Le dépôt dans la fenêtre résout désormais les chemins dans le contexte Electron natif, puis ne transmet que du texte à l’interface ; il fonctionne sur la liste, le lecteur et les autres zones de la fenêtre.

## Version 2.1 — interface et Windows

Le menu **Fichier** (dans l’application et dans la barre de menus native) permet d’ajouter des fichiers, des dossiers seuls ou des dossiers avec leurs sous-dossiers. L’historique et le diagnostic d’installation sont dans ce menu. La flèche à côté d’un fichier le révèle dans le Finder ou l’Explorateur Windows.

Les réglages spécifiques apparaissent au-dessus de l’aperçu. Pour raccourcir, les secondes à retirer sont prioritaires ; les champs et curseurs Début/Fin déplacent aussi l’aperçu. **Appliquer à toute la liste et lancer le traitement** applique les mêmes durées retirées à toutes les vidéos, vérifie leur durée, puis lance immédiatement le lot. Le bouton principal du bas conserve les réglages individuels de chaque fichier.

La coupe rapide est activée par défaut pour raccourcir et découper. Sur macOS, l’accélération matérielle est cochée par défaut ; elle n’intervient que lors d’un réencodage. La copie peut commencer aux images clés : décocher la coupe rapide pour une coupe précise.

**Utiliser les paramètres de qualité par défaut de FFmpeg** est coché par défaut. Aucun CRF, preset de vitesse ni débit audio/vidéo n’est alors imposé au moteur d’encodage. Les codecs, le format pixel de compatibilité et les transformations demandées restent explicites. L’aperçu temporaire conserve ses propres réglages légers. Décochez l’option pour régler le CRF et les débits ; en accélération macOS le débit matériel remplace le CRF. En CLI, `--custom-encoding` active les réglages explicites ; `--crf` ou `--bitrate` l’active aussi.

### Presets modifiables

`resources/presets.json` contient les tailles et ratios initiaux. Au premier lancement, il est copié dans le dossier de configuration :

- macOS : `~/Library/Application Support/Massive/presets.json`
- Windows : `%APPDATA%\Massive\presets.json`

Le bouton **Éditer les presets JSON** ouvre la copie utilisée. Modifiez les tableaux `sizes` (label, width, height) et `ratios` (label, ratio), puis relancez Massive. Une mise à jour ne remplace pas vos presets personnalisés. Le script de renommage personnalisé reste disponible.

### Windows — base préparée, validation sur un PC nécessaire

Installez Node.js 22 ou plus et FFmpeg avec `ffmpeg.exe` et `ffprobe.exe` dans le PATH (ou indiquez leurs chemins via `MASSIVE_FFMPEG` et `MASSIVE_FFPROBE`). Lancez `Installer-Windows.cmd`, puis `dist\win-unpacked\Massive.exe`. `Lancer-Windows.cmd` lance le projet en développement après installation des dépendances.

Le dépôt de fichiers dans la fenêtre, le menu Fichier et les chemins reçus en arguments sont pris en charge. Les dates de création et modification sont restaurées sous Windows (PowerShell fourni par Windows). L’application utilise la corbeille native Electron ; le mode CLI utilise l’API Windows de corbeille via PowerShell, sans déplacement manuel dans un dossier de corbeille. Les tags et icônes Finder restent propres à macOS. Les options Finder sont masquées sous Windows ; pour une vignette, cochez **Conserver le fichier JPEG**.

La publication protégée des résultats utilise des liens physiques : sous Windows, travaillez sur un volume NTFS local. Les volumes qui ne prennent pas en charge les liens physiques, notamment exFAT, ne sont pas pris en charge pour cette publication. Les tests automatisés du moteur et de l’interface sont exécutés sous Linux ; l’empaquetage et l’intégration Windows doivent encore être validés sur un PC, de même que les interactions natives macOS sur Mac.

### Mettre à jour l’application macOS installée

Relancez `Installer-macOS.command`, puis remplacez l’ancienne `Massive.app` dans Applications par la nouvelle application générée dans `dist`. Quittez complètement l’ancienne version avant de relancer celle du Dock. La version affichée en haut doit être **2.3.0**.

## Version 2.1.1 — interface compacte

L’aperçu précède désormais tous les blocs de réglages. Les cases d’encodage sont disposées verticalement, avec la coupe rapide puis les paramètres par défaut de FFmpeg en premier. Le bloc Raccourcir utilise des champs numériques avec flèches pour les durées retirées, et affiche secondes, timecode et bouton Ici sur une même ligne pour chaque borne. Le bouton Lire la sélection a été retiré.

## Version 2.1.2

Les lignes « Retirer au début / à la fin » sont supprimées. Utilisez directement Début et Fin (secondes, timecode ou sliders). L’application à toute la liste conserve le principe des durées retirées : par exemple, Début à 2 s et Fin à 117 s sur une vidéo de 120 s retirent 2 s au début et 3 s à la fin de chaque vidéo.

## Version 2.1.3

L’aperçu sert explicitement les plages d’octets demandées par le lecteur pour permettre les sauts avant/arrière. Un saut demandé avant le chargement des métadonnées est mémorisé. Les formats illisibles directement nécessitent toujours le bouton « Créer un aperçu compatible ». La coupe rapide est décochée à la sélection d’une source autre que MP4 et désactivée pour ces sources dans un lot mixte. La détection de noirs est le mode initial du découpage. Cliquer sur un début ou une fin de segment déplace l’aperçu à ce timecode ; modifier le champ fait de même.

## Version 2.1.4

Les traitements sont accessibles dans une bande fixe d’icônes avec libellés. Le traitement actif est surligné et les boutons sont désactivés pendant un lot. L’installateur Mac s’appelle désormais `Installer-macOS.command`.

## Lire et modifier le code

Le guide `CODE.md` décrit les fichiers, les échanges entre interface et moteur, et les protections des originaux. Le code est formaté avec une indentation régulière et commenté en français dans les zones importantes. Le lanceur Mac est `Lancer-macOS.command`.

## Version 2.1.5

Code reformaté et commenté, guide `CODE.md`, lanceur `Lancer-macOS.command`. La case Heure UTC est retirée du renommage dans l’interface, qui utilise l’heure locale.

### Garder le nom original au renommage

La case **Garder le nom original comme préfixe** est décochée par défaut. Cochée, elle place le nom source sans extension devant le nom généré, séparé par une espace : `Vacances.mp4` devient par exemple `Vacances 20260714 153000.mp4`. Avec un préfixe saisi, l’ordre est : nom original, espace, préfixe saisi, date. Avec un script personnalisé, le nom original précède le résultat du script. Les collisions continuent à modifier uniquement le nom généré, sans changer les dates des fichiers. En CLI : `--keep-original-name`.

## Version 2.1.6 — réponses JSON volumineuses

Correction de la troncature des réponses de processus : une réponse JSON de plus de 16 Mio pouvait perdre son début et échouer à la lecture, notamment avec une grande icône Finder encodée en base64. Les réponses du helper macOS sont conservées entières jusqu’à 256 Mio. Au-delà, le traitement échoue explicitement au lieu de lire des données tronquées. Les données UTF-8 fragmentées sont également conservées. Les journaux FFmpeg gardent leur propre mode de rétention limité.

## Version 2.1.7 — Export CSV

Le module **Export CSV** crée un tableau de toutes les vidéos de la liste, dans leur ordre actuel. Les images et fichiers audio sont ignorés. Cliquez sur **Exporter le CSV**, puis choisissez sa destination. Aucun traitement ni mise à la corbeille des sources n’est effectué.

Une ligne contient le titre (métadonnée title ou nom sans extension), le nom et le chemin, le conteneur, la taille, la durée en secondes et timecode, le débit global et vidéo, le codec et profil, les dimensions, la fréquence moyenne d’images, le ratio, le format pixel, les pistes audio et leurs caractéristiques, le nombre de sous-titres et de chapitres, ainsi que les dates. Les débits sont ceux déclarés par FFprobe ; une information absente reste vide. Pour plusieurs pistes audio, les valeurs sont séparées par `|` dans le même ordre. Les dates de fichier sont au format ISO avec leur indication de fuseau.

Le CSV utilise UTF-8 avec BOM, un séparateur point-virgule et une virgule décimale pour Excel en français. Les textes sont échappés et protégés contre l’interprétation en formules. Si un média est devenu illisible, sa ligne contient le chemin et une explication dans la colonne Erreur.

## Version 2.1.8 — progression du scan

Pendant la recherche, le pied de fenêtre affiche « Recherche des fichiers… ». Après le décompte, il affiche « Analyse du fichier x sur total — nom » et la barre avance après chaque fichier. Le journal indique les entrées, chaque dossier parcouru, les médias chargés, les fichiers ignorés et leurs erreurs, puis le bilan. Les commandes de traitement et d’ajout sont verrouillées pendant le scan. L’icône source reste disponible en vectoriel dans `resources/icon.svg`, en complément du format ICNS généré pour macOS.

## Version 2.1.9 — traitements parallèles et progression CSV

Le réglage **Tâches parallèles**, dans la zone de traitement, propose 1, 2, 3, 4, 6 ou 8 tâches simultanées (2 par défaut). Il s’applique à l’analyse des médias, à leur inspection pour le CSV et aux traitements indépendants du lot. Plusieurs processus FFmpeg/FFprobe peuvent travailler simultanément ; FFmpeg gère aussi ses propres threads. Réduisez cette valeur si la machine manque de mémoire ou si le disque ralentit.

La concaténation et le renommage restent séquentiels. Les sources homonymes destinées au même dossier sont également traitées l’une après l’autre. L’ordre des médias chargés et des lignes CSV est conservé. Annuler un lot arrête les processus actifs et empêche le démarrage de nouveaux traitements ; l’application attend leur fin avant de libérer le lot.

La progression affiche le bilan du lot et le pourcentage des fichiers actifs. L’export CSV affiche le nombre de vidéos analysées, puis l’étape d’écriture et la confirmation finale. L’icône vectorielle est conservée dans `resources/icon.svg`.

## Version 2.2.0 — doublons vidéo et cache CSV

Le module **Doublons** analyse un dossier et ses sous-dossiers. Choisissez le dossier puis **Scan rapide / reprendre**. Les groupes apparaissent pendant les comparaisons. **Analyse approfondie en cas de doute** réanalyse le dossier à une image par seconde ; les signatures déjà calculées pour ce mode sont réutilisées. Le cache reste dans les données utilisateur de Massive, hors du dossier analysé.

Chaque groupe affiche les lecteurs côte à côte, la meilleure version à gauche, les scores visuels et les plages communes. Cliquer une plage positionne les deux lecteurs. **Aperçu** génère un proxy compatible si le codec ne se lit pas directement. Modifiez le titre puis validez par Entrée ou en quittant le champ. L’extension est conservée et un suffixe résout les collisions. **Corbeille** utilise la corbeille système sans confirmation supplémentaire ; aucune suppression n’est automatique. Les actions sont verrouillées pendant l’analyse.

Les paramètres, calculs et limites sont détaillés dans **DOUBLONS.md**. Le module est intégré à Electron : aucun serveur autonome, compte, service distant ni ouverture de Chrome.

Le nombre de tâches parallèles par défaut passe à **4**. L’analyse du contenu s’exécute dans un Worker Node, avec les outils FFmpeg/FFprobe et le pool commun. Les autres traitements sont conservés.

L’export CSV réutilise désormais un **cache de métadonnées en mémoire**, partagé avec l’ajout des fichiers et alimenté par les analyses de doublons. À chaque accès, l’identité disque (volume, inode, taille, dates de modification et de changement) est vérifiée. Un fichier modifié est réinspecté. Ce cache mémoire est vidé en quittant Massive ; le cache des signatures de doublons reste sur disque.

## Version 2.2.1 — sélection commune pour les doublons

Le module **Doublons** utilise directement les vidéos de la liste de gauche, ajoutées par boutons, dépôt dans la fenêtre ou dépôt sur l’icône du Dock. Le choix de dossier propre au module est retiré. Les scans rapide et approfondi analysent cette même liste, sans ajouter de fichiers voisins. Audio et images sont ignorés. Pour charger un dossier récursivement, utilisez **+ Dossiers & sous-dossiers**. Le cache et la reprise sont conservés.

## Version 2.3.0 — moteur de doublons de l’outil fourni

Reprise des empreintes et de l’alignement temporel de `duplicate.zip` : captures début/fin par défaut, mode scènes disponible, recadrages multiples et pistes prudentes identifiées. Les copies binaires sont vérifiées par SHA-256. Voir [DOUBLONS.md](DOUBLONS.md) pour les seuils, pourcentages et limites. Les anciennes signatures incompatibles sont recalculées une fois, sans purger les caches existants.

Les fenêtres d’ajout et de sélection de dossier retrouvent le dernier dossier choisi, même après redémarrage. Si ce dossier a disparu, elles utilisent son premier parent accessible.

L’installateur conserve les caches npm/Electron et les dépendances existantes. Il installe avec `--prefer-offline`, vérifie Electron puis utilise sa distribution locale pour empaqueter l’application ; pas de téléchargement supplémentaire du même Electron par electron-builder. Une dépendance absente peut toujours nécessiter Internet.

## Version 2.3.1 — revue des doublons

Dans chaque groupe, les valeurs identiques à la première carte sont à 30 % d’opacité sur les cartes suivantes : nom, durée, résolution, taille et débit. La comparaison utilise les valeurs brutes pour ne pas masquer les différences dues aux arrondis. Le titre retrouve sa pleine opacité pendant l’édition. Les boutons Corbeille des cartes de droite utilisent la couleur jaune des boutons importants.

La lecture depuis l’une des cartes lance les deux vidéos du lien le mieux noté à leurs débuts de plage commune respectifs. Une pause arrête les deux. Chaque nouveau Play repart de la zone commune. Dans un groupe de plus de deux fichiers, seule cette paire directement liée est synchronisée, pour éviter de supposer un passage commun à tous les membres. Les lecteurs peuvent avoir un léger décalage de démarrage lié au chargement ; il ne s’agit pas d’une synchronisation à l’image près.

Les vignettes de revue sont désormais en couleur et au ratio de la vidéo. Les anciennes vignettes sont remplacées lors de la reprise ou d’un scan, sans recalculer les signatures visuelles.

## Version 2.3.2 — corbeille immédiate dans la revue

Un clic Corbeille retire immédiatement la carte, sans état d’attente global. Les demandes successives sont traitées dans l’ordre par la corbeille native ; un échec réaffiche la carte et écrit l’erreur dans le journal. Le groupe reste affiché tant que deux membres subsistent, même après retrait d’un membre qui reliait indirectement les autres. Sans comparaison directe restante, le groupe porte « À revoir — lien indirect », sans score inventé. Les familles sont conservées dans la session.

Le menu « Fréquence d’images » propose « Par défaut » (aucun nouvel argument de cadence) et « Forcer à 30 ips » (`-r 30` en sortie). Forcer la cadence nécessite un réencodage : les modes coupe rapide et remux sont désactivés, et l’harmonisation est activée pour la concaténation. Le réglage reste indépendant des paramètres de qualité par défaut de FFmpeg. L’harmonisation de concaténation préexistante conserve son comportement à 30 ips.

## Version 2.4.0 — images, Finder et dépôts récursifs

- Image : dimensions originales, largeur précise, hauteur précise, ou boîte maximale largeur × hauteur. Le ratio est conservé après orientation EXIF. Les dimensions précises peuvent agrandir ; la boîte maximale réduit uniquement, sans recadrage.
- Doublons : les images fixes de la liste sont désormais analysées, y compris dans les lots mixtes. Les images sont comparées entre elles, les vidéos entre elles. Formats et résolutions différents peuvent être rapprochés. Voir DOUBLONS.md pour les limites et les seuils.
- Audio et Image : Encodage et conteneur précède respectivement Piste audio et Fond de l’image ; l’aperçu reste avant les réglages.
- « Obtenir les éléments du Finder » importe la sélection courante du Finder (macOS). La première utilisation peut demander une autorisation d’Automatisation ; en cas de refus, rétablissez l’accès à Finder dans Réglages Système > Confidentialité et sécurité > Automatisation. Aucun accès Finder n’est demandé avant le clic. Une sélection vide est signalée dans le journal.
- Tout dossier déposé dans l’interface ou sur le Dock inclut ses sous-dossiers. Le bouton + Dossiers conserve l’ajout non récursif ; + Dossiers & sous-dossiers reste explicite. La sélection Finder de dossiers est récursive.

Les tests couvrent le redimensionnement réel, l’orientation EXIF, les copies PNG/JPEG redimensionnées, les images différentes, le cache et l’interface simulée macOS/Windows. L’accès réel au Finder, la corbeille native et la compilation macOS ne peuvent pas être validés depuis Linux. Les caches existants et l’icône SVG sont conservés.

## Version 2.5.0 — Renommage et sobriété d'encodage

Quatre boutons de renommage :
- **Garder le nom et ajouter la date** : sépare le nom sans extension sur les espaces, supprime les blocs constitués uniquement de chiffres et ajoute la date de modification locale (`YYYYMMDD HHmmss`). `robot2` reste conservé.
- **Garder le préfixe et ajouter la date** : sépare le nom par des espaces, conserve tous les blocs non numériques et ajoute la même date. Par exemple : `Adele Test 2` devient `Adele Test YYYYMMDD HHmmss`.
- **Renommer avec le script** : exécute le script choisi, sans ajout automatique. Le script retourne le nom sans extension.
- **Personnalisé** : conserve tous les réglages précédents (source de date, préfixe, nom original et règle date/script).

La liste Avant/Après remplace la vidéo. Elle s'actualise après modification des réglages, de la liste ou sauvegarde du script externe (vérification toutes les 600 ms, sans réexécution si rien ne change). Les noms inchangés apparaissent à 50 % d'opacité. Un script invalide affiche une erreur. Extensions préservées, collisions résolues par les secondes dans le nom, dates des fichiers inchangées. Le script est du code local de confiance : garder une fonction pure, car les aperçus l'exécutent également.

### Note CSV : repérer le débit excessif

Cinq colonnes : note indicative sur 100 (plus élevé = moins de débit excessif), avis, débit de référence, dépassement en pourcentage et base du calcul. Les analyses du cache sont réutilisées ; aucun décodage supplémentaire.

Repère choisi pour un usage ordinateur : **H.264 1080p30 à 5 000 kbit/s**. Convention heuristique de Massive, pas un seuil universel ni une garantie de qualité.

`repère_kbit/s = 5000 × (largeur × hauteur / 2073600)^0,75 × (ips / 30)^0,5 × facteur_codec`

Facteurs : H.264 1 ; HEVC 0,65 ; AV1 0,55 ; VP9 0,70 ; MPEG-4 1,5 ; MPEG-2 2 ; VP8 1,3. Autres codecs : non évalués.

Débit vidéo mesuré si disponible. Sinon estimation `taille_octets × 8 / durée_secondes − somme_débits_audio` : elle inclut encore conteneur et autres flux, signalés dans le CSV. Si un débit audio manque, aucune note pour cette estimation. Métadonnées essentielles manquantes : non évalué.

`note = arrondi(100 × min(1, repère / débit_vidéo))`

`dépassement = max(0, (débit_vidéo / repère − 1) × 100)`

Avis : dépassement ≤25 % « Volume raisonnable » ; ≤100 % « À examiner » ; au-delà « Volumineux — réencodage à envisager ». Trier les notes croissantes pour trouver les candidats. Une vidéo déjà dégradée et très compressée peut obtenir 100 : la note ne mesure pas la qualité visuelle. Grain, mouvement, HDR, profondeur de couleur et complexité des scènes ne sont pas analysés. Comparer un extrait avant de réencoder un film. Aucun réencodage ou effacement automatique.

## Version 2.5.1 — Tableau CSV interactif

Après export, le tableau apparaît dans l'onglet CSV. Un clic sur un en-tête trie la colonne, un second inverse le sens ; les colonnes de mesures sont triées numériquement et les valeurs absentes restent en fin de liste. Un clic sur une ligne (ou Entrée au clavier) sélectionne la vidéo dans l'aperçu commun. Le tableau possède son propre défilement horizontal/vertical, sous une prévisualisation fixe. Il représente le dernier export réussi, conservé pendant la session ; réexporter pour actualiser les données après modification des fichiers.

Le bloc Segments précède maintenant Encodage et conteneur ; les commandes ont des icônes et Scinder ici est jaune. Dans Raccourcir, les commandes de position sont des icônes avec infobulles et le bouton d'application au lot est compact, aligné à droite.

Le preset Garder le nom et ajouter la date enlève aussi les blocs `v` suivis uniquement de chiffres, sans distinction de casse (`v2`, `V12`). `v2beta`, `robot2` et les autres mots restent conservés.

## Version 2.5.2 — Blocs répétés

Les deux presets « Garder le nom » et « Garder le préfixe » dédupliquent les blocs du nom avant d'appliquer leur règle. La première occurrence et son écriture sont conservées ; la comparaison ignore les majuscules/minuscules. Le preset préfixe conserve tous les blocs non numériques. Exemple : `Expo robot Expo robot v2 123` devient `Expo robot YYYYMMDD HHmmss` avec le preset nom.

## Version 2.5.3 — Bilan des conversions

À la fin d'un lot Convertir, le journal affiche le nom et les tailles avant/après en Mo décimaux (1 Mo = 1 000 000 octets). Les mesures sont conservées dans l'historique technique du lot ; échecs, annulations et mesures inconnues affichent un tiret pour la sortie. La taille initiale est lue avant traitement et mise à la corbeille éventuelle.

L'encodage matériel macOS utilise désormais 5 Mbit/s par défaut, y compris lorsque les paramètres FFmpeg par défaut sont cochés. Le débit reste personnalisable en décochant cette option ; la copie sans réencodage ne change pas le débit.

## Version 2.5.4 — Conserver l'original plus léger

Dans Convertir, « Garder l'original si le fichier est moins volumineux » est coché par défaut. La comparaison porte sur les octets, après validation et avant publication ou corbeille. Si la sortie est strictement plus grosse, elle est abandonnée et l'original conservé à son emplacement initial. À taille égale, la conversion suit son cours. Cela s'applique aussi à une sortie dans un autre dossier. Décocher permet de conserver une conversion plus grosse.

Le bilan affiche la taille de la conversion tentée, même abandonnée, et « Remplacé » : Oui, Non — original conservé, ou Non — sortie séparée si la corbeille est désactivée. Les erreurs affichent un tiret.

## Version 2.5.5 — Tentatives et ajout par chemins

La colonne CSV « Tentative de conversion » indique la dernière tentative connue : original conservé, version convertie conservée, échec ou annulation. Elle est mémorisée dans `conversion-attempts` au sein du dossier de données de Massive, persiste au redémarrage et devient caduque si l'identité du fichier change (taille, dates de modification/changement, inode). Un chemin renommé n'hérite pas automatiquement de cette information. Les anciennes conversions antérieures à cette version ne sont pas rétroactivement renseignées. « Non » signifie aucune tentative connue pour ce fichier dans son état actuel.

À gauche, « + Coller des chemins » ouvre une saisie multiligne : un chemin complet par ligne, guillemets autour du chemin acceptés. Les chemins répétés sont dédupliqués, les espaces préservés ; l'import réutilise le scan et son journal. Les dossiers collés incluent leurs sous-dossiers.

## Version 2.5.6 — Ordre du CSV

Les 36 colonnes suivent le nouvel ordre demandé, dans le CSV et le tableau interactif : chemin, taille, durée et indicateurs de volume en premier. Le tri numérique et la sélection du média utilisent les titres de colonnes pour rester indépendants de leur position.

## Version 2.5.7 — Arrêt propre du lot

Le bouton « Terminer les traitements en cours et arrêter » laisse finir les fichiers actifs, mais ne démarre aucun suivant. « Annuler » reste disponible pour interrompre immédiatement. Les fichiers non commencés peuvent être repris dans l’historique. Une concaténation ou un renommage constitue une opération de lot déjà engagée : elle se termine intégralement. Le bouton concerne les lots de traitement, pas les scans, doublons ou exports CSV.

## Version 2.5.8 — Import Dock et commandes de fichiers

Les dépôts Dock sont sérialisés et attendent la fin du scan ou du lot actif. Les boutons du volet gauche sont regroupés, avec icônes : Fichiers, Dossier, Dossier + sous-dossiers, Coller des chemins et Sélection du Finder (macOS).

## Version 2.5.9 — Analyse des dépôts et menu

Le cache distingue une modification du contenu (identité, taille, mtime) d’une modification de métadonnées seule (ctime). Les changements de contenu entraînent jusqu’à trois analyses avant de signaler un fichier encore en cours d’écriture. Le menu Historique / Installation est accessible sur l’icône Massive ; compteur supérieur et texte de dépôt retirés.

## Version 2.5.10 — Progression sur le Dock

La barre native sur l’icône du Dock suit les lots, scans, exports CSV et analyses de doublons. La recherche des fichiers affiche une activité indéterminée. La barre disparaît à la fin, après arrêt propre, annulation ou erreur. Sous Windows, la même API utilise la barre des tâches.

## Version 2.5.11 — En-tête compact

Le bandeau supérieur est supprimé. Le logo, son menu Historique / Installation et la version se trouvent dans l’en-tête du volet Fichiers, à côté du bouton Vider.

### Progression par fichier

La liste de gauche affiche une barre et un pourcentage pour chaque média en cours de traitement. Dès qu’un fichier a été traité avec succès, il est retiré de la liste, même si l’original a été conservé. Les fichiers en erreur, annulés ou non commencés restent affichés. Les sorties ne sont pas ajoutées automatiquement : elles restent accessibles dans le journal et l’historique. Pour une concaténation, la progression commune apparaît sur chaque source, puis toutes les sources du lot quittent la liste après réussite. Retirer un élément de cette liste ne supprime aucun fichier sur le disque.
