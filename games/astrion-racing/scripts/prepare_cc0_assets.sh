#!/usr/bin/env bash
set -euo pipefail

project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
asset_dir="$project_root/assets/textures/asphalt_02_2k"
mkdir -p "$asset_dir"

download_cc0_map() {
  local filename="$1"
  local url="$2"
  local expected_md5="$3"
  local destination="$asset_dir/$filename"
  local temporary="$destination.part"

  if [[ -s "$destination" ]] && echo "$expected_md5  $destination" | md5sum --check --status; then
    return 0
  fi

  rm -f "$destination" "$temporary"
  if curl --fail --location --silent --show-error --retry 3 --retry-delay 2 \
    --connect-timeout 15 --max-time 120 "$url" --output "$temporary"; then
    if echo "$expected_md5  $temporary" | md5sum --check --status; then
      mv "$temporary" "$destination"
      echo "Prepared CC0 asphalt map: $filename"
      return 0
    fi
    echo "Warning: checksum mismatch for $filename; leaving procedural asphalt fallback active." >&2
  else
    echo "Warning: could not download $filename; leaving procedural asphalt fallback active." >&2
  fi
  rm -f "$temporary"
  return 1
}

failed=0
download_cc0_map "asphalt_02_diff_2k.jpg" \
  "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/2k/asphalt_02/asphalt_02_diff_2k.jpg" \
  "336af399fd98a39ab986d8b3bf73b4ff" || failed=1
download_cc0_map "asphalt_02_nor_gl_2k.jpg" \
  "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/2k/asphalt_02/asphalt_02_nor_gl_2k.jpg" \
  "77ebd1cc0b020ccaa1c6b58f103d1f75" || failed=1
download_cc0_map "asphalt_02_rough_2k.jpg" \
  "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/2k/asphalt_02/asphalt_02_rough_2k.jpg" \
  "6fe669ab38640ef2009d6a28d1ad5ee9" || failed=1

if [[ "$failed" -eq 0 ]]; then
  echo "ASTRION CC0 asphalt PBR set ready (2K diffuse, OpenGL normal, roughness)."
else
  echo "ASTRION will use its built-in procedural asphalt shader where the PBR set is incomplete."
fi
exit 0
