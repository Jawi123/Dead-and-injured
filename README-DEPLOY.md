# Bored Together — Render deployment

## Project structure

```text
bored-together/
├── index.html
├── server.js
├── package.json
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
