// Bored Together — a two-player game room. Run: node server.js  (no npm install needed, Node 18+)
const http = require("http"), https = require("https"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const PORT = process.env.PORT || 3000, rooms = new Map();
const DATA = process.env.DATA_DIR || path.join(__dirname, "data");
const UPL = path.join(DATA, "uploads"), VOICE = path.join(DATA, "voice");
for (const d of [DATA, UPL, VOICE]) fs.mkdirSync(d, { recursive: true });

// Spotify (optional). Base URLs are overridable only so the sync can be tested against a mock.
const SP = { id: process.env.SPOTIFY_CLIENT_ID || "", secret: process.env.SPOTIFY_CLIENT_SECRET || "", redirect: process.env.SPOTIFY_REDIRECT_URI || "",
  api: process.env.SPOTIFY_API_BASE || "https://api.spotify.com/v1", acct: process.env.SPOTIFY_ACCOUNTS_BASE || "https://accounts.spotify.com" };
const SP_SCOPES = "user-read-playback-state user-modify-playback-state user-read-currently-playing";

const TRACKS = [
  { title: "Ms. Jackson", artist: "Young Roddo", src: "/music/ms-jackson.m4a", file: "ms-jackson.m4a" },
  { title: "No Bad Grades", artist: "Young Roddo", src: "/music/no-bad-grades.m4a", file: "no-bad-grades.m4a" }
];
const AVATARS = ["😎","🦁","🐼","🦊","🐯","🐸","🦄","🐙","🌸","🔥","💎","👑","🍓","🎧","🌙","🐻","🐰","🦋","🍒","⚡"];
const GNAME = { code: "Dead & Injured", c4: "Connect Four", ttt: "Tic-Tac-Toe", bingo: "Bingo", ludo: "Naija Ludo", whot: "Whot", wyr: "Would You Rather", know: "Know Me", tod: "Truth or Dare" };
const REACT = ["❤️","😘","😂","🔥","😭","👀","🥺","💃","🥰","😈"];

const rid = () => crypto.randomBytes(8).toString("hex");
const up = c => String(c || "").trim().toUpperCase();
const clean = n => { n = String(n || "").trim().slice(0, 16); if (!n) throw "Enter your name."; return n; };
const cleanAv = a => AVATARS.includes(a) ? a : AVATARS[0];
const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const valid = s => /^\d{4}$/.test(String(s)) && new Set(String(s)).size === 4;
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const mkCode = () => { const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let s = ""; for (let i = 0; i < 5; i++) s += a[crypto.randomInt(a.length)]; return s; };
const ipOf = req => String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket.remoteAddress || "";
const b64u = b => Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = s => Buffer.from(String(s).replace(/-/g, "+").replace(/_/g, "/"), "base64");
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

const { WYR, KNOW, TOD } = require("./questions");

// Remember which cards a room has already seen (across rounds), so every game feels new.
// Picks n unseen indexes from deck; when a deck runs out, it starts over.
function fresh(r, key, deck, n) {
  const seen = new Set((r.seen = r.seen || {})[key] || []);
  const id = k => typeof deck[k] === "string" ? deck[k] : JSON.stringify(deck[k]);
  let left = deck.map((_, k) => k).filter(k => !seen.has(id(k)));
  if (left.length < n) { seen.clear(); left = deck.map((_, k) => k); }
  const pick = shuffle(left).slice(0, n);
  for (const k of pick) seen.add(id(k));
  r.seen[key] = [...seen]; return pick;
}

function todNext(s) { s.card = null; s.kind = null; s.answer = null; s.n++; s.turn = 1 - s.turn; if (s.n >= (s.total || 10)) s.over = true; }

// Bingo: a 5×5 card of 1–25. Rows, columns and both diagonals are the 12 lines; 5 lines = B-I-N-G-O.
const BINGO_LINES = [...[0, 1, 2, 3, 4].map(r => [0, 1, 2, 3, 4].map(c => r * 5 + c)), ...[0, 1, 2, 3, 4].map(c => [0, 1, 2, 3, 4].map(r => r * 5 + c)), [0, 6, 12, 18, 24], [4, 8, 12, 16, 20]];
const bingoCard = () => shuffle(Array.from({ length: 25 }, (_, k) => k + 1));
function bingoLines(card, called) {
  const ids = BINGO_LINES.map((l, id) => l.every(k => called.includes(card[k])) ? id : -1).filter(id => id >= 0);
  return { n: ids.length, ids, cells: [...new Set(ids.flatMap(id => BINGO_LINES[id]))] };
}

// ---------- Naija Ludo
// Seed position: -1 = in the house, 0–50 = squares along the track from your start, 51–55 = your home column, 56 = home.
const LUDO_START = [0, 26], LUDO_SAFE = [0, 8, 13, 21, 26, 34, 39, 47];
const ludoCell = (p, pos) => pos >= 0 && pos <= 50 ? (LUDO_START[p] + pos) % 52 : -1;
function ludoCan(s, p, k, d) { const pos = s.seeds[p][k]; if (pos === 56) return false; if (pos < 0) return d === 6; return pos + d <= 56; }
const ludoAny = (s, p) => s.left.some(d => [0, 1, 2, 3].some(k => ludoCan(s, p, k, d)));
function ludoEnd(s) { // called after each move: finish the turn once no die can be used
  if (s.left.length && ludoAny(s, s.turn)) return;
  const dbl = s.dice[0] === 6 && s.dice[1] === 6;
  s.left = []; s.rolled = false;
  if (dbl) s.again = true; else { s.again = false; s.turn = 1 - s.turn; }
}

// ---------- Naija Whot: 54 cards. Specials: 1 hold on, 2 pick two, 5 pick three, 8 suspension, 14 general market, 20 whot.
const WHOT_SHAPES = { circle: [1, 2, 3, 4, 5, 7, 8, 10, 11, 12, 13, 14], triangle: [1, 2, 3, 4, 5, 7, 8, 10, 11, 12, 13, 14],
  cross: [1, 2, 3, 5, 7, 10, 11, 13, 14], square: [1, 2, 3, 5, 7, 10, 11, 13, 14], star: [1, 2, 3, 4, 5, 7, 8] };
const WHOT_SPECIAL = [1, 2, 5, 8, 14, 20];
const whotDeck = () => shuffle([...Object.entries(WHOT_SHAPES).flatMap(([sh, ns]) => ns.map(n => sh + ":" + n)), ...Array(5).fill("whot:20")]);
const wc = c => { const [sh, n] = c.split(":"); return { s: sh, n: +n }; };
function whotDraw(s, p, n) {
  let got = 0;
  for (; got < n; got++) {
    if (!s.market.length) break;
    s.hands[p].push(s.market.pop());
  }
  return got;
}
function whotMarketEnd(s) { // rulebook §11: market finished → stop, count, lowest total wins (stars double)
  if (s.market.length || s.winner != null) return false;
  s.count = [whotScore(s.hands[0]), whotScore(s.hands[1])];
  s.winner = s.count[0] === s.count[1] ? -1 : s.count[0] < s.count[1] ? 0 : 1; return true;
}
const whotScore = h => h.reduce((a, c) => { const x = wc(c); return a + (x.s === "star" ? x.n * 2 : x.n); }, 0);
function whotOk(s, card) {
  const x = wc(card), t = wc(s.pile[s.pile.length - 1]);
  if (s.pick) return x.n === s.pick.num;
  if (x.s === "whot") return true;
  if (s.want) return x.s === s.want;
  return x.s === t.s || x.n === t.n;
}

const GAMES = {
  code: {
    init: r => ({ phase: "set", secrets: [null, null], turn: r.round % 2, guesses: [], winner: null, hints: [[], []], startAt: null, endAt: null, rec: null }),
    view: (s, i) => ({ phase: s.phase, ready: s.secrets.map(x => !!x), mine: s.secrets[i], turn: s.turn, guesses: s.guesses, winner: s.winner, secrets: s.phase === "done" ? s.secrets : null,
      hints: s.hints[i], partnerHints: s.hints[1 - i].length, startAt: s.startAt, endAt: s.endAt, rec: s.rec }),
    act(s, i, b) {
      if (b.t === "secret") {
        if (s.phase !== "set") throw "The game has already started.";
        if (!valid(b.secret)) throw "Use 4 different digits.";
        s.secrets[i] = String(b.secret); if (s.secrets[0] && s.secrets[1]) { s.phase = "play"; s.startAt = Date.now(); } return;
      }
      if (b.t === "guess") {
        if (s.phase !== "play") throw "Not yet.";
        if (s.turn !== i) throw "It’s not your turn.";
        if (!valid(b.guess)) throw "Guess 4 different digits.";
        const g = String(b.guess), sc = score(s.secrets[1 - i], g);
        s.guesses.push({ by: i, guess: g, ...sc });
        if (sc.dead === 4) { s.phase = "done"; s.winner = i; s.endAt = Date.now(); } else s.turn = 1 - i;
        return;
      }
      throw "Bad request.";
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
  bingo: {
    init: r => ({ phase: "set", cards: [bingoCard(), bingoCard()], ready: [false, false], turn: r.round % 2, called: [], lastBy: null, winner: null }),
    view: (s, i) => {
      const mine = bingoLines(s.cards[i], s.called), theirs = bingoLines(s.cards[1 - i], s.called);
      return { phase: s.phase, card: s.cards[i], ready: s.ready, turn: s.turn, called: s.called, lastBy: s.lastBy, winner: s.winner,
        lines: mine.n, cells: mine.cells, lineIds: mine.ids, theirLines: theirs.n, theirLineIds: s.winner != null ? theirs.ids : null, theirCard: s.winner != null ? s.cards[1 - i] : null, theirCells: s.winner != null ? theirs.cells : null };
    },
    act(s, i, b) {
      if (s.winner != null) throw "Game over — tap Play again.";
      if (b.t === "shuffle") { if (s.phase !== "set" || s.ready[i]) throw "Your card is locked in."; s.cards[i] = bingoCard(); return; }
      if (b.t === "arrange") { // your own layout: any order of 1–25
        if (s.phase !== "set" || s.ready[i]) throw "Your card is locked in.";
        const c = Array.isArray(b.card) ? b.card.map(Number) : [];
        if (c.length !== 25 || new Set(c).size !== 25 || !c.every(n => Number.isInteger(n) && n >= 1 && n <= 25)) throw "Use each number 1–25 once.";
        s.cards[i] = c; return;
      }
      if (b.t === "ready") { if (s.phase !== "set") return; s.ready[i] = true; if (s.ready[0] && s.ready[1]) s.phase = "play"; return; }
      if (b.t === "call") {
        if (s.phase !== "play") throw "Wait until you’re both ready.";
        if (s.turn !== i) throw "It’s not your turn.";
        const n = +b.n; if (!(Number.isInteger(n) && n >= 1 && n <= 25) || s.called.includes(n)) throw "Pick a number that hasn’t been called.";
        s.called.push(n); s.lastBy = i;
        const a = bingoLines(s.cards[i], s.called).n >= 5, o = bingoLines(s.cards[1 - i], s.called).n >= 5;
        if (a && o) s.winner = -1; else if (a) s.winner = i; else if (o) s.winner = 1 - i; else s.turn = 1 - i;
        if (s.winner != null) s.phase = "done";
        return;
      }
      throw "Bad request.";
    }
  },
  ludo: {
    init: r => ({ seeds: [[-1, -1, -1, -1], [-1, -1, -1, -1]], turn: r.round % 2, dice: null, left: [], rolled: false, rolls: 0, again: false, last: null, winner: null }),
    view: s => s,
    act(s, i, b) {
      if (s.winner != null) throw "Game over — tap Play again.";
      if (s.turn !== i) throw "It’s not your turn.";
      if (b.t === "roll") {
        if (s.rolled) throw "Move a seed first.";
        s.dice = [1 + crypto.randomInt(6), 1 + crypto.randomInt(6)]; s.left = [...s.dice]; s.rolled = true; s.rolls++; s.again = false;
        s.last = { t: "roll", by: i, dice: s.dice, stuck: !ludoAny(s, i) };
        if (s.last.stuck) ludoEnd(s);
        return;
      }
      if (b.t === "move") {
        if (!s.rolled) throw "Roll the dice first.";
        const k = +b.k, d = +b.d, o = 1 - i;
        if (!(k >= 0 && k < 4) || !s.left.includes(d) || !ludoCan(s, i, k, d)) throw "That seed can’t move that far.";
        const from = s.seeds[i][k], to = from < 0 ? 0 : from + d;
        s.seeds[i][k] = to; s.left.splice(s.left.indexOf(d), 1);
        let kills = 0; const cell = ludoCell(i, to);
        if (cell >= 0 && !LUDO_SAFE.includes(cell)) s.seeds[o].forEach((p, j) => { if (ludoCell(o, p) === cell) { s.seeds[o][j] = -1; kills++; } });
        if (kills) s.seeds[i][k] = 56; // Naija rule: kill a seed and yours goes straight home
        s.last = { t: "move", by: i, k, from, to: s.seeds[i][k], d, kills, n: s.rolls + ":" + s.left.length };
        if (s.seeds[i].every(p => p === 56)) { s.winner = i; s.left = []; s.rolled = false; return; }
        ludoEnd(s); return;
      }
      throw "Bad request.";
    }
  },
  whot: {
    init: r => {
      const market = whotDeck(), hands = [[], []];
      for (let k = 0; k < 5; k++) { hands[0].push(market.pop()); hands[1].push(market.pop()); }
      const at = market.findIndex(c => !WHOT_SPECIAL.includes(wc(c).n)), top = market.splice(at, 1)[0];
      return { market, pile: [top], hands, turn: r.round % 2, want: null, pick: null, last: null, moves: 0, winner: null, count: null, lc: null, pre: [false, false] };
    },
    view: (s, i) => {
      const o = 1 - i, lc = s.lc || {};
      return { hand: s.hands[i], theirCount: s.hands[o].length, top: s.pile[s.pile.length - 1], under: s.pile.slice(-4, -1), want: s.want, pick: s.pick,
        turn: s.turn, market: s.market.length, last: s.last, moves: s.moves, winner: s.winner, count: s.count, theirHand: s.winner != null ? s.hands[o] : null,
        mustSay: lc.p === i && !lc.said, saidMine: (lc.p === i && !!lc.said) || !!s.pre[i], preSaid: !!s.pre[i],
        canCatch: lc.p === o && !lc.said && s.hands[o].length === 1, theirSaid: (lc.p === o && !!lc.said) || !!s.pre[o] };
    },
    act(s, i, b) {
      if (s.winner != null) throw "Game over — tap Play again.";
      const o = 1 - i;
      if (b.t === "say") { // LAST CARD! — say it with two cards before you play, or right after you’re down to one
        if (s.lc && s.lc.p === i && !s.lc.said) s.lc.said = true;
        else if (s.hands[i].length === 2 && s.turn === i) s.pre[i] = true;
        else throw "You can only say Last card when you’re about to have one card.";
        s.moves++; s.last = { t: "say", by: i, n: s.moves }; return;
      }
      if (b.t === "catch") { // they forgot to say Last card: they pick two
        if (!s.lc || s.lc.p !== o || s.lc.said || s.hands[o].length !== 1) throw "Nothing to catch.";
        s.lc = null; s.moves++; const got = whotDraw(s, o, 2); s.last = { t: "caught", by: i, n: got, moves: s.moves }; whotMarketEnd(s); return;
      }
      if (s.turn !== i) throw "It’s not your turn.";
      if (s.lc && s.lc.p === o) s.lc = null; // you played on without catching them — too late now
      if (b.t === "play") {
        const idx = (Array.isArray(b.c) ? b.c : [b.c]).map(Number);
        if (!idx.length || new Set(idx).size !== idx.length || idx.some(k => s.hands[i][k] == null)) throw "Pick a card from your hand.";
        const cards = idx.map(k => s.hands[i][k]), x = wc(cards[0]), m = cards.length;
        if (!whotOk(s, cards[0])) throw s.pick ? `Pick ${s.pick.n} — or block with another ${s.pick.num}.` : s.want ? `They asked for ${s.want}. Play a ${s.want} or Whot — or go to market.` : "Match the shape or the number — or go to market.";
        if (cards.some(c => wc(c).n !== x.n)) throw "You can only drop cards with the same number together.";
        if (x.s === "whot" && !WHOT_SHAPES[b.want]) throw "Choose the shape you want.";
        s.hands[i] = s.hands[i].filter((_, k) => !idx.includes(k)); s.pile.push(...cards); s.moves++;
        s.want = x.s === "whot" ? b.want : null;
        s.last = { t: "play", by: i, card: cards[m - 1], cards, want: s.want, n: s.moves };
        if (!s.hands[i].length) { s.winner = i; s.last.check = true; return; }   // CHECK UP!
        s.lc = s.hands[i].length === 1 ? { p: i, said: !!s.pre[i] } : null; s.pre[i] = false;
        if (x.n === 1 || x.n === 8) s.last.again = true;                             // hold on / suspension: you go again
        else if (x.n === 2 || x.n === 5) { s.pick = { n: (s.pick ? s.pick.n : 0) + m * (x.n === 2 ? 2 : 3), num: x.n }; s.turn = o; }
        else if (x.n === 14) { whotDraw(s, o, m); s.last.again = true; whotMarketEnd(s); } // general market: they pick, you go again
        else s.turn = o;
        return;
      }
      if (b.t === "draw") {
        s.moves++; s.pre[i] = false;
        if (s.pick) { const got = whotDraw(s, i, s.pick.n); s.last = { t: "pick", by: i, n: got, need: s.pick.n, moves: s.moves }; s.pick = null; }
        else { whotDraw(s, i, 1); s.last = { t: "draw", by: i, n: s.moves }; }
        if (s.lc && s.lc.p === i) s.lc = null;
        s.turn = o; whotMarketEnd(s); return;
      }
      throw "Bad request.";
    }
  },
  wyr: {
    init: r => ({ order: fresh(r, "wyr", WYR, 10), n: 0, total: 10, picks: [null, null], matches: 0, over: false, winner: null }),
    view: (s, i) => { const both = s.picks[0] != null && s.picks[1] != null; return { q: WYR[s.order[s.n % WYR.length]], n: s.n, matches: s.matches, mine: s.picks[i], partnerPicked: s.picks[1 - i] != null, revealed: both, partner: both ? s.picks[1 - i] : null, total: s.total || 10, over: !!s.over }; },
    act(s, i, b) {
      const both = s.picks[0] != null && s.picks[1] != null;
      if (b.t === "pick") { if (s.picks[i] != null) throw "You already chose."; s.picks[i] = b.c === 1 ? 1 : 0; if (s.picks[0] != null && s.picks[1] != null && s.picks[0] === s.picks[1]) s.matches++; }
      else if (b.t === "next") { if (s.over) return; if (!both) throw "Wait for both answers."; if (s.n + 1 >= (s.total || 10)) { s.over = true; return; } s.n++; s.picks = [null, null]; }
    }
  },
  know: {
    init: r => ({ order: fresh(r, "know", KNOW, 10), n: 0, phase: "self", self: [null, null], guess: [null, null], score: [0, 0], winner: null }),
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
  },
  tod: {
    init: r => ({ level: "flirty", turn: r.round % 2, card: null, kind: null, answer: null, done: [0, 0], chicken: [0, 0], n: 0, total: 10, over: false, used: {}, winner: null }),
    view: s => ({ level: s.level, turn: s.turn, card: s.card, kind: s.kind, answer: s.answer || null, done: s.done, chicken: s.chicken, n: s.n, total: s.total || 10, over: !!s.over }),
    act(s, i, b, r) {
      if (b.t === "level") { if (!TOD[b.level]) throw "Unknown level."; if (s.card) throw "Finish this card first."; s.level = b.level; return; }
      if (s.over) throw "This round is over — tap Play again.";
      if (b.t === "done") { // either of you can move on once the card is answered
        if (!s.card || !s.answer) throw "Answer the card first.";
        s.done[s.turn]++; todNext(s); return;
      }
      if (s.turn !== i) throw "It’s not your turn.";
      if (b.t === "answer") {
        if (!s.card) throw "Draw a card first."; if (s.answer) throw "Already answered.";
        if (b.live) { s.answer = { t: "live" }; return; }
        const text = String(b.text || "").replace(/\r\n?/g, "\n").trim().slice(0, 500); if (!text) throw "Type your answer first.";
        s.answer = { t: "text", text }; return;
      }
      if (b.t === "draw") {
        if (s.card) throw "Finish this card first.";
        const kind = b.kind === "dare" ? "dare" : "truth", deck = TOD[s.level][kind], key = s.level + kind;
        const pick = fresh(r, "tod-" + key, deck, 1)[0]; s.card = deck[pick]; s.kind = kind; s.answer = null; return;
      }
      if (b.t === "chicken") {
        if (!s.card) throw "Draw a card first."; if (s.answer) throw "You already answered.";
        s.chicken[i]++; todNext(s); return;
      }
      throw "Bad request.";
    }
  }
};

// ---------- persistence
let saveT = null;
function serial() {
  return JSON.stringify({ v: 2, rooms: [...rooms.values()].map(r => ({ ...r, _busy: undefined, players: r.players.map(p => ({ ...p, res: undefined, _nt: undefined })) })) });
}
function saveNow() { try { const f = path.join(DATA, "rooms.json"); fs.writeFileSync(f + ".tmp", serial()); fs.renameSync(f + ".tmp", f); } catch (e) { console.error("save failed", e.message); } }
const save = () => { clearTimeout(saveT); saveT = setTimeout(saveNow, 1500); };
function load() {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(DATA, "rooms.json"), "utf8"));
    for (const r of j.rooms || []) { r.players.forEach(p => { p.res = new Set(); p.hidden = false; p.push = p.push || []; }); fix(r); rooms.set(r.code, r); }
    console.log(`Loaded ${rooms.size} room(s) from ${DATA}`);
  } catch (e) { if (e.code !== "ENOENT") console.error("load failed", e.message); }
}
function fix(r) { // fill fields for rooms saved by older versions
  r.music = r.music || { track: 0, playing: false, pos: 0, at: Date.now() }; r.ious = r.ious || []; r.kicked = r.kicked || [];
  r.uploads = r.uploads || []; r.voices = r.voices || []; r.chat = r.chat || []; r.chatRead = r.chatRead || {};
  r.stats = r.stats || { wins: {}, rounds: 0, streak: { pid: null, n: 0 }, best: {}, crack: [], paid: {}, hints: {} };
  r.spot = r.spot || { on: false, dj: null, track: null, playing: false, pos: 0, at: 0, err: {} };
  r.spot.err = r.spot.err || {};
  r.yt = r.yt || { on: false, cur: null, playing: false, pos: 0, at: 0, queue: [] };
}
process.on("SIGTERM", () => { saveNow(); process.exit(0); });
process.on("SIGINT", () => { saveNow(); process.exit(0); });

