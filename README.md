# Saha Programı · Court Schedule

[Open the calendar](https://melihberksonmez.github.io/tennis-court-reservation/)

A Turkish and English schedule for one court, hosted on GitHub Pages with no build step. Reservations are saved in this repository on the main branch.

## Telefonda kullanım

1. **Bugün** ile bugüne dönün. Başka bir tarih için haftanın gününe veya ay adına dokunun. Oklar haftayı değiştirir.
2. Boş saate dokunun, ad yazın veya önerilerden seçin, **Kaydet** düğmesine basın. Kayıt onayını bekleyin.
3. Bir rezervasyona dokunup **Düzenle veya taşı** ile isim, tarih ya da saati değiştirin. Haftalık kursa çevirmek için **Her hafta tekrarla** seçeneğini işaretleyin.
4. Bir kursta yalnızca seçilen dersi ya da o tarihten sonraki dersleri değiştirebilirsiniz. **Sadece bu dersi iptal et** diğer haftaları etkilemez. **Bu tarihten itibaren bitir** geçmişi korur. **Tüm kursu sil** geçmiş dersleri de siler.
5. Bir işlem doğrulanamadıysa yeniden kaydetmeden önce programı yenileyin. Kişisel bilgileri girmeyin. İsimler ve saatler herkese açık GitHub kayıtlarında görünür.

## Access and hosting

- Serve the root of main with GitHub Pages. The public view shows availability. The underlying JSON and Git history are public, including names and times. Use first names or aliases only. The read-only interface is not an access control for data.
- Choose **Yönetici / Admin** and enter a fine-grained GitHub personal access token scoped to this repository with Contents read and write. Never commit a token. Only use the remember option on a personal device. Sign out with **Çıkış yap / Sign out**. A successful read alone does not guarantee write permission.
- Previously saved token and language preferences are supported. Reload old tabs after upgrades. The old application does not understand course exceptions or end dates.
- The schedule uses Europe/Istanbul time. Court, hourly slots and timezone are in schedule.js. The GitHub Contents API URL and main branch are in storage.js. Update existing data before changing the allowed court or hours.

## Install on Android

Open the site in Chrome, tap **Uygulamayı yükle** and confirm. If Chrome does not offer the native prompt, follow the instructions in the dialog. The app appears as **Kort** on the home screen. Open it online the first time. If needed, sign in from Yönetici and choose the remember option only on your personal phone.

The service worker is scoped to this project. It preloads the interface and icons only. It never caches GitHub API responses, writes or credentials. The page keeps a time-stamped copy of confirmed slots for offline reading. It stores names persistently only for remembered admins, otherwise names last for the signed-in session. Sign-out clears the copy. Browsers may clear local data. The schedule in the repository is always authoritative.

Offline mode is read-only. The app refreshes when connectivity returns. No changes are queued. If a save is interrupted, check the schedule online before retrying.

For each UI release bump the cache release in service-worker.js, keep the asset list in sync with the HTML and imports, and publish the files together. Existing installations check for updates on launch and periodically. **Güncelle** applies a waiting version early. An open editor or in-progress save defers reload. Run the complete offline test suite with `node --test tests/*.test.mjs`.

## Schedule rules

Phones open on a day. Larger screens open on a week. Tap the month to jump to any date or a weekday header to see that day. For a one-time booking tap a free hour, enter a name, and save. Suggestions come from existing bookings and courses. No separate contact list is stored.

To reschedule, open a booking and edit the destination. Every move is one file update. A course repeats weekly from startDate through optional endDate (inclusive), excluding skipDates. Weekdays run from Monday (0) to Sunday (6). Moving just one class creates an exception and an independent booking. Editing future classes splits the pattern and retains prior lessons. A later one-off conflict can be explicitly skipped. Unresolved overlaps block the change.

Data lives in data/reservations.json with a reservations array and an optional courses array. Existing records remain readable. The booking form only collects the name. Duplicate slots are flagged without silently deleting records.

The app reads and validates the latest data before saving a copy, retries version conflicts up to three attempts, and checks for a lost acknowledgement before reporting an uncertain save. After a network error, refresh and verify the slot before trying again. Invalid or missing data blocks writes. Restore a known good version from history if needed, taking care to preserve newer bookings.

## Development

Use a modern browser and serve the files over HTTP for ES modules. A local copy uses the live repository unless you mock the API. Run the offline scheduling and storage tests with Node 22.12+ using `node --test tests/schedule.test.mjs`. The tests mock GitHub and never write live data.
