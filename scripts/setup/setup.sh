#!/bin/sh
# Decides and does the macOS install. ClipDock-<version>.pkg runs it as root
# (see postinstall); the tests run it on temp folders. It keeps the rules of
# scripts/install-plugin.mjs and needs only what macOS itself ships.
#
#   setup.sh check|install [support-folder] [resolve-process-pattern]
#   setup.sh tools <folder>...     names the helper tools found in none of the folders
#   setup.sh message <exit-code>   prints the text for an exit code
set -u
PATH=/usr/bin:/bin:/usr/sbin:/sbin
LC_ALL=C
export PATH LC_ALL
umask 022

id=com.clipdock.app
payload=$(cd "$(dirname "$0")" && pwd)/$id
action=${1:-}
[ $# -gt 0 ] && shift

message() {
  case $1 in
    10) echo 'DaVinci Resolve is open. Quit it, then run this setup again. Nothing was changed.' ;;
    11) echo 'Setup did not find a file that ClipDock needs from DaVinci Resolve Studio (WorkflowIntegration.node). Install DaVinci Resolve Studio from blackmagicdesign.com, open it once, quit it, then run this setup again. The free edition cannot run ClipDock. Nothing was changed.' ;;
    12) echo 'The folder com.clipdock.app in the Workflow Integration Plugins folder of DaVinci Resolve does not belong to ClipDock. Move it somewhere else, then run this setup again. Nothing was changed.' ;;
    13) echo 'The plugin folder of DaVinci Resolve, or a folder above it, is a link to another place. Setup does not follow links. Replace the link with a real folder, then run this setup again. Nothing was changed.' ;;
    14) echo 'There is a second copy of ClipDock in the Workflow Integration Plugins folder of DaVinci Resolve. Move that copy somewhere else, then run this setup again. Nothing was changed.' ;;
    15) echo 'An install from the ClipDock source code is running or did not finish. Run "npm run install:plugin" again to complete it. Nothing was changed.' ;;
    16) echo 'Setup needs the folder /Library/Application Support with its normal rights (only the system may write there) and its own hidden folder .__clipdock_setup in it. One of them has other rights or another owner. Use the zip file from the ClipDock release page to install by hand. Nothing was changed.' ;;
    17) echo 'WorkflowIntegration.node of DaVinci Resolve is not an ordinary file that every user can read, so ClipDock was not installed. Install DaVinci Resolve Studio again, then run this setup again. A version of ClipDock you had before is still in place.' ;;
    18) echo 'This setup needs macOS 12.3 or newer. On an older Mac, use the zip file from the ClipDock release page to install by hand. Nothing was changed.' ;;
    21) echo 'The installed files do not match this setup, so ClipDock was not installed. A version you had before is still in place. Download the setup again and retry.' ;;
    22) echo 'ClipDock was not installed correctly, and setup could not undo it. A version you had before is kept in the hidden folder /Library/Application Support/.__clipdock_setup. Run this setup again to put it back, before you copy ClipDock by hand.' ;;
    *) echo 'ClipDock could not be copied into the plugin folder of DaVinci Resolve. A version you had before is still in place. Check that the disk has free space, then run this setup again.' ;;
  esac
}

fail() {
  message "$1" >&2
  exit "$1"
}

resolve_running() {
  ps -axwwo comm= | grep -Eq "$resolve"
}

