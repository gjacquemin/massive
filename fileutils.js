const fs = require("fs");
const path = require("path");
const chalk = require("chalk");
const {execSync} = require("child_process");
const moment = require("moment"); 
const mathjs = require("mathjs"); 
const readlineSync = require("readline-sync");
const tools = require("./tools");

module.exports = {
    //Recherche récursivement les fichiers d'un dossier
    browseDir: function(dirPath, recurr, callback) {
        let dirStat;
        try {
            dirStat = fs.statSync(dirPath);
        } catch(err) {
            tools.log(chalk.red(`Erreur d'accès à ${dirPath} : ${err}:`));
            return;
        }

        //Vérifie que c'est bien un dossier
        if (dirStat.isDirectory()) {
            let files = fs.readdirSync(dirPath);
            files = files.filter(item => !(/(^|\/)\.[^\/\.]/g).test(item));
            files = files.filter(item => ((path.extname(item) != ".command") && (path.extname(item) != ".savedSearch")))
            
            tools.log(chalk.green(`\tAnalyse du dossier ${dirPath} (${files.length} fichiers)`));
            
            //Parcours les fichiers ou dossiers
            for(let fileIndex = 0; fileIndex < files.length; fileIndex++) {
                let file = files[fileIndex];
                const filePath = path.join(dirPath, file);

                if(fs.existsSync(filePath)) {
                    //Construit tout le chemin et récupère les infos du document
                    const fileStat = fs.statSync(filePath);

                    //Récursivité ou fichier
                    if ((recurr) && (fileStat.isDirectory()))
                        this.browseDir(filePath, recurr, callback);
                    else
                        callback.call(this, {id: fileStat.ino, filePath: filePath, index: fileIndex, dirPath: dirPath, files: files});
                }
            }
        }
        else if(dirStat.isFile())
            callback.call(this, {id: dirStat.ino, filePath: dirPath, index: 0, dirPath: dirPath, files: []});
    },

    //Génère un nom de fichier court à partir des métadonnées
    generateShortFilename: function(file, increment) {
        if(increment == undefined)  increment = 0;
        return (file.basename.category + " " + file.basename.keywords.tags.join(" ") + " " + moment(file.datetimes.modified.datetime).add(increment, 'seconds').format("YYYYMMDD HHmmss")).replaceAll("  ", " ");
    },

    //Créé une copie du fichier avec conservation des métadonnées
    createFileFromFile: function(file) {
        return this.createFile(file);
    },
    createFileFromPath: function(filePath) {
        return this.createFile({filePath: filePath});
    },
    createFile: function(file) {
        let createdFile = JSON.parse(JSON.stringify(file));
        createdFile.fileUtilsModule = this;

        //Change le type des dates
        try {
            createdFile.datetimes.birth.datetime    = new Date(createdFile.datetimes.birth.datetime);
            createdFile.datetimes.modified.datetime = new Date(createdFile.datetimes.modified.datetime);
            createdFile.datetimes.created.datetime  = new Date(createdFile.datetimes.created.datetime);
            createdFile.datetimes.accessed.datetime = new Date(createdFile.datetimes.accessed.datetime);
        }
        catch(err) {}

        //Ajoute les méthodes
        createdFile.getPathInfos = function() {
            //Infos génériques
            this.dirname = path.dirname(this.filePath);
            this.extname = path.extname(this.filePath).toLowerCase();
            this.basename = {fullname: path.basename(this.filePath, this.extname)};
            
            //Sépare les infos du fichier
            let basenameArray = this.basename.fullname.split(" ");
            this.basename.category = basenameArray.shift();
            this.basename.keywords = {
                tags: [],
                random: []
            };
            basenameArray.forEach(element => {
                let elementIsNumber = false;
                elementIsNumber |= tools.isNumber(element);
                if(element.startsWith("v"))
                    elementIsNumber |= tools.isNumber(element.substring(1));

                if(elementIsNumber)
                    this.basename.keywords.random.push(element);
                else
                    this.basename.keywords.tags.push(element);
            });
            this.basename.keywords.birthtime = [this.basename.keywords.random.shift(), this.basename.keywords.random.shift()];
            this.basename.keywords.salt = this.basename.keywords.random.shift();
            delete this.basename.keywords.random;

            //Vérifie que le fichier existe pour la suite des infos
            if(fs.existsSync(this.filePath)) {
                //Met à jour le filestat
                this.fileStat = fs.statSync(this.filePath);

                //Taille
                this.size = {
                    bytes: this.fileStat.size,
                    readable: tools.humanFileSize(this.fileStat.size)
                };
                this.id = this.fileStat.ino;
            }
            return this.basename;
        };

        //Extrait les dates du fichier
        createdFile.getDatesInfos = function() {
            //Dates
            this.datetimes = {};
            this.datetimes.birth = {
                datetime: this.fileStat.birthtime,
                ms: this.fileStat.birthtimeMs
            };
            this.datetimes.modified = {
                datetime: this.fileStat.mtime,
                ms: this.fileStat.mtimeMs
            };
            this.datetimes.created = {
                datetime: this.fileStat.ctime,
                ms: this.fileStat.ctimeMs
            };
            this.datetimes.accessed = {
                datetime: this.fileStat.atime,
                ms: this.fileStat.atimeMs
            };
            return this.datetimes;
        };

        //Extrait les metadonnées vidéo du fichier
        createdFile.getVideoInfos = function() {
            try {
                let durationMs = parseFloat(execSync(`ffprobe -v error -show_entries format=duration -of csv=p=0 "${this.filePath}"`).toString().trim()) * 1000;
                this.video = { duration: {
                    ms: durationMs,
                    readable: tools.parseMillisecondsIntoReadableTime(durationMs)
                }};

                //Taille de la vidéo
                this.video.size = execSync(`ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=s=x:p=0 "${this.filePath}"`).toString().trim().split("x");
                this.video.size = {
                    width:  parseInt(this.video.size[0], 10),
                    height: parseInt(this.video.size[1], 10)
                };
                this.video.size.orientation = (this.video.size.width > this.video.size.height) ? ("landscape") : ("portrait");
                this.video.size.quality = Math.min(this.video.size.width, this.video.size.height);
            }
            catch(err) {
                tools.log(chalk.red(`Erreur durée/dimensions sur ${this.filePath} : ${err}:`));
            }
            return this.video;
        },

        //Détecte les chapitres ou les noirs dans une video
        createdFile.getChapters = function() {
            try {
                //Chapitres
                this.video.chapters = [];
                let chapters = execSync(`ffprobe -hide_banner -loglevel error -print_format csv -show_chapters "${this.filePath}" | cut -d ',' -f '5,7'`).toString().trim().split("\n");
                chapters.forEach(chapter => {
                    let chapterInfos = chapter.split(",");
                    if(chapterInfos.length == 2)
                        this.video.chapters.push({start: parseFloat(chapterInfos[0]), end: parseFloat(chapterInfos[1])});
                })
            }
            catch(err) {
                tools.log(chalk.red(`Erreur chapitres sur ${this.filePath} : ${err}:`));
            }
            return this.video;
        },

        //Ajoute les tronçons manquants de chapitrages
        createdFile.consolidateChapters = function() {
            if(this.video.chapters.length) {                
                //Début manquant
                if(this.video.chapters[0] > 0) {
                    this.video.chapters.unshift({
                        start: 0,
                        end: this.video.chapters[0].start
                    });
                }
                
                //Fin manquante
                if(this.video.chapters[this.video.chapters.length-1] != this.video.duration.ms) {
                    this.video.chapters.push({
                        start: this.video.chapters[this.video.chapters.length-1].end,
                        end: this.video.duration.ms
                    });
                }
            }
        }
        

        //Renomme le fichier
        createdFile.rename = function(newBasename) {
            let newFilePath = this.dirname + "/" + newBasename + this.extname;
            if(!fs.existsSync(newFilePath)) {
                fs.renameSync(this.filePath, newFilePath);
                this.filePath = newFilePath;
                this.applyMetadata();
                this.getPathInfos();
            }
            return this;
        };
        
        //Extrait les tags d'un fichier
        createdFile.getTags = function() {
            this.tags = [];
            try {
                let tagsStr = execSync(`tag --no-name "${this.filePath}"`).toString().trim();
                if(tagsStr.length > 0)
                    this.tags = tagsStr.split(",");
            }
            catch(err) {
                tools.log(chalk.red(`Erreur tag sur ${this.filePath} : ${err}:`));
            }
        };

        //Fixe les tags d'un fichier
        createdFile.setTags = function(tags) {
            if(tags != undefined)
                this.tags = tags;
            if(this.tags.length) {
                let tagsStr = this.tags.join(",");
                try {
                    tools.log(chalk.gray(`\tTaggage de ${this.filePath} avec ${tagsStr}`));
                    execSync(`tag --add "${tagsStr}" "${this.filePath}"`).toString().trim();
                }
                catch(err) {
                    tools.log(chalk.red(`\tErreur tag sur ${this.filePath} : ${err}:`));
                }
            }
        };

        //Applique les métadonnées
        createdFile.applyMetadata = function() {
            try {
                fs.utimesSync(this.filePath, this.datetimes.modified.datetime, this.datetimes.modified.datetime);
            }
            catch(err) {
                tools.log(chalk.red(`\tErreur de changement de date sur ${this.filePath} : ${err}:`));
            }
            this.setTags();
        };

        //Construit un nouveau fichier à partir de celui-ci
        createdFile.constructNewFile = function(newExtname, suffix) {
            let newFile = this.fileUtilsModule.createFileFromFile(this);
            if(suffix == undefined)  suffix = "";
            newFile.extname = newExtname;
            newFile.basename.fullname = newFile.basename.fullname.split("#").at(-1);
            newFile.filePath = newFile.dirname + "/" + newFile.basename.fullname + suffix + newFile.extname;
            newFile.getPathInfos();
            delete newFile.video;
            delete newFile.size;
            delete newFile.id;
            return newFile;
        }

        //Initialise les infos du chemin
        createdFile.getPathInfos();
        return createdFile;
    },

    //Extrait les informations du fichier et construit la classe de fichier
    getInfos: function(filePath, options) {
        let file = this.createFileFromPath(filePath);

        //Go
        if(options == undefined)
            options = {fast: false};
        file.fileStat = fs.statSync(file.filePath);
        if(file.fileStat.isDirectory())
            return file;

        //Ok, on analyse
        tools.log(chalk.green(`\tAnalyse de ${file.filePath}`), true);

        //Dates
        file.getDatesInfos();
        if(!options.fast) {
            file.getVideoInfos();
            file.getChapters();
        }
        file.getPathInfos();
        file.getTags();

        return file;
    },

    //Compare la version en cache et la version actuelle du fichier
    isOutdatedWithCache: function(file) {
        //Fichier supprimé
        if(!fs.existsSync(file.filePath))
            return true;

        //Met à jour le stat
        file.fileStat = fs.statSync(file.filePath);
        
        //Tailles différente
        if(file.fileStat.size != file.size.bytes)
            return true;

        //Même fichier
        return false;        
    },

    //Demande une variable à l'utilisateur
    ask: function(question, callback) {
        let answer = this.strToSecs(readlineSync.question(question));
        if(callback)
            callback(answer);
        return answer;
    },

    strToSecs: function(value) {
        try {
            if(value.indexOf(":") >= 0) {
                let timeParts = value.split(":");
                if(timeParts.length == 2)
                    value = parseFloat(timeParts[0]) * 60 + parseFloat(timeParts[1]);
                else if(timeParts.length == 3)
                    value = parseFloat(timeParts[0]) * 3600 + parseFloat(timeParts[1]) * 60 + parseFloat(timeParts[2]);
            }
            else {
                value = mathjs.evaluate(value)
            }
        }
        catch(err) {
            value = NaN;
        }
        if(isNaN(value))
            value = 0;
        return value;
    }
};
