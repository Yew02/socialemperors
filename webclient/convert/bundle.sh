#!/bin/bash
# Packs everything that is needed to convert the graphics on another computer: no saves, no server, no game config.
#
#	webclient/convert/bundle.sh bundle.tar		here
#	tar xf bundle.tar && ./run.sh [jobs]		there (Debian or Ubuntu, x86-64). Can be started again to continue
#
# The result is atlas.tar, unpack it in webclient/.
set -euo pipefail
[ $# = 1 ] || { echo "usage: $0 <bundle.tar>"; exit 1; }
output=$(realpath "$1")
repo=$(cd "$(dirname "$0")/../.." && pwd)
tools=${SE_CONVERT_TOOLS:-$repo/../convert-tools}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

mkdir -p "$work/repo/webclient/convert" "$work/repo/assets"
cp "$repo/webclient/convert/convert.py" "$repo/webclient/convert/small.py" "$work/repo/webclient/convert/"
"${PYTHON:-python3}" -W ignore "$repo/webclient/convert/convert.py" --write-list "$work/repo/webclient/convert/items.json" > /dev/null
ln -s "$repo/assets/buildingsprites" "$work/repo/assets/buildingsprites"
mkdir "$work/convert-tools"
for folder in jdk ffdec classes; do ln -s "$(realpath "$tools/$folder")" "$work/convert-tools/$folder"; done

cat > "$work/run.sh" <<'EOF2'
#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
python3 -c "from PIL import features; assert features.check('webp')" 2>/dev/null || { sudo apt-get update -q; sudo apt-get install -yq python3-pil; }
# a job needs up to 2.5 GB, and a real core
memory=$(awk '/MemAvailable/ {print int($2 / 2500000)}' /proc/meminfo)
jobs=${1:-$(( memory < $(nproc) ? memory : $(nproc) ))}
mkdir -p tmp
export TMPDIR=$PWD/tmp SE_CONVERT_TOOLS=$PWD/convert-tools
status=0
python3 repo/webclient/convert/convert.py --all --jobs "$jobs" 2>&1 | tee -a convert.log || status=$?
tar cf atlas.tar -C repo/webclient atlas
echo "done, the result is atlas.tar ($(du -h atlas.tar | cut -f1))"
exit $status
EOF2
chmod +x "$work/run.sh"
tar chf "$output" -C "$work" repo convert-tools run.sh
echo "$output $(du -h "$output" | cut -f1)"
