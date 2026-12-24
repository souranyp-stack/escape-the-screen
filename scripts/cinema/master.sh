#!/bin/sh
# Levels the sound to -15 LUFS with peaks under -1.5 dBTP. sh scripts/cinema/master.sh <raw.wav> <out.wav>
set -e; I=$(ffmpeg -hide_banner -nostats -i "$1" -af ebur128=framelog=quiet -f null - 2>&1 | awk '/I:/{print $2}'); g=$(echo "-15.0 - ($I)" | bc -l)
ffmpeg -v error -y -i "$1" -af "volume=${g}dB,aresample=192000,alimiter=limit=0.80:attack=3:release=120:level=false,aresample=48000" -c:a pcm_s24le "$2"
