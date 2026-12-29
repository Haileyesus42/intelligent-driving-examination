# Operations frontend

## What is rebuilt
- **App shell** (`web/src/components/Shell.tsx`): sections by role, connection state, light or dark theme (dark by default).
- **Sessions** (`web/src/pages/Sessions.tsx`): sortable, filterable table; rows stack on phones; arrow keys and Enter.
- **Evidence view** (`web/src/pages/Replay.tsx`): one master clock drives the map or driver view, timeline, events, vehicle data.

- **Independent assessment:** assessors get *My assessments* and a score sheet; managers assign on the session page; comparison at `/sessions/:id/comparison`.

Appeals, Oversight, Devices, Requests, Audit, Live and Report keep their old page design inside the new shell.

## Design system
`web/src/design/`: tokens in `tokens.css`, components, and text in `strings.ts` (English only).
`/design` (component gallery) and `/preview` (screen proposals) exist in development and demo mode only.

## Keyboard (click or focus the evidence player first)
Space or K: play or pause. `,` `.`: one frame. Arrows: 5 seconds. `[` `]`: previous or next event. `-` `+`: speed. L: loop the selected event.

## Not available yet
Video playback and clips, live state and streams, adjudication, administration.
The camera tiles say so; they never show a playing or live state.
