// Bored Together — a two-player game room. Run: node server.js  (no npm install needed)
const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const PORT = process.env.PORT || 3000, rooms = new Map();

const TRACKS = [
  { title: "Ms. Jackson", artist: "Young Roddo", file: "ms-jackson.m4a" },
  { title: "No Bad Grades", artist: "Young Roddo", file: "no-bad-grades.m4a" }
];
const AVATARS = ["😎","🦁","🐼","🦊","🐯","🐸","🦄","🐙","🌸","🔥","💎","👑","🍓","🎧","🌙","🐻","🐰","🦋","🍒","⚡"];

const rid = () => crypto.randomBytes(8).toString("hex");
const up = c => String(c || "").trim().toUpperCase();
const clean = n => { n = String(n || "").trim().slice(0, 16); if (!n) throw "Enter your name."; return n; };
const cleanAv = a => AVATARS.includes(a) ? a : AVATARS[0];
const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const valid = s => /^\d{4}$/.test(String(s)) && new Set(String(s)).size === 4;
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const mkCode = () => { const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let s = ""; for (let i = 0; i < 5; i++) s += a[crypto.randomInt(a.length)]; return s; };
const ipOf = req => String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket.remoteAddress || "";
function score(sec, g) { let dead = 0, injured = 0; for (let i = 0; i < 4; i++) { if (g[i] === sec[i]) dead++; else if (sec.includes(g[i])) injured++; } return { dead, injured }; }
function lineWin(b, R, C, N) {
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    const v = b[r * C + c]; if (v == null) continue;
    for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
      const cells = [];
      for (let k = 0; k < N; k++) { const rr = r + dr * k, cc = c + dc * k; if (rr < 0 || rr >= R || cc < 0 || cc >= C || b[rr * C + cc] !== v) break; cells.push(rr * C + cc); }
      if (cells.length === N) return cells;
    }
  }
  return null;
}

const WYR = [
  ["Cook dinner together every night", "Try a new restaurant every weekend"], ["Plan a spontaneous trip tomorrow", "Plan the perfect trip for a year"],
  ["Late-night conversations", "Slow, quiet mornings"], ["Always know what someone is thinking", "Always know the right thing to say"],
  ["Be the one who plans", "Be the one who goes along"], ["Text all day", "One long call at night"],
  ["Beach holiday", "Mountain cabin"], ["Movie night at home", "Night out in town"],
  ["A handwritten letter", "A voice note"], ["Win every argument", "Never argue at all"],
  ["Breakfast in bed", "Midnight snacks"], ["Be well known", "Be private and quiet"],
  ["Road trip with no plan", "Flight with every detail booked"], ["A pet", "A garden"],
  ["Take a hundred photos", "Keep one perfect memory"], ["Work for yourself", "Work with a great team"],
  ["Save every month", "Spend on experiences"], ["Always arrive early", "Always arrive last"]
];
const KNOW = [
  ["Perfect weekend?", ["Sleeping in", "Brunch out", "Outdoor adventure", "Movies all day"]],
  ["How do you like to be appreciated?", ["Kind words", "Time together", "Gifts", "Help with things"]],
  ["Pick a dream holiday", ["Beach", "City break", "Mountains", "Safari"]],
  ["Ideal late-night snack?", ["Something sweet", "Something spicy", "Fast food", "Just water and sleep"]],
  ["How do you handle stress?", ["Talk it out", "Go quiet", "Stay busy", "Sleep it off"]],
  ["Best kind of evening?", ["Cosy night in", "Nice dinner out", "Something active", "A surprise"]],
  ["Which would you rather give up?", ["Music", "Movies", "Social media", "Sweets"]],
  ["Your morning style?", ["Up early, ready to go", "Snooze five times", "Slow with coffee", "Night owl, don’t talk"]],
  ["Pick a superpower", ["Fly", "Read minds", "Teleport", "Freeze time"]],
  ["Text style?", ["Instant replies", "Reply when I can", "Voice notes", "Memes only"]],
  ["Weekend soundtrack?", ["Afrobeats", "R&B", "Gospel / worship", "Whatever’s trending"]],
  ["Where would you live?", ["Big city", "Quiet town", "By the sea", "Abroad"]]
];

