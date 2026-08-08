const { program } = require("commander");
const path = require("path");
const repairpath = require("./repairpath");
const quickrename = require("./quickrename");
const videoprocess = require("./videoprocess");
const tools = require("./tools");
const inquirer = require("inquirer");
const chalk = require("chalk");

//Options du programme
let programPath = path.dirname(require.main.filename);
program
.name("massive")
.description("Utilitaire de traitement en masse de vidéos et noms de fichiers")
.version("0.1.0")
.option("-f, --force")

.option("--repair")

.option("--quick")

.option("--video")
.option("--trim <string>")
.option("--concatenate")  
.option("--convert")
.option("--thumbnail")
.option("--resample <string>")
.option("--aspect <string>")
.option("--split <string>")

//.option("--metadata <string>")
.option("-t, --trash")

.argument("<string>", "Chemin du fichier ou du dossier à traiter");
program.parse();

//Analyse les options
let programOptions = program.opts();

//Analyse l'argument
let programArguments = program.args[0].split(programOptions.separator, programOptions.first ? 1 : undefined);

//Options et actions
function parseOptions() {
    programOptions.runningPath = programArguments[0];
    tools.log(programOptions);

    //Go
    if(programOptions.repair) {
        let cache = {
            file: programPath + "/" + programOptions.runningPath.replaceAll("/", "_") + ".json",
            force: programOptions.force==true
        };
        repairpath.run(programOptions.runningPath, cache);
    }
    else if(programOptions.quick) {
        quickrename.run(programOptions.runningPath);
    }
    else if(programOptions.video) {
        let options = {
            force: programOptions.force==true,
            trash: programOptions.trash==true,
            keep:  programOptions.keep==true,
        };
        if(programOptions.trim)
            options.trim = programOptions.trim;
        else if(programOptions.concatenate)
            options.concatenate = true;
        else if(programOptions.convert)
            options.convert = true;
        else if(programOptions.thumbnail)
            options.thumbnail = true;
        else if(programOptions.resample)
            options.resample = programOptions.resample;        
        else if(programOptions.aspect)
            options.aspect = programOptions.aspect;
        else if(programOptions.split)
            options.split = programOptions.split;

        else if(programOptions.metadata)
            options.metadata = programOptions.metadata;
        
        //Force l'action s'il y a une contradiction
        if(programOptions.force)
            options.force = true;
        
        videoprocess.run(programOptions.runningPath, options);
    }
}

