# Third-party software

nexfolk itself is under the AGPL-3.0 (`LICENSE`). This lists what it brings along from others and that is not
fetched by the package managers alone: files that lie in this repository or go into the image as they are.

| What | Where | Authors | Licence | Text |
|---|---|---|---|---|
| Lucide icons in the interface (`lucide-react`) | in the built frontend | Lucide Contributors, Cole Bemis (Feather) | ISC | `frontend/public/licenses/lucide.txt` |
| Inter for the interface (`@fontsource-variable/inter`) | in the built frontend | The Inter Project Authors | OFL-1.1 | `frontend/public/licenses/fonts.txt` |
| Inter for the address labels: Regular and SemiBold as static cuts made from the same Fontsource files by `backend/scripts/label_fonts.py` (Latin, Latin Extended, Greek, Cyrillic, Vietnamese) | `backend/app/assets/fonts/Inter-*.ttf`, and embedded in each PDF only as the glyphs it uses | The Inter Project Authors | OFL-1.1 | `backend/app/assets/fonts/Inter-OFL.txt` |
| The Immich logo (windmill) on the cards **Immich** and the button **From Immich**, as SVG paths from the icon collection dashboard-icons (homarr-labs), drawn on a neutral tile; a trademark of the Immich project, used only to point to the service the cards connect to, no endorsement implied | `frontend/src/vendor/neximmich/ImmichMark.tsx` (from the shared module immich 0.1.1) | Immich project (logo), homarr-labs (collection) | trademark of the Immich project; collection Apache-2.0 | none needed for the paths; https://github.com/immich-app/immich |
| SQLite 3.54.1, the database, built from sqlite.org's source by `docker/sqlite.sh` (instead of Debian's older library) | `/usr/local/lib/libsqlite3.so.0` in the image | The SQLite developers (sqlite.org) | Public Domain | none needed, see https://sqlite.org/copyright.html |

## Python packages with a binary inside

| Package | What it does here | Licence |
|---|---|---|
| pypdf (tests only, not in the image) | reads the text of the PDFs in the tests | BSD-3-Clause |
| Pillow | reads and makes pictures | MIT-CMU |
| pillow-heif | reads HEIC photos from iPhones; BSD-3-Clause for its own code, the binary wheels are **GPLv2** as a whole, see below | BSD-3-Clause / GPL-2.0 |

### HEIC photos: pillow-heif and the libraries it brings

Its binary wheels, and so the container image, contain:

| Library | Licence |
|---|---|
| libheif | LGPL-3.0 |
| libde265 | LGPL-3.0 |
| x265 | GPL-2.0-or-later |

The wheel ships these notices in `pillow_heif-*.dist-info/licenses/`. GPL-2.0-or-later and LGPL-3.0 may be combined
with an AGPL-3.0 work, and the source of every part is public.

## Python packages added by features

| Package | What it does here | Licence |
|---|---|---|
| tzdata 2026.6 | the time zones by name, so that birthdays and reminders count in the right zone | Apache-2.0 |
| http-ece 1.2.1 | encrypts a notification for one browser (Web Push, RFC 8291, aes128gcm): the birthdays of the day | MIT |
| reportlab 5.0.1 | sets the address labels as a PDF | BSD-3-Clause |
| charset-normalizer | brought by reportlab | MIT |

## Programs in the image

| Program | What it does here | Licence |
|---|---|---|
| gosu (Debian `gosu`) | drops root at the start, so nexfolk runs as `PUID`/`PGID` | Apache-2.0 |
| curl (Debian `curl`) | the container's health check | curl (MIT-style) |

The other dependencies are listed in `backend/requirements.txt` and `frontend/package.json` and come with their own
licence files; the About page names the main ones.
