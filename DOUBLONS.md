# Recherche de doublons — Massive 2.4.0

## Utilisation et intégration

Ajoutez les vidéos et images à gauche, par les boutons, le dépôt dans la fenêtre ou le Dock. Le module **Doublons** utilise uniquement cette liste : aucun dossier supplémentaire n’est demandé. Pour parcourir les sous-dossiers, utilisez le bouton commun **+ Dossiers & sous-dossiers**. Les fichiers audio sont ignorés. Les images et les vidéos sont comparées séparément.

Lancez **Scan rapide / reprendre**. Les groupes apparaissent progressivement, classés par leur meilleur score. L’analyse approfondie reste manuelle et analyse toute la liste à 1 image/s. Elle remplace les résultats rapides. Le journal, FFmpeg/FFprobe, le cache des métadonnées, les aperçus et la gestion des tâches sont ceux de Massive. Les comparaisons s’exécutent dans un Worker ; les extractions sont parallèles (4 par défaut). Annuler interrompt les tâches ; relancer réutilise les analyses terminées. Une extraction partielle est recommencée.

La première version affichée est la plus volumineuse, puis celle au meilleur débit et enfin la plus récente. Ce classement ne garantit pas la qualité perceptuelle. Un groupe peut réunir A↔B et B↔C sans lien A↔C : les correspondances sont détaillées sous les lecteurs.

## Moteur repris de l’outil fourni

Cette version reprend les algorithmes de `duplicate.zip` fourni par Guillaume : `fingerprint`, `sparse-match`, `match` et leurs réglages. Adaptations : CommonJS, annulation coopérative, cache JSON versionné et événements de Massive. Le serveur autonome et SQLite ne sont pas ajoutés. L’ancien filtre supplémentaire de luminance est retiré.

- **Captures début / fin**, mode rapide par défaut comme dans l’outil fourni : 16 captures ciblées. Un tiers est ancré au début, un tiers à la fin, avec des repères tous les 4 s ; le reste est réparti dans la vidéo. Les repères de fin facilitent la comparaison après suppression du début.
- **Scènes**, mode rapide optionnel : première image, changements de scène dépassant 0,30 (écart minimum 0,5 s), et repères périodiques toutes les 4 s. Ce mode décode toute la vidéo.
- **Approfondi** : 1 image/s, avec remise à zéro de la base temporelle.
- Images réduites à 96 × 96 en niveaux de gris. Empreinte perceptuelle DCT de 63 bits utiles. Plusieurs vues sont comparées : entière, bandes retirées, centre à 80 %, recadrages 9:16, carré et 16:9 aux positions 20/50/80 %. Ratio des pixels et rotation sont pris en compte. Les bords presque noirs (98 % des pixels sous 22/255) peuvent être retirés jusqu’à 28 % par côté.
- **Copies exactes** : à taille égale, comparaison d’échantillons binaires début/milieu/fin, puis SHA-256 intégral si les échantillons concordent. Cela retrouve aussi les copies noires ou fixes, rejetées par la comparaison visuelle. Les empreintes binaires sont mises en cache.

## Réglages

| Paramètre | Défaut | Effet |
| --- | --- | --- |
| Captures ciblées | 16 | De 4 à 64 ; davantage augmente le coût et les chances de rencontrer un passage commun. |
| Changement de scène | 0,30 | Utilisé seulement en mode scènes ; plus faible sélectionne davantage d’images. |
| Distance visuelle, captures | 10 bits | Distance de Hamming maximale pour une correspondance forte. |
| Distance scènes / approfondi | 12 bits | Seuil du comparateur dense. |
| Pistes prudentes | Activées | Deuxième passe seulement si aucune correspondance stricte n’est trouvée. |
| Distance étendue | 16 bits | Tolérance des pistes prudentes. Au moins aussi élevée que le seuil strict. |
| Distance moyenne étendue | 13 bits | Limite moyenne des correspondances prudentes. Bornée au seuil étendu. |
| Correspondances minimum | 3 | Captures strictes ; les pistes prudentes exigent au moins 4 captures dont 2 fortes. |
| Tolérance de décalage | 0,30 s | Captures : marge autour d’un décalage temporel constant. |
| Durée commune minimum | 8 s | Les pistes prudentes exigent au moins 12 s. |
| Couverture minimum | 0 % | Désactivée ; filtre les simples passages, sur la durée du plus court. |
| Exclusion de fin | 10 % | Filtre les simples passages situés entièrement dans la zone finale de l’une ou l’autre vidéo. 0 désactive. |

