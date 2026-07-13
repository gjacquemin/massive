#!/bin/bash
#cd "$1"
#-hide_banner -loglevel error

# Debug
PAUSE=false

# Variables générales
MOV_EXTENSIONS=("mp4" "MP4" "wmv" "WMV" "avi" "AVI" "m4v" "M4V" "mkv" "MOV" "mov" "MKV" "mpg" "MPG" "webm" "WEBM" "f4v" "F4V" "flv" "FLV" "vob" "VOB" "MTS" "mts")
PIC_EXTENSIONS=("jfif" "JFIF" "jpg" "JPG" "jpeg" "JPEG")
AUD_EXTENSIONS=("wav" "WAV" "wma" "WMA" "flac" "FLAC" "m4a" "M4A")
MODE="FORMAT"
OPTION="mp4"
TRASH=false
RED='\033[0;31m'
GREEN1='\033[0;32m'
GREEN2='\033[1;32m'
NC='\033[0m' # No Color

# Arguments
for i in "$@"; do
	case $i in
		-a=*|--anamorph=*)
			MODE="ANAMORPH"
			OPTION="${i#*=}"
			shift # past argument=value
			;;
		-s=*|--segments=*)
			MODE="SEGMENTS"
			OPTION="${i#*=}"
			shift # past argument=value
			;;
		-r=*|--resample=*)
			MODE="RESAMPLE"
			OPTION="${i#*=}"
			shift # past argument=value
			;;
		-t=*|--trim=*)
			MODE="TRIM"
			OPTION="${i#*=}"
			shift # past argument=value
			;;
		-t=*|--trimname=*)
			MODE="TRIMNAME"
			OPTION="${i#*=}"
			shift # past argument=value
			;;
		-m=*|--metadata=*)
			MODE="METADATA"
			OPTION="${i#*=}"
			shift # past argument=value
			;;


		-T=*|--trash=*)
			TRASH="${i#*=}"
			shift # past argument=value
			;;

		-*|--*)
			echo "Unknown option $i"
			exit 1
			;;

		*)
			;;
	esac
done
FOLDER=$1
PWD=`pwd`
SCRIPT=$(readlink -f $0)
SCRIPTPATH=`dirname $SCRIPT`


echo -e "${GREEN2}============================================${NC}"
echo -e "${GREEN2}              $MODE = $OPTION${NC}"
echo -e "${GREEN2}============================================${NC}"
echo -e "${GREEN1}Trash \t\t $TRASH${NC}"
echo -e "${GREEN1}Folder \t\t $FOLDER${NC}"
echo -e "${GREEN1}PWD \t\t $PWD${NC}"
echo -e "${GREEN1}SCRIPTPATH \t $SCRIPTPATH${NC}"
echo -e "${GREEN1}SCRIPT \t\t $SCRIPT${NC}"


# Pré-traitements
case $MODE in
	"SEGMENTS")
		case $OPTION in
			"CONCAT")
				# Liste des documents à concacténer
				CONCAT="dummy"
				CONCAT_LIST=()
				if [ -f "concat.txt" ] ; then
					rm concat.txt
				fi
		esac
		;;

	"METADATA")
		# Dossier temporaire
		if ! [ -d "_Thumbnails" ]; then
			mkdir "_Thumbnails"
		fi
		;;
esac




