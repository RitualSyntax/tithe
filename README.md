# Tithe

Invoices, expenses and a running tax estimate for self-employed work. It's a PWA, like Forge. Everything is stored on your phone, and there's no server apart from the optional Google mail script.

## Put it online

1. Make a new GitHub repo, e.g. `RitualSyntax/tithe`.
2. Upload everything in this folder (the `mail-script` folder can stay out if you like).
3. In the repo, go to Settings → Pages → Deploy from branch → `main` / root.
4. Open the Pages URL in Chrome on your phone, then use the menu → **Add to Home screen**.
5. Open the app, tap the gear and fill in your details and bank info.

## Make "Complete & send" actually email the invoice

(The same script also lets Grimoire import recipes from links.)

The app can't send email by itself, so it uses a small Google Apps Script running on your own Gmail. It's free and sends from your address, and sent invoices show up in your Gmail Sent folder.

1. Go to https://script.google.com → **New project**.
2. Delete what's there and paste in `mail-script/Code.gs`.
3. Change `TOKEN` at the top to a long random string.
4. Pick `authorise` from the function dropdown → **Run** → allow Gmail access. (Google shows an "unverified app" warning because it's your own script. Click Advanced → Go to project.)
5. Click **Deploy → New deployment** → type **Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone** (the token is what keeps other people out)
6. Copy the web app URL (it starts `https://script.google.com/macros/s/...`).
7. In Tithe settings, paste the URL and the same token, then tap **Test mail script**.

Gmail lets a personal account send roughly 100 emails a day from a script, which is plenty.

If you edit the script later, use **Deploy → Manage deployments → Edit → New version**, or the URL keeps running the old code.

If you don't set up a script, **Complete & send** opens the Android share sheet with the PDF attached instead, and the client's email is copied so you can paste it in.

## Work calendar

The **Work** tab has a month calendar. Tap a day, then **+ Add job**, and fill in who it's for, what, where, dates, call and finish times, and your rate. Pencilled jobs show as dashed days, confirmed ones as solid red.

- Jobs go into a **Work** calendar in your Google Calendar automatically. Timed jobs remind you an hour before call time, and pencilled ones are marked "(Pencil)".
- When a job's finished, it shows under **Ready to invoice**. Tap it and the invoice fills itself in with one line per job.
- Your usual day rate and the calendar name are in Settings.

**Possible work from email:** Tithe checks your inbox (the account the script runs on) for the last 3 weeks, looking for emails that read like job enquiries. Any that mention a future date show at the top of the Work tab with the date, call time, venue and rate it found. **Add** turns one into a pencilled job (and a new client if needed), **Email** opens the thread, and **Ignore** hides it. It checks when you open the app (every half hour at most), or tap **Check email**. A number on the Work tab shows how many are waiting.

- **I'm free** replies in the same thread ("Yes, I'm free 11–13 Dec…"), then opens the job ready to save as a pencil. **Can't do it** sends a polite no. You can edit either message before it goes, and change the wording in Settings.
- If an enquiry overlaps a job you've already got, it says **Clashes with …**.
- When a later email in that thread sounds like a confirmation (or a cancellation), it shows under **Updates on your pencils** with a one-tap **Mark confirmed** / **Mark cancelled**.
- Dates it understands include "12th–14th December", "December 12–14", "12th, 13th and 14th", "Fri–Sun", "this weekend", "Friday 18th", "3 days from the 12th", "a two-day install", "30th Dec – 2nd Jan" and "12/12 – 14/12".

Turn it off in Settings.

This needs the latest `mail-script/Code.gs` (paste it in, put your token back, then Deploy → Manage deployments → New version).

## Clients are companies

A client can have lots of people emailing you from different addresses, and a separate accounts address for invoices:

- **Invoice email**: where invoices and payment reminders go, e.g. the accounts team. Nothing else goes there.
- **Email domains**: e.g. `company.co.uk, parentcompany.com`. Anyone emailing from those counts as this client (subdomains too).
- **People**: the people who book you. Added automatically when you take a job from their email. Replies and pencil check-ins go to them.
- **Merge**: if the same company got added twice, open one, pick the other under Merge and its jobs, invoices and people move across.
- Each client can have its own day rate, hours in a day and overtime rate. Blank means your usual ones from Settings.

## Rates and overtime

- Rates can be per day, half day, hour or whole job.
- Set your **hours in a standard day** (10 by default) and **overtime** (time and a half by default, or straight/double time or a set £/hr) in Settings. A day that runs over gets overtime added as its own invoice line.
- Jobs also have **extras** (per diem, travel, parking, hotel, other) which go on the invoice as separate lines, and **on the day** details (contact, phone, parking, kit, running order) which also go in the calendar event.
- Enquiry emails are checked for hourly rates ("£30 an hour", "£28ph", "hourly rate of £32"), half days, flat fees, overtime ("OT £40/hr", "time and a half after 10 hours", "12 hour day") and per diems.

## Nothing gets sent without you

- **Quote**: on a possible job, tap **Quote**. Check the rate, and it emails a PDF quote in the same thread, then pencils the job in.
- **Chasing payments**: overdue invoices show on Home with a **Chase** button. You see and edit the email first, can attach the invoice again, and can add the late payment compensation line.
- **Daily overdue email**: at 9am your Google script emails you a list of anything overdue, so you know who to chase. Turn it off in Settings.
- **Pencils to chase**: if a pencil hasn't been confirmed after 5 days (change it in Settings) it shows on the Work tab with **Check in**, which emails the person who booked you.
- **Mileage**: finished jobs with a venue show under **Mileage to claim**. Google Maps works out the distance from your home address, you check it and tap **Add as expense**.

## Monzo (seeing when you've been paid)

Tithe can look at money coming into your Monzo account and match it to invoices (by the invoice number in the reference, the amount, or the client's name). Matches show under **Money in** with **Mark paid**. It can only read, not move money. Payment emails that mention an invoice number ("remittance advice") show up there too.

One-off setup:

1. Go to **developers.monzo.com** and sign in with your Monzo email. Tap the link they email you, then approve in the Monzo app.
2. Click **Clients → New OAuth Client**. Name it **Tithe**, set **Confidentiality** to **Confidential**, and for **Redirect URL** paste the address shown in Tithe → Settings → Monzo (it's your Google script's URL). Submit.
3. Copy the **Client ID** and **Client secret** into Tithe → Settings → Monzo and tap **1. Connect**.
4. Monzo's login opens. Enter your email, tap the link they send you, and you'll land on a page saying **Connected to Monzo**. Then open the Monzo app and approve access.
5. Back in Tithe, tap **2. Pick account** and choose your **Business** account.

Monzo makes you re-approve every 90 days. Tithe warns you near the time: just tap **1. Connect** again.

## Art commissions (Ritual Syntax)

Art and technical work live side by side. Every job, invoice and client is labelled **Art** or **Tech**, and the Work and Invoices tabs have All / Technical / Art filters.

**Setup**
1. In the art Gmail: Settings → Forwarding and POP/IMAP → forward a copy of incoming mail to your work Gmail, keeping a copy in the art inbox.
2. In your work Gmail: Settings → Accounts → **Send mail as** → add the art address, so replies and invoices can go out from it. Without this they still send, but from your work address, and Tithe tells you.
3. In Tithe: Settings → **Art (Ritual Syntax)** → put in the art email address.

**What happens**
- Mail sent to the art address shows in Possible work labelled Art, even with no date (commissions often don't have one). A date in the chain is read as the deadline.
- Each possible job has a **Brief**: their side of the email chain with greetings, sign-offs and quoted replies stripped, plus the key bits pulled out (budget, deadline, size, format, how they'll use it). Once it's a job, new emails on the thread get added to the brief and the job is flagged **New info**.
- Art jobs are one flat **commission fee** for the whole thing, with a **deposit %** (default from Settings) and a **licence** line, pre-filled from how they said they'll use it.
- Confirmed art jobs show under **Deposits to send**. Tap one to make the deposit invoice. It's linked to the job.
- When the job's done, the final invoice takes every linked deposit off automatically ("Less deposit paid, INV-…"). If a deposit isn't marked paid yet, it asks first. A deposit invoice you made by hand gets offered for linking if it mentions "deposit".
- Art invoices and quotes use the sigil design with the art name, tagline, website and art email, and the licence gets its own section. Technical invoices stay plain.
- Replies, quotes, invoices and chasers for art go out from the art address and are signed with your art sign-off.
- Earnings and the Tax tab split income into Technical and Art. It's still one self-employment return. The CSV marks each sale as technical or art.

## Sync between devices

Tithe can keep your phone and PC (or any number of devices) in step, through the same Google script. Nothing else to sign up for.

1. Update the script (below) and run **authorise** again. It asks for Google Drive this time.
2. On your phone: Settings → tick **Sync between my devices** → Save. Everything gets copied into a **Tithe sync** folder in that Google account's Drive.
3. On the other device: open Tithe, put in the same script URL and token, tick **Sync between my devices**, Save. It pulls everything down.

After that it syncs a few seconds after any change, whenever you open or switch back to Tithe, and every few minutes while it's open. If you're offline, changes wait and go when you're back.

- Changes merge item by item, so editing a job on one device and an invoice on the other keeps both. If the same thing is edited on both, the newest edit wins.
- Deleting something deletes it everywhere.
- Receipt photos are stored as separate files in the same Drive folder.
- **Sync devices now** in Settings forces a sync and shows when it last happened.
- The Drive copy is also a running backup. On a new phone, set up sync and it all comes back.

## Google script update for all this

Paste the latest `mail-script/Code.gs` in, put your token back on line 4, then run **authorise** and Allow (it asks for Maps, Google Drive for sync, and for running daily on its own, for the 9am overdue email), then Deploy → Manage deployments → New version.

## How things work

- **Invoice numbers** count up automatically (`INV-0001`...). Change the prefix in settings, e.g. `RS-`.
- **Receipt scanning** reads the photo on the phone (Tesseract) and fills in the total, VAT, date, supplier and a guessed category. Always check what it fills in. It needs a connection the first time it loads the reader.
- **Mileage** is claimed at 45p a mile, dropping to 25p after 10,000 miles in a tax year. If you claim mileage, you can't also claim fuel or other car costs.
- **Tax** follows the 2026/27 rates for England, Wales and NI. The rates are in the `R` object at the top of `app.js`, so check them each April.
  - Income counts when it's paid (cash basis) unless you switch it in settings.
  - Put your PAYE salary for the year in "Other taxable income" so the estimate knows your tax-free allowance is already used up.
  - The £1,000 trading allowance is used automatically when it beats your real expenses.
  - The estimate doesn't cover student loans, pension relief, Scottish rates or anything clever, so check with HMRC or an accountant before you file.
- **CSV export** on the Tax tab lists every income and expense line with the Self Assessment box it belongs in.
- **Backups**: the data only lives on the phone. Export a backup from settings every so often, especially before changing phones or clearing Chrome data.

## Making Tax Digital

Sole traders with income over £30k (from April 2027) or £20k (from April 2028) have to send quarterly updates through MTD-compatible software. HMRC checks your income from two tax years earlier. Tithe can't submit to HMRC, but its CSV export can be imported into the free MTD bridging tools.
