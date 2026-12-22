const MAX_HP = 30;
const MAX_MANA = 5;
const HAND_LIMIT = 6;

const CARD_DEFS = {
  quick_slash: { id: "quick_slash", name: "クイック斬撃", cost: 1, type: "attack", desc: "3ダメージ", damage: 3 },
  power_strike: { id: "power_strike", name: "パワーストライク", cost: 2, type: "attack", desc: "6ダメージ", damage: 6 },
  twin_blade: { id: "twin_blade", name: "連撃の刃", cost: 2, type: "attack", desc: "2ダメージ×2回", damage: 2, hits: 2 },
  shield_breaker: { id: "shield_breaker", name: "シールドブレイカー", cost: 2, type: "attack", desc: "盾破壊＋4ダメージ", damage: 4, breakShield: true },
  finisher: { id: "finisher", name: "一閃", cost: 3, type: "attack", desc: "9ダメ（盾0なら11）", damage: 9, bonusNoShield: 2 },
  drain_fang: { id: "drain_fang", name: "ドレインファング", cost: 3, type: "attack", desc: "5ダメ＋HP3回復", damage: 5, heal: 3 },
  overheat: { id: "overheat", name: "オーバーヒート", cost: 4, type: "attack", desc: "14ダメ・反動3", damage: 14, selfDamage: 3 },

  guard: { id: "guard", name: "ガード", cost: 1, type: "defense", desc: "盾+5", shield: 5 },
  first_aid: { id: "first_aid", name: "応急手当", cost: 1, type: "heal", desc: "HP+4", heal: 4 },
  iron_wall: { id: "iron_wall", name: "アイアンウォール", cost: 2, type: "defense", desc: "盾+9", shield: 9 },
  potion: { id: "potion", name: "ヒールポーション", cost: 2, type: "heal", desc: "HP+8", heal: 8 },
  purify: { id: "purify", name: "浄化のリカバリー", cost: 2, type: "heal", desc: "HP+5・デバフ解除", heal: 5, cleanse: true },
  prayer: { id: "prayer", name: "聖なる祈り", cost: 3, type: "heal", desc: "HP+10・盾+4", heal: 10, shield: 4 },

  stance: { id: "stance", name: "気合の構え", cost: 1, type: "buff", desc: "筋力+2", selfStrength: 2 },
  intimidate: { id: "intimidate", name: "威嚇", cost: 1, type: "debuff", desc: "相手に弱体2T", enemyWeak: 2 },
  armor_pierce: { id: "armor_pierce", name: "鎧通し", cost: 1, type: "debuff", desc: "2ダメ＋脆弱2T", damage: 2, enemyVuln: 2 },
  poison_dagger: { id: "poison_dagger", name: "毒の短剣", cost: 1, type: "debuff", desc: "2ダメ＋毒3", damage: 2, enemyPoison: 3 },
  focus: { id: "focus", name: "集中", cost: 0, type: "buff", desc: "次ターンMP+1", nextMana: 1 },

  // 守護獣カード（デッキに1枚まで・ランダム技）
  guardian_leon: {
    id: "guardian_leon", name: "守護獣: レオン", cost: 4, type: "guardian",
    desc: "ランダム技（連撃/咆哮/突進）",
    skills: [
      { label: "爪の連撃", damage: 3, hits: 3 },
      { label: "炎の咆哮", damage: 7, selfStrength: 2 },
      { label: "獅子王の突進", damage: 12 },
    ],
  },
  guardian_sylph: {
    id: "guardian_sylph", name: "守護獣: シルフ", cost: 3, type: "guardian",
    desc: "ランダム技（癒し/怒り/浄化）",
    skills: [
      { label: "癒しの風", heal: 10 },
      { label: "自然の怒り", damage: 5, heal: 5 },
      { label: "浄化の光", heal: 6, cleanse: true },
    ],
  },
  guardian_genbu: {
    id: "guardian_genbu", name: "守護獣: ゲンブ", cost: 3, type: "guardian",
    desc: "ランダム技（甲羅/震脚/結界）",
    skills: [
      { label: "甲羅の壁", shield: 12 },
      { label: "震脚", damage: 5, shield: 6 },
      { label: "絶対守護", shield: 8, enemyWeak: 2 },
    ],
  },
};

