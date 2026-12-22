// ===== 効果音エンジン（Web Audio API） =====
let audioCtx = null;
let soundEnabled = true;

function getAudioCtx() {
  if (!audioCtx) {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AudioContext();
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume();
  }
  return audioCtx;
}

function playTone(freq, duration, type = "sine", volume = 0.12, endFreq = null) {
  if (!soundEnabled) return;
  const ctx = getAudioCtx();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime);
  if (endFreq) {
    osc.frequency.exponentialRampToValueAtTime(endFreq, ctx.currentTime + duration);
  }

  gain.gain.setValueAtTime(volume, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + duration);
}

function playHoverSound() {
  playTone(520, 0.05, "triangle", 0.05, 680);
}

function playClickSound() {
  playTone(440, 0.08, "sine", 0.1, 220);
}

function playStartSound() {
  playTone(523.25, 0.12, "triangle", 0.12); // ド
  setTimeout(() => playTone(659.25, 0.12, "triangle", 0.12), 70); // ミ
  setTimeout(() => playTone(783.99, 0.25, "triangle", 0.14), 140); // ソ
}

// ===== 背景の浮遊カードを生成 =====
function spawnFloatingCards(count = 14) {
  const container = document.getElementById("floating-cards");
  const suits = ["♠", "♣", "♥", "♦"];

  for (let i = 0; i < count; i++) {
    const card = document.createElement("div");
    const suit = suits[Math.floor(Math.random() * suits.length)];
    card.className = "floating-card" + (suit === "♥" || suit === "♦" ? " red" : "");
    card.textContent = suit;

    card.style.left = Math.random() * 100 + "%";
    card.style.animationDuration = 10 + Math.random() * 12 + "s";
    card.style.animationDelay = -Math.random() * 20 + "s";
    const scale = 0.7 + Math.random() * 0.7;
    card.style.width = 64 * scale + "px";
    card.style.height = 92 * scale + "px";

    container.appendChild(card);
  }
}

spawnFloatingCards(14);

// 全ボタンにホバー音をつける
document.querySelectorAll("button").forEach((btn) => {
  btn.addEventListener("mouseenter", playHoverSound);
});

// 各ボタンのクリック処理
document.getElementById("btn-play").addEventListener("click", () => {
  playStartSound();
  setTimeout(() => {
    alert("ここにゲーム画面への切り替えを入れます！");
  }, 260);
});

document.getElementById("btn-deck").addEventListener("click", () => {
  playClickSound();
  alert("ここにデッキ編成・図鑑画面を入れます！");
});

document.getElementById("btn-rules").addEventListener("click", () => {
  playClickSound();
  alert("ここにルールのモーダル表示を入れます！");
});

// 設定ボタンで音ON/OFF切り替え
const settingsBtn = document.getElementById("btn-settings");
settingsBtn.addEventListener("click", () => {
  soundEnabled = !soundEnabled;
  settingsBtn.textContent = soundEnabled ? "🔊 音: ON" : "🔇 音: OFF";
  if (soundEnabled) playClickSound();
});