# Post-process une video
postProcess () {
	flag=$1
	fileSrc=$2
	fileTmp=$3
	fileDst=$4
	
	#echo  $flag $fileSrc $fileTmp $fileDst

	# Tags couleur
	if [ -f "$fileSrc" ] ; then
		tag=`tag --no-name "$fileSrc"`
	elif [ -f "$fileTmp" ] ; then
		tag=`tag --no-name "$fileTmp"`
	fi
	if ! [ -z "$tag" ] ; then
		if [ -f "$fileDst" ] ; then
			echo -e "          ${GREEN1}Taggage en $tag${NC}"
			tag --add "$tag" "$fileDst"
		fi
	fi


	# Tags MP3
	case $MODE in
		"RESAMPLE")
			IFS='_' read -ra SONG <<< "$fileDst"
			SONG=${SONG[0]}

			ARTIST="${FOLDER%"${FOLDER##*[!/]}"}" # extglob-free multi-trailing-/ trim
			ARTIST="${ARTIST##*/}"                  # remove everything before the last /
			ARTIST=${ARTIST:-/}                     # correct for dirname=/ case
			
			ALBUM=$tag
			
			case $OPTION in
				"AUDIO")
					echo -e "          ${GREEN1}Taggage ID3 en $ARTIST • $ALBUM • $SONG${NC}"
					id3v2 --artist "$ARTIST" --album "$ALBUM" --song "$SONG" --comment "$OPTION" "$fileDst"
				;;
				"AUDIOn")
					echo -e "          ${GREEN1}Taggage ID3 en $ARTIST • $ALBUM • $SONG${NC}"
					id3v2 --artist "$ARTIST" --album "$ALBUM" --song "$SONG" --comment "$OPTION" "$fileDst"
				;;
			esac
			;;
	esac

	# Suppression
	if [ "$flag" = true ] ; then
		if [ -f "$fileSrc" ] ; then
			echo -e "          ${RED}Suppression de $fileSrc${NC}"
			trash "$fileSrc"
		fi
		if [ -f "$fileTmp" ] ; then
			echo -e "          ${RED}Suppression de $fileTmp${NC}"
			trash "$fileTmp"
		fi
	else
		if [ -f "$fileSrc" ] ; then
			echo -e "          ${GREEN1}Conservation du fichier source $fileSrc${NC}"
		fi
		if [ -f "$fileTmp" ] ; then
			echo -e "          ${GREEN1}Conservation du fichier source $fileTmp${NC}"
		fi
	fi
}