const GUARDIAN_POOL = ["guardian_leon", "guardian_sylph", "guardian_genbu"];

function createDeck() {
  const guardianId = GUARDIAN_POOL[Math.floor(Math.random() * GUARDIAN_POOL.length)];
  const base = [
    "quick_slash", "quick_slash", "power_strike", "power_strike",
    "twin_blade", "shield_breaker", "finisher", "drain_fang", "overheat",
    "guard", "guard", "first_aid", "iron_wall", "potion", "purify", "prayer",
    "stance", "intimidate", "armor_pierce", "poison_dagger", "focus",
    guardianId,
  ];
  for (let i = base.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [base[i], base[j]] = [base[j], base[i]];
  }
  return base;
}

function createFighter(name, isCpu = false) {
  const deck = createDeck();
  const f = {
    name, isCpu,
    hp: MAX_HP, shield: 0,
    mana: 1, maxMana: 1, nextMana: 0,
    strength: 0, weakTurns: 0, vulnTurns: 0, poison: 0,
    deck, hand: [],
  };
  drawCards(f, 4);
  return f;
}

function drawCards(fighter, count) {
  for (let i = 0; i < count; i++) {
    if (fighter.hand.length >= HAND_LIMIT) break;
    if (fighter.deck.length === 0) fighter.deck = createDeck().filter((id) => !id.startsWith("guardian_"));
    fighter.hand.push(fighter.deck.pop());
  }
}

let state = null;
let mode = "cpu"; // "cpu" | "online"
let roomId = null;

const el = {
  createRoomBtn: document.getElementById("create-room-btn"),
  cpuBattleBtn: document.getElementById("cpu-battle-btn"),
  copyUrlBtn: document.getElementById("copy-url-btn"),
  roomStatus: document.getElementById("room-status"),
  lobbyPanel: document.getElementById("lobby-panel"),
  battlePanel: document.getElementById("battle-panel"),
  endTurnBtn: document.getElementById("end-turn-btn"),
  rematchBtn: document.getElementById("rematch-btn"),
  handList: document.getElementById("hand-list"),
  battleLog: document.getElementById("battle-log"),
};

function addLog(text) {
  state.logs.unshift(text);
  state.logs = state.logs.slice(0, 40);
}

function startCpuMatch() {
  mode = "cpu";
  state = {
    turn: 1,
    active: "player",
    winner: null,
    player: createFighter("あなた", false),
    enemy: createFighter("CPU", true),
    logs: [],
  };
  addLog("CPU戦を開始！（HP 30 / 守護獣はデッキ1枚制限）");
  el.battlePanel.classList.remove("hidden");
  el.rematchBtn.classList.add("hidden");
  el.endTurnBtn.disabled = false;
  render();
}

function dealDamage(target, amount, ignoreShield = false) {
  let rem = Math.max(0, amount);
  if (!ignoreShield && target.shield > 0) {
    const absorbed = Math.min(target.shield, rem);
    target.shield -= absorbed;
    rem -= absorbed;
  }
  target.hp = Math.max(0, target.hp - rem);
}

