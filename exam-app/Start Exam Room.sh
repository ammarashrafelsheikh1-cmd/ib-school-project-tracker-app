#!/bin/sh
# Starts Exam Room on Linux, on a Chromebook with Linux turned on, and on a Mac through the .command file.

pause() {
  if [ -t 0 ]; then
    printf 'Press Enter to close this window. '
    read -r _
  fi
}

cd "$(dirname "$0")" || exit 1

if [ ! -f server.js ] || [ ! -f tools/start.js ]; then
  echo
  echo "Some Exam Room files are missing next to this one."
  echo "Unpack the whole download first, then start it from the unpacked folder."
  echo
  pause
  exit 1
fi

# A window opened by double-click does not always know the places where Node.js is installed.
node=""
for place in "./node/$(uname -m)/node" "$(command -v node 2>/dev/null)" /opt/homebrew/bin/node /usr/local/bin/node /usr/bin/node; do
  if [ -n "$place" ] && [ -f "$place" ] && [ -x "$place" ]; then
    node="$place"
    break
  fi
done

if [ -z "$node" ]; then
  echo
  echo "Exam Room needs a free program called Node.js, and this computer does not have it."
  echo
  if [ "$(uname)" = "Darwin" ]; then
    echo "1. Go to https://nodejs.org and download the version marked LTS."
    echo "2. Open the downloaded file and follow the steps."
    echo "3. Double-click \"Start Exam Room\" again."
  else
    echo "1. Go to https://nodejs.org/en/download and get version 22 or later for Linux."
    echo "   The version in the system's own software store is often too old."
    echo "2. Start Exam Room again."
  fi
  echo
  echo "On a school computer you may need to ask IT staff to install it."
  echo
  if [ -t 0 ] && [ "$(uname)" = "Darwin" ]; then
    printf 'Press Enter to open nodejs.org. '
    read -r _
    open https://nodejs.org
  else
    pause
  fi
  exit 2
fi

"$node" tools/start.js
code=$?
if [ "$code" -ne 0 ] && [ "$code" -ne 3 ]; then
  echo
  echo "Exam Room stopped. If you did not expect that, the reason is shown above."
fi
pause
exit "$code"
