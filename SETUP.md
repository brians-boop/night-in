# Our night in: home server setup (Ugreen NAS)

A shelf app for nights in: video games, vinyl and board games as a grid of covers, with filters (co-op or versus, couch or online, mood, genre, length and more) and a "Pick for us" button. It runs on a home NAS and opens on a tablet over home Wi-Fi.

Cover art and details come from:

- **IGDB** for video games
- **Discogs** for vinyl
- **BoardGameGeek** for board games

Each needs its own free key. The app works without any of them. A category without a key just uses your own photos.

---

## How it runs

`docker-compose.yml` uses the standard `node:22-alpine` image. On every start, the container:

1. downloads the latest code from this GitHub repo into a `code` folder,
2. starts the app.

If GitHub can't be reached, it starts the version it last downloaded.

Your collection and covers live in a `data` folder next to the compose file. Your keys live only in the compose file on the NAS. Neither one is ever in this repo.

## 1. Set it up on the NAS

1. In UGOS **Files**, make a folder for the app, for example `docker/night-in`.
2. Open the **Docker** app and go to **Project**, then **Create**. Name it `night-in` and set its path to that folder.
3. Paste the contents of `docker-compose.yml` from this repo into the compose box. Fill in any keys you have (see section 3), then deploy.
4. Open the container log. You should see:

   ```
   Cloning into '/code'...
   Our night in is running on port 8787. Data folder: /data
     games lookup: on
     ...
   ```

If the repo ever moves to another account or name, change the `REPO=` line in the compose file and redeploy.

## 2. Open it on the tablet

1. Find the NAS's IP address in UGOS under **Control Panel → Network** (for example `192.168.1.50`).
2. In Chrome on the tablet, go to `http://<that IP>:8787`.
3. Add it to the home screen: in Chrome's **⋮** menu, look for **Add to home screen** or **Install app**, or check **Share…**.

**Tip:** give the NAS a fixed IP address in your router (a "DHCP reservation") so the address never changes.

---

## 3. Lookup keys (optional, any or all)

Paste each key between its quotes in the compose file on the NAS, save, then redeploy. The log shows `lookup: on` for each category that has a key.

### Video games: IGDB (via Twitch)

1. Sign in at **dev.twitch.tv/console**. Twitch requires two-factor authentication for developer apps.
2. Click **Register Your Application**:
   - Name: anything unique
   - OAuth Redirect URL: `http://localhost`
   - Category: **Application Integration**
   - Client type: **Confidential**
3. Open the app and copy the **Client ID** into `IGDB_CLIENT_ID`.
4. Click **New Secret** and copy it into `IGDB_CLIENT_SECRET`.

### Vinyl: Discogs

1. Go to **discogs.com/settings/developers**.
2. Click **Generate new token**, then copy it into `DISCOGS_TOKEN`.

### Board games: BoardGameGeek

1. Register an application at **boardgamegeek.com/applications** as a personal, non-commercial app.
2. Once it's approved, create a token and copy it into `BGG_TOKEN`.

### Steam library sync

1. Get a free key at **steamcommunity.com/dev/apikey**. It asks for a domain name; any name works for personal use, such as `night-in.local`. Copy the key into `STEAM_API_KEY`.
2. Put your Steam ID in `STEAM_ID`. That's either the 17-digit number in your profile link (`steamcommunity.com/profiles/7656...`) or your custom profile name (`steamcommunity.com/id/yourname`).
3. On Steam, go to **Profile → Edit Profile → Privacy Settings** and set **Game details** to **Public**. Steam only shares owned games for public profiles.
4. In the app, open **Tools → Sync Steam library**.

### Extra game covers: SteamGridDB (optional)

The cover finder also checks the Steam store, with no key needed. For even more coverage, especially older and console games, add SteamGridDB:

1. Sign in at **steamgriddb.com** (it uses a Steam login).
2. Go to **Preferences → API** and generate a key, then copy it into `STEAMGRIDDB_KEY`.

### PlayStation library sync (optional)

Sony has no official API for this. The sync uses the same unofficial web API that library.playstation.com uses, so it could stop working if Sony changes it.

1. Sign in at **playstation.com** in a browser.
2. In the same browser, open **https://ca.account.sony.com/api/v1/ssocookie**. It shows `{"npsso":"..."}`.
3. Copy the 64-character value into `PSN_NPSSO`, then redeploy.
4. In the app, open **Tools → Sync PlayStation library**.

The NPSSO code works like your PlayStation password: keep it only in the compose file on the NAS. It lasts about two months, and getting a new one cancels the old one. When it expires, the sync says so; repeat these steps.

The sync adds digital PS4 and PS5 games (not disc games or PS3/Vita). Games you only have through PS Plus get a **PS Plus** label and filter. If a PS Plus game later drops out of your library, it's labeled **PS Plus · gone**. You can correct any game with the PS Plus checkbox in its Edit form, and syncs will leave your choice alone.

**Never commit a compose file with real keys to this repo.** The repo is public.

---

## Using it

- **Add an item:** tap **Add**, type a name, tap **Search**, then tap the right match. The cover, year and tags fill in. Adjust anything, then **Save** (or **Save & add another**).
- **Your own photos:** tap the cover box to take or choose a picture, or paste a copied image.
- **Tools** (in the header):
  - **Import a list:** loads a Night In `.json` list. Items already on the shelf are skipped, so importing twice is safe.
  - **Find missing covers:** looks up every item without a cover on IGDB, then the Steam store, then SteamGridDB (if set up), and downloads the best close match in the background. Matching allows for small differences ("til" vs "Till", a missing "The", Roman numerals) but never mixes up sequels.
  - **Review missing covers:** steps through every item still missing a cover, shows covers from all sources, and lets you tap the right one or search with different words. Items it can't match show under the **Needs a cover** filter. Auto-found covers are labeled on the item's page so you can fix a wrong one.
  - **Archive from a Steam collection:** pick Steam's `cloud-storage-namespace-1.json` (on Windows usually in `C:\Program Files (x86)\Steam\userdata\<number>\config\cloudstorage\`), choose a collection, check the list, and archive every game in it at once, with Undo. It matches games linked to Steam, so run **Sync Steam library** first. Dynamic collections aren't supported.
  - **Download backup:** saves your list (without covers) as an importable file.
- Changes show on every device within about 30 seconds.

## Updating

Push changes to this repo's `main` branch, then click **Restart** on the night-in container in the UGOS Docker app. The log shows `Updated to: <version>`.

## Troubleshooting

- **The tablet can't reach the server:** make sure the tablet is on home Wi-Fi, the container is running, and the IP is right.
- **A lookup says the key was rejected:** re-copy the key into the compose file with no spaces, then redeploy.
- **Restoring data:** `data/items.json.bak` is a copy from earlier the same day, made before the first change each day.
- **Port 8787 already used:** change the left number in `"8787:8787"` (for example `"8790:8787"`) and use that number in the address.

## Away from home

The app has no login, so don't expose it to the internet with port forwarding. For access away from home, use **Tailscale** on the NAS and on your phone or tablet.
