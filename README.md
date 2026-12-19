# Tanusha's weight loss quiz: setup guide

Built from Coach Win's page. Same flow, design, quiz and scoring. What's different: the page is yours
(Tanusha, part of Coach Win's coaching team), Coach Win appears as your mentor, his and the WDT team's
results are labelled as theirs, and Singapore clients pay by international bank transfer.

Until everything in step 2 is filled in, a **red "Setup not finished" bar** shows at the top of the page and
lists what's missing. Don't share the link until it's gone.

## Files
- `index.html`: the whole website (landing page, quiz, result, booking page)
- `google-sheet-script.gs`: saves every lead, funnel event and payment receipt to YOUR Google Sheet / Drive
- `img/`: photos

## 1. Add your photos (JPG/PNG, each under ~400 KB)
- `img/tanusha.jpg`: your hero photo (portrait, 4:5). Added.
- `img/tanusha-before.jpg` / `img/tanusha-after.jpg`: your before/after in "My story" (3:4). Added. Your numbers are in `myStats`.
- `img/duitnow-qr.png`: your GXBank DuitNow QR. Added.
- `img/me-before.jpg` / `img/me-after.jpg`: Coach Win's before/after, used in the "Meet my mentor" card. Already there.
- `img/results/01.jpg` … `43.jpg`: Coach Win's WDT team results. Already there. The page says they come from
  Coach Win's coaching team and are not your own clients. When you have your own client results (with their
  permission), we can add a separate "My clients" section.

## 2. Fill in your settings
Open `index.html`, find **1. EDIT THESE SETTINGS** near the top of the `<script>`, and fill in every `[...]`:
- `story`: your short story, in **both** `en:` and `ms:` (why you care about health, why you joined Coach Win's team)
- `calendly`: your 30-min consultation event link
- `payment`: `bank`, `accName`, `accNo`, `swift`, `whatsapp` (all YOUR OWN account and number). Fee RM50, normally RM150.
- `paymentSG`: S$50, normally S$150. Singapore clients transfer the RM equivalent by international (SWIFT) transfer.
  Malaysia pays into GX Bank (DuitNow QR or transfer). GXBank only takes DuitNow transfers inside Malaysia, so Singapore pays into your Hong Leong Bank account (SWIFT HLBBMYKL).
- `sheetUrl`: from step 4
- `social`: your Instagram / TikTok handles (without @). Empty = hidden. The footer always links to @coachwin_ as "My mentor".
- `callsPerDay`: the page says "I only take 5 consultation calls a day". Change the number to what's true for you.

All other wording is under **2. WORDING** (`en:` and `ms:`). When you change one language, change the other too.

## 3. Show quiz answers in Calendly (2 min)
Calendly → your 30-min consultation event → **Booking questions** → make the **first** custom question
"Quiz result" (multi-line, optional). The quiz fills it in, so the booking email shows the lead's scores and WhatsApp.

## 4. Your own Google Sheet (10 min)
Use a NEW Sheet in your own Google account. Don't reuse Coach Win's.
1. Create a new Google Sheet → **Extensions → Apps Script**.
2. Delete the sample code, paste in everything from `google-sheet-script.gs`, Save.
3. Calendly → Integrations & apps → API and webhooks → **Personal access tokens** → Generate new token.
   In Apps Script: **Project Settings** (gear) → **Script Properties** → Add: `CALENDLY_TOKEN` = your token.
4. Next to Run, choose `testCalendly`, press **Run**, and allow access (this also creates the "Quiz receipts" folder in your Drive).
5. **Deploy → New deployment → Web app**. Execute as: *Me*. Who has access: *Anyone*. Deploy.
6. Copy the Web app URL (ends in `/exec`) into `sheetUrl` in `index.html`.
7. **Share the Sheet with Coach Win** (Share button → his email → **Editor**) so he can track your leads too.

You'll get a **Leads** tab (Status: Started → Halfway → Finished → Receipt sent → Booked; tick "Paid?" when the money
is in) and a **Funnel** tab. Receipts are saved in your Drive folder "Quiz receipts".

## 5. Put it online for free (GitHub Pages)
1. Free account at github.com → **New repository** (e.g. `quiz`), Public.
2. **Add file → Upload files** → drag in `index.html` and the `img` folder → Commit.
3. **Settings → Pages** → Deploy from a branch → `main` / root → Save.
4. After a minute your link is `https://YOURNAME.github.io/quiz/`.

## 6. Test before you share it
1. Open `…/quiz/?preview` and click through every screen with the bottom bar, in EN and BM, as Malaysia, Singapore and Other.
   Nothing is saved in preview.
2. Do one real test lead on the normal link: check the row in your Sheet, the receipt in your Drive, and that the calendar opens.
   Then delete your test rows.

## Links for your bio
Add `?src=` so the Sheet shows where each lead came from: `…/quiz/?src=ig`, `…/quiz/?src=tiktok`, `…/quiz/?src=threads`.
Add `lang=ms` to open in BM: `…/quiz/?lang=ms&src=ig`.

## How the result page decides
"Hot leads" (urgent, or want to start within a month) see the call offer straight away. Everyone else sees a free tip first,
then the same offer. Change the rule in `qualifies()` in `index.html`.
