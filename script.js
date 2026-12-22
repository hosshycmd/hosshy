const STORAGE_KEY = "hosshy_casino_v1";
const SUITS = ["♠", "♥", "♦", "♣"];
const RED_NUMBERS = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);

const state = {
  bankroll: 2000,
  tableChips: 1000,
  muted: false,
  profile: { name: "hosshy_", avatarKey: "owl_01" },
  room: { code: "VIP01", mode: "cpu", rtdbUrl: "" },
  roundId: "R0001",
  seq: 0,
  activeGame: "bj",
  bj: { shoe: [], player: [], dealer: [], bet: 100, active: false },
  rl: { picked: 7, spinning: false, lastHit: null },
  th: { deck: [], board: [], player: [], cpu: [], pot: 0, stage: "IDLE" },
  hl: { deck: [], current: null, bet: 100, streak: 0, mult: 1, active: false }
};

const roomGate = { verified: false, keyHash: "" };
const rtdbSync = { timerId: null, seenEventKeys: new Set(), seatId: null, lastPollAt: null, lastError: "" };

const sfx = {
  ctx: null,
  ensure() {
    if (state.muted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    return this.ctx;
  },
  tone(freq, dur = 0.08, type = "triangle", gainVal = 0.07, delay = 0) {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gainVal, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g); g.connect(ctx.destination);
    osc.start(t); osc.stop(t + dur + 0.02);
  },
  card() { this.tone(520, 0.05, "sine", 0.05); },
  chip() { this.tone(980, 0.05, "triangle", 0.06); this.tone(1480, 0.07, "triangle", 0.05, 0.04); },
  tick() { this.tone(740, 0.03, "square", 0.03); },
  win()  { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.14, "triangle", 0.08, i * 0.07)); },
  lose() { this.tone(240, 0.18, "sawtooth", 0.05); this.tone(175, 0.24, "sawtooth", 0.04, 0.12); }
};

function loadState() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!raw) return;
    Object.assign(state, raw, {
      profile: { ...state.profile, ...(raw.profile || {}) },
      room: { ...state.room, ...(raw.room || {}) }
    });
  } catch {}
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    bankroll: state.bankroll, tableChips: state.tableChips, muted: state.muted,
    profile: state.profile, room: state.room, roundId: state.roundId, seq: state.seq
  }));
}

function toast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove("show"), 2200);
}

function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function nextRand(tag = "rng") {
  state.seq += 1;
  const h = hashSeed(`${state.room.code}:${state.roundId}:${state.seq}:${tag}`);
  const x = Math.sin(h) * 10000;
  syncWalletUI();
  return x - Math.floor(x);
}

function nextRound(prefix) {
  state.roundId = `${prefix}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
  state.seq = 0;
}

function getSeatId() {
  if (!rtdbSync.seatId) {
    const clean = (state.profile.name || "seat").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 10) || "seat";
    rtdbSync.seatId = `${clean}_${hashSeed(state.profile.name + navigator.userAgent).toString(36).slice(-4)}`;
  }
  return rtdbSync.seatId;
}

function getRtdbBaseUrl() {
  return (state.room.rtdbUrl || "").trim().replace(/\/+$/, "");
}

function canSyncMultiRoom() {
  return state.room.mode === "multi" && Boolean(getRtdbBaseUrl()) && roomGate.verified;
}

function updateRoomStatusBadge() {
  const badge = document.getElementById("roomStatusBadge");
  if (!badge) return;
  if (state.room.mode !== "multi") return void (badge.textContent = `CPU / ${state.room.code}`);
  if (!getRtdbBaseUrl()) return void (badge.textContent = `MULTI(未設定) / ${state.room.code}`);
  if (!roomGate.verified) return void (badge.textContent = `LOCKED / ${state.room.code}`);
  badge.textContent = `RTDB:${rtdbSync.lastError ? "ERR" : "LIVE"} / ${state.room.code}`;
}

function syncWalletUI() {
  document.getElementById("bankrollView").textContent = state.bankroll;
  document.getElementById("tableChipsView").textContent = state.tableChips;
  document.getElementById("roundIdView").textContent = state.roundId;
  document.getElementById("seqView").textContent = state.seq;
  document.getElementById("muteBtn").textContent = state.muted ? "SFX: OFF" : "SFX: ON";
  updateRoomStatusBadge();
}

function flashChipDelta(amount) {
  const pill = document.getElementById("tableChipsView")?.closest(".pill");
  if (!pill) return;
  pill.classList.remove("delta-up", "delta-down");
  void pill.offsetWidth;
  pill.classList.add(amount >= 0 ? "delta-up" : "delta-down");
}

function flashFloorWin(gameKey) {
  const floor = document.querySelector(`#view-${gameKey} .floor`);
  if (!floor) return;
  floor.classList.remove("win-flash");
  void floor.offsetWidth;
  floor.classList.add("win-flash");
}

