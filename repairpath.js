const fs = require("fs");
const chalk = require("chalk");
const moment = require("moment"); 
const fileutils = require("./fileutils");
const tools = require("./tools");

module.exports = {
    //Répertorie tous les fichiers et dossier pour trouver les doublons et renomer
    run: function(path, cache) {
        tools.log(chalk.green(`Analyse en cours sur ${path}`));
        tools.log(chalk.magentaBright(`Recherche du cache ${cache.file} (${cache.force})\n\n`));

        //Cache
        cache.data = {};
        if(cache.force == false) {
            try {
                cache.data = JSON.parse(fs.readFileSync(cache.file));
            }
            catch(err) {
                tools.log(chalk.red(`Pas de cache ou cache invalide ${cache.file} : ${err}:`));
            }
        }

        //Fichiers à remettre à jour en cache
        cache.removed = [];
        Object.keys(cache.data).forEach(id => {
            if(fileutils.isOutdatedWithCache(cache.data[id]))
                cache.removed.push(id);
        });
        Object.keys(cache.removed).forEach(id => {
            id = cache.removed[id];
            tools.log(chalk.red(`Retrait du cache de ${id} : ${cache.data[id].filePath}`));
            delete cache.data[id];
        });
        delete cache.removed;

        //Parcours les (nouveaux) fichiers
        fileutils.browseDir(path, true, function(fileInfo) {
            //Récupère les infos du cache ou calcule ses métadonnées
            let file;
            if(cache.data[fileInfo.id])     file = cache.data[fileInfo.id];
            else                            file = fileutils.getInfos(fileInfo.filePath, {fast: false});
            
            //Stocke dans le cache
            if(tools.isVideo(file))
               cache.data[file.id] = file;
        });

        //Savegarde en cache
        fs.writeFileSync(cache.file, JSON.stringify(cache.data));

        //Mise à jour des dates
        Object.keys(cache.data).forEach(id =>  {
            let file = fileutils.createFileFromFile(cache.data[id]);
            let changes = {file: file};
            changes.fromStr = file.datetimes.modified.datetime;
            changes.from = moment(changes.fromStr).toDate();
            changes.toStr = file.basename.keywords.birthtime[0] + " " + file.basename.keywords.birthtime[1];
            changes.to = moment(file.basename.keywords.birthtime[0] + " " + file.basename.keywords.birthtime[1], "YYYYMMDD HHmmss").toDate();

            //Check le nommage
            let fileIsGood = true;
            try {
                if((file.basename.keywords.birthtime[0].length != 8) || (file.basename.keywords.birthtime[1].length != 6) || (!tools.isValidDate(changes.to)))
                    throw new Error("Erreur de nommage");
            }
            catch(err) {
                tools.log(chalk.red(`\tErreur de nommage de ${changes.file.filePath}`));
                fileIsGood = false;
            }

            if(fileIsGood) {
                changes.difference = moment(changes.to).diff(moment(changes.from), 'hours');
                if(changes.difference != 0) {
                    tools.log(chalk.blue(`\tChangement de la date de ${changes.file.basename.fullname}\n\t\tde ${moment(changes.from).format("YYYY-MM-DD HH:mm:ss")}\n\t\tà  ${moment(changes.to).format("YYYY-MM-DD HH:mm:ss")}\n\t(∆ ${changes.difference} heures))`));

                    //Change les dates
                    changes.file.datetimes.modified.datetime = changes.to;
                    changes.file.applyMetadata();

                    //Demande une mise à jour du cache
                    cache.data[file.id] = fileutils.getInfos(changes.file.filePath, {fast: false});
                }
            }
        });

        //Mise à jour des noms en doublon
        let filenames = {};
        Object.keys(cache.data).forEach(id =>  {
            let file = cache.data[id], increment = 0;

            while(increment < 50) {
                let shortname = fileutils.generateShortFilename(file, increment++);
                if(filenames[shortname] == undefined) {
                    filenames[shortname] = file;
                    increment = 9999;
                }
            }
        });
        //Mise à jour des noms
        Object.keys(filenames).forEach(shortname => {
            let file = fileutils.createFileFromFile(filenames[shortname]);

            //Renommage
            let changes = {file: file};
            changes.from = file.basename.fullname;
            changes.to   = shortname;
            
            //Renomme si différent
            if(changes.from != changes.to) {
                tools.log(chalk.blue(`\tChangement de nom de ${changes.file.basename.fullname}\n\t\tde ${changes.from}\n\t\tà  ${changes.to}`));

                //Change les nom
                if(!fs.existsSync(changes.to)) {
                    tools.log(chalk.greenBright(`\tRenommage réussi de ${changes.to}`));
                    changes.file.rename(changes.to);

                    //Demande une mise à jour du cache
                    delete cache.data[file.id];
                    cache.shouldRenew = true;
                }
                else
                    tools.log(chalk.red(`\tImpossible de renommer en raison d'un doublon ${changes.to}`));
            }
         });

        //Savegarde en cache
        fs.writeFileSync(cache.file, JSON.stringify(cache.data));
        tools.log(chalk.magentaBright(`Sauvegarde dans le cache ${cache.file})`), true);
        if(cache.shouldRenew)
            tools.log(chalk.magentaBright(`Relancer le script pour mettre à jour le cache`));
    }
};