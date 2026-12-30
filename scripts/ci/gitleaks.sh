#!/usr/bin/env bash
# gitleaks (MIT, github.com/gitleaks/gitleaks), the secrets' detector the CI runs (ci.yml): one version, its
# archive checked against the digest written here, then kept in a cache folder. Prints that folder, for PATH:
#   PATH="$(scripts/ci/gitleaks.sh):$PATH" gitleaks dir .
# A value made up for the tests that it takes for a secret: "gitleaks:allow" in a comment at the end of its line.
set -euo pipefail
version=8.30.1
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) arch=linux_x64 sum=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb ;;
  Linux-aarch64 | Linux-arm64) arch=linux_arm64 sum=e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080 ;;
  Darwin-x86_64) arch=darwin_x64 sum=dfe101a4db2255fc85120ac7f3d25e4342c3c20cf749f2c20a18081af1952709 ;;
  Darwin-arm64) arch=darwin_arm64 sum=b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5 ;;
  *) echo "$0: no gitleaks for $(uname -sm)" >&2; exit 1 ;;
esac
dir="${XDG_CACHE_HOME:-$HOME/.cache}/viewlok-gitleaks/$version"
if [ ! -x "$dir/gitleaks" ]; then
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  curl -fsSL --retry 3 -o "$tmp/gitleaks.tar.gz" \
    "https://github.com/gitleaks/gitleaks/releases/download/v$version/gitleaks_${version}_$arch.tar.gz"
  got="$( (sha256sum "$tmp/gitleaks.tar.gz" 2>/dev/null || shasum -a 256 "$tmp/gitleaks.tar.gz") | cut -d' ' -f1)"
  [ "$got" = "$sum" ] || { echo "$0: gitleaks $version ($arch): not the archive expected" >&2; exit 1; }
  tar -xzf "$tmp/gitleaks.tar.gz" -C "$tmp" gitleaks
  mkdir -p "$dir"
  mv "$tmp/gitleaks" "$dir/gitleaks"
fi
echo "$dir"