function renderAvatar() {
  const box = document.getElementById("myAvatarBox");
  const key = state.profile.avatarKey;
  const isEmblemOnly = key.startsWith("emb_");
  box.innerHTML = `<div class="emblem ${isEmblemOnly ? key : "emb_cyan"}">${state.profile.name.slice(0, 2).toUpperCase()}</div>`;
  if (!isEmblemOnly) {
    const img = document.createElement("img");
    img.src = `./assets/avatars/${key}.webp`;
    img.alt = state.profile.name;
    img.dataset.step = "0";
    img.onerror = () => {
      if (img.dataset.step === "0") { img.dataset.step = "1"; img.src = `./assets/avatars/${key}.png`; }
      else img.classList.add("failed");
    };
    box.appendChild(img);
  }
}

function buildDeck(decks = 1) {
  const cards = [];
  for (let d = 0; d < decks; d++) {
    for (let s = 0; s < 4; s++) {
      for (let r = 1; r <= 13; r++) cards.push({ suit: SUITS[s], rank: r, red: s === 1 || s === 2 });
    }
  }
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand(`shuf-${i}`) * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

function rankLabel(r) {
  return r === 1 ? "A" : r === 11 ? "J" : r === 12 ? "Q" : r === 13 ? "K" : String(r);
}

function renderCard(card, hidden = false) {
  sfx.card();
  const el = document.createElement("div");
  if (hidden) { el.className = "card back deal-anim"; return el; }
  el.className = `card ${card.red ? "red" : ""} deal-anim`;
  const lbl = rankLabel(card.rank);
  el.innerHTML = `<span>${lbl}${card.suit}</span><span class="card-center">${card.suit}</span><span style="text-align:right;">${lbl}</span>`;
  return el;
}

function appendLog(id, msg) {
  const box = document.getElementById(id);
  const line = document.createElement("div");
  line.textContent = `[${state.roundId}#${state.seq}] ${msg}`;
  box.prepend(line);
}

// ---------------- RTDB SYNC & GATE ----------------
async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(String(text || ""));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("");
}

function generateRoomCode(len = 12) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const arr = new Uint8Array(len);
  crypto.getRandomValues(arr);
  return Array.from(arr, n => chars[n % chars.length]).join("");
}

function stopRtdbPolling() {
  if (rtdbSync.timerId !== null) { clearInterval(rtdbSync.timerId); rtdbSync.timerId = null; }
}

async function syncPrivateState(gameKey, payload) {
  if (!canSyncMultiRoom()) return;
  const url = `${getRtdbBaseUrl()}/privateState/${encodeURIComponent(state.room.code)}/${encodeURIComponent(getSeatId())}/${gameKey}.json`;
  try {
    await fetch(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ updatedAt: Date.now(), ...payload }) });
  } catch {}
}

