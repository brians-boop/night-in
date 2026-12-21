# Our night in: home server setup (Ugreen NAS)

This runs the app on your NAS so the tablet can open it over your home Wi-Fi. Cover art and details are looked up automatically from:

- **IGDB** for video games
- **Discogs** for vinyl
- **BoardGameGeek** for board games

Each lookup needs its own free key. The app works without any of them. A category without a key just goes back to "take or pick a photo," and you can add keys whenever you like.

---

## 1. Put the files on the NAS

1. In UGOS, open **Files** and make a folder for the app, for example `docker/night-in`.
2. Unzip `night-in-server.zip` on your computer and upload its contents into that folder. It should look like this:

   ```
   docker/night-in/
     docker-compose.yml
     SETUP.md
     app/
       server.js
       public/   (index.html, app.js, icons, manifest)
   ```

   A `data` folder is created automatically on first start. It holds your collection (`items.json`) and the cover images, so this is the folder to include in your NAS backups.

## 2. Start it in the Docker app

1. Open the **Docker** app in UGOS and go to **Project**, then **Create**.
2. Name it `night-in` and choose the `docker/night-in` folder as its path. UGOS should find `docker-compose.yml` there. If it asks you to paste or upload a compose file instead, use the one from the zip.
3. Click **Deploy** (or **Create and start**). The first start downloads the small Node.js image, which takes a minute.
4. When the container shows as running, open its log. You should see:

   ```
   Our night in is running on port 8787.
     games lookup: off (no key)
     ...
   ```

UGOS labels can differ a little between versions. If something is named slightly differently, look for "Project" or "Compose" in the Docker app.

## 3. Open it on the tablet

1. Find the NAS's IP address: it's in UGOS under **Control Panel → Network**, or in your router's device list. It looks like `192.168.1.50`.
2. On the tablet, open Chrome and go to `http://<that IP>:8787`, for example `http://192.168.1.50:8787`.
3. In Chrome's menu (⋮), choose **Add to Home screen**. You'll get a "Night in" icon that opens the app.

**Tip:** give the NAS a fixed IP address in your router (often called a "DHCP reservation"), so the address never changes and the home-screen icon keeps working.

---

## 4. Turn on automatic lookups (optional, any or all)

After you have a key, open `docker-compose.yml` (Docker app → your project → **Edit**, or edit the file in UGOS Files). Paste the key between the quotes, save, then **rebuild/redeploy** the project. The container log will show `lookup: on` for that category.

### Video games: IGDB (via Twitch)

1. Sign in at **dev.twitch.tv/console** with a Twitch account (it's free). Twitch requires two-factor authentication to be turned on for developer apps.
2. Click **Register Your Application**:
   - Name: anything unique, like `night-in-yourname`
   - OAuth Redirect URL: `http://localhost`
   - Category: **Application Integration**
   - Client type: **Confidential**
3. Open the app you just made and copy the **Client ID** into `IGDB_CLIENT_ID`.
4. Click **New Secret**, then copy it into `IGDB_CLIENT_SECRET`.

### Vinyl: Discogs

1. Sign in (or sign up free) at **discogs.com**.
2. Go to **Settings → Developers** (discogs.com/settings/developers).
3. Click **Generate new token**, then copy it into `DISCOGS_TOKEN`.

### Board games: BoardGameGeek

1. Sign in (or sign up free) at **boardgamegeek.com**.
2. Go to **boardgamegeek.com/applications** and register a new application. Describe it as a personal, non-commercial app for looking up games in your own collection.
3. Once it's approved, create a token for it and copy it into `BGG_TOKEN`. Approval isn't always instant, so this one may take a day or so.

Keep these keys private. They live only in `docker-compose.yml` on your NAS and are never sent to the tablet.

---

## Using it

- **Add → type a name → Search**, then tap the right match. The cover, year, and tags (co-op/versus, couch, platform, genre, era, length, weight and so on) fill in. Adjust anything, then tap **Save**, or **Save & add another** to work through a shelf quickly.
- Lookup guesses tags from the source data, so double-check them. Things like vinyl **Mood** and video game **Session** length are always yours to set.
- You can always use your own photo instead: tap the cover box to take a picture or choose one, or paste a copied image.
- Changes show on every device that opens the app (phone, laptop, tablet) within about 30 seconds.

## Troubleshooting

- **The tablet says it can't reach the server:** make sure the tablet is on the home Wi-Fi (not mobile data), the container is running, and the IP address is right.
- **A lookup says the key was rejected:** re-copy the key into `docker-compose.yml` with no spaces, then redeploy.
- **Restoring data:** `data/items.json.bak` is a copy of your collection from earlier the same day, made before the first change each day.
- **Port 8787 already used:** change the left number in `"8787:8787"` (for example `"8790:8787"`) and use that number in the address.

## Using it away from home (later, if you want)

The app has no login, so don't open it to the internet with port forwarding. If you want it away from home, install **Tailscale** on the NAS (through the UGOS app center if it's listed there, or as another Docker container) and on your phone or tablet. The app then works privately from anywhere.
