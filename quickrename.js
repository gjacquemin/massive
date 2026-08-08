const fs = require("fs");
const chalk = require("chalk");
const {execSync} = require("child_process");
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
            let current_filepath = file.filePath;
            let current_dirname  = file.dirname + "/";
            let current_extname  = file.extname;
            let current_basename = file.basename.fullname;
            console.log("From\t", current_dirname, current_basename, current_extname);

            //Action sur la date (EXIF)
            let new_date = moment("1984-05-28 00:00:00");
            let command = `exiftool "${current_filepath}" -AllDates="${new_date.format("YYYY:MM:DD HH:mm:ss")}"`
            tools.log(chalk.gray(`\tChangement de date de ${current_basename} avec ${command}`));
            execSync(command, {stdio: 'inherit'});
            fs.utimesSync(current_filepath, new_date.toDate(), new_date.toDate());
            tools.log(chalk.greenBright(`\tTraitement terminé de ${current_basename}`));
            /*
            */

            //Action sur le nom de fichier
            /*
            new_basename = current_basename.split("_");
            if(new_basename.length == 2) {
                new_basename = new_basename[1];
            }
            else
                new_basename = null;

            //et Renomme le fichier
            if(new_dirname == null)  new_dirname  = current_dirname;
            if(new_extname == null)  new_extname  = current_extname;
            if(new_basename == null) new_basename = current_basename;
            console.log("To\t", new_dirname, new_basename, new_extname);
            let current_filepath = current_dirname + current_basename + current_extname, new_filepath = new_dirname + new_basename + new_extname;
            if((current_filepath != new_filepath) && (!fs.existsSync(new_filepath))) {
                console.log("Go\t", current_filepath, "to", new_filepath);
                fs.renameSync(current_filepath, new_filepath);
            }        
            */
        });
    }
};