async function pushRtdbEvent(type, payload) {
  if (!canSyncMultiRoom()) return;
  const url = `${getRtdbBaseUrl()}/rooms/${encodeURIComponent(state.room.code)}/events.json`;
  const ev = { seatId: getSeatId(), player: state.profile.name, game: state.activeGame, roundId: state.roundId, seq: state.seq, type, payload, ts: Date.now() };
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(ev) });
    if (res.ok) { const created = await res.json(); if (created?.name) rtdbSync.seenEventKeys.add(created.name); }
  } catch {}
}

async function pollRtdbRoomOnce() {
  if (!canSyncMultiRoom()) return;
  const url = `${getRtdbBaseUrl()}/rooms/${encodeURIComponent(state.room.code)}/events.json?orderBy=%22ts%22&limitToLast=30`;
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    rtdbSync.lastError = "";
    if (data && typeof data === "object") {
      const entries = Object.entries(data).sort((a, b) => (a[1]?.ts || 0) - (b[1]?.ts || 0));
      for (const [key, ev] of entries) {
        if (rtdbSync.seenEventKeys.has(key)) continue;
        rtdbSync.seenEventKeys.add(key);
        if (!ev || ev.seatId === getSeatId()) continue;
        const logId = ev.game === "roulette" ? "rlLog" : ev.game === "holdem" ? "thLog" : ev.game === "hilo" ? "hlLog" : "bjLog";
        appendLog(logId, `[RTDB] ${ev.player || "GUEST"}: ${ev.type} ${ev.payload?.amount ?? ""}`);
      }
    }
  } catch (err) { rtdbSync.lastError = String(err?.message || err); }
  updateRoomStatusBadge();
}

function startRtdbPolling() {
  stopRtdbPolling();
  rtdbSync.seenEventKeys.clear();
  rtdbSync.lastError = "";
  updateRoomStatusBadge();
  if (!canSyncMultiRoom()) return;
  pollRtdbRoomOnce();
  rtdbSync.timerId = setInterval(pollRtdbRoomOnce, 1800);
}

async function verifyOrCreateRoomGate(roomCode, rawKey) {
  const base = getRtdbBaseUrl();
  const keyHash = rawKey ? await sha256Hex(`${roomCode}:${rawKey}`) : "";
  if (!base) {
    if (!roomGate.keyHash && rawKey) roomGate.keyHash = keyHash;
    roomGate.verified = !roomGate.keyHash || roomGate.keyHash === keyHash;
    return roomGate.verified;
  }
  const metaUrl = `${base}/rooms/${encodeURIComponent(roomCode)}/meta.json`;
  try {
    const res = await fetch(metaUrl, { cache: "no-store" });
    if (!res.ok) throw new Error();
    const meta = await res.json();
    if (!meta) {
      await fetch(metaUrl, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ passHash: keyHash, createdAt: Date.now() }) });
      roomGate.keyHash = keyHash; roomGate.verified = true; return true;
    }
    roomGate.verified = !meta.passHash || (Boolean(keyHash) && meta.passHash === keyHash);
    return roomGate.verified;
  } catch { roomGate.verified = false; return false; }
}

function spendTable(amount) {
  if (amount <= 0 || state.tableChips < amount) return false;
  state.tableChips -= amount;
  sfx.chip(); flashChipDelta(-amount);
  syncWalletUI(); pushRtdbEvent("bet", { amount });
  return true;
}

function gainTable(amount) {
  state.tableChips += amount;
  sfx.win(); flashChipDelta(amount); flashFloorWin(state.activeGame);
  syncWalletUI(); pushRtdbEvent("payout", { amount });
}

// ---------------- BLACKJACK ----------------
function bjScore(hand) {
  let total = 0, aces = 0;
  for (const c of hand) { if (c.rank === 1) { total += 11; aces += 1; } else total += Math.min(10, c.rank); }
  while (total > 21 && aces > 0) { total -= 10; aces -= 1; }
  return total;
}

