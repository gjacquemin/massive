const fs = require("fs");
const path = require("path");
const chalk = require("chalk");
const {execSync} = require("child_process");
const fileutils = require("./fileutils");
const tools = require("./tools");

module.exports = {
    //Prépare le traitement d'un chemin ou d'une video
    run: function(pathToProcess, actions) {
        let videoProcessModule = this;
        tools.log(chalk.green(`Traitement de ${pathToProcess}`));

        //Options
        actions.needsCopy = (!actions.concatenate) && (!actions.split) && (!actions.thumbnail);
        actions.suffix = (actions.concatenate) ? " concat" : "";

        //Consolide les arguments et lance le processuss si tout est OK
        if(actions.trim) {
            tools.log(chalk.green(`\tTrim de ${actions.trim} sur ${pathToProcess}`));

            //Analyse les arguments
            let secondsParse = {start: -1, end: -1}, secondsSplit = actions.trim.split(":");
            if(secondsSplit.length == 2) {
                secondsParse.start = parseFloat(secondsSplit[0]);
                secondsParse.end = parseFloat(secondsSplit[1]);
                if(isNaN(secondsParse.start))    secondsParse.start = -1;
                if(isNaN(secondsParse.end))      secondsParse.end = -1;
            }
            actions.trim = secondsParse;

            //Action à réaliser : -1 = ask
            if(actions.trim.start < 0)
                actions.trim.start = fileutils.ask("\tDébut du trim : ");
            if(actions.trim.end < 0)
                actions.trim.end = fileutils.ask("\tFin du trim : ");
        }

        //Go
        videoProcessModule.process(pathToProcess, actions);
    },

    //Exécute le traitement avec des arguments consolidés
    process: function(pathToProcess, actions) {
        //Parcours les fichiers
        fileutils.browseDir(pathToProcess, false, function(fileInfo) {
            actions.files = {src: fileutils.getInfos(fileInfo.filePath, {fast: false}) };
            actions.trashFiles = [];
            actions.exec = [];
            delete actions.process;

            //Vidéos uniquement
            if(tools.isVideo(actions.files.src)) {
                //Si conversion, alors on oublie les fichiers non vidéo ou déjà MP4 (sauf si force)
                if(actions.convert) {
                    if(!((tools.hasVideoMetadata(actions.files.src)) && ((!tools.isVideoMP4(actions.files.src)) || (actions.force))))
                        return;
                }


                //Créé les fichiers temporaires
                //actions.files.tmp = actions.files.src.constructNewFile(".mp4", "_tmp");
                actions.files.dst = actions.files.src.constructNewFile((actions.thumbnail)?(".jpg"):(".mp4"), actions.suffix);
                actions.files.dsts = [actions.files.dst];
                if(actions.needsCopy) {
                    actions.files.srcBasename = actions.files.src.basename.fullname;
                    actions.files.src = actions.files.src.rename(actions.files.src.basename.fullname + "_old");
                }
                actions.copy = (actions.files.src.extname != actions.files.dst.extname) ? "" : "-c:a copy -c:v copy";
                
                //Lignes de commandes ffmpeg
                if(actions.trim) {
                    let autoTrimParts = actions.files.src.basename.fullname.split("#");
                    if(autoTrimParts.length > 2) {
                        actions.trim.autodetect = {chunk: autoTrimParts[1]};
                        actions.trim.start = fileutils.strToSecs(actions.trim.autodetect.chunk.replaceAll("-", ":"));
                    }

                    tools.log(chalk.green(`\tTrim de ${JSON.stringify(actions.trim)} sur la vidéo ${actions.files.src.basename.fullname}`));

                    //Action à réaliser
                    actions.process = function (callback) {
                        //Autres arguments
                        this.trim.duration = this.files.src.video.duration.ms / 1000 - this.trim.start - this.trim.end;

                        //Commande
                        this.exec = [`-n -ss ${this.trim.start} -t ${this.trim.duration} -i "${this.files.src.filePath}" ${this.copy} "${this.files.dst.filePath}"`];

                        //Retour
                        if(callback)
                            callback.call(this);
                    }
                }
                else if(actions.concatenate) {
                    if(fileInfo.index == 0) {
                        actions.concatFiles = "";
                        actions.concatFile = path.join(actions.files.dst.dirname, "concat.txt");
                        fileInfo.files.forEach(file => {
                            let filePath = path.join(fileInfo.dirPath, file);
                            actions.concatFiles += "file '" + filePath + "'\n";
                            actions.trashFiles.push(filePath);
                        });
                        fs.writeFileSync(actions.concatFile, actions.concatFiles.trim());
                        tools.log(chalk.green(`\tConcaténation des videos vers ${actions.files.dst.basename.fullname} avec le fichier ${actions.concatFile}`));

                        //Action à réaliser
                        actions.process = function (callback) {
                            //Commande
                            actions.exec = [`-y -safe 0 -f concat -i "${actions.concatFile}" -c copy "${this.files.dst.filePath}"`];

                            //Fichier temporaire à supprimer
                            this.trashFiles.push(actions.concatFile);

                            //Retour
                            if(callback)
                                callback.call(this);
                        }
                    }
                }
                else if(actions.thumbnail) {
                    tools.log(chalk.green(`\tMise à jour de la vignette de ${actions.files.src.basename.fullname}`));
                    
                    //Action à réaliser
                    actions.process = function (callback) {
                        //Commande
                        this.exec = [
                            `-n -ss 00:00:01 -i "${this.files.src.filePath}" -frames:v 1 "${this.files.dst.filePath}"`,
                            `magick "${this.files.dst.filePath}" -crop 50%x100%+0+0 "${this.files.dst.filePath}"`,
                            `seticon.sh "${this.files.dst.filePath}" "${this.files.src.filePath}"`
                        ];
                        if(!actions.keep) 
                            this.trashFiles.push(this.files.dst.filePath);

                        // TODO GRID
                        // ffmpeg-progress-yield ffmpeg -n -i "$fileSrc" -frames 1 -vf "select='gt(scene,0.4)',scale=160:90,tile=4x3" "$fileDst"

                        //Retour
                        if(callback)
                            callback.call(this);
                    }
                }
                else if(actions.convert) {
                    tools.log(chalk.green(`\tConversion de la vidéo ${actions.files.src.basename.fullname}`));
                    
                    //Action à réaliser
                    actions.process = function (callback) {
                        //Commande
                        this.exec = [`-n -i "${this.files.src.filePath}" "${this.files.dst.filePath}"`];
                        
                        //Retour
                        if(callback)
                            callback.call(this);
                    }
                }
                else if(actions.resample) {
                    tools.log(chalk.green(`\tResample en ${actions.resample}p de ${actions.files.src.filePath}`));
                    
                    //Action à réaliser
                    actions.process = function (callback) {
                        //Commande
                        this.exec = [`-n -i "${this.files.src.filePath}" -vf "scale=${this.resample}" "${this.files.dst.filePath}"`];

                        //Retour
                        if(callback)
                            callback.call(this);
                    }
                }
                else if(actions.aspect) {
                    tools.log(chalk.green(`\tChangement de ratio en ${actions.aspect} de ${actions.files.src.filePath}`));
                    
                    //Action à réaliser
                    actions.process = function (callback) {
                        //Commande
                        this.exec = [`-n -i "${this.files.src.filePath}" -aspect ${this.aspect} "${this.files.dst.filePath}"`];

                        //Retour
                        if(callback)
                            callback.call(this);
                    }
                }
                else if(actions.split) {
                    tools.log(chalk.green(`\tSéparation en tronçons ${actions.split} de ${actions.files.src.filePath}`));

                    //Automatique
                    if(actions.split != "auto") {
                        let cue = 0, prevCue = 0, cues = [], chapterIndex = 1;
                        actions.files.src.video.chapters = [];
                        do {
                            cue = fileutils.ask(`\tCue #${chapterIndex++} : `);
                            if(cue > 0) {
                                actions.files.src.video.chapters.push({
                                    start: prevCue,
                                    end: cue
                                });
                                prevCue = cue;
                            }
                        }
                        while(cue > 0);
                    }
                    actions.files.src.consolidateChapters();

                    //Actions à réaliser
                    actions.process = function (callback) {
                        //Découpage en chapitres
                        chapterIndex = 1;
                        actions.files.src.video.chapters.forEach(chapter => {
                            actions.files.dst = actions.files.src.constructNewFile(".mp4", "_" + (chapterIndex++));
                            actions.files.dsts.push(actions.files.dst);
                            actions.exec.push(`-n -ss "${chapter.start}" -to "${chapter.end}"  -i "${this.files.src.filePath}" -c copy -map 0 -map_chapters -1 "${this.files.dst.filePath}"`);
                        });

                        //Détection de noirs auto
                        if(actions.split == "auto")
                            actions.exec.push(`ffmpeg-black-split -d 0.2 -e "mp4" --progress "${this.files.src.filePath}"`);

                        //Retour
                        if(callback)
                            callback.call(this);
                    }
                }

                else if(actions.metadata) {
                    tools.log(chalk.green(`\tSuppresion des metadata de ${actions.files.src.filePath}`));
                    tools.fulllog(actions.metadata);
                }

                //Exécute la ligne de commande
                if(actions.process) {
                    actions.process(function() {
                        if(this.exec.length) {
                            this.exec.forEach(command => {
                                try {
                                    if(command.startsWith("-"))
                                        command = "ffmpeg-progress-yield ffmpeg " + command;
                                    tools.log(chalk.gray(`\tExécution de ${command}`));
                                    execSync(command, {stdio: 'inherit'});
                                    tools.log(chalk.greenBright(`\tTraitement terminé de ${this.files.src.filePath}`));
                                }
                                catch(error) {
                                    tools.log(chalk.redBright(`\tErreur durant le traitement de ${this.files.src.filePath} : ${error}`));
                                }
                            });

                            //Remet les metadatas d'origine
                            this.files.dsts.forEach(file => {
                                file.applyMetadata();
                            });

                            //Supprime le fichier source
                            if(this.trash)
                                this.trashFiles.push(this.files.src.filePath);
                            else if(actions.files.srcBasename)
                                this.files.src.rename(this.files.srcBasename);

                            //Supprime les fichiers temporaires
                            this.trashFiles.forEach(filePath => {
                                if(tools.trash(filePath))
                                    tools.log(chalk.gray(`\tSuppression de ${filePath}`));
                            });
                        }
                    });
                }
            }
        });
    }
};