const GAMES = {
  code: {
    init: r => ({ phase: "set", secrets: [null, null], turn: r.round % 2, guesses: [], winner: null }),
    view: (s, i) => ({ phase: s.phase, ready: s.secrets.map(x => !!x), mine: s.secrets[i], turn: s.turn, guesses: s.guesses, winner: s.winner, secrets: s.phase === "done" ? s.secrets : null }),
    act(s, i, b) {
      if (b.t === "secret") {
        if (s.phase !== "set") throw "The game has already started.";
        if (!valid(b.secret)) throw "Use 4 different digits.";
        s.secrets[i] = String(b.secret); if (s.secrets[0] && s.secrets[1]) s.phase = "play"; return;
      }
      if (b.t === "guess") {
        if (s.phase !== "play") throw "Not yet.";
        if (s.turn !== i) throw "It’s not your turn.";
        if (!valid(b.guess)) throw "Guess 4 different digits.";
        const g = String(b.guess), sc = score(s.secrets[1 - i], g);
        s.guesses.push({ by: i, guess: g, ...sc });
        if (sc.dead === 4) { s.phase = "done"; s.winner = i; } else s.turn = 1 - i;
      }
    }
  },
  c4: {
    init: r => ({ board: Array(42).fill(null), turn: r.round % 2, winner: null, line: null }),
    view: s => s,
    act(s, i, b) {
      if (s.winner != null) throw "Game over.";
      if (s.turn !== i) throw "It’s not your turn.";
      const c = +b.col; if (!(c >= 0 && c < 7)) throw "Pick a column.";
      let r = 5; while (r >= 0 && s.board[r * 7 + c] != null) r--;
      if (r < 0) throw "That column is full.";
      s.board[r * 7 + c] = i; s.line = lineWin(s.board, 6, 7, 4);
      if (s.line) s.winner = i; else if (s.board.every(x => x != null)) s.winner = -1; else s.turn = 1 - i;
    }
  },
  ttt: {
    init: r => ({ board: Array(9).fill(null), turn: r.round % 2, winner: null, line: null }),
    view: s => s,
    act(s, i, b) {
      if (s.winner != null) throw "Game over.";
      if (s.turn !== i) throw "It’s not your turn.";
      const c = +b.cell; if (!(c >= 0 && c < 9) || s.board[c] != null) throw "Pick an empty square.";
      s.board[c] = i; s.line = lineWin(s.board, 3, 3, 3);
      if (s.line) s.winner = i; else if (s.board.every(x => x != null)) s.winner = -1; else s.turn = 1 - i;
    }
  },
  wyr: {
    init: () => ({ order: shuffle(WYR.map((_, k) => k)), n: 0, picks: [null, null], matches: 0 }),
    view: (s, i) => { const both = s.picks[0] != null && s.picks[1] != null; return { q: WYR[s.order[s.n % WYR.length]], n: s.n, matches: s.matches, mine: s.picks[i], partnerPicked: s.picks[1 - i] != null, revealed: both, partner: both ? s.picks[1 - i] : null }; },
    act(s, i, b) {
      const both = s.picks[0] != null && s.picks[1] != null;
      if (b.t === "pick") { if (s.picks[i] != null) throw "You already chose."; s.picks[i] = b.c === 1 ? 1 : 0; if (s.picks[0] != null && s.picks[1] != null && s.picks[0] === s.picks[1]) s.matches++; }
      else if (b.t === "next") { if (!both) throw "Wait for both answers."; s.n++; s.picks = [null, null]; }
    }
  },
  know: {
    init: () => ({ order: shuffle(KNOW.map((_, k) => k)).slice(0, 8), n: 0, phase: "self", self: [null, null], guess: [null, null], score: [0, 0], winner: null }),
    view: (s, i) => {
      const rev = s.phase === "reveal";
      return { phase: s.phase, n: s.n, total: s.order.length, q: s.phase === "done" ? null : KNOW[s.order[s.n]], score: s.score, winner: s.winner,
        mySelf: s.self[i], myGuess: s.guess[i], partnerSelfDone: s.self[1 - i] != null, partnerGuessDone: s.guess[1 - i] != null,
        partnerSelf: rev ? s.self[1 - i] : null, partnerGuess: rev ? s.guess[1 - i] : null };
    },
    act(s, i, b) {
      const ok = v => Number.isInteger(v) && v >= 0 && v < 4;
      if (b.t === "self") { if (s.phase !== "self" || s.self[i] != null || !ok(b.c)) throw "Can’t answer now."; s.self[i] = b.c; if (s.self[0] != null && s.self[1] != null) s.phase = "guess"; }
      else if (b.t === "guess") {
        if (s.phase !== "guess" || s.guess[i] != null || !ok(b.c)) throw "Can’t guess now."; s.guess[i] = b.c;
        if (s.guess[0] != null && s.guess[1] != null) { for (const k of [0, 1]) if (s.guess[k] === s.self[1 - k]) s.score[k]++; s.phase = "reveal"; }
      } else if (b.t === "next") {
        if (s.phase !== "reveal") throw "Not yet.";
        s.n++; s.self = [null, null]; s.guess = [null, null];
        if (s.n >= s.order.length) { s.phase = "done"; s.winner = s.score[0] === s.score[1] ? -1 : s.score[0] > s.score[1] ? 0 : 1; } else s.phase = "self";
      }
    }
  }
};