function renderBj(reveal = false) {
  const dBox = document.getElementById("bjDealerCards");
  const pBox = document.getElementById("bjPlayerCards");
  dBox.innerHTML = ""; pBox.innerHTML = "";
  state.bj.dealer.forEach((c, i) => dBox.appendChild(renderCard(c, !reveal && i === 1)));
  state.bj.player.forEach(c => pBox.appendChild(renderCard(c, false)));
  document.getElementById("bjPlayerScore").textContent = bjScore(state.bj.player);
  document.getElementById("bjDealerScore").textContent = reveal ? bjScore(state.bj.dealer) : "?";
}

function setBjButtons(playing) {
  document.getElementById("bjDealBtn").disabled = playing;
  document.getElementById("bjHitBtn").disabled = !playing;
  document.getElementById("bjStandBtn").disabled = !playing;
  document.getElementById("bjDoubleBtn").disabled = !playing || state.bj.player.length !== 2 || state.tableChips < state.bj.bet;
}

function finishBj() {
  state.bj.active = false;
  while (bjScore(state.bj.dealer) < 17) state.bj.dealer.push(state.bj.shoe.pop());
  renderBj(true);
  const p = bjScore(state.bj.player), d = bjScore(state.bj.dealer), bet = state.bj.bet;
  if (p > 21) { sfx.lose(); appendLog("bjLog", `Bust (${p})`); }
  else if (p === 21 && state.bj.player.length === 2 && d !== 21) { const pay = Math.floor(bet * 2.5); gainTable(pay); appendLog("bjLog", `BLACKJACK +${pay}`); }
  else if (d > 21 || p > d) { gainTable(bet * 2); appendLog("bjLog", `Win +${bet * 2}`); }
  else if (p === d) { state.tableChips += bet; syncWalletUI(); appendLog("bjLog", `Push 返金`); }
  else { sfx.lose(); appendLog("bjLog", `Lose (${p} vs ${d})`); }
  setBjButtons(false); saveState();
}

document.getElementById("bjDealBtn").onclick = () => {
  const bet = Number(document.getElementById("bjBet").value) || 100;
  if (!spendTable(bet)) return toast("卓チップが足りません");
  nextRound("BJ");
  const shoe = buildDeck(4);
  state.bj = { shoe, player: [shoe.pop(), shoe.pop()], dealer: [shoe.pop(), shoe.pop()], bet, active: true };
  syncPrivateState("bj", { hand: state.bj.player });
  renderBj(false); setBjButtons(true);
  if (bjScore(state.bj.player) === 21) finishBj();
};
document.getElementById("bjHitBtn").onclick = () => {
  state.bj.player.push(state.bj.shoe.pop());
  syncPrivateState("bj", { hand: state.bj.player });
  renderBj(false);
  if (bjScore(state.bj.player) >= 21) finishBj(); else setBjButtons(true);
};
document.getElementById("bjStandBtn").onclick = finishBj;
document.getElementById("bjDoubleBtn").onclick = () => {
  if (!spendTable(state.bj.bet)) return toast("Double分の卓チップが足りません");
  state.bj.bet *= 2; state.bj.player.push(state.bj.shoe.pop()); finishBj();
};

// ---------------- ROULETTE ----------------
function highlightRouletteCell(num, mode = "hit") {
  document.querySelectorAll("#rouletteGrid .r-cell").forEach(el => {
    el.classList.remove("spinning", "hit-cell");
    if (Number(el.dataset.num) === num) el.classList.add(mode === "spin" ? "spinning" : "hit-cell");
  });
}

function initRouletteBoard() {
  const grid = document.getElementById("rouletteGrid");
  grid.innerHTML = "";
  for (let n = 0; n <= 36; n++) {
    const cell = document.createElement("div");
    const cls = n === 0 ? "r-zero" : RED_NUMBERS.has(n) ? "r-red" : "r-blk";
    cell.className = `r-cell ${cls} ${state.rl.picked === n ? "picked" : ""} ${state.rl.lastHit === n ? "hit-cell" : ""}`.trim();
    cell.dataset.num = String(n);
    cell.textContent = String(n);
    cell.onclick = () => {
      if (state.rl.spinning) return;
      state.rl.picked = n;
      document.getElementById("rlNumber").value = n;
      document.getElementById("rlType").value = "straight";
      initRouletteBoard();
    };
    grid.appendChild(cell);
  }
}

