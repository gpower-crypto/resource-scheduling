# Product walkthrough

A short self-guided walkthrough for a recruiter or technical interviewer (about five minutes). Screens are actual Chromium captures from the built application, not design proposals. Start the local app using [README](../README.md). Use `seed-admin@example.invalid` and your local password; select December 21, 2026 (Singapore time). The capture harness populated extra synthetic bookings via the authenticated API; the ordinary seed is intentionally smaller.

## 1. Understand availability
![Day timeline](screenshots/01-schedule.jpg)
The studio coordinator sees resources grouped by function, bookings plotted in time and a sticky timeline header. Search for Camera kit, switch Day / 3 days or change the display timezone. Existing bookings represent real persisted records.

## 2. Inspect, create and edit
![Booking details and history](screenshots/02-inspector.jpg)
Select Product photography. The inspector shows resource, dates, current version and change history. Click Edit, Move or Resize. For a new reservation, choose + New booking or a free cell; enter title, resource and explicit start/end dates.

![Keyboard-operable editor](screenshots/03-editor.jpg)
Move by 15 minutes using the editor's buttons or arrow-key controls; save. Alternatively drag the booking across the grid and resize from either edge. The local preview does not write until release; the database enforces availability. Navigate the grid with arrow keys and Enter, Escape to close the editor.

## 3. Resolve a real conflict
Open a separate browser profile/private window, sign in as the scheduler (not another tab sharing the same login). In each session prepare a new Camera kit booking on the same free interval; for example 16:00–17:00. Save the first, then save the second without changing its proposed interval.
![Second session's rejected booking draft](screenshots/04-conflict.jpg)
The first receives a committed reservation; the second receives HTTP 409 and retains its proposed title and interval. Inspect the conflicting times, change the draft or try the next-free-slot suggestion. The API and exclusion constraint prevent a second active overlapping booking. To exercise version conflicts, edit the same existing booking from both sessions, saving one before the other.

## 4. Manage resources and see calendar status
![Calendar status without an external account](screenshots/05-sync.jpg)
Calendar sync shows mapping and availability status. In the local profile, resources are intentionally unmapped; no external account is required. Fixture integration tests demonstrate imported busy periods, token recovery and stale availability rather than implying live synchronization.

![Resource management](screenshots/06-resources.jpg)
As admin, add or rename a resource; future active bookings prevent archiving. A viewer cannot mutate.

## 5. Review on a smaller screen
<img src="screenshots/07-mobile.jpg" alt="Responsive agenda on a 390-pixel viewport" width="390">

Use Agenda on mobile or a narrow browser. Booking selection and form editing remain available without dragging. Keyboard and automated accessibility coverage are documented in [verification](../evidence/release-acceptance.md).

## Technical demonstration
For the lost-response and stale-worker scenarios, use the actual automated tests rather than attempting to mimic errors in a presentation. The two-context test explicitly verifies one 201, one 409 and one winning booking in the server snapshot. The receipt recovery test lets a real create commit, aborts only its browser response, reloads and checks the committed receipt. See [test locations and interview questions](interview-preparation.md).
