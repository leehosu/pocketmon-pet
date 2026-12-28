# Hook 설치

메뉴바 아이콘의 **Claude Code 훅 연결**을 누르면 자동으로 등록된다. Node.js가 없어도 된다.
아래는 직접 등록하는 방법이다. 직접 등록한 뒤 메뉴로 다시 연결하면 중복 없이 교체된다.

`~/.claude/settings.json`의 hooks에 아래를 추가한다(경로는 이 레포 절대경로로):

동일한 command를 4개 이벤트에 등록한다(SessionStart=등장, PostToolUse=기술,
UserPromptSubmit=달리기 시작, Stop=idle 복귀):

```json
{
  "hooks": {
    "SessionStart":     [ { "hooks": [{ "type": "command", "command": "node /ABSOLUTE/PATH/pocketmon-pet/hook/pocketmon-hook.js" }] } ],
    "PostToolUse":      [ { "hooks": [{ "type": "command", "command": "node /ABSOLUTE/PATH/pocketmon-pet/hook/pocketmon-hook.js" }] } ],
    "UserPromptSubmit": [ { "hooks": [{ "type": "command", "command": "node /ABSOLUTE/PATH/pocketmon-pet/hook/pocketmon-hook.js" }] } ],
    "Stop":             [ { "hooks": [{ "type": "command", "command": "node /ABSOLUTE/PATH/pocketmon-pet/hook/pocketmon-hook.js" }] } ]
  }
}
```

훅은 이벤트를 `~/.pocketmon/events.jsonl`에 append하며, 앱이 이를 감시해
XP·활동 애니메이션(달리기/기술)에 반영한다.