document.getElementById("rlSpinBtn").onclick = async () => {
  if (state.rl.spinning) return;
  const spinBtn = document.getElementById("rlSpinBtn");
  const bet = Number(document.getElementById("rlBet").value) || 100;
  const type = document.getElementById("rlType").value;
  const num = Math.max(0, Math.min(36, Number(document.getElementById("rlNumber").value) || 0));
  if (!spendTable(bet)) return toast("卓チップが足りません");

  state.rl.spinning = true; spinBtn.disabled = true;
  nextRound("RL");
  const hit = Math.floor(nextRand("roulette") * 37);
  const delays = [45, 55, 65, 80, 95, 115, 140, 175, 220, 280, 360];
  const readout = document.getElementById("rlResult");
  let cursor = (hit + 11) % 37;

  try {
    for (let i = 0; i < delays.length; i++) {
      const last = i === delays.length - 1;
      const shown = last ? hit : cursor;
      readout.textContent = `${shown} (${shown === 0 ? "GREEN" : RED_NUMBERS.has(shown) ? "RED" : "BLACK"})`;
      highlightRouletteCell(shown, last ? "hit" : "spin");
      sfx.tick();
      cursor = (cursor + 7) % 37;
      await new Promise(r => setTimeout(r, delays[i]));
    }
    state.rl.lastHit = hit;
    const isRed = RED_NUMBERS.has(hit);
    let mult = 0;
    if (type === "straight" && hit === num) mult = 36;
    if (type === "red" && isRed) mult = 2;
    if (type === "black" && hit !== 0 && !isRed) mult = 2;
    if (type === "even" && hit !== 0 && hit % 2 === 0) mult = 2;
    if (type === "odd" && hit % 2 === 1) mult = 2;
    const pay = bet * mult;
    if (pay > 0) gainTable(pay); else sfx.lose();
    appendLog("rlLog", `出目 ${hit} / ${pay > 0 ? `+${pay}` : `-${bet}`}`);
    saveState();
  } finally {
    state.rl.spinning = false; spinBtn.disabled = false;
  }
};

// ---------------- TEXAS HOLD'EM ----------------
function handScore(cards) {
  const counts = {};
  for (const c of cards) counts[c.rank] = (counts[c.rank] || 0) + 1;
  const vals = Object.values(counts).sort((a, b) => b - a);
  const high = Math.max(...cards.map(c => c.rank === 1 ? 14 : c.rank));
  if (vals[0] === 4) return 700 + high;
  if (vals[0] === 3 && vals[1] === 2) return 600 + high;
  if (vals[0] === 3) return 300 + high;
  if (vals[0] === 2 && vals[1] === 2) return 200 + high;
  if (vals[0] === 2) return 100 + high;
  return high;
}

function renderHoldem(showCpu = false) {
  const bBox = document.getElementById("thBoardCards"), cBox = document.getElementById("thCpuCards"), pBox = document.getElementById("thPlayerCards");
  bBox.innerHTML = ""; cBox.innerHTML = ""; pBox.innerHTML = "";
  state.th.board.forEach(c => bBox.appendChild(renderCard(c, false)));
  state.th.cpu.forEach(c => cBox.appendChild(renderCard(c, !showCpu)));
  state.th.player.forEach(c => pBox.appendChild(renderCard(c, false)));
  document.getElementById("thPot").textContent = state.th.pot;
  document.getElementById("thStage").textContent = state.th.stage;
}

function setHoldemButtons(active) {
  document.getElementById("thStartBtn").disabled = active;
  document.getElementById("thCheckCallBtn").disabled = !active;
  document.getElementById("thBetBtn").disabled = !active;
  document.getElementById("thFoldBtn").disabled = !active;
}