// ---------- bets
const live = r => r.bet && (r.bet.status === "pending" || r.bet.status === "on");
function settleBet(r) {
  const b = r.bet, s = r.st; if (!b || !s || s.winner == null) return;
  if (b.status === "pending") { b.status = "void"; return; }
  if (b.status !== "on") return;
  if (s.winner < 0) { b.status = "draw"; return; }
  const w = r.players[s.winner], l = r.players[1 - s.winner]; if (!w || !l) return;
  b.status = "won"; b.winner = w.id;
  r.ious.unshift({ id: rid(), winner: w.id, loser: l.id, stake: b.stake, game: r.game, at: Date.now(), done: false });
  r.ious = r.ious.slice(0, 20);
}
const dropBet = r => { r.bet = null; };

function view(r, me) {
  const i = r.players.indexOf(me), g = r.game && GAMES[r.game], nm = id => (r.players.find(p => p.id === id) || { name: "Someone" }).name;
  return { code: r.code, host: r.host, me: me.id, idx: i, game: r.game, round: r.round, scores: r.players.map(p => r.scores[p.id] || 0),
    players: r.players.map(p => ({ id: p.id, name: p.name, avatar: p.avatar, online: p.res.size > 0 })), st: g ? g.view(r.st, i) : null,
    music: r.music, now: Date.now(), tracks: TRACKS.map(t => ({ title: t.title, artist: t.artist, src: "/music/" + t.file })),
    bet: r.bet && { ...r.bet, mine: r.bet.by === me.id, byName: nm(r.bet.by), winnerName: r.bet.winner ? nm(r.bet.winner) : null, iWon: r.bet.winner === me.id },
    ious: r.ious.map(o => ({ id: o.id, stake: o.stake, game: o.game, done: o.done, at: o.at, iWon: o.winner === me.id, winnerName: nm(o.winner), loserName: nm(o.loser) })) };
}
function push(r) { r.at = Date.now(); for (const p of r.players) for (const res of p.res) res.write(`data: ${JSON.stringify(view(r, p))}\n\n`); }
function addPlayer(r, name, avatar, ip) { const p = { id: rid(), token: rid(), name, avatar: cleanAv(avatar), ip, res: new Set() }; r.players.push(p); r.scores[p.id] = 0; return p; }
function drop(r, p, ev) {
  r.players = r.players.filter(x => x !== p);
  p.res.forEach(x => { try { x.write(`event: ${ev}\ndata: {}\n\n`); x.end(); } catch (e) {} }); p.res.clear();
  if (!r.players.length) return void rooms.delete(r.code);
  if (r.host === p.id) r.host = r.players[0].id;
  r.game = null; r.st = null; if (r.bet) r.bet = null; push(r);
}
const out = (r, p) => ({ code: r.code, pid: p.id, token: p.token, name: p.name, avatar: p.avatar });