Les captures votent pour des décalages arrondis au quart de seconde ; les 20 meilleurs sont examinés. L’ordre temporel doit être conservé. Une coupe de 15 s au début correspond à un décalage B−A de −15 s, et non à une comparaison aux mêmes timecodes.

Le comparateur dense recherche des candidats par bandes de 16 bits, avec sondage des bandes différant d’un bit, puis examine les 12 meilleurs décalages. Il exige une densité de correspondances d’au moins 65 %, des images suffisamment variées, et au moins 5 images en approfondi (3 en scènes, réparties sur au moins 3 fenêtres temporelles). Les séquences constituées uniquement d’une image fixe sont rejetées visuellement.

## Plages, pourcentages et scores

La plage rapide va du premier au dernier point compatible avec le décalage médian. Sa durée C est bornée aux durées restantes des deux vidéos. **Elle ne prouve pas la continuité entre les captures.** En mode dense, C vaut dernier point − premier point + pas (1 s en approfondi, 4 s en scènes), borné aux durées restantes. Les ruptures dépassant 2,1 fois le pas séparent les plages ; le meilleur alignement est retenu. Il ne s’agit pas de points de montage précis ni d’un inventaire exhaustif de tous les passages.

Couverture A = `100 × C / durée A` ; couverture B = `100 × C / durée B`. Le filtre minimum utilise le maximum des deux, donc la couverture du **plus court**. Un extrait de 30 s entièrement retrouvé dans un film de 300 s couvre respectivement 100 % et 10 %. Les inclusions ne sont pas soumises aux filtres de couverture et de fin, conformément à l’outil fourni.

Catégories indicatives, reprenant les seuils de l’outil :

| Catégorie | Captures | Scènes / approfondi |
| --- | --- | --- |
| Doublon visuel complet | Couverture des deux ≥ 75 % | Couverture des deux ≥ 85 % |
| Inclusion | Sinon, couverture du plus court ≥ 70 % | Sinon, couverture du plus court ≥ 80 % |
| Segments communs | Autres liens admissibles | Autres liens admissibles |

Une inclusion est nommée **Version raccourcie** si la durée du plus court représente au moins la moitié du plus long, sinon **Extrait inclus**. « Complet » est une catégorie heuristique, pas une preuve d’identité intégrale. Seul le libellé **Copie identique (SHA-256)** indique une identité binaire vérifiée.

Score des captures : `55 + 25 × (1 − distance moyenne / 12) + 12 × proportion de captures correspondantes`, arrondi et plafonné à 92 (75 pour une piste prudente). Score dense : `100 × (0,65 × (1 − distance moyenne / 32) + 0,20 × densité + 0,15 × min(1, nombre de correspondances / 8))`, arrondi et plafonné à 99. Les copies SHA-256 reçoivent 100. Ces scores ne sont pas des probabilités.

Le filtre de fin écarte uniquement un **simple passage** dont le début est situé au-delà de `durée × (1 − pourcentage / 100)` dans au moins l’une des deux vidéos. Il peut donc aussi cacher un passage légitime en fin de film. Il ne protège pas contre un générique situé hors de cette zone ou classé comme inclusion.

## Cache, renommage et corbeille

Le cache persistant est dans `duplicates`, sous les données utilisateur Electron : normalement `~/Library/Application Support/Massive/duplicates` sur macOS. Le dossier exact des données dépend du lancement et du nom d’application Electron. Les miniatures JPEG utilisent l’extension `.thumb`. Aucun cache n’est écrit dans les dossiers vidéo.

La validité est vérifiée par volume, inode, taille, date de modification et date de changement. Le mode et les réglages d’extraction distinguent les caches ; changer les seuils de comparaison ne force pas de nouveau décodage. Les signatures 2.2.x sont incompatibles : elles sont recalculées une fois, sans purge générale des caches. Les métadonnées du CSV restent partagées en mémoire et sont réinspectées si le fichier change. Elles disparaissent en quittant l’application.

Renommer directement le titre préserve l’extension. Les collisions ajoutent `(2)`, `(3)`, etc. Le renommage exclusif par lien physique préserve l’inode, les dates de création/modification et les attributs Finder ; si le volume refuse cette opération, elle échoue sans écrasement. Les résultats et caches sont actualisés.