function advanceHoldem() {
  const th = state.th;
  if (th.stage === "PREFLOP") { th.board.push(th.deck.pop(), th.deck.pop(), th.deck.pop()); th.stage = "FLOP"; }
  else if (th.stage === "FLOP") { th.board.push(th.deck.pop()); th.stage = "TURN"; }
  else if (th.stage === "TURN") { th.board.push(th.deck.pop()); th.stage = "RIVER"; }
  else {
    th.stage = "SHOWDOWN"; renderHoldem(true);
    const p = handScore([...th.player, ...th.board]), c = handScore([...th.cpu, ...th.board]);
    if (p >= c) { gainTable(th.pot); appendLog("thLog", `勝利 +${th.pot}`); }
    else { sfx.lose(); appendLog("thLog", `敗北 (${p} vs ${c})`); }
    setHoldemButtons(false); saveState(); return;
  }
  renderHoldem(false);
}

document.getElementById("thStartBtn").onclick = () => {
  if (!spendTable(50)) return toast("Ante 50 が足りません");
  nextRound("TH");
  const deck = buildDeck(1);
  state.th = { deck, board: [], player: [deck.pop(), deck.pop()], cpu: [deck.pop(), deck.pop()], pot: 100, stage: "PREFLOP" };
  syncPrivateState("holdem", { hand: state.th.player });
  renderHoldem(false); setHoldemButtons(true);
};
document.getElementById("thCheckCallBtn").onclick = advanceHoldem;
document.getElementById("thBetBtn").onclick = () => {
  if (!spendTable(100)) return toast("Raise分の卓チップが足りません");
  state.th.pot += 200; advanceHoldem();
};
document.getElementById("thFoldBtn").onclick = () => {
  state.th.stage = "FOLD"; sfx.lose(); renderHoldem(true); setHoldemButtons(false); appendLog("thLog", "Fold");
};

// ---------------- HI-LO ----------------
function renderHilo() {
  const box = document.getElementById("hlCards"); box.innerHTML = "";
  if (state.hl.current) box.appendChild(renderCard(state.hl.current, false));
  document.getElementById("hlStreak").textContent = state.hl.streak;
  document.getElementById("hlMult").textContent = `${state.hl.mult.toFixed(2)}x`;
}

function setHiloButtons(active) {
  document.getElementById("hlStartBtn").disabled = active;
  document.getElementById("hlHighBtn").disabled = !active;
  document.getElementById("hlLowBtn").disabled = !active;
  document.getElementById("hlCashBtn").disabled = !active || state.hl.streak === 0;
}

document.getElementById("hlStartBtn").onclick = () => {
  const bet = Number(document.getElementById("hlBet").value) || 100;
  if (!spendTable(bet)) return toast("卓チップが足りません");
  nextRound("HL");
  const deck = buildDeck(1);
  state.hl = { deck, current: deck.pop(), bet, streak: 0, mult: 1, active: true };
  renderHilo(); setHiloButtons(true);
};

function guessHilo(dir) {
  const hl = state.hl, next = hl.deck.pop();
  const pv = hl.current.rank === 1 ? 14 : hl.current.rank, nv = next.rank === 1 ? 14 : next.rank;
  const ok = dir === "high" ? nv >= pv : nv <= pv;
  hl.current = next;
  if (ok) { hl.streak += 1; hl.mult = Number((hl.mult * 1.35).toFixed(2)); sfx.chip(); appendLog("hlLog", `的中 ${hl.mult}x`); renderHilo(); setHiloButtons(true); }
  else { sfx.lose(); appendLog("hlLog", "外れ… 没収"); hl.active = false; renderHilo(); setHiloButtons(false); saveState(); }
}

document.getElementById("hlHighBtn").onclick = () => guessHilo("high");
document.getElementById("hlLowBtn").onclick = () => guessHilo("low");
document.getElementById("hlCashBtn").onclick = () => {
  const pay = Math.floor(state.hl.bet * state.hl.mult);
  gainTable(pay); appendLog("hlLog", `利確 +${pay}`);
  state.hl.active = false; setHiloButtons(false); saveState();
};