const actions = {
  create(b, ip) {
    const name = clean(b.name); let code; do code = mkCode(); while (rooms.has(code));
    const r = { code, host: null, game: null, st: null, round: 0, scores: {}, players: [], at: Date.now(),
      music: { track: 0, playing: false, pos: 0, at: Date.now() }, bet: null, ious: [], kicked: [] };
    rooms.set(code, r); const p = addPlayer(r, name, b.avatar, ip); r.host = p.id; push(r);
    return out(r, p);
  },
  join(b, ip) {
    const r = rooms.get(up(b.code)); if (!r) throw "No room with that code.";
    const name = clean(b.name);
    // Same person on a new browser/device: same name + same network, or same name while that seat is offline.
    const mine = r.players.find(p => same(p.name, name) && (p.ip === ip || p.res.size === 0));
    if (mine) { mine.ip = ip; push(r); return { ...out(r, mine), rejoined: true }; }
    if (r.kicked.some(k => same(k.name, name) && k.ip === ip && Date.now() - k.at < 30 * 60e3)) throw "The host removed you from this room.";
    if (r.players.length >= 2) {
      const taken = r.players.map(p => p.name).join(" and ");
      throw `This room is full (${taken}). If you’re one of them, join with exactly the same name.`;
    }
    const p = addPlayer(r, name, b.avatar, ip); push(r); return out(r, p);
  },
  // Lets a fresh browser offer “Continue as …” once the person has typed their name.
  whoami(b, ip) {
    const name = String(b.name || "").trim(); if (!name) return { rooms: [] };
    const list = [];
    for (const r of rooms.values()) { const p = r.players.find(x => same(x.name, name) && x.ip === ip); if (p) list.push({ code: r.code, partner: (r.players.find(x => x !== p) || {}).name || null, at: r.at }); }
    return { rooms: list.sort((a, c) => c.at - a.at).slice(0, 3) };
  },
  profile(b, r, p) { if (b.avatar) p.avatar = cleanAv(b.avatar); if (b.name) p.name = clean(b.name); push(r); },
  pick(b, r) { if (!GAMES[b.game]) throw "Unknown game."; if (r.players.length < 2) throw "Wait for your partner to join."; dropBet(r); r.game = b.game; r.round = 0; r.st = GAMES[b.game].init(r); push(r); },
  menu(b, r) { dropBet(r); r.game = null; r.st = null; push(r); },
  rematch(b, r) { if (!r.game) return; dropBet(r); r.round++; r.st = GAMES[r.game].init(r); push(r); },
  act(b, r, p) {
    if (!r.game) throw "Pick a game first.";
    if (r.players.length < 2) throw "Waiting for your partner.";
    const s = r.st; GAMES[r.game].act(s, r.players.indexOf(p), b);
    if (s.winner != null && !s.counted) { s.counted = true; if (s.winner >= 0) r.scores[r.players[s.winner].id]++; settleBet(r); }
    push(r);
  },
  bet(b, r, p) {
    if (b.t === "offer") {
      if (r.players.length < 2) throw "Wait for your partner.";
      if (!r.game || !r.st) throw "Pick a game first, then place a bet on it.";
      if (r.st.winner != null) throw "This round is over — start a rematch to bet.";
      if (live(r)) throw "There’s already a bet on this round.";
      const stake = String(b.stake || "").trim().slice(0, 60); if (!stake) throw "What are you betting?";
      r.bet = { id: rid(), by: p.id, stake, status: "pending", game: r.game, round: r.round, at: Date.now() };
    } else {
      const bt = r.bet; if (!bt || bt.id !== b.id) throw "That bet is gone.";
      if (b.t === "accept" || b.t === "decline") {
        if (bt.by === p.id) throw "Your partner has to answer this one.";
        if (bt.status !== "pending") throw "Too late.";
        bt.status = b.t === "accept" ? "on" : "declined";
        if (bt.status === "on" && r.st && r.st.winner != null) settleBet(r);
      } else if (b.t === "cancel") { if (bt.by !== p.id || bt.status !== "pending") throw "Can’t cancel now."; r.bet = null; }
      else if (b.t === "clear") { if (live(r)) throw "Bet still running."; r.bet = null; }
      else throw "Bad request.";
    }
    push(r);
  },
  iou(b, r) { const o = r.ious.find(x => x.id === b.id); if (!o) throw "Not found."; o.done = !o.done; push(r); },
  music(b, r, p) {
    const m = r.music, n = TRACKS.length, pos = Math.max(0, +b.pos || 0);
    if (b.t === "play") { const t = Number.isInteger(b.track) ? b.track : m.track; if (t < 0 || t >= n) throw "No such song."; r.music = { track: t, playing: true, pos, at: Date.now(), by: p.id }; }
    else if (b.t === "pause") r.music = { ...m, playing: false, pos, at: Date.now(), by: p.id };
    else if (b.t === "seek") r.music = { ...m, pos, at: Date.now(), by: p.id };
    else if (b.t === "next") { if (b.from != null && b.from !== m.track) return; r.music = { track: (m.track + (b.dir === -1 ? n - 1 : 1)) % n, playing: true, pos: 0, at: Date.now(), by: p.id }; }
    else throw "Bad request.";
    push(r);
  },
  kick(b, r, p) {
    if (r.host !== p.id) throw "Only the room host can remove someone.";
    const t = r.players.find(x => x !== p); if (!t) throw "Nobody else is here.";
    r.kicked.push({ name: t.name, ip: t.ip, at: Date.now() }); r.kicked = r.kicked.slice(-10);
    drop(r, t, "kicked");
  },
  leave(b, r, p) { drop(r, p, "left"); }
};

