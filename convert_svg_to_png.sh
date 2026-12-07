#!/bin/bash
set -euo pipefail

# Convert public/icons/logo.svg to crisp PNGs and ICO for extension toolbar & store.
# Prefers rsvg-convert for pixel-accurate vector rasterization, falls back to sips.

SOURCE_SVG="public/icons/logo.svg"

if [ ! -f "$SOURCE_SVG" ]; then
  echo "Error: Source SVG file $SOURCE_SVG not found!"
  exit 1
fi

mkdir -p public/img

SIZES=(16 32 34 48 128)

for SIZE in "${SIZES[@]}"; do
  OUTPUT_PNG="public/img/logo-${SIZE}.png"
  echo "Rendering ${SIZE}x${SIZE} -> $OUTPUT_PNG"
  if command -v rsvg-convert >/dev/null 2>&1; then
    rsvg-convert -w "$SIZE" -h "$SIZE" "$SOURCE_SVG" -o "$OUTPUT_PNG"
  else
    sips -s format png "$SOURCE_SVG" --out temp.png >/dev/null
    sips -z "$SIZE" "$SIZE" temp.png --out "$OUTPUT_PNG" >/dev/null
    rm -f temp.png
  fi
done

if [ -d "src/assets" ]; then
  cp public/img/logo-128.png src/assets/logo.png
fi

if command -v magick >/dev/null 2>&1; then
  magick public/img/logo-16.png public/img/logo-32.png public/img/logo-48.png public/icons/logo.ico
  echo "Updated public/icons/logo.ico"
fi

echo "Conversion complete!"
