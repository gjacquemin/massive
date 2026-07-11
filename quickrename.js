const fs = require("fs");
const chalk = require("chalk");
const moment = require("moment"); 
const fileutils = require("./fileutils");
const tools = require("./tools");

module.exports = {
    //Répertorie tous les fichiers et dossier pour trouver les doublons et renomer
    run: function(path) {
        tools.log(chalk.green(`Analyse en cours sur ${path}`));

        //Parcours les fichiers
        fileutils.browseDir(path, true, function(fileInfo) {
            //Récupère les infos du cache ou calcule ses métadonnées
            let file = fileutils.getInfos(fileInfo.filePath, {fast: true}), new_dirname = null, new_extname = null, new_basename = null;

            //Extrait les infos actuelles
            let current_dirname  = file.dirname + "/";
            let current_extname  = file.extname;
            let current_basename = file.basename.fullname;
            console.log("From\t", current_dirname, current_basename, current_extname);

            //Action sur le nom de fichier
            new_basename = current_basename.split("-");
            if(new_basename.length == 2) {
                new_basename = "Bulletin de paie " + new_basename[1] + " " + new_basename[0];
            }
            else
                new_basename = null;

            //Traite les infos
            if(new_dirname == null)  new_dirname  = current_dirname;
            if(new_extname == null)  new_extname  = current_extname;
            if(new_basename == null) new_basename = current_basename;
            console.log("To\t", new_dirname, new_basename, new_extname);

            //et Renomme le fichier
            if((new_dirname != current_dirname) || (new_extname != current_extname) || (new_basename != current_basename)) {
                fs.renameSync(current_dirname + current_basename + current_extname, new_dirname + new_basename + new_extname);
            }        
        });
    }
};