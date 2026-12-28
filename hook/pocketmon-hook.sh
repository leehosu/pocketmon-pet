#!/bin/sh
# AI-GENERATED: Claude Code 훅. 이벤트 종류($1)를 앱이 읽는 로그에 한 줄 덧붙인다.
cat >/dev/null
case "$1" in
  sessionStart|toolUse|busyStart|busyEnd) ;;
  *) exit 0 ;;
esac
dir="$HOME/.pocketmon"
mkdir -p "$dir"
now=$(date +%s)
printf '{"id":"sh:%s:%s:%s","kind":"%s","ts":%s000}\n' "$1" "$now" "$$" "$1" "$now" >>"$dir/events.jsonl"
