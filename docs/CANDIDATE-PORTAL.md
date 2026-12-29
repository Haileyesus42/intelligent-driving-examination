# Candidate portal

A page at `/candidate` where a candidate sees their own result, appeals a fault and sends data requests. Built and tested against **mock data only**. Not reviewed by a lawyer or a security tester.

## Flow
1. A **manager** opens the session and presses *Release result to candidate*. The server makes a 12-character code (`XXXX-XXXX-XXXX`, no look-alike characters) and shows it **once**. Only a keyed hash is stored. Issuing again replaces the old code. Not allowed while a result is still scoring.
2. The manager gives the candidate the address and the code (in person, on paper).
3. The candidate signs in with the code **and the last 4+ characters of the ID reference on file**. Every failure gives the same message. Five wrong ID tries lock that code for 15 minutes. Login is also limited to 10 per minute per address.
4. The candidate sees: result, score by area, each fault (what was measured, the limit, how to improve), what they did well, appeal status, consent record, rights.

## What the candidate does not see
Reviewer names, AI confidence, kit or device ids, other candidates, internal notes, the AI's objections. The API builds a separate candidate view; it does not filter the staff one.

## Appeals
- One appeal per test, about **one** fault, 15–1000 characters. The staff appeal screens assume one appeal per session; multi-fault appeals need that model extended.
- Window: `APPEAL_WINDOW_DAYS` (default 14) from the **first** release; issuing a new code keeps the deadline. **The real period must come from the licensing authority's rules.**
- Only a fault still counted can be appealed. Invalid tests cannot be appealed (they get a re-test path instead).
- Goes to the reviewer with the fewest open appeals, then follows the normal flow (AI challenge, second blind approver).
- Reviewers who are blind to identity see the candidate's words with their name masked (`[name]`). This is best effort: it cannot catch a nickname, a phone number or a description. The form tells candidates not to include them.
- **No automatic AI re-analysis is run.** The appeal log says so.

## Data requests
Withdraw consent, delete data, correct details. Up to 3 open per test. Managers see them under *Requests* and must record what was done. **Nothing is deleted automatically.** Whether a record must be kept by law is a human decision.

## Security design
- Candidate token: HMAC-signed, 30 minutes, key derived separately from the staff JWT key, in its own cookie (`fetena_cand`, HttpOnly, SameSite=Strict, path `/api/candidate`). It is checked against the database on each request, so revoking or expiring access works at once.
- Staff `authenticate` now rejects any token without a known staff role.
- Tests prove a candidate cookie does nothing on staff routes and a staff cookie does nothing on candidate routes.
- All candidate actions are written to the hash-chained audit log; the code is never logged.

## Config
| Variable | Default | Meaning |
|---|---|---|
| `CANDIDATE_LINK_DAYS` | 30 | How long a code works |
| `APPEAL_WINDOW_DAYS` | 14 | How long after release an appeal is accepted |

## Known gaps
- The ID check is a **weak second factor**. The reference shown on staff screens is already masked (`Fayda ••••4821`), so four digits are all the candidate types; anyone who has both the code and those digits gets in. Treat the code like a password.
- The code is handed over by staff. There is no SMS or email delivery, and no way to resend other than issuing a new one.
- English only. Amharic and other languages are not done.
- No notification when an appeal is decided; the candidate must come back and look.
- Appeal outcome text is generic. A written reason for the candidate is not stored.
- Data-request answers are not shown to the candidate in words (only open/answered).
- No video or replay is shown to the candidate.
- Retention periods and the appeal window are placeholders until the authority sets them.
