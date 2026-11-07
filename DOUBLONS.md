# Recherche de doublons — Massive 2.2.0

## Utilisation

Ouvrez **Doublons**, choisissez un **DOSSIER À ANALYSER**, puis lancez le scan rapide. Le parcours inclut les sous-dossiers, ignore les entrées cachées et les liens symboliques, comme l’import standard. Les fichiers non vidéo sont ignorés ; les fichiers illisibles figurent dans le journal et dans les erreurs. La sélection de fichiers des autres traitements est conservée.

Les résultats arrivent progressivement et sont triés par un indice de priorité combinant similarité et couverture. Dans chaque groupe, la première carte est le fichier le plus volumineux, puis, à taille égale, celui au débit le plus élevé, puis le plus récemment modifié. Ce classement ne garantit pas la meilleure qualité perceptuelle.

Un groupe est une composante de correspondances : A peut ressembler à B et B à C sans que A ressemble à C. Chaque lien est donc détaillé sous les lecteurs ; ne concluez pas que tout le groupe est interchangeable.

L’analyse approfondie est manuelle et porte sur tout le dossier, y compris les fichiers pour lesquels le scan rapide n’a trouvé aucun lien. Elle remplace les résultats affichés avec une mesure plus dense. Annulez avec le bouton commun du pied de fenêtre. Relancez le même mode pour réutiliser les fichiers terminés. Une extraction interrompue est recalculée ; les fichiers terminés ne le sont pas. Les comparaisons sont recalculées depuis les signatures, ce qui permet de modifier les seuils sans redécoder les vidéos.

## Images analysées

- **Rapide** : première image, changements de scène de score FFmpeg supérieur à 0,22, espacés d’au moins 0,5 seconde, plus une image de secours après 8 secondes sans sélection. Le décodage parcourt tout le film : « rapide » réduit surtout le nombre de signatures et de comparaisons, pas nécessairement le coût de lecture.
- **Approfondi** : filtre `fps=1`, soit une image par seconde.
- Les images sont réduites à 160 × 120 en luminance. Les lignes/colonnes de bord contenant au moins 97 % de pixels inférieurs à 24/255 sont retirées, dans une limite de 35 % par côté.
- Le contenu est étiré en 32 × 32 pour neutraliser la résolution et les changements de proportions. Cinq vues sont comparées : entière, centre horizontal à 75 % et 56,25 %, centre vertical à 75 % et 56,25 %. Cela tolère aussi certains recadrages centrés.
- Chaque vue produit un hash perceptuel DCT de 64 bits (bit continu neutralisé) et une grille 8 × 8 de luminance centrée/réduite. Les vues d’écart-type inférieur à 10/255 sont ignorées : elles apportent trop peu d’information.

## Alignement et réglages

| Réglage                          | Défaut         | Effet                                                                                                                                     |
| -------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Changement de scène              | 0,22           | Plus bas : davantage d’images dans le scan rapide. Change le cache rapide.                                                                |
| Distance visuelle maximale       | 10 bits sur 64 | Distance de Hamming entre hashes. Plus bas : plus strict.                                                                                 |
| Écart de luminance normalisée    | 0,22           | Écart moyen absolu de la grille, divisée par 64 après quantification à 32 unités par écart-type. Plus bas : plus strict.                  |
| Couverture minimum du plus court | 0 %            | Désactivé. À 20 %, exige une durée commune estimée d’au moins 20 % de la vidéo la plus courte.                                            |
| Exclusion de fin                 | 10 %           | Écarte un alignement si tous ses points correspondants sont dans les 10 derniers pour cent des deux vidéos. 0 désactive cette règle.      |
| Durée commune minimum            | 3 s            | Rejette les alignements dont les plages estimées totalisent moins de 3 s. Il faut aussi au moins trois images correspondantes distinctes. |
| Tâches parallèles                | 4              | Nombre d’analyses FFmpeg simultanées, réglable dans la barre commune.                                                                     |

L’index utilise les octets du hash pour trouver des candidats partageant au moins un octet au même emplacement. Les candidats doivent satisfaire **les deux** seuils, sur au moins une paire de vues. Ils votent pour le décalage `temps B − temps A`, arrondi à la seconde. Les douze décalages recueillant le plus de votes sont examinés, avec une tolérance de 0,8 seconde et au plus un correspondant par image de chaque vidéo. L’alignement retenu maximise la durée commune estimée, parmi ceux qui respectent les filtres.

Une coupe de quinze secondes au début donne donc un décalage proche de −15 s lorsque A est l’original et B la version coupée. Les vidéos ne sont pas comparées seulement aux mêmes timecodes. La vitesse de lecture est supposée identique.

## Plages, pourcentages et catégories

Autour de chaque point retenu, l’intervalle estimé couvre ±0,5 s en approfondi et ±4 s en rapide. Les intervalles sont bornés aux durées des deux vidéos, puis fusionnés lorsqu’ils se touchent. Les trous restent des plages séparées. Leur somme donne la durée commune C, sans double comptage.

- Couverture A = `100 × C / durée A`.
- Couverture B = `100 × C / durée B`.
- Le filtre minimum utilise `max(couverture A, couverture B)`, soit la couverture du **plus court**.