# "mv -h" came with macOS 12.3. Without it the swap could not be undone.
old_macos() {
  version=$(sw_vers -productVersion).0
  minor=${version#*.}
  [ "${version%%.*}" -lt 12 ] || { [ "${version%%.*}" -eq 12 ] && [ "${minor%%.*}" -lt 3 ]; }
}

is_clipdock() {
  [ -f "$1/manifest.xml" ] && [ ! -L "$1/manifest.xml" ] || return 1
  [ "$(tr '\n\r\t' '   ' < "$1/manifest.xml" | grep -o '<Id>[^<]*</Id>' | head -n 1 | sed 's/<Id> *//; s/ *<\/Id>//')" = "$id" ]
}

check() {
  if old_macos; then fail 18; fi
  if resolve_running; then fail 10; fi
  for folder in "$(dirname "$support")" "$support" "$plugins" "$plugin"; do
    if [ -L "$folder" ]; then fail 13; fi
  done
  safe_work || fail 16
  if [ -e "$plugin" ]; then
    [ -d "$plugin" ] || fail 12
    if [ -n "$(ls -A "$plugin")" ] && ! is_clipdock "$plugin"; then fail 12; fi
  fi
  for folder in "$plugins"/*/; do
    folder=${folder%/}
    if [ "$folder" != "$plugin" ] && is_clipdock "$folder"; then fail 14; fi
  done
  if [ -e "$plugins/.__clipdock_lock_$id" ]; then fail 15; fi
  if [ -L "$module" ] || [ ! -f "$module" ] || [ ! -s "$module" ]; then fail 11; fi
}

# Every user can write in Resolve's folders, so root does its work in $work,
# which only root can enter, on the same disk. $plugins sees two renames only.
safe_work() {
  [ -O "$safe" ] || return 1
  case $(stat -f %Sp "$safe") in d????-??-*) ;; *) return 1 ;; esac
  [ -L "$work" ] && return 1
  [ ! -e "$work" ] || { [ -O "$work" ] && [ "$(stat -f %Sp "$work")" = drwx------ ]; }
}

# Stand in the real plugin folder: from here a swapped parent changes nothing.
in_plugins() {
  [ "$(pwd -P)" = "$plugins" ] && [ "$(stat -f %d .)" = "$(stat -f %d "$safe")" ]
}
enter_plugins() {
  cd "$support" && [ "$(pwd -P)" = "$support" ] || return 1
  [ -d "${plugins##*/}" ] || mkdir "${plugins##*/}" || return 1
  cd "${plugins##*/}" && in_plugins
}

# The old version waits in $work/backup until the new one has passed its check.
# While a backup exists, what is in place did not pass: put the old one back,
# also after a setup that was cut off earlier. On failure the backup stays.
restore() {
  if [ -d "$work/backup" ]; then
    if [ -e "$id" ] || [ -L "$id" ]; then
      rm -rf "$work/rejected"
      mv "$id" "$work/rejected" || return 1
    fi
    mv -h "$work/backup" "$id" || return 1
  fi
  rm -rf "$work"
}

give_up() {
  restore || fail 22
  fail "$1"
}

# Root could read any file through a link that someone puts in place of the
# module. "nobody" can read only what every user can read anyway.
copy_module() {
  [ -f "$module" ] && [ ! -L "$module" ] || return 1
  if [ "$(id -u)" = 0 ]; then
    sudo -u nobody cat "$module" > "$work/native" || return 1
  else
    cat "$module" > "$work/native" || return 1
  fi
  [ ! -L "$module" ] && [ -s "$work/native" ]
}

verify() {
  [ -z "$(find "$1" \( -type l -o ! -perm -444 -o -type d ! -perm -555 \) -print)" ] &&
    diff -rq -x WorkflowIntegration.node "$payload" "$1" &&
    cmp "$work/native" "$1/WorkflowIntegration.node"
}

install() {
  check
  enter_plugins || fail 20
  trap 'give_up 20' HUP INT TERM
  restore || fail 22
  (umask 077 && mkdir "$work") || fail 20
  # -X leaves the "downloaded from the internet" mark behind.
  cp -RX "$payload" "$work/stage" || give_up 20
  copy_module || give_up 17
  cp "$work/native" "$work/stage/WorkflowIntegration.node" && chmod -R u=rwX,go=rX "$work/stage" || give_up 20
  verify "$work/stage" || give_up 21
  if resolve_running; then give_up 10; fi
  in_plugins || give_up 20
  if [ -e "$id" ] || [ -L "$id" ]; then mv "$id" "$work/backup" || give_up 20; fi
  mv -h "$work/stage" "$id" || give_up 20
  if ! verify "$id"; then
    mv "$id" "$work/rejected" || fail 22
    give_up 21
  fi
  # Passed. One rename ends the claim of the backup before it is deleted.
  trap '' HUP INT TERM
  if [ -d "$work/backup" ]; then mv "$work/backup" "$work/old"; fi
  rm -rf "$work"
  echo "Installed and verified: $plugin"
}

case $action in
  check | install)
    support=${1:-/Library/Application Support/Blackmagic Design/DaVinci Resolve}
    resolve=${2:-/DaVinci Resolve[^/]*\.app/Contents/MacOS/Resolve\$}
    plugins="$support/Workflow Integration Plugins"
    plugin=$plugins/$id
    safe=$(dirname "$(dirname "$support")")
    work=$safe/.__clipdock_setup
    module="$support/Developer/Workflow Integrations/Examples/SamplePlugin/WorkflowIntegration.node"
    "$action"
    ;;
  tools)
    for tool in yt-dlp ffmpeg gallery-dl deno; do
      found=
      for folder in "$@"; do [ -x "$folder/$tool" ] && found=1; done
      [ -n "$found" ] || echo "$tool"
    done
    ;;
  message) message "${1:-}" ;;
  *) echo "Unknown action: $action" >&2; exit 2 ;;
esac