**Corbeille** utilise `shell.trashItem`, sans confirmation supplémentaire, sans suppression définitive et sans décision automatique. Un fichier modifié depuis l’analyse doit être réanalysé avant ces actions. Le bouton ↗ révèle le fichier dans le Finder (Explorateur sous Windows).

## Limites et validation

Les captures ciblées peuvent manquer un extrait situé entre leurs repères ; utilisez les scènes ou l’approfondi. Les changements de vitesse, rotations non déclarées, gros recadrages, incrustations, montages réordonnés et motifs répétitifs restent difficiles. Des couleurs différentes avec une structure identique peuvent se ressembler en niveaux de gris. L’index dense peut manquer certaines empreintes pourtant proches. Aucun modèle distant ni comparaison audio n’intervient.

Les paires sont comparées séquentiellement dans le Worker ; leur nombre croît quadratiquement. Les extractions sont parallèles, les signatures restent en mémoire. De grandes vidéothèques demandent du temps et de la RAM. Les points intermédiaires ne sont pas tous vérifiés, même en approfondi. Contrôlez les aperçus avant de jeter une version utile.

Les tests génèrent de vraies vidéos FFmpeg : copies, réencodage, résolution différente, coupe de 15 s, extrait inclus, ratios 4:3/16:9, portrait, recadrage décentré, bandes noires et générique commun. Ils couvrent également les copies noires, les seuils prudents, le cache, l’annulation/reprise, le renommage et une corbeille simulée. L’interface est testée avec un pont Electron simulé. La compilation, la corbeille native et les attributs Finder nécessitent une vérification sur macOS.

## Revue des résultats (2.3.1)

Les informations égales à celles de la carte de gauche passent à 30 % d’opacité sur les autres cartes. Les différences restent à pleine opacité. Les boutons Corbeille de droite sont jaunes. Les vignettes sont des images couleur séparées des empreintes techniques ; elles sont migrées sans recalcul des signatures.

Play sur l’une des deux vidéos lance la paire au début de sa plage commune, à ses deux timecodes respectifs. Pause arrête les deux ; un nouveau Play repart de la plage commune. Pour un groupe plus grand, la paire directement liée au meilleur score est choisie. Les chargements indépendants des lecteurs peuvent provoquer un léger décalage : la lecture n’est pas garantie à l’image près.

## Corbeille réactive (2.3.2)

La carte choisie disparaît immédiatement, tandis que le déplacement natif se termine en arrière-plan. Plusieurs clics sont possibles : les déplacements sont traités dans l’ordre. En cas d’échec, seule la carte concernée réapparaît et l’erreur est inscrite au journal. Le groupe d’origine reste visible tant qu’au moins deux membres subsistent, même si le membre retiré constituait leur lien indirect. Dans ce cas, aucun score ni correspondance directe n’est inventé. Les groupes sont conservés dans la session enregistrée.

## Doublons image (2.4.0)

Le scan analyse les images fixes de la liste. Les orientations EXIF sont appliquées, les couleurs normalisées en sRGB et la transparence composée sur fond blanc pour la comparaison. Les miniatures couleur restent en `.thumb`. La revue conserve les fonctions de renommage, Finder, opacité comparative et corbeille immédiate.

Les copies binaires sont vérifiées par SHA-256. Les autres images sont comparées à partir d’un pHash de l’image entière en luminance (96 × 96), doublé d’une comparaison couleur RGB réduite à 32 × 32. Distance maximale par défaut : 10 bits ; écart couleur moyen absolu maximal : 0,12 sur l’échelle 0–1. Les deux seuils sont réglables. Le ratio doit rester proche (écart logarithmique ≤ 0,05, soit environ 5 %). Le score heuristique vaut `100 × (1 − distance/126 − écart_couleur/2)`, arrondi et plafonné à 99 ; l’identité binaire vaut 100.

Cela cible les mêmes images réenregistrées, compressées ou redimensionnées, sans garantir les recadrages, miroirs ou retouches fortes. Les surfaces uniformes insuffisamment informatives ne sont pas rapprochées visuellement ; une copie binaire peut l’être. Deux images qui diffèrent seulement dans leur transparence peuvent sembler identiques sur fond blanc : vérifier avant de jeter. Les images animées et multipages sont signalées comme non prises en charge, sans comparer silencieusement leur première page.

Les réglages temporels et de générique ne concernent que les vidéos. Pour les images, Scan rapide et Analyse approfondie utilisent la même comparaison fixe, sans plages temporelles. Le cache est invalidé si l’identité disque change ; changer les seuils réutilise les signatures.