//Menu
if(Object.keys(programOptions).length == 0) {
    inquirer.prompt([{
        type: "rawlist",
        name: "programOptions",
        message: "Quelle est l’action à réaliser ?",
        pageSize: 20,
        choices: [
            new inquirer.Separator(),
            {
                value: {video: true, convert: true},
                name: "Convertir"
            },
            {
                value: {video: true, trash: true, trim: true},
                name: "Raccourcir"
            },
            {
                value: {video: true, trash: true, concatenate: true},
                name: "Concaténer"
            },
            {
                value: {video: true, trash: false, split: true},
                name: "Découper en segments"
            },
            {
                value: {video: true, trash: true, aspect: true},
                name: "Changer l'aspect ratio"
            },
            {
                value: {video: true, trash: true, resample: true},
                name: "Redimensionner"
            },
            {
                value: {video: true, trash: false, thumbnail: true},
                name: "Vignettes"
            },
            new inquirer.Separator(),
            {
                value: {quick: true},
                name: "Traiter des noms de fichier (quick)",
            },
            {
                value: {repair: true},
                name: "Réparer les noms de fichier (repair)",
            },
            new inquirer.Separator()
        ]
    }])
    .then((answersOptions) => {
        programOptions = answersOptions.programOptions;
        let flagsChoices = [];

        //Détermine si un flag est nécessaire
        if(programOptions.convert) {
            flagsChoices = [
                {
                    value: {force: true, trash: true},
                    name: "Forcer et supprimer"
                },
                {
                    value: {force: false, trash: true},
                    name: "Ne pas forcer et supprimer"
                },
                new inquirer.Separator(),
                {
                    value: {force: true, trash: false},
                    name: "Forcer et ne pas supprimer"
                },
                {
                    value: {force: false, trash: false},
                    name: "Ne pas forcer et ne pas supprimer"
                }
            ];
        } else if(programOptions.trim) {
            flagsChoices = [
                {
                    value: {trim: "?:0"},
                    name: "Debut"
                },
                {
                    value: {trim: "0:?"},
                    name: "Fin"
                },
            ];
        } else if(programOptions.aspect) {
            flagsChoices = [
                {
                    value: {aspect: "4:3"},
                    name: "Passer en 4/3"
                },
                {
                    value: {aspect: "16:9"},
                    name: "Passer en 16/9"
                },
            ];
        } else if(programOptions.thumbnail) {
            flagsChoices = [
                {
                    value: {keep: false},
                    name: "Supprimer les fichiers vignettes"
                },
                {
                    value: {keep: true},
                    name: "Conserver les fichiers vignettes"
                },
            ];
        } else if(programOptions.resample) {
            flagsChoices = [
                {
                    value: {resample: "-1:'min(1080,ih)'"},
                    name: "FullHD paysage (1080px max. de hauteur)"
                    
                },
                {
                    value: {resample: "'min(1080,iw)':-1"},
                    name: "FullHD portrait (1080px max. de largeur)"
                },
                {
                    value: {resample: "5400:2700"},
                    name: "VR (5400×2700 @2:1)"
                },
                {
                    value: {resample: "4320:2160"},
                    name: "VR (4320×2160 @2:1)"
                }
            ];
        } else if(programOptions.split) {
            flagsChoices = [
                {
                    value: {split: "auto"},
                    name: "Avec détection de noirs"
                },
                {
                    value: {split: true},
                    name: "Segments définis"
                }
            ];
        }


        //Flags
        if(flagsChoices.length) {
            inquirer.prompt([{
                type: "rawlist",
                name: "flags",
                message: "Choisissez une option",
                choices: flagsChoices
            }])
            .then((answersFlags) => {
                if("force"     in answersFlags.flags)   programOptions.force     = (answersFlags.flags.force==true);
                if("trash"     in answersFlags.flags)   programOptions.trash     = (answersFlags.flags.trash==true);
                if("split"     in answersFlags.flags)   programOptions.split     =  answersFlags.flags.split;
                if("keep"      in answersFlags.flags)   programOptions.keep      =  answersFlags.flags.keep;
                if("trim"      in answersFlags.flags)   programOptions.trim      =  answersFlags.flags.trim;
                if("aspect"    in answersFlags.flags)   programOptions.aspect    =  answersFlags.flags.aspect;
                if("resample"  in answersFlags.flags)   programOptions.resample  =  answersFlags.flags.resample;
                if("thumnnail" in answersFlags.flags)   programOptions.thumnnail =  answersFlags.flags.thumnnail;
                
                parseOptions();
            });
        }
        else 
            parseOptions();
    });
}
else
    parseOptions();


/*
TODO
elif [[ $OPTION == AUDIO* ]]; then
				fileDst=${fileSrc%%.*}.mp3

				if [[ $OPTION == *"AUDIOn"* ]]; then
					echo -e "          ${GREEN2}Conversion audio avec normalisation de $fileSrc vers $fileDst${NC}"
					ffmpeg-progress-yield ffmpeg -n -i "$fileSrc" -filter:a "dynaudnorm=p=0.9:s=5"  "$fileDst"
				elif [[ $OPTION == *"AUDIOw"* ]]; then
					ileDst=${fileSrc%%.*}.wav
					echo -e "          ${GREEN2}Conversion audio de $fileSrc vers $fileDst${NC}"
					ffmpeg-progress-yield ffmpeg -n -i "$fileSrc" "$fileDst"
				elif [[ $OPTION == *"AUDIO"* ]]; then
					echo -e "          ${GREEN2}Conversion audio de $fileSrc vers $fileDst${NC}"
					ffmpeg-progress-yield ffmpeg -n -i "$fileSrc" "$fileDst"
				fi
*/