function applyEffectPack(actor, target, pack, cardName) {
  if (pack.breakShield) target.shield = 0;
  if (pack.shield) actor.shield += pack.shield;
  if (pack.heal) actor.hp = Math.min(MAX_HP, actor.hp + pack.heal);
  if (pack.cleanse) {
    actor.weakTurns = 0;
    actor.poison = 0;
  }
  if (pack.selfStrength) actor.strength += pack.selfStrength;
  if (pack.nextMana) actor.nextMana += pack.nextMana;
  if (pack.enemyWeak) target.weakTurns += pack.enemyWeak;
  if (pack.enemyVuln) target.vulnTurns += pack.enemyVuln;
  if (pack.enemyPoison) target.poison += pack.enemyPoison;

  if (pack.damage) {
    const hits = pack.hits || 1;
    const bonusNoShield = pack.bonusNoShield && target.shield === 0 ? pack.bonusNoShield : 0;
    const weakPenalty = actor.weakTurns > 0 ? -2 : 0;
    const vulnBonus = target.vulnTurns > 0 ? 2 : 0;
    const perHit = Math.max(1, pack.damage + bonusNoShield + actor.strength + weakPenalty + vulnBonus);
    for (let i = 0; i < hits; i++) dealDamage(target, perHit);
    addLog(`${actor.name}が「${cardName}」→ ${perHit * hits}ダメージ`);
  } else {
    addLog(`${actor.name}が「${cardName}」を発動`);
  }

  if (pack.selfDamage) {
    dealDamage(actor, pack.selfDamage, true);
    addLog(`${actor.name}に${pack.selfDamage}の反動ダメージ`);
  }
}

function playCard(side, handIndex) {
  if (!state || state.winner || state.active !== side) return;
  const actor = state[side];
  const target = side === "player" ? state.enemy : state.player;
  const cardId = actor.hand[handIndex];
  const card = CARD_DEFS[cardId];
  if (!card || actor.mana < card.cost) return;

  actor.mana -= card.cost;
  actor.hand.splice(handIndex, 1);

  if (card.type === "guardian") {
    const skill = card.skills[Math.floor(Math.random() * card.skills.length)];
    addLog(`★ ${card.name} 出現！【${skill.label}】！`);
    applyEffectPack(actor, target, skill, `${card.name}・${skill.label}`);
  } else {
    applyEffectPack(actor, target, card, card.name);
  }

  checkWinner();
  render();
}

function endTurn() {
  if (!state || state.winner) return;
  const current = state[state.active];
  if (current.weakTurns > 0) current.weakTurns -= 1;

  state.active = state.active === "player" ? "enemy" : "player";
  if (state.active === "player") state.turn += 1;

  const next = state[state.active];
  if (next.poison > 0) {
    dealDamage(next, next.poison, true);
    addLog(`${next.name}は毒で${next.poison}ダメージ`);
    next.poison = Math.max(0, next.poison - 1);
  }

  next.maxMana = Math.min(MAX_MANA, Math.max(next.maxMana, Math.ceil(state.turn / 2) + 1));
  next.mana = Math.min(MAX_MANA, next.maxMana + next.nextMana);
  next.nextMana = 0;
  drawCards(next, 1);

  checkWinner();
  render();

  if (!state.winner && next.isCpu) {
    runCpuTurn();
  }
}

function runCpuTurn() {
  el.endTurnBtn.disabled = true;
  const step = () => {
    if (!state || state.winner || state.active !== "enemy") return;
    const cpu = state.enemy;
    const usable = cpu.hand
      .map((id, idx) => ({ card: CARD_DEFS[id], idx }))
      .filter((x) => x.card && x.card.cost <= cpu.mana);

    if (usable.length === 0) {
      endTurn();
      return;
    }

    usable.sort((a, b) => {
      if (cpu.hp <= 12 && (a.card.type === "heal" || a.card.type === "defense")) return -1;
      if (a.card.type === "guardian") return -1;
      return (b.card.damage || 0) - (a.card.damage || 0);
    });

    playCard("enemy", usable[0].idx);
    if (!state.winner) setTimeout(step, 850);
  };
  setTimeout(step, 700);
}

function checkWinner() {
  if (state.enemy.hp <= 0) state.winner = "player";
  else if (state.player.hp <= 0) state.winner = "enemy";
  if (state.winner) {
    addLog(state.winner === "player" ? "あなたの勝利！" : "CPUの勝利…");
    el.endTurnBtn.disabled = true;
    el.rematchBtn.classList.remove("hidden");
  }
}

