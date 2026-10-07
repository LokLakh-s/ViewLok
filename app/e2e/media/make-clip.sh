#!/usr/bin/env bash
# Makes clip.mp4, the small video the smoke test's Jellyfin mock serves (e2e/mocks.ts):
# 12 s, 320x180 H.264 + mono AAC, a green gradient with its own time written on it,
# about 50 KB. Uses the ffmpeg of the Jellyfin image, in a throwaway container
# (lv-player-ffmpeg: no network, no port, removed at the end).
set -euo pipefail
cd "$(dirname "$0")"
# The folder Docker mounts, where it runs elsewhere.
HOST_DIR="${HOST_DIR:-$PWD}"
FONT=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf

docker run --rm --name lv-player-ffmpeg --network none --user "$(id -u):$(id -g)" -v "$HOST_DIR:/out" \
  --entrypoint /usr/lib/jellyfin-ffmpeg/ffmpeg jellyfin/jellyfin:12.1 -hide_banner -loglevel error -y \
  -f lavfi -i "gradients=s=320x180:c0=0x06140d:c1=0x0f5a33:x0=0:y0=0:x1=320:y1=180:speed=0.015:duration=12:rate=12" \
  -f lavfi -i "sine=frequency=440:sample_rate=22050:duration=12" \
  -vf "drawtext=fontfile=$FONT:text='%{pts\\:hms}':x=(w-tw)/2:y=(h-th)/2:fontsize=22:fontcolor=white@0.85" \
  -c:v libx264 -profile:v main -pix_fmt yuv420p -preset veryslow -crf 36 -g 24 \
  -c:a aac -b:a 24k -ac 1 -metadata:s:a:0 language=eng -movflags +faststart /out/clip.mp4
ls -l clip.mp4