function auth(b) {
  const r = rooms.get(up(b.code)), p = r && r.players.find(x => x.id === b.pid && x.token === b.token);
  if (!p) throw "Session expired.";
  return [r, p];
}
const json = (res, code, o) => { res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(o || {})); };

function sendMusic(req, res, file) {
  fs.stat(file, (e, st) => {
    if (e) { res.writeHead(404); return res.end(); }
    const size = st.size, range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || "");
    const head = { "Content-Type": "audio/mp4", "Accept-Ranges": "bytes", "Cache-Control": "public, max-age=604800" };
    if (range) {
      let a = range[1] === "" ? size - +range[2] : +range[1], z = range[1] !== "" && range[2] !== "" ? +range[2] : size - 1;
      a = Math.max(0, a); z = Math.min(z, size - 1);
      if (a > z) { res.writeHead(416, { "Content-Range": `bytes */${size}` }); return res.end(); }
      res.writeHead(206, { ...head, "Content-Range": `bytes ${a}-${z}/${size}`, "Content-Length": z - a + 1 });
      if (req.method === "HEAD") return res.end();
      return fs.createReadStream(file, { start: a, end: z }).pipe(res);
    }
    res.writeHead(200, { ...head, "Content-Length": size });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

http.createServer((req, res) => {
  const u = new URL(req.url, "http://x"), ip = ipOf(req);
  if (req.method === "GET" && u.pathname === "/api/events") {
    let r, p; try { [r, p] = auth({ code: u.searchParams.get("code"), pid: u.searchParams.get("pid"), token: u.searchParams.get("token") }); }
    catch (e) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    p.ip = ip; p.res.add(res); push(r);
    req.on("close", () => { p.res.delete(res); if (rooms.has(r.code)) push(r); });
    return;
  }
  if (req.method === "POST" && u.pathname.startsWith("/api/")) {
    let body = ""; req.on("data", c => { body += c; if (body.length > 4096) req.destroy(); });
    req.on("end", () => {
      try {
        const name = u.pathname.slice(5), act = actions[name]; if (!act) return json(res, 404, { error: "Unknown action." });
        const b = JSON.parse(body || "{}");
        const o = (name === "create" || name === "join" || name === "whoami") ? act(b, ip) : act(b, ...auth(b));
        json(res, 200, o || { ok: true });
      } catch (e) { json(res, 400, { error: typeof e === "string" ? e : "Bad request." }); }
    });
    return;
  }
  if (req.method === "GET" && (u.pathname === "/" || u.pathname === "/index.html")) {
    return fs.readFile(path.join(__dirname, "index.html"), (e, d) => {
      if (e) { res.writeHead(500); return res.end("index.html missing"); }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" }); res.end(d);
    });
  }
  const mm = /^\/music\/([a-z0-9-]+\.m4a)$/.exec(u.pathname);
  if ((req.method === "GET" || req.method === "HEAD") && mm && TRACKS.some(t => t.file === mm[1])) return sendMusic(req, res, path.join(__dirname, "music", mm[1]));
  const fm = /^\/fonts\/(Poppins-(?:Regular|Medium|Bold)\.woff)$/.exec(u.pathname);
  if (req.method === "GET" && fm) {
    return fs.readFile(path.join(__dirname, "fonts", fm[1]), (e, d) => {
      if (e) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { "Content-Type": "font/woff", "Cache-Control": "public, max-age=604800" }); res.end(d);
    });
  }
  res.writeHead(404); res.end("Not found");
}).listen(PORT, () => console.log(`Bored Together running on http://localhost:${PORT}`));

setInterval(() => { for (const [c, r] of rooms) if (Date.now() - r.at > 12 * 3600e3) rooms.delete(c); }, 600e3);
setInterval(() => { for (const r of rooms.values()) for (const p of r.players) for (const x of p.res) x.write(": ping\n\n"); }, 20e3);
