#!/usr/bin/env bash
set -euo pipefail
umask 022

# Run from a CI archive whose digest has already been checked over SSH.
bundle=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
commit=${1:-}
root=${DEPLOY_ROOT:-/var/www/my-blog}
site=${DEPLOY_NGINX_SITE:-/etc/nginx/sites-available/blog.cogod.cn}
enabled=${DEPLOY_NGINX_ENABLED:-/etc/nginx/sites-enabled/blog.cogod.cn}
current="$root/current"
releases="$root/releases"

if [[ ! $commit =~ ^[0-9a-f]{40}$ || $(cat "$bundle/commit.txt") != "$commit" ]]; then
  echo "Release commit mismatch" >&2
  exit 1
fi
[[ -s "$bundle/deploy/nginx.conf" && -s "$bundle/dist/index.html" && -s "$bundle/files.sha256" ]]
awk -F '\t' '
  NF != 2 || length($1) != 64 || $1 ~ /[^0-9a-f]/ || $2 !~ /^\/[^[:space:]]*$/ { exit 1 }
  $2 == "/" { home = 1 }
  END { if (!home) exit 1 }
' "$bundle/health.tsv"

if [[ ! -d $root ]]; then
  sudo -n install -d -m 0755 -o "$(id -un)" -g "$(id -gn)" "$root"
fi
exec 9>"$root/.deploy.lock"
flock -n 9 || { echo "Another deployment is running" >&2; exit 1; }
mkdir -p "$releases"
old=
if [[ -L $current || -e $current ]]; then
  [[ -L $current && -s "$current/index.html" ]] || { echo "Invalid current link" >&2; exit 1; }
  old=$(readlink -f "$current")
fi
[[ ! -e "$root/previous" || -L "$root/previous" ]] || { echo "Invalid previous link" >&2; exit 1; }

state=$(mktemp -d "$root/.deploy.XXXXXXXX")
release=
nginx_changed=0
reload_attempted=0

# The temporary link and its destination must be on the same filesystem.
switch_link() {
  ln -s -- "$1" "$state/$2" && mv -Tf -- "$state/$2" "$root/$2"
}

reload_nginx() {
  # A service process must never inherit the deployment lock.
  sudo -n systemctl reload nginx 9>&-
}

fetch() {
  curl --fail --silent --show-error --noproxy '*' --connect-timeout 3 --max-time 20 \
    --retry 5 --retry-delay 1 --retry-all-errors --resolve blog.cogod.cn:443:127.0.0.1 \
    --output "$state/response" "https://blog.cogod.cn$1"
}

check_https() {
  local checksum resource retry=$reload_attempted
  while IFS=$'\t' read -r checksum resource || [[ -n $checksum ]]; do
    fetch "$resource" || return 1
    until printf '%s  %s\n' "$checksum" "$state/response" | sha256sum --check --status; do
      if (( ! retry )); then
        echo "HTTPS content mismatch: $resource" >&2
        return 1
      fi
      # A graceful reload can return before the new workers accept connections.
      retry=0
      sleep 1
      fetch "$resource" || return 1
    done
  done < "$1"
}

restore_path() {
  sudo -n rm -f -- "$2" || return 1
  if [[ -e "$state/$1" || -L "$state/$1" ]]; then
    sudo -n cp -a -- "$state/$1" "$2"
  fi
}

finish() {
  local status=$? failed=0 switched=0
  trap - EXIT HUP INT TERM
  set +e
  if (( status != 0 )); then
    # Inspect the actual link even if a signal arrived during the rename.
    if [[ -n $release && "$current" -ef "$release/dist" ]]; then
      switched=1
      echo "Restoring the previous site" >&2
      if [[ -n $old ]]; then
        switch_link "$old" current || failed=1
      else
        rm -f -- "$current" || failed=1
      fi
    fi
    if (( nginx_changed )); then
      restore_path site "$site" || failed=1
      restore_path enabled "$enabled" || failed=1
      if (( reload_attempted )); then
        sudo -n nginx -t && reload_nginx || failed=1
      fi
    fi
    if (( switched )); then
      if [[ -n $old && -s "$old/../health.tsv" ]]; then
        check_https "$old/../health.tsv" || failed=1
      elif [[ -n $old || -e "$enabled" ]]; then
        # During the first migration the previous site has no release directory.
        fetch / || failed=1
      fi
    fi
    if (( failed )); then
      echo "Automatic rollback encountered an error. Backups retained in $state" >&2
      exit "$status"
    fi
    if [[ -n $release ]]; then rm -rf -- "$release"; fi
  fi
  rm -rf -- "$state"
  exit "$status"
}
trap finish EXIT
trap 'exit 1' HUP INT TERM

# A scheduled rebuild can change the output without changing the Git revision.
release=$(mktemp -d "$releases/$commit.XXXXXXXX")
cp -R -- "$bundle/dist" "$release/dist"
cp -- "$bundle/health.tsv" "$bundle/deploy/nginx.conf" "$release/"
chmod 0755 "$release"
chmod -R a+rX "$release/dist"
(cd "$release" && sha256sum --check --strict --status "$bundle/files.sha256") || {
  echo "Staged content failed verification" >&2
  exit 1
}

# No reload or elevated commands are needed for ordinary content updates.
if ! cmp -s "$release/nginx.conf" "$site" || [[ ! "$enabled" -ef "$site" ]]; then
  if [[ -e $site || -L $site ]]; then sudo -n cp -a -- "$site" "$state/site"; fi
  if [[ -e $enabled || -L $enabled ]]; then sudo -n cp -a -- "$enabled" "$state/enabled"; fi
  nginx_changed=1
  sudo -n install -m 0644 "$release/nginx.conf" "$site"
  sudo -n ln -sfnT "$site" "$enabled"
  sudo -n nginx -t
fi

switch_link "$release/dist" current
if (( nginx_changed )); then
  reload_attempted=1
  reload_nginx
fi
check_https "$release/health.tsv"

# Keep the last known good release. Never delete unrelated files or directories.
if [[ -n $old ]]; then switch_link "$old" previous; fi
for dir in "$releases"/*; do
  [[ ${dir##*/} =~ ^[a-f0-9]{40}\.[[:alnum:]]{8}$ && ! -L $dir && -f "$dir/health.tsv" ]] || continue
  if [[ ! "$dir/dist" -ef "$current" && ! "$dir/dist" -ef "$root/previous" ]]; then
    rm -rf -- "$dir" || echo "Could not remove old release $dir" >&2
  fi
done
echo "Deployed $commit at $release"
