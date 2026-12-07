# Bored Together — Render deployment

## Project structure

```text
bored-together/
├── index.html
├── server.js
├── package.json
├── music/
│   ├── ms-jackson.m4a
│   └── no-bad-grades.m4a
└── fonts/
    ├── Poppins-Bold.woff
    ├── Poppins-Medium.woff
    └── Poppins-Regular.woff
```

## Deploy to Render

Create a **Web Service** from this repository and use:

- Runtime: Node
- Build command: `npm install`
- Start command: `npm start`
- Root directory: leave blank (unless you place this project inside a subfolder in GitHub)
- Instance type: choose the plan you want

The server listens on `process.env.PORT` and serves both the game page and its API from the same service. No separate Netlify frontend is required for this deployment.

## Notes

- Room and player state is held in server memory. Restarting the service clears active rooms.
- The three Poppins font files are in `fonts/`, matching the paths requested by `index.html` and `server.js`.
- Songs live in `music/` and are listed in `TRACKS` at the top of `server.js`. To add a song, drop an `.m4a` in `music/` (lowercase letters, digits and dashes in the name) and add a line to `TRACKS`.
- Rejoining from another browser/device: a player who joins with the **same name** gets their old seat back if they are on the same network (IP from `x-forwarded-for`, which Render sets) or if their old seat is offline. IPs are kept in memory only, never written to disk, and disappear when the room closes.
- Removed players can't rejoin the same room from the same name + network for 30 minutes.