# Process une video
processVideo () {
	fileSrc=$1

	# Variables générales
	TRASH_CHECK=$TRASH
	fileDst=${fileSrc%%.*}.mp4
	fileTmp=${fileSrc%%.*}_old.mp4

	# Selon le mode…
	case $MODE in
		"FORMAT")
			if ! [ -f "$fileDst" ] ; then
				echo -e "          ${GREEN2}Format de $fileSrc vers $fileDst${NC}"
				ffmpeg-progress-yield ffmpeg -n -i "$fileSrc" "$fileDst"
			else
				TRASH_CHECK=false
			fi
			;;

		"ANAMORPH")
			echo -e "          ${GREEN2}Anamorphose en $OPTION de $fileSrc vers $fileDst${NC}"
			mv "$fileSrc" "$fileTmp"
			fileSrc=$fileTmp
			ffmpeg-progress-yield ffmpeg -n -i "$fileSrc" -aspect $OPTION "$fileDst"
			;;

		"SEGMENTS")
			if [[ $OPTION == SPLIT* ]]; then
				SPLIT_FILE="${fileSrc%%.*}.csv"
				if [[ $OPTION == *"SPLIT-AUTO"* ]]; then
					SPLIT_FILE_TRASH=true
				else
					SPLIT_FILE_TRASH=false
				fi
				echo -e "          ${GREEN2}Split de $fileSrc${NC}"

				# Durée de la video
				ffprobe -v error -show_entries format=duration -of csv=p=0 "$fileSrc"
				duration_float=`ffprobe -v error -show_entries format=duration -of csv=p=0 "$fileSrc"`
				IFS='.' read -ra duration <<< "$duration_float"
				duration=${duration[0]}

				#Découpage par chapitres ou pré-déterminé
				if ! [ -f "$SPLIT_FILE" ] ; then
					if [ "$SPLIT_FILE_TRASH" = "false" ]; then
						read -p "Timecode (mn)  : " tc_cut_mn
						read -p "Timecode (sec) : " tc_cut_sec
						tc_cut=$(expr $tc_cut_mn \* 60 + $tc_cut_sec)
					fi

					if ! [ -z "${tc_cut}" ]; then
						tc_cut=${tc_cut:-0}
						echo -e "               ${GREEN1}Découpage en deux de $fileSrc à $tc_cut s. ${NC}"
						ffmpeg-progress-yield ffmpeg -loglevel panic -n -nostdin -ss 0 -to $tc_cut -i "$fileSrc" -c copy -map 0 -map_chapters -1 "${fileSrc%%.*}_1.mp4"
						ffmpeg-progress-yield ffmpeg -loglevel panic -n -nostdin -ss $tc_cut -to $duration -i "$fileSrc" -c copy -map 0 -map_chapters -1 "${fileSrc%%.*}_2.mp4"
					else
						echo -e "               ${GREEN1}Détection de chapitrages pour $fileSrc${NC}"
						
						ffprobe -hide_banner -loglevel error -print_format csv -show_chapters "$fileSrc" | cut -d ',' -f '5,7' > "$SPLIT_FILE"
						split_items=`cat "$SPLIT_FILE"`
						SPLIT_FILE_TRASH=true
					fi
				else
					echo -e "               ${GREEN1}Chargement du fichier pour la découpe de $fileSrc${NC}"

					# Complète la liste avec le chapitre début et le dernier segment

					# Premier et dernier élément
					split_first=`cut -f1 -d"," "$SPLIT_FILE" | sort -n | head -1`
					split_last=`cut -f2 -d"," "$SPLIT_FILE" | sort -n | tail -1`
					split_items="0,$split_first"$'\n'
					split_items+=`cat "$SPLIT_FILE"`
					split_items+=$'\n'"$split_last,$duration"
				fi
				
				# Lecture du CSV
				if ! [ -z "${split_items}" ]; then
					chapter=1
					echo "$split_items" | while IFS=, read start end
					do
						if [ -z "${end}" ]; then
							end=$duration
						fi
						if [ $start != $end ]; then
							fileDst=${fileSrc%%.*}_$chapter.mp4
							echo -e "          ${GREEN2}Découpage de $fileSrc de $start s. à $end s. vers $fileDst ${NC}"
							ffmpeg-progress-yield ffmpeg -loglevel panic -n -nostdin -ss "$start" -to "$end"  -i "$fileSrc" -c copy -map 0 -map_chapters -1 "$fileDst"
							chapter=$((chapter+1))
						fi
					done
				fi

				# Suite du process selon l'origine du fichier
				if [ "$SPLIT_FILE_TRASH" = true ] ; then
					rm "$SPLIT_FILE"

					#Recherche des noirs
					echo -e "               ${GREEN1}Détections de noirs pour $fileSrc${NC}"
					ffmpeg-black-split -d 0.2 -e "mp4" --progress "$fileSrc"
				fi

				# Tagging
				for fileSeg in "${fileSrc%%.*}_"*.mp4
				do
					postProcess false "$fileSrc" "$fileTmp" "$fileSeg"
				done
			elif [[ $OPTION == *"CONCAT"* ]]; then
				TRASH_CHECK=false
				echo -e "          ${GREEN2}Préparation à la concaténation de $fileSrc${NC}"
				CONCAT="${fileSrc%%.*}_concat.mp4"
				CONCAT_LIST+=("$fileSrc")
				echo file \'$fileSrc\' >> concat.txt
			fi
			;;

		"RESAMPLE")
			if [[ $OPTION == *":"* ]]; then
				echo -e "          ${GREEN2}Changement de résolution en $OPTION de $fileSrc vers $fileDst${NC}"
				mv "$fileSrc" "$fileTmp"
				fileSrc=$fileTmp
				ffmpeg-progress-yield ffmpeg -n -i "$fileSrc" -vf scale=$OPTION -c:a copy "$fileDst"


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


			elif [[ $OPTION == THUMB* ]]; then
				fileTmp=${fileSrc%%.*}.png
				fileDst=${fileSrc%%.*}.jpg

				if [[ $OPTION == *"THUMB-GRID"* ]]; then
					echo -e "          ${GREEN2}Création d'une vignette 4×3 de $fileSrc vers $fileDst${NC}"
					ffmpeg-progress-yield ffmpeg -n -i "$fileSrc" -frames 1 -vf "select='gt(scene,0.4)',scale=160:90,tile=4x3" "$fileDst"
				elif [[ $OPTION == *"THUMB-VR"* ]]; then
					#Créé la vignette
					echo -e "          ${GREEN2}Création d'une vignette VR de $fileSrc vers $fileDst${NC}"
					ffmpeg-progress-yield ffmpeg -n -i "$fileSrc" -ss 00:02:00 -frames:v 1 "$fileTmp"
					magick "$fileTmp" -crop 50%x100%+0+0 "$fileDst"
					rm "$fileTmp"

					#Change l'icone
					echo -e "          ${GREEN2}Affectation de la vignette $fileDst au fichier $fileSrc${NC}"
					seticon.sh "$fileDst" "$fileSrc"
					#rm "$fileDst"
				elif [[ $OPTION == *"THUMB"* ]]; then
					echo -e "          ${GREEN2}Création d'une vignette de $fileSrc vers $fileDst${NC}"
					ffmpeg-progress-yield ffmpeg -n -i "$fileSrc" -ss 00:02:00 -frames:v 1 "$fileDst"
				fi					


			else
				echo -e "          ${GREEN2}Changement de format de $fileSrc vers $fileDst${NC}"
				mv "$fileSrc" "$fileTmp"
				fileSrc=$fileTmp
				ffmpeg-progress-yield ffmpeg -n -i "$fileSrc" "$fileDst"
			fi
			;;



		"TRIM")
			if [ -z "${trim_start}" ]; then
				IFS=':' read -ra duration <<< "$OPTION"
				trim_start=${duration[0]}
				trim_end=${duration[1]}
				if [ "$trim_start" = "each" ]; then
					trim_each=true
				fi
				if [ $trim_each ]; then
					echo -e "          ${GREEN2}Traitement de $fileSrc${NC}"
					trim_start="?"
					trim_end="?"
				fi
				if [ "$trim_start" = "?" ]; then
					read -p "Trim début : " trim_start
					trim_start=${trim_start:-0}
				fi
				if [ "$trim_end" = "?" ]; then
					read -p "Trim fin   : " trim_end
					trim_end=${trim_end:-0}
				fi
			fi

			trim_start_video=$trim_start
			trim_end_video=$trim_end

			mv "$fileSrc" "$fileTmp"
			fileSrc=$fileTmp
			ffprobe -v error -show_entries format=duration -of csv=p=0 "$fileSrc"
			duration_float=`ffprobe -v error -show_entries format=duration -of csv=p=0 "$fileSrc"`
			IFS='.' read -ra duration <<< "$duration_float"
			duration=${duration[0]}
			trim_duration=$(expr $duration - $trim_start_video - $trim_end_video)
			echo -e "          ${GREEN2}Raccourcir $fileSrc de $trim_start_video s. au début et $trim_end_video s. à la fin soit une durée de $trim_duration s. vers $fileDst${NC}"
			ffmpeg-progress-yield ffmpeg -n -ss $trim_start_video -t $trim_duration -i "$fileSrc" -c:a copy -c:v copy "$fileDst"

			if [ $trim_each ]; then
				unset trim_start
				unset trim_end
			fi


			;;

		"TRIMNAME")
			#mv "$fileSrc" "$fileTmp"
			fileSrc=$fileTmp
			#ffprobe -v error -show_entries format=duration -of csv=p=0 "$fileSrc"
			#duration_float=`ffprobe -v error -show_entries format=duration -of csv=p=0 "$fileSrc"`
			#IFS='.' read -ra duration <<< "$duration_float"
			#duration=${duration[0]}
			#trim_duration=$(expr $duration - $trim_start - $trim_end)
			echo -e "          ${GREEN2}Raccourcir le nom $fileSrc de $trim_start caractères au début et $trim_end caractères vers $fileDst${NC}"
			exit
			#ffmpeg-progress-yield ffmpeg -n -ss $trim_start -t $trim_duration -i "$fileSrc" -c:a copy -c:v copy "$fileDst"
			;;

		"METADATA")
			fileDst=${fileSrc%%.*}_face.jpg

			# Vérifie les métadonnées à extraire
			tags=`tag --no-name "$fileSrc"`

			# Visage ?
			if ! echo "$tags" | grep 'face'; then
				# Recherche de visages
				echo -e "          ${GREEN2}Recherche de visages pour $fileSrc${NC}"
				ffprobe -v error -show_entries format=duration -of csv=p=0 "$fileSrc"
				duration_float=`ffprobe -v error -show_entries format=duration -of csv=p=0 "$fileSrc"`
				IFS='.' read -ra duration <<< "$duration_float"
				duration=${duration[0]}
				tags="noface"

				# Génères les vignettes
				for ((pos = 5 ; pos < $duration ; pos+=30 ))
				do
					fileTmp="_Thumbnails/$pos.jpg"
					ffmpeg-progress-yield ffmpeg -y -ss $pos -i "$fileSrc" -vframes 1 "$fileTmp"
					face_coords=`face_detection --cpus 4 "$fileTmp"`
					if ! [ -z "$face_coords" ] ; then
						tags="face"
						mv -f "$fileTmp" "$fileDst"
						break
					fi
				done

			else
				echo -e "          ${GREEN1}Analyses de visages déjà effectuée pour $fileSrc${NC}"
				tags=""
			fi
			
			# On tag
			if ! [ -z "$tags" ] ; then
				# Ajout des tags
				echo -e "          ${GREEN2}Tags à ajouter $tags${NC}"
				tag --add "$tags" "$fileSrc"
			fi
			;;
	esac

	# Suppression du média d'origine
	postProcess $TRASH_CHECK "$fileSrc" "$fileTmp" "$fileDst"
}








