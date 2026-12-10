# Bored Together — setup

A private game room for two. No `npm install` needed (Node 18+).

```text
bored-together/
├── index.html            the whole app
├── server.js             server, games, Spotify sync, push notifications
├── sw.js                 service worker (install + notifications)
├── manifest.webmanifest  home-screen app info
├── icons/                app icons
├── music/                built-in songs
├── fonts/
└── data/                 created at runtime: rooms, uploads, voice notes, push keys (don't commit)
```

## 1. Deploy to Render

Web Service → Runtime **Node**, Build `npm install`, Start `npm start`.

### Keep your room, scores, songs and Spotify login across restarts (important)

Everything is saved to `data/`. On Render's **free** plan the disk is wiped on every deploy/restart, so you'd lose rooms, stats, uploads and have to reconnect Spotify.

Fix: Render → your service → **Disks** → Add disk
- Mount path: `/var/data`
- Size: 1 GB is plenty

Then **Environment** → add `DATA_DIR` = `/var/data`. (Disks need a paid instance — Starter is enough.)

If you stay on free: the app still works, it just forgets everything after a restart.

## 2. Spotify "listen together" (about 5 minutes, once)

Spotify rules (2026): the developer account must have **Premium**, and an app in Development Mode can have up to **5 users** — plenty for two. Both of you need **Premium** for synced playback.

1. Go to **https://developer.spotify.com/dashboard** and log in with your Premium account → **Create app**.
   - App name/description: anything (e.g. "Bored Together").
   - **Redirect URI**: `https://YOUR-APP.onrender.com/spotify/callback` (exactly, with your real Render URL).
   - Tick **Web API**. Save.
2. In the app → **User Management** → add **both** of your Spotify account emails (yours and your babe's).
3. App → **Settings** → copy **Client ID** and **Client secret**.
4. Render → **Environment** → add:
   - `SPOTIFY_CLIENT_ID` = the Client ID
   - `SPOTIFY_CLIENT_SECRET` = the Client secret
   - (only if you use a custom domain) `SPOTIFY_REDIRECT_URI` = `https://your-domain/spotify/callback`
5. Save → Render redeploys.

### Using it
- Each of you: Menu (⋯) → **Spotify together** → **Connect**. On iPhone, do this once in **Safari** (not the home-screen app) — it carries over.
- One of you taps **Start listening together** and becomes the **DJ**.
- Open the Spotify app on both phones (background is fine). Whatever the DJ plays — a playlist, a search, skip, pause — follows on the other phone within ~3 seconds, at the same position.
- Search a song in Bored Together to play it for both. **Take the aux** makes you the DJ.
- If it says "Open the Spotify app and play any song once": Spotify only controls phones where the app was used recently. Open it, play anything for a second, done.

## 3. Install on the home screen + notifications

- **iPhone (iOS 16.4+)**: Safari → Share ⬆︎ → **Add to Home Screen**. Open it from the home screen, join with the same name, then Menu → **Notifications**. iPhone only allows web notifications from the home-screen app.
- **Android**: Chrome menu ⋮ → **Install app**, then Menu → **Notifications**.

You get a notification when: it's your move, a bet or hint comes in, a voice note arrives, your partner nudges you, sends ❤️/😘/🥰, joins, or starts Spotify. You're only notified when the app isn't open in front of you.

Push keys are generated automatically and stored in `data/vapid.json`. Optional env: `VAPID_SUBJECT` = `mailto:you@example.com`.

## Environment variables

| Variable | Needed for |
|---|---|
| `DATA_DIR` | Persistent storage path (use with a Render Disk) |
| `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET` | Spotify listen-together |
| `SPOTIFY_REDIRECT_URI` | Only if the auto-detected `https://<host>/spotify/callback` is wrong |
| `YOUTUBE_API_KEY` | Optional: lets Wavelength “In the app” search songs by name (without it, paste YouTube links) |
| `VAPID_SUBJECT` | Optional contact for push services |

## Notes

- Rooms are kept for 30 days of inactivity. Keep using the same room and your stats keep growing.
- Rejoining from another browser/device: join with **exactly the same name**. Same network or an offline seat → you get your seat back.
- Uploaded songs: MP3/M4A/AAC/WAV up to 25 MB, max 40 per room. Stored in `data/uploads`.
- Voice notes: up to 60 s, last 20 kept, stored in `data/voice`.
- Built-in songs are listed in `TRACKS` at the top of `server.js`.
- IPs, Spotify tokens and push subscriptions are stored only in `data/rooms.json` on your own server.


## Wavelength “In the app” — song search (optional, free)

Music in the app plays through YouTube's player on both phones. It works without any setup if you paste YouTube links.
To search songs by name:

1. Go to https://console.cloud.google.com and create a project (any name).
2. **APIs & Services → Library** → search **YouTube Data API v3** → **Enable**.
3. **APIs & Services → Credentials → Create credentials → API key**. Copy it.
   (Optional but wise: *Restrict key* → API restrictions → YouTube Data API v3.)
4. Render → your service → **Environment** → add `YOUTUBE_API_KEY` = the key → Save (it redeploys).

The free quota allows roughly 100 searches a day, plenty for two people.