// ---------------- LOBBY & BOOT ----------------
async function connectRoomWithGate(autoFromQuery = false) {
  const inputCode = (document.getElementById("roomInput").value || "").trim().toUpperCase();
  const rawKey = (document.getElementById("roomKeyInput").value || "").trim();
  state.room.code = inputCode || generateRoomCode(12);
  state.room.mode = document.getElementById("modeSelect").value;
  state.room.rtdbUrl = document.getElementById("rtdbUrlInput").value.trim();
  document.getElementById("roomInput").value = state.room.code;

  if (state.room.mode === "multi") {
    const ok = await verifyOrCreateRoomGate(state.room.code, rawKey);
    if (!ok) { stopRtdbPolling(); updateRoomStatusBadge(); return toast("合言葉が一致しません"); }
    startRtdbPolling();
  } else { roomGate.verified = true; stopRtdbPolling(); }
  syncWalletUI(); saveState();
  if (!autoFromQuery) toast(`卓 ${state.room.code} に接続`);
}

document.getElementById("gameTabs").querySelectorAll("button").forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll("#gameTabs button").forEach(b => b.classList.remove("active"));
    btn.classList.add("active"); state.activeGame = btn.dataset.game;
    document.querySelectorAll(".view").forEach(v => v.classList.remove("active"));
    document.getElementById(`view-${state.activeGame}`).classList.add("active");
    updateRoomStatusBadge();
  };
});

document.getElementById("buyInBtn").onclick = () => { if (state.bankroll < 500) return toast("財布残高不足"); state.bankroll -= 500; state.tableChips += 500; sfx.chip(); syncWalletUI(); saveState(); };
document.getElementById("cashOutBtn").onclick = () => { state.bankroll += state.tableChips; state.tableChips = 0; sfx.chip(); syncWalletUI(); saveState(); toast("精算完了"); };
document.getElementById("rescueBtn").onclick = () => { if (state.bankroll + state.tableChips >= 300) return toast("残高300未満で使えます"); state.bankroll += 1000; sfx.win(); syncWalletUI(); saveState(); };
document.getElementById("muteBtn").onclick = () => { state.muted = !state.muted; syncWalletUI(); saveState(); };
document.getElementById("connectRoomBtn").onclick = () => connectRoomWithGate(false);
document.getElementById("copyInviteBtn").onclick = async () => {
  const url = new URL(location.href);
  url.searchParams.set("room", state.room.code);
  const k = document.getElementById("roomKeyInput").value.trim();
  if (k) url.searchParams.set("key", k); else url.searchParams.delete("key");
  try { await navigator.clipboard.writeText(url.toString()); toast("招待URLをコピーしました"); }
  catch { prompt("招待URL", url.toString()); }
};
document.getElementById("nameInput").oninput = e => { state.profile.name = e.target.value || "hosshy_"; renderAvatar(); saveState(); };
document.getElementById("avatarKeySelect").onchange = e => { state.profile.avatarKey = e.target.value; renderAvatar(); saveState(); };

loadState();
const q = new URLSearchParams(location.search);
const qRoom = (q.get("room") || "").trim().toUpperCase();
const qKey = (q.get("key") || "").trim();
if (qRoom) { state.room.code = qRoom; state.room.mode = "multi"; }
document.getElementById("nameInput").value = state.profile.name;
document.getElementById("avatarKeySelect").value = state.profile.avatarKey;
document.getElementById("roomInput").value = state.room.code;
document.getElementById("modeSelect").value = state.room.mode;
document.getElementById("rtdbUrlInput").value = state.room.rtdbUrl;
if (qKey) document.getElementById("roomKeyInput").value = qKey;
initRouletteBoard(); renderAvatar(); syncWalletUI();
if (qRoom) connectRoomWithGate(true);