#Vidéos
echo ""
echo -e "${GREEN2}VIDÉOS${NC}"

# Fichier ou path ?
if [ -f "$FOLDER" ]; then
    processVideo "$FOLDER"
else
	for mov_extension in "${MOV_EXTENSIONS[@]}"
	do
		echo -e "     ${GREEN1}Traitement des vidéos $mov_extension${NC}"
		for fileSrc in *.$mov_extension
		do
			if [ "$fileSrc" != "*.$mov_extension" ] ; then
				processVideo "$fileSrc"
			fi
		done
	done
fi


# Post-traitements
case $MODE in
	"SEGMENTS")
		case $OPTION in
			"CONCAT")
				fileDst=$CONCAT

				#Encode, avec forçage d'écriture
				echo -e "     ${GREEN2}Concaténations vers $fileDst${NC}"
				ffmpeg-progress-yield ffmpeg -y -safe 0 -f concat -i concat.txt -c copy "$fileDst"

				# Nettoyage
				rm concat.txt
				for fileSrc in "${CONCAT_LIST[@]}"
				do
					postProcess $TRASH "$fileSrc" "$fileTmp" "$fileDst"
				done
				;;
		esac
		;;

	"METADATA")
		# Dossier temporaire
		rm -f -R "_Thumbnails"
		;;
