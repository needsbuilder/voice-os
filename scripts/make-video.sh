#!/bin/bash
# 시연 영상을 조립한다: 도입 카드 + 화면 녹화(내 목소리 섞기) + 구조 카드 + 마무리 카드.
# 자막은 녹화할 때 앱이 화면에 직접 띄우므로 여기서는 얹지 않는다.
# 사용: scripts/make-video.sh recordings/take-HHMMSS.mov [자를 시작(초)] [자를 끝(초)]
set -euo pipefail
cd "$(dirname "$0")/.."
TAKE="$1"
FROM="${2:-0}"
NAME="$(basename "$TAKE")"
LENGTH="$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$TAKE")"
TO="${3:-$LENGTH}"
mkdir -p tmp/video

# 녹화가 시작된 시각: 앱이 일지에 남긴 기록에서 찾고, 없으면 파일 이름의 시각을 쓴다
T0="$(grep "\"note\":\"recording $NAME\"" recordings/journal.jsonl | tail -1 | sed -E 's/.*"at":([0-9]+).*/\1/' || true)"
if [ -z "$T0" ]; then
  HMS="$(echo "$NAME" | sed -E 's/take-([0-9]{2})([0-9]{2})([0-9]{2}).*/\1:\2:\3/')"
  T0="$(( $(date -j -f "%Y-%m-%d %H:%M:%S" "$(date +%Y-%m-%d) $HMS" +%s) * 1000 ))"
fi

# 화면 녹화: 1080 높이에 맞추고 양옆을 채운다. 모델 목소리(시스템 소리)에 내 목소리(마이크)를 섞되,
# 스피커 소리가 마이크로 다시 들어와 겹치지 않게 모델이 말하는 동안에는 마이크를 줄인다.
MIC="$TAKE.mic.pcm"
if [ -f "$MIC" ]; then
  ffmpeg -loglevel error -y -i "$TAKE" -f s16le -ar 16000 -ac 1 -i "$MIC" -ss "$FROM" -to "$TO" \
    -filter_complex "[0:v]scale=-2:1080,pad=1920:1080:(ow-iw)/2:0:color=0x111110,fps=30,format=yuv420p[v];[0:a]aresample=48000,asplit[sys][key];[1:a]aresample=48000,highpass=f=90,volume=${MIC_GAIN:-2.2}[mic];[mic][key]sidechaincompress=threshold=0.015:ratio=12:attack=10:release=300[ducked];[sys][ducked]amix=inputs=2:normalize=0,alimiter=limit=0.95[a]" \
    -map "[v]" -map "[a]" -c:v libx264 -crf 20 -preset veryfast -c:a aac -b:a 160k -ac 2 tmp/video/demo.mp4
else
  ffmpeg -loglevel error -y -i "$TAKE" -ss "$FROM" -to "$TO" \
    -vf "scale=-2:1080,pad=1920:1080:(ow-iw)/2:0:color=0x111110,fps=30,format=yuv420p" \
    -c:v libx264 -crf 20 -preset veryfast -c:a aac -b:a 160k -ac 2 -ar 48000 tmp/video/demo.mp4
fi

# 카드와 이어 붙인다
ffmpeg -loglevel error -y -i video/out/intro.mp4 -i tmp/video/demo.mp4 -i video/out/arch.mp4 -i video/out/outro.mp4 \
  -filter_complex "[0:v]fps=30,format=yuv420p,setsar=1[v0];[1:v]setsar=1[v1];[2:v]fps=30,format=yuv420p,setsar=1[v2];[3:v]fps=30,format=yuv420p,setsar=1[v3];[0:a]aresample=48000,aformat=channel_layouts=stereo[a0];[1:a]aresample=48000,aformat=channel_layouts=stereo[a1];[2:a]aresample=48000,aformat=channel_layouts=stereo[a2];[3:a]aresample=48000,aformat=channel_layouts=stereo[a3];[v0][a0][v1][a1][v2][a2][v3][a3]concat=n=4:v=1:a=1[v][a]" \
  -map "[v]" -map "[a]" -c:v libx264 -crf 20 -preset veryfast -c:a aac -b:a 160k -movflags +faststart tmp/video/voice-os-demo.mp4
ffprobe -v error -show_entries format=duration -of csv=p=0 tmp/video/voice-os-demo.mp4
echo "tmp/video/voice-os-demo.mp4"
