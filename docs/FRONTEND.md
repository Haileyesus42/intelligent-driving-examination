# Operations frontend

## Navigation
| Role | Starts on | Menu |
|---|---|---|
| Manager | Queue | Queue, Live, Records, Insight, Admin |
| Auditor | Audit log | Queue (read only), Live, Records, Insight, Admin |
| Reviewer, second reviewer | Queue | Queue, Records (assigned tests) |
| Assessor | Queue | Queue |

## Screens
- **Queue** (`pages/Queue.tsx`): appeals, candidate requests, kit problems and assessments, split into what needs you and what waits on others. Built in the browser from the existing lists (`design/queue.ts`). There are no deadlines, because the server has none. The menu count is up to a minute old.
- **Case** (`components/Case.tsx`): events, evidence and decision side by side. Used to review a test, decide an appeal (each action is confirmed first) and score an assessment (leaving with unsaved entries asks first).
- **Records:** tests, candidate requests and the audit log.
- **Live:** a layout template with placeholder figures. No feed is connected and the page says so.

Oversight, Devices, Requests and the audit log use the same components. The printed candidate report keeps its own layout.

Errors say what to do; unknown addresses and records show "Not found".

## Design system
`web/src/design/`: tokens in `tokens.css`, components, and text in `strings.ts` (English only).
`/design` (component gallery) and `/preview` (screen proposals) exist in development and demo mode only.

## Keyboard (click or focus the evidence player first)
Space or K: play or pause. `,` `.`: one frame. Arrows: 5 seconds. `[` `]`: previous or next event. `-` `+`: speed. L: loop the selected event.

## Not available yet
Video playback and clips, live state and streams, adjudication, administration.
The camera tiles say so; they never show a playing or live state.