esac


#Images
echo ""
echo -e "${GREEN2}IMAGES${NC}"
for pic_extension in "${PIC_EXTENSIONS[@]}"
do
	echo -e "     ${GREEN1}Traitement des images $pic_extension${NC}"
	for fileSrc in *.$pic_extension
	do
		if [ "$fileSrc" != "*.$pic_extension" ] ; then
			# Variables générales
			TRASH_CHECK=$TRASH
			fileDst=${fileSrc%%.*}.jpg
			fileTmp=${fileSrc%%.*}_old.jpg

			# Selon le mode…
			case $MODE in
				"FORMAT")
					if ! [ -f "$fileDst" ] ; then
						echo -e "          ${GREEN2}Format de $fileSrc vers $fileDst${NC}"
						sips -s format jpeg "$fileSrc" --out "$fileDst"
					else
						TRASH_CHECK=false
					fi
					;;


				"METADATA")
					fileDst=_${fileSrc%%.*}.jpg

					# Vérifie les métadonnées à extraire
					tags=`tag --no-name "$fileSrc"`

					# Visage ?
					if ! echo "$tags" | grep 'face'; then
						# Recherche de visages
						echo -e "          ${GREEN2}Recherche de visages pour $fileSrc${NC}"
						python3 $SCRIPTPATH/videotools_faces.py $fileSrc #$fileDst
						#face_coords=`face_detection --cpus 4 "$fileSrc"`
						#if ! [ -z "$face_coords" ] ; then
						#	tags="face"
						#fi
					else
						echo -e "          ${GREEN1}Analyses de visages déjà effectuée pour $fileSrc${NC}"
						tags=""
					fi
					
					# On tag
					if ! [ -z "$tags" ] ; then
						# Ajout des tags
						echo -e "          ${GREEN2}Tags à ajouter $tags${NC}"
						tag --add "$tags" "$fileSrc"
					fi
					;;
			esac

			# Suppression du média d'origine
			postProcess $TRASH_CHECK  "$fileSrc" "$fileTmp" "$fileDst"
		fi
	done
done


#Audio
echo ""
echo -e "${GREEN2}AUDIOS${NC}"
for aud_extension in "${AUD_EXTENSIONS[@]}"
do
	echo -e "     ${GREEN1}Traitement des audios $aud_extension${NC}"
	for fileSrc in *.$aud_extension
	do
		if [ "$fileSrc" != "*.$aud_extension" ] ; then
			# Variables générales
			TRASH_CHECK=$TRASH
			fileDst=${fileSrc%%.*}.m4a
			fileTmp=${fileSrc%%.*}_old.m4a

			# Selon le mode…
			case $MODE in
				"FORMAT")
					if ! [ -f "$fileDst" ] ; then
						echo -e "          ${GREEN2}Format de $fileSrc vers $fileDst${NC}"
						ffmpeg-progress-yield ffmpeg -n -i "$fileSrc" -ab 192k "$fileDst"
					else
						TRASH_CHECK=false
					fi
					;;
			esac

			# Suppression du média d'origine
			postProcess $TRASH_CHECK  "$fileSrc" "$fileTmp" "$fileDst"
		fi
	done
done


#Pause
if [ "$PAUSE" = true ] ; then
	echo ""
	echo -e "${RED}Terminer [ENTER]${NC}"
	read enterforcontinue
fi
exit