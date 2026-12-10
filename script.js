(() => {
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');
  const wrapper = document.getElementById('game-wrapper');

  // Elementos UI
  const scoreEl = document.getElementById('score-val');
  const nitroBar = document.getElementById('nitro-bar');
  const startScreen = document.getElementById('start-screen');
  const gameoverScreen = document.getElementById('gameover-screen');
  const finalScoreEl = document.getElementById('final-score');
  const finalHighscoreEl = document.getElementById('final-highscore');
  const highScoreStartEl = document.getElementById('high-score-start');
  const soundBtn = document.getElementById('sound-btn');

  // Configuración del Canvas
  function resizeCanvas() {
    canvas.width = wrapper.clientWidth;
    canvas.height = wrapper.clientHeight;
  }
  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();

  // Audio sintetizado con Web Audio API
  let audioCtx = null;
  let soundEnabled = true;
  let engineOsc = null;
  let engineGain = null;

  function initAudio() {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
  }

  function startEngineSound() {
    if (!soundEnabled) return;
    initAudio();
    stopEngineSound();
    engineOsc = audioCtx.createOscillator();
    engineGain = audioCtx.createGain();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 55;
    engineGain.gain.value = 0.04;
    engineOsc.connect(engineGain);
    engineGain.connect(audioCtx.destination);
    engineOsc.start();
  }

  function updateEngineSound(speedRatio, isNitro) {
    if (!engineOsc || !soundEnabled) return;
    const targetFreq = 50 + speedRatio * 90 + (isNitro ? 45 : 0);
    engineOsc.frequency.setTargetAtTime(targetFreq, audioCtx.currentTime, 0.08);
  }

  function stopEngineSound() {
    if (engineOsc) {
      try { engineOsc.stop(); engineOsc.disconnect(); } catch (e) {}
      engineOsc = null;
    }
  }

  function playBeep(freq, duration, type = 'sine', vol = 0.1) {
    if (!soundEnabled) return;
    initAudio();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.4, audioCtx.currentTime + duration);
    gain.gain.setValueAtTime(vol, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  }

  function playCrashSound() {
    if (!soundEnabled) return;
    initAudio();
    const bufferSize = audioCtx.sampleRate * 0.45;
    const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (audioCtx.sampleRate * 0.12));
    }
    const noise = audioCtx.createBufferSource();
    noise.buffer = buffer;
    const filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 600;
    const gain = audioCtx.createGain();
    gain.gain.value = 0.35;
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(audioCtx.destination);
    noise.start();
  }

  soundBtn.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    soundBtn.textContent = soundEnabled ? '🔊' : '🔇';
    if (!soundEnabled) stopEngineSound();
    else if (gameState === 'PLAYING') startEngineSound();
  });

  // Estado del juego
  let gameState = 'MENU';
  let score = 0;
  let highScore = parseInt(localStorage.getItem('neon_turbo_highscore') || '0', 10);
  highScoreStartEl.textContent = highScore;

  let selectedCarColor = '#00f3ff';
  let selectedCarGlow = 'rgba(0,243,255,0.8)';

  // Selector de vehículos
  document.querySelectorAll('.car-option').forEach(opt => {
    opt.addEventListener('click', () => {
      document.querySelectorAll('.car-option').forEach(o => o.classList.remove('selected'));
      opt.classList.add('selected');
      selectedCarColor = opt.dataset.color;
      selectedCarGlow = opt.dataset.glow;
      playBeep(520, 0.1, 'triangle', 0.08);
    });
  });

  // Variables de carrera
  const LANE_COUNT = 4;
  let roadMargin = 46;
  let roadWidth = 0;
  let laneWidth = 0;

  let baseSpeed = 6;
  let currentSpeed = 6;
  let roadOffset = 0;
  let nitro = 100;
  let isNitroActive = false;
  let spawnTimer = 0;
  let shakeTime = 0;

  const player = {
    x: 0,
    y: 0,
    width: 36,
    height: 66,
    vx: 0,
    speedX: 6.5
  };

  let enemies = [];
  let particles = [];

  // Controles
  const keys = { left: false, right: false, up: false, down: false, nitro: false };

  window.addEventListener('keydown', (e) => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = true;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = true;
    if (e.code === 'ArrowUp' || e.code === 'KeyW') keys.up = true;
    if (e.code === 'ArrowDown' || e.code === 'KeyS') keys.down = true;
    if (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') keys.nitro = true;
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = false;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = false;
    if (e.code === 'ArrowUp' || e.code === 'KeyW') keys.up = false;
    if (e.code === 'ArrowDown' || e.code === 'KeyS') keys.down = false;
    if (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') keys.nitro = false;
  });

  // Controles táctiles
  function bindTouch(id, keyName) {
    const el = document.getElementById(id);
    el.addEventListener('touchstart', (e) => { e.preventDefault(); keys[keyName] = true; });
    el.addEventListener('touchend', (e) => { e.preventDefault(); keys[keyName] = false; });
    el.addEventListener('mousedown', () => keys[keyName] = true);
    el.addEventListener('mouseup', () => keys[keyName] = false);
    el.addEventListener('mouseleave', () => keys[keyName] = false);
  }
  bindTouch('btn-left', 'left');
  bindTouch('btn-right', 'right');
  bindTouch('btn-nitro', 'nitro');

  function resetGame() {
    resizeCanvas();
    roadMargin = Math.max(36, canvas.width * 0.11);
    roadWidth = canvas.width - roadMargin * 2;
    laneWidth = roadWidth / LANE_COUNT;

    player.width = Math.min(38, laneWidth * 0.56);
    player.height = player.width * 1.82;
    player.x = canvas.width / 2 - player.width / 2;
    player.y = canvas.height - player.height - 95;

    score = 0;
    baseSpeed = 6.2;
    currentSpeed = baseSpeed;
    nitro = 100;
    enemies = [];
    particles = [];
    spawnTimer = 0;
    shakeTime = 0;
    scoreEl.textContent = '0';
    nitroBar.style.width = '100%';
  }

  function startGame() {
    resetGame();
    gameState = 'PLAYING';
    startScreen.classList.add('hidden');
    gameoverScreen.classList.add('hidden');
    startEngineSound();
  }

  document.getElementById('start-btn').addEventListener('click', startGame);
  document.getElementById('restart-btn').addEventListener('click', startGame);

  // Dibujar vehículo estilizado
  function drawCar(x, y, w, h, color, glowColor, isPlayer = false) {
    ctx.save();
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = 16;

    // Carrocería principal
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 8);
    ctx.fill();

    // Cabina / Parabrisas oscuro
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#090919';
    ctx.beginPath();
    ctx.roundRect(x + w * 0.16, y + h * 0.24, w * 0.68, h * 0.46, 5);
    ctx.fill();

    // Brillo del techo
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.65;
    ctx.fillRect(x + w * 0.24, y + h * 0.36, w * 0.52, h * 0.22);
    ctx.globalAlpha = 1;

    // Faros y luces traseras
    if (isPlayer) {
      // Haces de luz delanteros
      const grad = ctx.createLinearGradient(x + w / 2, y, x + w / 2, y - 95);
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.35)');
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(x + 4, y);
      ctx.lineTo(x - 14, y - 95);
      ctx.lineTo(x + w + 14, y - 95);
      ctx.lineTo(x + w - 4, y);
      ctx.closePath();
      ctx.fill();

      // Faros blancos
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x + 4, y + 2, 7, 4);
      ctx.fillRect(x + w - 11, y + 2, 7, 4);

      // Luces de freno rojas
      ctx.fillStyle = '#ff1e56';
      ctx.fillRect(x + 4, y + h - 4, 8, 4);
      ctx.fillRect(x + w - 12, y + h - 4, 8, 4);
    } else {
      // Enemigos: luces rojas traseras
      ctx.fillStyle = '#ff0044';
      ctx.fillRect(x + 4, y + h - 4, 8, 4);
      ctx.fillRect(x + w - 12, y + h - 4, 8, 4);
    }

    ctx.restore();
  }

  function spawnEnemy() {
    const enemyColors = [
      { c: '#ff2a6d', g: 'rgba(255, 42, 109, 0.7)' },
      { c: '#ffbe0b', g: 'rgba(255, 190, 11, 0.7)' },
      { c: '#9d4edd', g: 'rgba(157, 78, 221, 0.7)' },
      { c: '#ff6b35', g: 'rgba(255, 107, 53, 0.7)' }
    ];
    const lane = Math.floor(Math.random() * LANE_COUNT);
    const w = player.width;
    const h = player.height * (0.95 + Math.random() * 0.25);
    const x = roadMargin + lane * laneWidth + (laneWidth - w) / 2;

    // Evitar encimamiento con otros enemigos recién creados
    for (const e of enemies) {
      if (Math.abs(e.y - (-h - 20)) < h * 1.8 && e.lane === lane) {
        return;
      }
    }

    const theme = enemyColors[Math.floor(Math.random() * enemyColors.length)];
    enemies.push({
      lane,
      x,
      y: -h - 20,
      width: w,
      height: h,
      speed: baseSpeed * (0.42 + Math.random() * 0.25),
      color: theme.c,
      glow: theme.g,
      passed: false
    });
  }

  function addParticles(x, y, color, count = 4, speedY = 4) {
    for (let i = 0; i < count; i++) {
      particles.push({
        x: x + (Math.random() - 0.5) * 14,
        y,
        vx: (Math.random() - 0.5) * 3,
        vy: speedY + Math.random() * 3,
        size: 2 + Math.random() * 3.5,
        alpha: 1,
        color
      });
    }
  }

  function triggerGameOver() {
    gameState = 'GAMEOVER';
    stopEngineSound();
    playCrashSound();
    shakeTime = 18;

    // Explosión de partículas
    addParticles(player.x + player.width / 2, player.y + player.height / 2, selectedCarColor, 35, 0);
    addParticles(player.x + player.width / 2, player.y + player.height / 2, '#ffbe0b', 25, 0);

    const finalPts = Math.floor(score);
    if (finalPts > highScore) {
      highScore = finalPts;
      localStorage.setItem('neon_turbo_highscore', highScore);
      highScoreStartEl.textContent = highScore;
    }
    finalScoreEl.textContent = finalPts;
    finalHighscoreEl.textContent = highScore;

    setTimeout(() => {
      gameoverScreen.classList.remove('hidden');
    }, 550);
  }

  function update() {
    if (gameState !== 'PLAYING') return;

    // Dificultad progresiva
    baseSpeed = 6.2 + Math.min(8.5, score / 450);

    // Gestión de Nitro
    if (keys.nitro && nitro > 2) {
      isNitroActive = true;
      nitro = Math.max(0, nitro - 0.65);
    } else {
      isNitroActive = false;
      nitro = Math.min(100, nitro + 0.18);
    }
    nitroBar.style.width = `${nitro}%`;

    const speedBoost = keys.up ? 2.2 : (keys.down ? -2.2 : 0);
    currentSpeed = (baseSpeed + speedBoost) * (isNitroActive ? 1.55 : 1);
    updateEngineSound((currentSpeed - 4) / 14, isNitroActive);

    // Movimiento lateral del jugador
    if (keys.left) player.x -= player.speedX;
    if (keys.right) player.x += player.speedX;

    // Límites de la carretera
    const minX = roadMargin + 6;
    const maxX = canvas.width - roadMargin - player.width - 6;
    player.x = Math.max(minX, Math.min(maxX, player.x));

    // Desplazamiento del asfalto
    roadOffset = (roadOffset + currentSpeed) % 60;

    // Partículas de escape
    if (isNitroActive) {
      addParticles(player.x + player.width * 0.25, player.y + player.height, '#00f3ff', 2, 5);
      addParticles(player.x + player.width * 0.75, player.y + player.height, '#ff007f', 2, 5);
    } else if (Math.random() < 0.4) {
      addParticles(player.x + player.width * 0.5, player.y + player.height, selectedCarColor, 1, 3);
    }

    // Generación de enemigos
    spawnTimer += currentSpeed;
    const spawnInterval = Math.max(150, 310 - score * 0.04);
    if (spawnTimer > spawnInterval) {
      spawnEnemy();
      spawnTimer = 0;
    }

    // Actualizar enemigos y colisiones
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      e.y += currentSpeed - e.speed;

      // Puntos extra por rebasar
      if (!e.passed && e.y > player.y + player.height) {
        e.passed = true;
        score += 25;
        playBeep(680, 0.08, 'sine', 0.05);
      }

      // Colisión AABB con margen justo
      const pad = 5;
      if (
        player.x + pad < e.x + e.width - pad &&
        player.x + player.width - pad > e.x + pad &&
        player.y + pad < e.y + e.height - pad &&
        player.y + player.height - pad > e.y + pad
      ) {
        triggerGameOver();
        return;
      }

      if (e.y > canvas.height + 100) {
        enemies.splice(i, 1);
      }
    }

    // Puntuación por distancia
    score += currentSpeed * 0.08;
    scoreEl.textContent = Math.floor(score);
  }

  function drawRoad() {
    // Fondo lateral synthwave
    ctx.fillStyle = '#080816';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Cuadrícula lateral neón
    ctx.strokeStyle = 'rgba(255, 0, 127, 0.18)';
    ctx.lineWidth = 1;
    for (let y = roadOffset - 60; y < canvas.height; y += 60) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(roadMargin, y);
      ctx.moveTo(canvas.width - roadMargin, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }

    // Asfalto
    const roadGrad = ctx.createLinearGradient(0, 0, canvas.width, 0);
    roadGrad.addColorStop(0, '#101024');
    roadGrad.addColorStop(0.5, '#161632');
    roadGrad.addColorStop(1, '#101024');
    ctx.fillStyle = roadGrad;
    ctx.fillRect(roadMargin, 0, roadWidth, canvas.height);

    // Bordes brillantes de la carretera
    ctx.save();
    ctx.shadowColor = '#00f3ff';
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#00f3ff';
    ctx.fillRect(roadMargin - 3, 0, 3, canvas.height);
    ctx.fillRect(canvas.width - roadMargin, 0, 3, canvas.height);
    ctx.restore();

    // Líneas divisorias de carriles
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 2;
    ctx.setLineDash([30, 30]);
    ctx.lineDashOffset = -roadOffset;
    for (let i = 1; i < LANE_COUNT; i++) {
      const lx = roadMargin + i * laneWidth;
      ctx.beginPath();
      ctx.moveTo(lx, 0);
      ctx.lineTo(lx, canvas.height);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Efecto líneas de velocidad en Nitro
    if (isNitroActive && gameState === 'PLAYING') {
      ctx.strokeStyle = 'rgba(0, 243, 255, 0.35)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 6; i++) {
        const sx = roadMargin + Math.random() * roadWidth;
        const sy = Math.random() * canvas.height;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx, sy + 55);
        ctx.stroke();
      }
    }
  }

  function drawParticles() {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.alpha -= 0.035;
      if (p.alpha <= 0) {
        particles.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function loop() {
    ctx.save();
    if (shakeTime > 0) {
      const dx = (Math.random() - 0.5) * 10;
      const dy = (Math.random() - 0.5) * 10;
      ctx.translate(dx, dy);
      shakeTime--;
    }

    drawRoad();
    update();
    drawParticles();

    enemies.forEach(e => drawCar(e.x, e.y, e.width, e.height, e.color, e.glow, false));

    if (gameState !== 'MENU') {
      drawCar(player.x, player.y, player.width, player.height, selectedCarColor, selectedCarGlow, true);
    }

    ctx.restore();
    requestAnimationFrame(loop);
  }

  // Inicializar vista previa de carretera
  resetGame();
  loop();
})();