function effectChips(f) {
  const chips = [];
  if (f.strength > 0) chips.push(`<span class="chip buff">筋力 +${f.strength}</span>`);
  if (f.nextMana > 0) chips.push(`<span class="chip buff">次MP +${f.nextMana}</span>`);
  if (f.weakTurns > 0) chips.push(`<span class="chip debuff">弱体 ${f.weakTurns}T</span>`);
  if (f.vulnTurns > 0) chips.push(`<span class="chip debuff">脆弱 ${f.vulnTurns}T</span>`);
  if (f.poison > 0) chips.push(`<span class="chip debuff">毒 ${f.poison}</span>`);
  return chips.join("");
}

function render() {
  if (!state) return;
  const { player, enemy } = state;

  document.getElementById("player-hp").textContent = `${player.hp} / ${MAX_HP}`;
  document.getElementById("player-shield").textContent = `盾 ${player.shield}`;
  document.getElementById("player-mana").textContent = `MP ${player.mana}/${MAX_MANA}`;
  document.getElementById("player-effects").innerHTML = effectChips(player);

  document.getElementById("enemy-hp").textContent = `${enemy.hp} / ${MAX_HP}`;
  document.getElementById("enemy-shield").textContent = `盾 ${enemy.shield}`;
  document.getElementById("enemy-mana").textContent = `MP ${enemy.mana}/${MAX_MANA}`;
  document.getElementById("enemy-effects").innerHTML = effectChips(enemy);

  document.getElementById("turn-badge").textContent = `ターン ${state.turn}`;
  document.getElementById("phase-text").textContent =
    state.winner ? (state.winner === "player" ? "勝利！" : "敗北") :
    state.active === "player" ? "あなたのターン" : "CPU思考中…";

  const guardianCount = player.hand.filter((id) => id.startsWith("guardian_")).length +
    player.deck.filter((id) => id.startsWith("guardian_")).length;
  document.getElementById("deck-count").textContent =
    `山札: ${player.deck.length} / 守護獣: ${Math.min(1, guardianCount)}枚`;

  el.handList.innerHTML = "";
  player.hand.forEach((id, idx) => {
    const c = CARD_DEFS[id];
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `card ${c.type === "guardian" ? "guardian" : ""}`;
    btn.disabled = state.active !== "player" || Boolean(state.winner) || player.mana < c.cost;
    btn.innerHTML = `
      <div class="card-top"><span>${c.name}</span><span class="cost">MP ${c.cost}</span></div>
      <div class="card-type">${c.type.toUpperCase()}</div>
      <div class="card-desc">${c.desc}</div>
    `;
    btn.addEventListener("click", () => playCard("player", idx));
    el.handList.appendChild(btn);
  });

  el.battleLog.innerHTML = state.logs.map((line) => `<li>${line}</li>`).join("");
  el.endTurnBtn.disabled = state.active !== "player" || Boolean(state.winner);
}

el.cpuBattleBtn.addEventListener("click", startCpuMatch);
el.rematchBtn.addEventListener("click", startCpuMatch);
el.endTurnBtn.addEventListener("click", endTurn);

el.createRoomBtn.addEventListener("click", () => {
  roomId = Math.random().toString(36).slice(2, 8).toUpperCase();
  const url = new URL(window.location.href);
  url.searchParams.set("room", roomId);
  window.history.replaceState({}, "", url);
  el.roomStatus.textContent = `部屋 ${roomId} を作成しました（対人同期はFirebase接続後に有効化）`;
  el.copyUrlBtn.disabled = false;
});

el.copyUrlBtn.addEventListener("click", async () => {
  await navigator.clipboard.writeText(window.location.href);
  el.roomStatus.textContent = `部屋 ${roomId} のURLをコピーしました`;
});