#!/bin/sh
# Joins the filmed shots and the sound into the master, without encoding the picture again. sh scripts/cinema/cut.sh <shots dir> <sound.wav> <out.mp4>
set -e; list=$(mktemp); LC_ALL=C; export LC_ALL; for f in "$1"/[1-9]*-*.mp4; do echo "file '$f'" >> "$list"; done
ffmpeg -v error -y -f concat -safe 0 -i "$list" -i "$2" -map 0:v -map 1:a -c:v copy -bsf:v h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1 -color_primaries bt709 -color_trc bt709 -colorspace bt709 -c:a aac -b:a 320k -video_track_timescale 60000 -shortest -movflags +faststart "$3"; rm "$list"
ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,nb_frames,color_transfer -show_entries format=duration,size,bit_rate -of compact "$3"
