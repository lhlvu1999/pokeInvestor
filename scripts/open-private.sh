#!/bin/sh
# Open a link in a private browser window, where no account is signed in yet. `npm run claude:login` uses this so that
# the sign-in page asks which account to use, instead of taking the one the everyday browser is signed in to.
# With no link it only says whether it could: exit code 0 when one of these browsers is installed.
for b in "Google Chrome:--incognito" "Brave Browser:--incognito" "Microsoft Edge:--inprivate"; do
  app="${b%%:*}"
  if [ -d "/Applications/$app.app" ]; then
    [ -z "$1" ] && exit 0
    exec open -na "$app" --args "${b##*:}" "$1"
  fi
done
exit 1