// ---------- web push (RFC 8291 aes128gcm + VAPID), no dependencies
let VAPID, ORIGIN = "";
(function initVapid() {
  const f = path.join(DATA, "vapid.json");
  let jwk; try { jwk = JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) {}
  if (process.env.VAPID_PRIVATE_JWK) jwk = JSON.parse(process.env.VAPID_PRIVATE_JWK);
  if (!jwk) { jwk = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ format: "jwk" }); fs.writeFileSync(f, JSON.stringify(jwk)); }
  VAPID = { key: crypto.createPrivateKey({ key: jwk, format: "jwk" }), pub: b64u(Buffer.concat([Buffer.from([4]), unb64u(jwk.x), unb64u(jwk.y)])) };
})();
function vapidJWT(aud) {
  const h = b64u(JSON.stringify({ typ: "JWT", alg: "ES256" })), p = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: process.env.VAPID_SUBJECT || (ORIGIN.startsWith("https://") ? ORIGIN : "mailto:bored.together@example.com") }));
  return h + "." + p + "." + b64u(crypto.sign("sha256", Buffer.from(h + "." + p), { key: VAPID.key, dsaEncoding: "ieee-p1363" }));
}
const hmac = (k, d) => crypto.createHmac("sha256", k).update(d).digest();
function encrypt(sub, text) {
  const ua = unb64u(sub.keys.p256dh), auth = unb64u(sub.keys.auth), ecdh = crypto.createECDH("prime256v1"); ecdh.generateKeys();
  const as = ecdh.getPublicKey(), shared = ecdh.computeSecret(ua), salt = crypto.randomBytes(16);
  const ikm = hmac(hmac(auth, shared), Buffer.concat([Buffer.from("WebPush: info\0"), ua, as, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.concat([Buffer.from("Content-Encoding: aes128gcm\0"), Buffer.from([1])])).subarray(0, 16);
  const nonce = hmac(prk, Buffer.concat([Buffer.from("Content-Encoding: nonce\0"), Buffer.from([1])])).subarray(0, 12);
  const c = crypto.createCipheriv("aes-128-gcm", cek, nonce), body = Buffer.concat([c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([as.length]), as, body]);
}
function sendPush(sub, payload) {
  return new Promise(res => {
    try {
      const u = new URL(sub.endpoint), body = encrypt(sub, payload);
      const rq = https.request(u, { method: "POST", headers: { "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", "Content-Length": body.length, TTL: "86400", Urgency: "high",
        Authorization: `vapid t=${vapidJWT(u.origin)}, k=${VAPID.pub}` } }, r => { r.resume(); res(r.statusCode); });
      rq.on("error", () => res(0)); rq.setTimeout(10000, () => { rq.destroy(); res(0); }); rq.end(body);
    } catch (e) { res(0); }
  });
}
function notify(r, p, title, body, tag, force) {
  if (!p || !p.push || !p.push.length) return;
  if (!force && p.res.size > 0 && !p.hidden) return; // they're looking at the app already
  p._nt = p._nt || {}; if (Date.now() - (p._nt[tag] || 0) < 8000) return; p._nt[tag] = Date.now();
  const payload = JSON.stringify({ title, body, tag, url: "/" });
  for (const sub of [...p.push]) sendPush(sub, payload).then(code => { if (code === 404 || code === 410) { p.push = p.push.filter(x => x !== sub); save(); } });
}

// ---------- bets & stats
const live = r => r.bet && (r.bet.status === "pending" || r.bet.status === "on");
const addIou = (r, w, l, stake, game, why) => { r.ious.unshift({ id: rid(), winner: w.id, loser: l.id, stake, game, why: why || "bet", at: Date.now(), done: false }); r.ious = r.ious.slice(0, 40); };
function settleBet(r) {
  const b = r.bet, s = r.st; if (!b || !s || s.winner == null) return;
  if (b.status === "pending") { b.status = "void"; return; }
  if (b.status !== "on") return;
  if (s.winner < 0) { b.status = "draw"; return; }
  const w = r.players[s.winner], l = r.players[1 - s.winner]; if (!w || !l) return;
  b.status = "won"; b.winner = w.id; addIou(r, w, l, b.stake, r.game, "bet");
}
function recordWin(r) {
  const s = r.st, st = r.stats; st.rounds++;
  if (s.winner < 0) { st.streak = { pid: null, n: 0 }; return; }
  const w = r.players[s.winner]; if (!w) return;
  st.wins[w.id] = st.wins[w.id] || {}; st.wins[w.id][r.game] = (st.wins[w.id][r.game] || 0) + 1;
  st.streak = st.streak.pid === w.id ? { pid: w.id, n: st.streak.n + 1 } : { pid: w.id, n: 1 };
  st.best[w.id] = Math.max(st.best[w.id] || 0, st.streak.n);
  if (r.game === "code" && s.startAt) {
    const ms = s.endAt - s.startAt, guesses = s.guesses.filter(g => g.by === s.winner).length, hints = s.hints[s.winner].length;
    const prev = st.crack.length ? st.crack[0].ms : Infinity;
    st.crack.push({ pid: w.id, ms, guesses, hints, at: Date.now() }); st.crack.sort((a, b) => a.ms - b.ms); st.crack = st.crack.slice(0, 15);
    s.rec = { ms, guesses, hints, fastest: ms < prev };
  }
}
const dropBet = r => { r.bet = null; };

const trackList = r => TRACKS.map(t => ({ title: t.title, artist: t.artist, src: t.src })).concat(r.uploads.map(u => ({ id: u.id, title: u.title, artist: "Added by " + u.byName, src: "/media/" + u.file, by: u.by })));

// ---------- chat: text + voice notes in one thread
const CHAT_KEEP = 300, CHAT_SEND = 120, VOICE_KEEP = 60;
function chatView(r, me) {
  const have = new Set(r.voices.map(v => v.id));
  return r.chat.slice(-CHAT_SEND).map(m => ({ id: m.id, mine: m.by === me.id, t: m.t, text: m.text, vid: m.vid, dur: m.dur, at: m.at, gone: m.t === "voice" && !have.has(m.vid) }));
}
function addChat(r, m) { r.chat.push({ id: rid(), at: Date.now(), ...m }); if (r.chat.length > CHAT_KEEP) r.chat.splice(0, r.chat.length - CHAT_KEEP); }

function view(r, me) {
  const i = r.players.indexOf(me), g = r.game && GAMES[r.game], nm = id => (r.players.find(p => p.id === id) || { name: "Someone" }).name;
  const st = r.stats, sp = r.spot, other = r.players.find(p => p !== me);
  return { code: r.code, host: r.host, me: me.id, idx: i, game: r.game, round: r.round, scores: r.players.map(p => r.scores[p.id] || 0),
    players: r.players.map(p => ({ id: p.id, name: p.name, avatar: p.avatar, online: p.res.size > 0 && !p.hidden, here: p.res.size > 0 })), st: g ? g.view(r.st, i) : null,
    music: r.music, now: Date.now(), tracks: trackList(r), vapid: VAPID.pub, pushOn: (me.push || []).length > 0,
    bet: r.bet && { ...r.bet, mine: r.bet.by === me.id, byName: nm(r.bet.by), winnerName: r.bet.winner ? nm(r.bet.winner) : null, iWon: r.bet.winner === me.id },
    ious: r.ious.map(o => ({ id: o.id, stake: o.stake, game: o.game, why: o.why, done: o.done, at: o.at, iWon: o.winner === me.id, winnerName: nm(o.winner), loserName: nm(o.loser) })),
    voices: r.voices.slice(0, 12).map(v => ({ id: v.id, mine: v.by === me.id, byName: nm(v.by), dur: v.dur, at: v.at })),
    chat: chatView(r, me), chatUnread: r.chat.filter(m => m.by !== me.id && m.at > (r.chatRead[me.id] || 0)).length,
    partnerRead: other ? r.chatRead[other.id] || 0 : 0,
    stats: { rounds: st.rounds, wins: r.players.map(p => st.wins[p.id] || {}), best: r.players.map(p => st.best[p.id] || 0), paid: r.players.map(p => st.paid[p.id] || 0),
      hints: r.players.map(p => st.hints[p.id] || 0), streak: st.streak.pid ? { idx: r.players.findIndex(p => p.id === st.streak.pid), n: st.streak.n } : null,
      crack: st.crack.map(c => ({ name: nm(c.pid), mine: c.pid === me.id, ms: c.ms, guesses: c.guesses, hints: c.hints, at: c.at })) },
    spotify: { enabled: !!(SP.id && SP.secret), me: me.spotify ? { linked: true, name: me.spotify.name } : { linked: false },
      partner: other && other.spotify ? { linked: true, name: other.spotify.name } : { linked: false },
      on: sp.on, dj: sp.dj === me.id ? "me" : sp.dj ? "partner" : null, djName: sp.dj ? nm(sp.dj) : null, track: sp.track, playing: sp.playing, pos: sp.pos, at: sp.at,
      err: sp.err[me.id] || null, partnerErr: other ? sp.err[other.id] || null : null, insync: !!(sp.on && other && other.spotify && sp.okAt && Date.now() - sp.okAt < 12000) },
    yt: ytView(r, me) };
}
function push(r) { r.at = Date.now(); for (const p of r.players) for (const res of p.res) res.write(`data: ${JSON.stringify(view(r, p))}\n\n`); save(); }
function fx(r, to, o) { for (const p of r.players) if (!to || to === p) for (const res of p.res) res.write(`event: fx\ndata: ${JSON.stringify(o)}\n\n`); }
function addPlayer(r, name, avatar, ip) { const p = { id: rid(), token: rid(), name, avatar: cleanAv(avatar), ip, res: new Set(), push: [] }; r.players.push(p); r.scores[p.id] = 0; return p; }
function drop(r, p, ev) {
  r.players = r.players.filter(x => x !== p);
  p.res.forEach(x => { try { x.write(`event: ${ev}\ndata: {}\n\n`); x.end(); } catch (e) {} }); p.res.clear();
  if (r.spot.dj === p.id) r.spot.on = false;
  if (!r.players.length) { deleteRoom(r); return; }
  if (r.host === p.id) r.host = r.players[0].id;
  r.game = null; r.st = null; r.bet = null; push(r);
}
function deleteRoom(r) {
  rooms.delete(r.code);
  for (const u of r.uploads) fs.unlink(path.join(UPL, u.file), () => {});
  for (const v of r.voices) fs.unlink(path.join(VOICE, v.file), () => {});
  save();
}
const out = (r, p) => ({ code: r.code, pid: p.id, token: p.token, name: p.name, avatar: p.avatar });
const other = (r, p) => r.players.find(x => x !== p);

const actions = {
  create(b, ip) {
    const name = clean(b.name); let code; do code = mkCode(); while (rooms.has(code));
    const r = { code, host: null, game: null, st: null, round: 0, scores: {}, players: [], at: Date.now(), bet: null }; fix(r);
    rooms.set(code, r); const p = addPlayer(r, name, b.avatar, ip); r.host = p.id; push(r);
    return out(r, p);
  },
  join(b, ip) {
    const r = rooms.get(up(b.code)); if (!r) throw "No room with that code.";
    const name = clean(b.name);
    const mine = r.players.find(p => same(p.name, name) && (p.ip === ip || p.res.size === 0));
    if (mine) { mine.ip = ip; push(r); return { ...out(r, mine), rejoined: true }; }
    if (r.kicked.some(k => same(k.name, name) && k.ip === ip && Date.now() - k.at < 30 * 60e3)) throw "The host removed you from this room.";
    if (r.players.length >= 2) throw `This room is full (${r.players.map(p => p.name).join(" and ")}). If you’re one of them, join with exactly the same name.`;
    const p = addPlayer(r, name, b.avatar, ip); push(r);
    const h = other(r, p); notify(r, h, "💞 " + p.name + " joined", "Your room is ready — come play.", "join");
    return out(r, p);
  },
  whoami(b, ip) {
    const name = String(b.name || "").trim(); if (!name) return { rooms: [] };
    const list = [];
    for (const r of rooms.values()) { const p = r.players.find(x => same(x.name, name) && x.ip === ip); if (p) list.push({ code: r.code, partner: (other(r, p) || {}).name || null, at: r.at }); }
    return { rooms: list.sort((a, c) => c.at - a.at).slice(0, 3) };
  },
  profile(b, r, p) { if (b.avatar) p.avatar = cleanAv(b.avatar); if (b.name) p.name = clean(b.name); push(r); },
  vis(b, r, p) { const h = !!b.hidden; if (p.hidden !== h) { p.hidden = h; push(r); } },
  pushsub(b, r, p) {
    const s = b.sub; if (!s || typeof s.endpoint !== "string" || !/^https:\/\//.test(s.endpoint) || !s.keys || !s.keys.p256dh || !s.keys.auth) throw "Bad subscription.";
    p.push = (p.push || []).filter(x => x.endpoint !== s.endpoint).concat([{ endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } }]).slice(-5); push(r);
    notify(r, p, "🔔 Notifications on", "You’ll hear from Bored Together when it’s your move.", "test", true);
  },
  pushoff(b, r, p) { p.push = []; push(r); },
  pick(b, r) { if (!GAMES[b.game]) throw "Unknown game."; if (r.players.length < 2) throw "Wait for your partner to join."; dropBet(r); r.game = b.game; r.round = 0; r.st = GAMES[b.game].init(r); push(r); },
  menu(b, r) { dropBet(r); r.game = null; r.st = null; push(r); },
  rematch(b, r) { if (!r.game) return; dropBet(r); r.round++; r.st = GAMES[r.game].init(r); push(r); },
  act(b, r, p) {
    if (!r.game) throw "Pick a game first.";
    if (r.players.length < 2) throw "Waiting for your partner.";
    const s = r.st, i = r.players.indexOf(p), o = other(r, p), before = s.turn;
    if (r.game === "code" && b.t === "hint") return hint(b, r, p, s, i, o);
    GAMES[r.game].act(s, i, b, r);
    if (s.winner != null && !s.counted) { s.counted = true; if (s.winner >= 0) r.scores[r.players[s.winner].id]++; settleBet(r); recordWin(r); }
    if (r.game === "tod" && b.t === "chicken") addIou(r, o, p, "A forfeit of " + o.name + "’s choice", "tod", "chicken");
    if (s.winner == null && s.turn !== before && r.players[s.turn] === o) notify(r, o, "🎯 Your move", `${p.name} just played in ${GNAME[r.game]}.`, "turn");
    if (s.winner != null && s.winner >= 0 && o) notify(r, o, s.winner === i ? "😤 " + p.name + " won" : "🏆 You won!", GNAME[r.game] + " — tap for a rematch.", "win");
    if (r.game === "code" && b.t === "secret" && s.phase === "play") notify(r, o, "🔐 Codes locked", "Dead & Injured has started.", "turn");
    if (r.game === "tod" && b.t === "answer") notify(r, o, "💬 " + p.name + " answered", s.answer.t === "text" ? s.answer.text.slice(0, 120) : "They did it — tap to see.", "tod");
    if (r.game === "tod" && b.t === "draw") notify(r, o, s.kind === "dare" ? "😈 Dare drawn" : "🤫 Truth drawn", `${p.name}: “${s.card}”`, "tod");
    push(r);
  },
  bet(b, r, p) {
    const o = other(r, p);
    if (b.t === "offer") {
      if (r.players.length < 2) throw "Wait for your partner.";
      if (!r.game || !r.st) throw "Pick a game first, then place a bet on it.";
      if (r.game === "wyr" || r.game === "tod") throw "This game has no winner to bet on.";
      if (r.st.winner != null) throw "This round is over — start a rematch to bet.";
      if (live(r)) throw "There’s already a bet on this round.";
      const stake = String(b.stake || "").trim().slice(0, 60); if (!stake) throw "What are you betting?";
      r.bet = { id: rid(), by: p.id, stake, status: "pending", game: r.game, round: r.round, at: Date.now() };
      notify(r, o, "💞 " + p.name + " placed a bet", `“${stake}” on ${GNAME[r.game]}. Accept?`, "bet");
    } else {
      const bt = r.bet; if (!bt || bt.id !== b.id) throw "That bet is gone.";
      if (b.t === "accept" || b.t === "decline") {
        if (bt.by === p.id) throw "Your partner has to answer this one.";
        if (bt.status !== "pending") throw "Too late.";
        bt.status = b.t === "accept" ? "on" : "declined";
        notify(r, o, bt.status === "on" ? "🔥 Bet accepted" : "🙅 Bet declined", `${p.name} ${bt.status === "on" ? "accepted" : "passed on"} “${bt.stake}”.`, "bet");
        if (bt.status === "on" && r.st && r.st.winner != null) settleBet(r);
      } else if (b.t === "cancel") { if (bt.by !== p.id || bt.status !== "pending") throw "Can’t cancel now."; r.bet = null; }
      else throw "Bad request.";
    }
    push(r);
  },
  iou(b, r) {
    const o = r.ious.find(x => x.id === b.id); if (!o) throw "Not found.";
    o.done = !o.done; r.stats.paid[o.loser] = Math.max(0, (r.stats.paid[o.loser] || 0) + (o.done ? 1 : -1)); push(r);
  },
  react(b, r, p) { if (!REACT.includes(b.e)) throw "Unknown reaction."; fx(r, null, { t: "react", e: b.e, by: p.id }); const o = other(r, p); if (b.e === "❤️" || b.e === "😘" || b.e === "🥰") notify(r, o, b.e + " from " + p.name, "Tap to open Bored Together", "react"); },
  chat(b, r, p) {
    const text = String(b.text || "").replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 1000);
    if (!text) throw "Type a message first."; const o = other(r, p); if (!o) throw "Wait for your partner to join.";
    addChat(r, { by: p.id, t: "text", text }); r.chatRead[p.id] = Date.now();
    fx(r, o, { t: "chat", name: p.name, text: text.slice(0, 140) });
    notify(r, o, "💬 " + p.name, text.slice(0, 140), "chat");
    push(r); return { ok: true };
  },
  chatread(b, r, p) { const last = r.chat.length ? r.chat[r.chat.length - 1].at : 0; if ((r.chatRead[p.id] || 0) >= last) return {}; r.chatRead[p.id] = Date.now(); push(r); return {}; },
  typing(b, r, p) { const o = other(r, p); if (o) fx(r, o, { t: "typing", on: b.on !== false }); return {}; },
  nudge(b, r, p) { const o = other(r, p); if (!o) throw "Nobody to nudge yet."; fx(r, o, { t: "nudge", by: p.id, name: p.name }); notify(r, o, "💞 " + p.name + " is thinking of you", "Come play?", "nudge", true); },
  music(b, r, p) {
    const m = r.music, n = trackList(r).length, pos = Math.max(0, +b.pos || 0);
    if (b.t === "play") { const t = Number.isInteger(b.track) ? b.track : m.track; if (t < 0 || t >= n) throw "No such song."; r.music = { track: t, playing: true, pos, at: Date.now(), by: p.id }; if (r.spot.on) { r.spot.on = false; } ytPause(r); }
    else if (b.t === "pause") r.music = { ...m, playing: false, pos, at: Date.now(), by: p.id };
    else if (b.t === "seek") r.music = { ...m, pos, at: Date.now(), by: p.id };
    else if (b.t === "next") { if (b.from != null && b.from !== m.track) return; r.music = { track: (m.track + (b.dir === -1 ? n - 1 : 1)) % n, playing: true, pos: 0, at: Date.now(), by: p.id }; }
    else throw "Bad request.";
    push(r);
  },
  unupload(b, r, p) {
    const k = r.uploads.findIndex(u => u.id === b.id); if (k < 0) throw "Not found."; const u = r.uploads[k];
    if (u.by !== p.id) throw "Only the person who added it can remove it.";
    const idx = TRACKS.length + k; r.uploads.splice(k, 1); fs.unlink(path.join(UPL, u.file), () => {});
    if (r.music.track === idx) r.music = { track: 0, playing: false, pos: 0, at: Date.now() }; else if (r.music.track > idx) r.music.track--;
    push(r);
  },
  spot(b, r, p) { return spotAction(b, r, p); },
  spotsearch(b, r, p) { return spotSearch(b, r, p); },
  yt(b, r, p) { return ytAction(b, r, p); },
  ytsearch(b, r, p) { return ytSearch(b); },
  kick(b, r, p) {
    if (r.host !== p.id) throw "Only the room host can remove someone.";
    const t = other(r, p); if (!t) throw "Nobody else is here.";
    r.kicked.push({ name: t.name, ip: t.ip, at: Date.now() }); r.kicked = r.kicked.slice(-10);
    drop(r, t, "kicked");
  },
  leave(b, r, p) { drop(r, p, "left"); }
};

function hint(b, r, p, s, i, o) {
  if (s.phase !== "play") throw "Hints are only for an active game.";
  if (s.turn !== i) throw "Buy a hint on your turn.";
  if (s.hints[i].length >= 2) throw "Max 2 hints per round.";
  const stake = String(b.stake || "").trim().slice(0, 60) || "10 hugs";
  const left = s.secrets[1 - i].split("").filter(d => !s.hints[i].includes(d)); const d = left[crypto.randomInt(left.length)];
  s.hints[i].push(d); r.stats.hints[p.id] = (r.stats.hints[p.id] || 0) + 1;
  addIou(r, o, p, stake, "code", "hint");
  fx(r, o, { t: "hint", name: p.name, stake });
  notify(r, o, "🕵️ " + p.name + " bought a hint", `They owe you: ${stake}`, "hint");
  push(r); return { digit: d };
}

// ---------- Spotify: OAuth + server-side mirror of the DJ's playback onto the partner's Spotify
const spStates = new Map();
async function spToken(p, force) {
  const s = p.spotify; if (!s) throw "Spotify not connected.";
  if (!force && s.exp - 60e3 > Date.now()) return s.access;
  const r = await fetch(SP.acct + "/api/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: "Basic " + Buffer.from(SP.id + ":" + SP.secret).toString("base64") },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: s.refresh }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { if (j.error === "invalid_grant") { p.spotify = null; save(); throw "Spotify disconnected — reconnect it."; } throw "Spotify token refresh failed."; }
  s.access = j.access_token; s.exp = Date.now() + (j.expires_in || 3600) * 1000; if (j.refresh_token) s.refresh = j.refresh_token; save();
  return s.access;
}
async function spCall(p, method, url, body, retried) {
  const tok = await spToken(p);
  const r = await fetch(SP.api + url, { method, headers: { Authorization: "Bearer " + tok, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 401 && !retried) { await spToken(p, true); return spCall(p, method, url, body, true); }
  let json = null; const txt = await r.text(); if (txt) try { json = JSON.parse(txt); } catch (e) {}
  return { status: r.status, json, retry: +r.headers.get("retry-after") || 0 };
}
function spErr(res) {
  const reason = res.json && res.json.error && (res.json.error.reason || res.json.error.message) || "";
  if (res.status === 403 && /PREMIUM/i.test(reason)) return "Spotify Premium is needed for synced playback.";
  if (res.status === 404 || /NO_ACTIVE_DEVICE/i.test(reason)) return "Open the Spotify app and play any song once, then come back.";
  if (res.status === 403 && /user may not be registered|not registered/i.test(reason)) return "This Spotify account isn’t added to the app’s User Management list yet.";
  if (res.status === 429) return "Spotify says slow down — retrying shortly.";
  return "Spotify error " + res.status + (reason ? " — " + reason : "");
}
const trackOf = it => it && { uri: it.uri, name: it.name, artists: (it.artists || []).map(a => a.name).join(", "), art: ((it.album && it.album.images) || []).slice(-2)[0]?.url || ((it.album && it.album.images) || [])[0]?.url || null, dur: it.duration_ms, url: it.external_urls && it.external_urls.spotify };
async function spPlayOn(p, body) { // play on the user's active device, or wake their most likely device
  let res = await spCall(p, "PUT", "/me/player/play", body);
  if (res.status === 404) {
    const d = await spCall(p, "GET", "/me/player/devices"), list = (d.json && d.json.devices || []).filter(x => !x.is_restricted);
    const dev = list.find(x => x.type === "Smartphone") || list.find(x => x.type === "Computer") || list[0];
    if (dev) res = await spCall(p, "PUT", "/me/player/play?device_id=" + encodeURIComponent(dev.id), body);
  }
  return res;
}
async function spTick(r) {
  const sp = r.spot; if (!sp.on || r._busy || (sp.backoff && Date.now() < sp.backoff)) return;
  r._busy = true; let changed = false; const setErr = (p, e) => { if (p && (sp.err[p.id] || null) !== (e || null)) { sp.err[p.id] = e || null; changed = true; } };
  try {
    const dj = r.players.find(p => p.id === sp.dj), fo = dj && other(r, dj);
    if (!dj || !dj.spotify) { sp.on = false; changed = true; return; }
    const a = await spCall(dj, "GET", "/me/player?additional_types=track");
    if (a.status === 429) { sp.backoff = Date.now() + (a.retry || 5) * 1000; return; }
    if (a.status === 204 || !a.json || !a.json.item) { setErr(dj, a.status >= 400 ? spErr(a) : "Nothing playing on your Spotify — press play on any song."); return; }
    setErr(dj, null);
    const t = trackOf(a.json.item), playing = !!a.json.is_playing, pos = a.json.progress_ms || 0;
    if (!sp.track || sp.track.uri !== t.uri || sp.playing !== playing || Math.abs((sp.pos + (sp.playing ? Date.now() - sp.at : 0)) - pos) > 2500) changed = true;
    sp.track = t; sp.playing = playing; sp.pos = pos; sp.at = Date.now(); sp.ctx = a.json.context && a.json.context.uri || null;
    if (!fo || !fo.spotify) return;
    const b = await spCall(fo, "GET", "/me/player?additional_types=track");
    if (b.status === 429) { sp.backoff = Date.now() + (b.retry || 5) * 1000; return; }
    const fi = b.json && b.json.item, fpos = (b.json && b.json.progress_ms) || 0, fplay = !!(b.json && b.json.is_playing);
    let res = null;
    if (!fi || fi.uri !== t.uri) {
      if (!playing && !fi) { setErr(fo, null); return; }
      const at = pos + (playing ? 400 : 0);
      if (sp.ctx && /^spotify:(playlist|album):/.test(sp.ctx)) res = await spPlayOn(fo, { context_uri: sp.ctx, offset: { uri: t.uri }, position_ms: at });
      if (!res || res.status >= 400) res = await spPlayOn(fo, { uris: [t.uri], position_ms: at });
      if (res.status < 300 && !playing) await spCall(fo, "PUT", "/me/player/pause");
    } else if (playing !== fplay) res = playing ? await spCall(fo, "PUT", "/me/player/play") : await spCall(fo, "PUT", "/me/player/pause");
    else if (playing && Math.abs(fpos - pos) > 2500) res = await spCall(fo, "PUT", "/me/player/seek?position_ms=" + (pos + 250));
    if (res && res.status === 429) sp.backoff = Date.now() + (res.retry || 5) * 1000;
    setErr(fo, res && res.status >= 400 ? spErr(res) : null);
    if (!res || res.status < 300) sp.okAt = Date.now();
  } catch (e) { setErr(r.players.find(p => p.id === sp.dj), typeof e === "string" ? e : "Couldn’t reach Spotify."); }
  finally { r._busy = false; if (changed) push(r); }
}
setInterval(() => { for (const r of rooms.values()) if (r.spot.on) {
  if (r.players.every(p => p.res.size === 0) && Date.now() - r.at > 30 * 60e3) { r.spot.on = false; save(); continue; }
  spTick(r);
} }, 3000);
async function spotAction(b, r, p) {
  if (!SP.id) throw "Spotify isn’t set up on the server yet.";
  const sp = r.spot, o = other(r, p);
  if (b.t === "unlink") { p.spotify = null; if (sp.dj === p.id) sp.on = false; push(r); return; }
  if (b.t === "start" || b.t === "dj") {
    if (!p.spotify) throw "Connect your Spotify first.";
    const was = sp.dj; sp.on = true; sp.dj = p.id; sp.err = {}; sp.track = null; sp.backoff = 0;
    if (r.music.playing) r.music = { ...r.music, playing: false, at: Date.now() };
    ytPause(r);
    push(r); if (was !== p.id || b.t === "start") notify(r, o, "🎧 " + p.name + " is on the aux", "Listen together on Spotify — tap to join.", "spot");
    setTimeout(() => spTick(r), 200); return;
  }
  if (b.t === "stop") { sp.on = false; push(r); return; }
  if (b.t === "devices") {
    if (!p.spotify) throw "Connect your Spotify first.";
    const d = await spCall(p, "GET", "/me/player/devices"); if (d.status >= 400) throw spErr(d);
    return { devices: (d.json && d.json.devices || []).filter(x => !x.is_restricted).map(x => ({ id: x.id, name: x.name, type: x.type, active: x.is_active })) };
  }
  if (b.t === "transfer") {
    if (!p.spotify) throw "Connect your Spotify first.";
    const res = await spCall(p, "PUT", "/me/player", { device_ids: [String(b.id || "")], play: !!(sp.on ? sp.playing : false) });
    if (res.status >= 400) throw spErr(res); sp.okAt = 0; setTimeout(() => spTick(r), 800); return { ok: true };
  }
  const dj = r.players.find(x => x.id === sp.dj);
  if (!sp.on || !dj || !dj.spotify) throw "Start Listen Together first.";
  let res;
  if (b.t === "play") res = await spPlayOn(dj, undefined);
  else if (b.t === "pause") res = await spCall(dj, "PUT", "/me/player/pause");
  else if (b.t === "next") res = await spCall(dj, "POST", "/me/player/next");
  else if (b.t === "prev") res = await spCall(dj, "POST", "/me/player/previous");
  else if (b.t === "seek") res = await spCall(dj, "PUT", "/me/player/seek?position_ms=" + Math.max(0, Math.floor(+b.pos || 0)));
  else if (b.t === "queue") { if (!/^spotify:track:[A-Za-z0-9]+$/.test(String(b.uri))) throw "Bad track."; res = await spCall(dj, "POST", "/me/player/queue?uri=" + encodeURIComponent(b.uri)); }
  else if (b.t === "uri") { if (!/^spotify:track:[A-Za-z0-9]+$/.test(String(b.uri))) throw "Bad track."; res = await spPlayOn(dj, { uris: [b.uri] }); }
  else throw "Bad request.";
  if (res.status >= 400) throw spErr(res);
  setTimeout(() => spTick(r), 500); return { ok: true };
}
async function spotSearch(b, r, p) {
  const who = p.spotify ? p : r.players.find(x => x.spotify); if (!who) throw "Connect Spotify first.";
  const q = String(b.q || "").trim().slice(0, 100); if (!q) return { tracks: [] };
  const res = await spCall(who, "GET", "/search?type=track&limit=10&q=" + encodeURIComponent(q));
  if (res.status >= 400) throw spErr(res);
  return { tracks: ((res.json && res.json.tracks && res.json.tracks.items) || []).map(trackOf) };
}
// ---------- Wavelength in the app: a YouTube player on both phones, kept in sync by the server
const YT_KEY = process.env.YOUTUBE_API_KEY || "";
const ytId = v => { v = String(v || "").trim(); const m = /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/))([A-Za-z0-9_-]{11})/.exec(v); return m ? m[1] : /^[A-Za-z0-9_-]{11}$/.test(v) ? v : null; };
const isoDur = d => { const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(d || ""); return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0; };
const unent = v => String(v || "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const ytItem = (id, title, ch, dur) => ({ vid: id, title: unent(title).slice(0, 120) || "YouTube video", ch: unent(ch).slice(0, 60), thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, dur: Math.max(0, Math.round(+dur || 0)) });
const BLOCKED = "That video can’t be played outside YouTube — try another upload of the song.";
async function ytGet(url) { let r; try { r = await fetch(url); } catch (e) { throw "Couldn’t reach YouTube."; } const j = await r.json().catch(() => ({})); return { status: r.status, j }; }
async function ytLookup(id) {
  if (YT_KEY) {
    const { j } = await ytGet(`https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,status&id=${id}&key=${YT_KEY}`);
    const v = j.items && j.items[0];
    if (v) { if (v.status && v.status.embeddable === false) throw BLOCKED; return ytItem(id, v.snippet.title, v.snippet.channelTitle, isoDur(v.contentDetails.duration)); }
    if (!j.error) throw "Couldn’t find that video.";
  }
  const { status, j } = await ytGet("https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent("https://www.youtube.com/watch?v=" + id));
  if (status === 401 || status === 403) throw BLOCKED;
  if (status >= 400 || !j.title) throw "Couldn’t find that video — check the link.";
  return ytItem(id, j.title, j.author_name, 0);
}
async function ytSearch(b) {
  const q = String(b.q || "").trim().slice(0, 200); if (!q) return { items: [] };
  const id = ytId(q); if (id) return { items: [await ytLookup(id)], link: true };
  if (!YT_KEY) throw "Paste a YouTube link — song search needs a YouTube key on the server.";
  const { j } = await ytGet(`https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&maxResults=12&q=${encodeURIComponent(q)}&key=${YT_KEY}`);
  if (j.error) throw j.error.code === 403 ? "YouTube search is used up for today (or the key isn’t allowed). Paste a link instead." : "YouTube search failed — paste a link instead.";
  const list = (j.items || []).filter(x => x.id && x.id.videoId); if (!list.length) return { items: [] };
  const d = await ytGet(`https://www.googleapis.com/youtube/v3/videos?part=contentDetails&id=${list.map(x => x.id.videoId).join(",")}&key=${YT_KEY}`), dm = {};
  (d.j.items || []).forEach(v => dm[v.id] = isoDur(v.contentDetails.duration));
  return { items: list.map(x => ytItem(x.id.videoId, x.snippet.title, x.snippet.channelTitle, dm[x.id.videoId])) };
}
const ytPos = y => Math.max(0, y.pos + (y.playing ? (Date.now() - y.at) / 1000 : 0));
function ytPause(r) { const y = r.yt; if (y && y.playing) { y.pos = ytPos(y); y.playing = false; y.at = Date.now(); } }
function ytView(r, me) {
  const nm = id => (r.players.find(x => x.id === id) || {}).name || "Your person";
  const y = r.yt, card = it => it && { ...it, mine: it.by === me.id, byName: nm(it.by) };
  return { on: y.on, cur: card(y.cur), playing: y.playing, pos: y.pos, at: y.at, queue: y.queue.map(card), search: !!YT_KEY, byName: y.by ? nm(y.by) : null };
}
function cleanItem(it, p) {
  const id = ytId(it && it.vid); if (!id) throw "Bad song.";
  return { ...ytItem(id, it.title, it.ch, it.dur), id: rid().slice(0, 10), by: p.id };
}
async function ytAction(b, r, p) {
  const y = r.yt, o = other(r, p), now = Date.now();
  const playNow = it => { if (y.cur && y.cur !== it) y.prev = y.cur; y.cur = it; y.pos = 0; y.at = now; y.playing = true; y.by = p.id; y.done = false; };
  const quietOthers = () => { if (r.music.playing) r.music = { ...r.music, playing: false, pos: r.music.pos + (now - r.music.at) / 1000, at: now }; r.spot.on = false; };
  const advance = () => { const nx = y.queue.shift(); if (nx) playNow(nx); else { y.playing = false; y.pos = 0; y.at = now; y.done = true; } };
  if (b.t === "add") {
    const it = b.item ? cleanItem(b.item, p) : { ...(await ytLookup(ytId(b.url) || "")), id: rid().slice(0, 10), by: p.id };
    const starting = !y.on || !y.cur || !!y.done;
    if (starting || b.now) { y.on = true; playNow(it); quietOthers(); }
    else { if (y.queue.length >= 50) throw "The queue is full (50 songs)."; y.queue.push(it); if (o) fx(r, o, { t: "ytadd", name: p.name, title: it.title }); }
    push(r);
    if (starting && o) notify(r, o, "🎧 " + p.name + " started Wavelength", "Now playing: " + it.title + " — tap to listen together.", "spot");
    return { queued: !(starting || b.now) };
  }
  if (!y.on || !y.cur) throw "Pick a song first.";
  const cur = y.cur.vid;
  if (b.t === "play") { y.pos = b.pos != null ? Math.max(0, +b.pos || 0) : ytPos(y); y.playing = true; y.at = now; quietOthers(); }
  else if (b.t === "pause") { y.pos = ytPos(y); y.playing = false; y.at = now; }
  else if (b.t === "seek") { y.pos = Math.max(0, +b.pos || 0); y.at = now; }
  else if (b.t === "next") { if (b.from && b.from !== cur) return {}; advance(); }
  else if (b.t === "err") { if (b.vid !== cur) return {}; fx(r, null, { t: "yterr", title: y.cur.title }); advance(); }
  else if (b.t === "prev") { if (ytPos(y) > 4 || !y.prev) { y.pos = 0; y.at = now; } else { y.queue.unshift(y.cur); y.cur = y.prev; y.prev = null; y.pos = 0; y.at = now; y.playing = true; } }
  else if (b.t === "playq") { const k = y.queue.findIndex(q => q.id === b.id); if (k < 0) return {}; const [it] = y.queue.splice(k, 1); playNow(it); quietOthers(); }
  else if (b.t === "remove") { y.queue = y.queue.filter(q => q.id !== b.id); }
  else if (b.t === "dur") { if (b.vid === cur && !y.cur.dur) y.cur.dur = Math.round(+b.dur || 0); else return {}; }
  else if (b.t === "stop") { y.pos = ytPos(y); y.playing = false; y.on = false; y.at = now; }
  else throw "Bad request.";
  push(r); return {};
}
function redirectUri(req) { return SP.redirect || `${req.headers["x-forwarded-proto"] || "http"}://${req.headers.host}/spotify/callback`; }
function spLogin(req, res, u) {
  let r, p; try { [r, p] = auth({ code: u.searchParams.get("code"), pid: u.searchParams.get("pid"), token: u.searchParams.get("token") }); } catch (e) { res.writeHead(302, { Location: "/?sp=expired" }); return res.end(); }
  if (!SP.id) { res.writeHead(302, { Location: "/?sp=off" }); return res.end(); }
  const state = rid() + rid(); spStates.set(state, { code: r.code, pid: p.id, at: Date.now(), redirect: redirectUri(req) });
  const q = new URLSearchParams({ client_id: SP.id, response_type: "code", redirect_uri: redirectUri(req), scope: SP_SCOPES, state, show_dialog: "true" });
  res.writeHead(302, { Location: SP.acct + "/authorize?" + q }); res.end();
}
async function spCallback(req, res, u) {
  const st = spStates.get(u.searchParams.get("state") || ""); spStates.delete(u.searchParams.get("state") || "");
  const go = s => { res.writeHead(302, { Location: "/?sp=" + s }); res.end(); };
  if (!st || u.searchParams.get("error")) return go(u.searchParams.get("error") === "access_denied" ? "denied" : "err");
  const r = rooms.get(st.code), p = r && r.players.find(x => x.id === st.pid); if (!p) return go("expired");
  try {
    const t = await fetch(SP.acct + "/api/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: "Basic " + Buffer.from(SP.id + ":" + SP.secret).toString("base64") },
      body: new URLSearchParams({ grant_type: "authorization_code", code: u.searchParams.get("code"), redirect_uri: st.redirect }) });
    const j = await t.json(); if (!t.ok) throw j;
    p.spotify = { access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000, name: "Spotify" };
    const me = await spCall(p, "GET", "/me");
    if (me.status === 403) { p.spotify = null; push(r); return go("notlisted"); }
    if (me.json) p.spotify.name = me.json.display_name || me.json.id || "Spotify";
    push(r); go("ok");
  } catch (e) { console.error("spotify callback", e); go("err"); }
}
setInterval(() => { for (const [k, v] of spStates) if (Date.now() - v.at > 10 * 60e3) spStates.delete(k); }, 60e3);

// ---------- http
function auth(b) {
  const r = rooms.get(up(b.code)), p = r && r.players.find(x => x.id === b.pid && x.token === b.token);
  if (!p) throw "Session expired.";
  return [r, p];
}
const json = (res, code, o) => { res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(o || {})); };
const MIME = { ".html": "text/html; charset=utf-8", ".woff": "font/woff", ".m4a": "audio/mp4", ".mp4": "video/mp4", ".jpg": "image/jpeg", ".mp3": "audio/mpeg", ".aac": "audio/aac", ".wav": "audio/wav", ".ogg": "audio/ogg", ".webm": "audio/webm", ".png": "image/png", ".json": "application/json", ".js": "text/javascript" };
const EXT = { "audio/mp4": ".m4a", "audio/x-m4a": ".m4a", "audio/m4a": ".m4a", "audio/mpeg": ".mp3", "audio/mp3": ".mp3", "audio/aac": ".aac", "audio/wav": ".wav", "audio/x-wav": ".wav", "audio/ogg": ".ogg", "audio/webm": ".webm" };
function sendFile(req, res, file, cache = "public, max-age=604800") {
  fs.stat(file, (e, st) => {
    if (e || !st.isFile()) { res.writeHead(404); return res.end(); }
    const size = st.size, range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || "");
    const head = { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Accept-Ranges": "bytes", "Cache-Control": cache };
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
function readBody(req, max, cb) {
  const chunks = []; let n = 0, dead = false;
  req.on("data", c => { if (dead) return; n += c.length; if (n > max) { dead = true; cb("Too big."); req.destroy(); return; } chunks.push(c); });
  req.on("end", () => { if (!dead) cb(null, Buffer.concat(chunks)); });
  req.on("error", () => { if (!dead) { dead = true; cb("Upload failed."); } });
}
function upload(req, res, u, kind) {
  let r, p; try { [r, p] = auth({ code: u.searchParams.get("code"), pid: u.searchParams.get("pid"), token: u.searchParams.get("token") }); } catch (e) { return json(res, 401, { error: e }); }
  const mime = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase(), ext = EXT[mime];
  if (!ext) return json(res, 400, { error: "That file type isn’t supported. Use MP3, M4A, AAC or WAV." });
  const max = kind === "song" ? 25 * 1024 * 1024 : 3 * 1024 * 1024;
  if (+req.headers["content-length"] > max) return json(res, 413, { error: kind === "song" ? "Songs can be up to 25 MB." : "Voice note too long." });
  if (kind === "song" && r.uploads.length >= 40) return json(res, 400, { error: "This room already has 40 uploaded songs — remove some first." });
  readBody(req, max, (err, buf) => {
    if (err) return json(res, 413, { error: kind === "song" ? "Songs can be up to 25 MB." : "Voice note too long." });
    if (!buf.length) return json(res, 400, { error: "Empty file." });
    const id = rid(), file = id + ext;
    fs.writeFile(path.join(kind === "song" ? UPL : VOICE, file), buf, e => {
      if (e) return json(res, 500, { error: "Couldn’t save the file." });
      if (kind === "song") {
        const title = String(u.searchParams.get("title") || "Untitled").replace(/\.[a-z0-9]+$/i, "").trim().slice(0, 60) || "Untitled";
        r.uploads.push({ id, title, file, by: p.id, byName: p.name, at: Date.now() }); push(r);
        return json(res, 200, { ok: true, track: TRACKS.length + r.uploads.length - 1 });
      }
      const dur = Math.min(120, Math.max(0, +u.searchParams.get("dur") || 0));
      r.voices.unshift({ id, file, by: p.id, dur, at: Date.now() });
      if (u.searchParams.get("for") === "tod") {
        const s = r.st, i = r.players.indexOf(p);
        if (r.game !== "tod" || !s || !s.card || s.answer || s.turn !== i) return json(res, 400, { error: "This card can’t take a voice answer right now." });
        s.answer = { t: "voice", vid: id, dur }; const o = other(r, p);
        notify(r, o, "🎙 " + p.name + " answered with a voice note", "Tap to listen.", "tod");
        push(r); return json(res, 200, { ok: true, id });
      }
      for (const v of r.voices.splice(VOICE_KEEP)) fs.unlink(path.join(VOICE, v.file), () => {});
      addChat(r, { by: p.id, t: "voice", vid: id, dur }); r.chatRead[p.id] = Date.now();
      const o = other(r, p); fx(r, o, { t: "voice", id, name: p.name, dur });
      notify(r, o, "🎙 Voice note from " + p.name, (dur ? Math.round(dur) + "s · " : "") + "Tap to listen", "voice");
      push(r); json(res, 200, { ok: true, id });
    });
  });
}

const STATIC = { "/manifest.webmanifest": ["manifest.webmanifest", "application/manifest+json"], "/sw.js": ["sw.js", "text/javascript"],
  "/icon-192.png": ["icons/icon-192.png", "image/png"], "/icon-512.png": ["icons/icon-512.png", "image/png"], "/apple-touch-icon.png": ["icons/apple-touch-icon.png", "image/png"], "/badge.png": ["icons/badge.png", "image/png"] };

http.createServer((req, res) => {
  const u = new URL(req.url, "http://x"), ip = ipOf(req);
  if (!ORIGIN && req.headers.host) ORIGIN = `${req.headers["x-forwarded-proto"] || "http"}://${req.headers.host}`;
  if (req.method === "GET" && u.pathname === "/api/events") {
    let r, p; try { [r, p] = auth({ code: u.searchParams.get("code"), pid: u.searchParams.get("pid"), token: u.searchParams.get("token") }); }
    catch (e) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    p.ip = ip; p.hidden = false; p.res.add(res); push(r);
    req.on("close", () => { p.res.delete(res); if (rooms.has(r.code)) push(r); });
    return;
  }
  if (req.method === "POST" && (u.pathname === "/api/upload" || u.pathname === "/api/voice")) return upload(req, res, u, u.pathname === "/api/upload" ? "song" : "voice");
  if (req.method === "POST" && u.pathname.startsWith("/api/")) {
    let body = ""; req.on("data", c => { body += c; if (body.length > 8192) req.destroy(); });
    req.on("end", async () => {
      try {
        const name = u.pathname.slice(5), act = actions[name]; if (!act) return json(res, 404, { error: "Unknown action." });
        const b = JSON.parse(body || "{}");
        const o = (name === "create" || name === "join" || name === "whoami") ? act(b, ip) : await act(b, ...auth(b));
        json(res, 200, o || { ok: true });
      } catch (e) { json(res, 400, { error: typeof e === "string" ? e : "Bad request." }); if (typeof e !== "string") console.error(e); }
    });
    return;
  }
  if (req.method === "GET" && u.pathname === "/spotify/login") return spLogin(req, res, u);
  if (req.method === "GET" && u.pathname === "/spotify/callback") return void spCallback(req, res, u);
  if (req.method === "GET" && (u.pathname === "/" || u.pathname === "/index.html")) return sendFile(req, res, path.join(__dirname, "index.html"), "no-cache");
  if (req.method === "GET" && STATIC[u.pathname]) { const [f, t] = STATIC[u.pathname]; return fs.readFile(path.join(__dirname, f), (e, d) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { "Content-Type": t, "Cache-Control": u.pathname === "/sw.js" ? "no-cache" : "public, max-age=86400" }); res.end(d); }); }
  const mm = /^\/music\/([a-z0-9-]+\.m4a)$/.exec(u.pathname);
  if ((req.method === "GET" || req.method === "HEAD") && mm && TRACKS.some(t => t.file === mm[1])) return sendFile(req, res, path.join(__dirname, "music", mm[1]));
  const um = /^\/media\/([a-f0-9]{16}\.[a-z0-9]+)$/.exec(u.pathname);
  if ((req.method === "GET" || req.method === "HEAD") && um) return sendFile(req, res, path.join(UPL, um[1]));
  const vm = /^\/voice\/([a-f0-9]{16})$/.exec(u.pathname);
  if ((req.method === "GET" || req.method === "HEAD") && vm) { for (const r of rooms.values()) { const v = r.voices.find(x => x.id === vm[1]); if (v) return sendFile(req, res, path.join(VOICE, v.file), "private, max-age=86400"); } res.writeHead(404); return res.end(); }
  if ((req.method === "GET" || req.method === "HEAD") && (u.pathname === "/intro/intro.mp4" || u.pathname === "/intro/intro.jpg")) return sendFile(req, res, path.join(__dirname, "intro", path.basename(u.pathname)), "public, max-age=86400");
  const am = /^\/avatars\/([a-z]+\.png)$/.exec(u.pathname);
  if ((req.method === "GET" || req.method === "HEAD") && am) return sendFile(req, res, path.join(__dirname, "avatars", am[1]), "public, max-age=604800");
  const fm = /^\/fonts\/(Poppins-(?:Regular|Medium|Bold)\.woff)$/.exec(u.pathname);
  if (req.method === "GET" && fm) return sendFile(req, res, path.join(__dirname, "fonts", fm[1]));
  res.writeHead(404); res.end("Not found");
}).listen(PORT, () => console.log(`Bored Together running on http://localhost:${PORT} · data in ${DATA}${SP.id ? " · Spotify on" : ""}`));

load();
setInterval(() => { for (const r of rooms.values()) if (Date.now() - r.at > 30 * 24 * 3600e3) deleteRoom(r); }, 3600e3);
setInterval(() => { for (const r of rooms.values()) for (const p of r.players) for (const x of p.res) x.write(": ping\n\n"); }, 20e3);