Exemple : un extrait de 30 s retrouvé entièrement dans un film de 300 s a une couverture de 100 % pour l’extrait et de 10 % pour le film. Il passe le seuil de 20 %. Le seuil de 0 % n’impose aucune proportion, mais les minima de trois images et de durée commune s’appliquent toujours.

Les catégories sont indicatives :

- **Doublon visuel complet** : au moins 90 % des deux vidéos couverts.
- **Version raccourcie** : au moins 90 % du plus court couvert et sa durée représente au moins la moitié du plus long.
- **Extrait inclus** : au moins 90 % du plus court couvert et sa durée représente moins de la moitié du plus long.
- **Segments communs** : les autres liens admissibles.

Pour le tri, chaque lien reçoit un indice de priorité : `0,6 × score visuel + 0,4 × min(couverture A, couverture B)`. Le groupe utilise le meilleur indice de ses liens. Cela place généralement les doublons complets devant les petits segments communs. Cet indice est heuristique, non probabiliste.

Le score affiché est `100 × (1 − distance de Hamming moyenne / 64)` sur les images retenues, arrondi. C’est un score visuel, **pas une probabilité** ni une vérification binaire. Un générique partagé peut avoir un score très élevé. Le filtre de fin est appliqué sur les points réellement observés, avant l’élargissement des plages ; il ne retire pas les génériques communs situés hors de la zone finale des deux vidéos.

## Cache et fichiers

Les signatures JSON versionnées, la dernière session et les miniatures `.thumb` sont dans le sous-dossier `duplicates` des données utilisateur Electron de Massive. Un dossier à analyser qui contient ce cache est refusé. Aucun fichier de cache n’est écrit dans les dossiers vidéo.

Les clés de validité comprennent le volume, l’inode, la taille, la date de modification et la date de changement. Les métadonnées sont aussi partagées en mémoire avec l’import et le CSV. Toute différence invalide l’entrée. Un remplacement qui conserve artificiellement toutes ces valeurs ne peut pas être détecté par cette vérification ; aucun hash intégral systématique n’est calculé.

Renommer : édition du titre puis Entrée ou sortie du champ. L’extension source est conservée, une collision ajoute `(2)`, `(3)`, etc. Le nom est publié exclusivement par lien physique, puis l’ancien nom retiré : pas d’écrasement. Si le volume refuse les liens physiques, l’opération échoue sans renommer. Le fichier garde son inode, ses dates de création/modification et ses attributs Finder. Les résultats et signatures sont mis à jour.

Corbeille : appel à `shell.trashItem` via la gestion native existante, aucune suppression définitive ni déplacement manuel vers un dossier Trash. Les résultats et entrées de cache du fichier sont retirés. Pas de confirmation supplémentaire, pas de choix automatique. Un fichier modifié depuis le scan est refusé par ces actions jusqu’à une nouvelle analyse.

Les analyses abandonnées d’anciens fichiers peuvent laisser des miniatures ou signatures inutilisées. Il est possible de supprimer le sous-dossier `duplicates` lorsque Massive est fermé pour repartir de zéro ; cela n’affecte aucun média. Le cache de métadonnées CSV en mémoire disparaît à la fermeture de l’application.

## Limites et validation

Cette version utilise une comparaison perceptuelle classique, sans modèle distant et sans analyse audio. Elle peut manquer un extrait très bref entre deux échantillons, les images presque uniformes, des changements de vitesse, rotations, montages réordonnés, surimpressions importantes ou recadrages non centrés. Les changements de ratio par étirement ou bandes sont mieux tolérés qu’un portrait obtenu en recadrant fortement un paysage. Les grilles et hashes de luminance ne distinguent pas toujours des contenus de couleurs différentes mais de structure identique.

Les plages rapides sont approximatives et peuvent surestimer la couverture entre des images éloignées. Même les plages approfondies ne sont pas des points de montage exacts. Vérifiez les lecteurs et utilisez l’approfondi avant de jeter une variante utile. Des motifs répétitifs peuvent créer des liens erronés. L’index par octets peut manquer certaines signatures proches, notamment si les différences se répartissent sur tous les octets.

Les comparaisons sont exécutées dans un Worker pour garder Electron réactif. Le décodage est parallèle ; la file de comparaisons est séquentielle dans ce Worker, et le nombre de paires croît quadratiquement avec le nombre de vidéos. Les signatures restent en mémoire pendant la recherche : les très grosses vidéothèques demandent du temps et de la RAM. Cette version n’est pas un moteur de recherche à l’échelle de millions de fichiers.

`test/duplicates.test.cjs` produit de vraies vidéos de test avec FFmpeg et vérifie : copies, réencodage réduit, coupe de 15 s, extrait, étirement 4:3/16:9 et portrait, bandes noires, générique final seul, pourcentages, scan rapide, interruption/reprise, réutilisation du cache, collision de nom, dates préservées, corbeille injectée et invalidation du cache de métadonnées. Les tests UI simulent le pont Electron. La corbeille native et les attributs Finder doivent être vérifiés sur macOS ; aucune corbeille réelle n’est touchée par la suite automatique.
