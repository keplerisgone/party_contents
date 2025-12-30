const socket = io();

socket.on('host_address', (data) => {
    // Display QR and URL
    const qrContainer = document.getElementById('lobby-qr-container');
    const qrImg = document.getElementById('lobby-qr-img');
    const urlText = document.getElementById('lobby-url-text');
    
    if (data.qr && qrImg) {
        qrImg.src = data.qr;
        urlText.textContent = data.url;
        qrContainer.style.display = 'inline-block';
    }
});

// State
let targetScore = 10;
let currentJudgeUserId = null;
let myUserId = localStorage.getItem('tyq_userId');

// Audio
const bgm = new Audio('/assets/bgm.mp3'); 
const sfxReveal = new Audio('/assets/reveal.mp3');
bgm.loop = true;
bgm.volume = 0.5; // Default

if (!myUserId) {
    myUserId = 'host_' + Math.random().toString(36).substr(2, 9);
    localStorage.setItem('tyq_userId', myUserId);
}

// Identify as Host
socket.on('connect', () => {
   socket.emit('identify', myUserId);
});

// UI Refs
const screenLobby = document.getElementById('screen-lobby');
const screenGame = document.getElementById('screen-game');
const screenJudge = document.getElementById('screen-judge');
const screenWinner = document.getElementById('screen-winner');
const raceTrack = document.getElementById('race-track');
const playerListLobby = document.getElementById('player-list-lobby');
const timerFill = document.getElementById('timer-fill');
const answerProgress = document.getElementById('answer-progress');

// --- Setup ---
document.getElementById('btn-start').addEventListener('click', () => {
    // AUDIO INIT (Must be user gesture)
    bgm.play().catch(e => console.log('BGM Autoplay blocked/failed:', e));
    
    // Update Volume from Slider immediately
    const vol = document.getElementById('bgm-volume').value;
    bgm.volume = parseFloat(vol);
    
    const nick = document.getElementById('host-nick').value;
    const score = document.getElementById('target-score').value;
    const time = document.getElementById('time-limit').value;
    
    targetScore = parseInt(score); 
    document.getElementById('game-target').textContent = targetScore;
    
    socket.emit('host_init', { 
        userId: myUserId,
        hostName: nick, 
        targetScore: score, 
        timerDuration: time 
    });
    
    // Show QR Container placeholder (will fill when data arrives)
    document.getElementById('lobby-qr-container').style.display = 'inline-block';
    
    // Show Proceed Button
    document.getElementById('btn-go-game').style.display = 'block';
    
    // Change current button text
    document.getElementById('btn-start').textContent = "UPDATE SETTINGS";
});

document.getElementById('btn-go-game').addEventListener('click', () => {
    socket.emit('host_start_game');
    screenLobby.classList.add('hidden');
    screenGame.classList.remove('hidden');
});

document.getElementById('btn-start-round').addEventListener('click', () => {
    socket.emit('host_next_round');
    document.getElementById('btn-start-round').style.display = 'none'; 
    document.getElementById('round-state').textContent = "Round in Progress...";
    
    // Reset Timer Visual
    timerFill.style.transition = 'none';
    timerFill.style.width = '100%';
    timerFill.style.transition = 'none';
    timerFill.style.width = '100%';
});

document.getElementById('btn-exit').addEventListener('click', () => {
    if(confirm("Are you sure? This will kick everyone and reset the game.")) {
        socket.emit('host_exit');
        // Do NOT reload here. Wait for 'game_reset' event.
    }
});

socket.on('game_reset', () => {
    alert("Game ended. reloading...");
    localStorage.removeItem('tyq_userId'); // Host also clears ID? Maybe.
    location.reload();
});

// Volume Slider
const volSlider = document.getElementById('bgm-volume');
if (volSlider) {
    volSlider.addEventListener('input', (e) => {
        bgm.volume = parseFloat(e.target.value);
    });
}


// --- Events ---
socket.on('player_list', (players) => {
    renderLobbyList(players);
    renderRaceTrack(players);
    updateProgressText({}, players); 
});

socket.on('new_round_start', (data) => {
    screenJudge.classList.add('hidden');
    
    // Start Timer Animation
    void timerFill.offsetWidth;
    timerFill.style.transition = `width ${data.duration}s linear`;
    timerFill.style.width = '0%';
});

socket.on('judging_start', () => {
    document.getElementById('round-state').textContent = "Judging Phase";
    
    // Stop Timer Animation
    if (timerFill) {
         timerFill.style.transition = 'none';
         timerFill.style.width = '0%';
    }
});

socket.on('judgment_item', (data) => {
    screenJudge.classList.remove('hidden');
    
    const qEl = document.getElementById('judge-q');
    const aEl = document.getElementById('judge-a');
    const pEl = document.getElementById('judge-p');
    
    qEl.textContent = data.question.question;
    aEl.textContent = data.answer.text;
    pEl.textContent = "???"; 
    pEl.classList.remove('visible');
    
    currentJudgeUserId = data.targetId;
    
    document.getElementById('judge-controls').classList.remove('hidden');
    document.getElementById('judge-wait').classList.add('hidden');
});

socket.on('judgment_reveal', (data) => {
    const pEl = document.getElementById('judge-p');
    pEl.textContent = `${data.nickname} (+${data.delta})`;
    pEl.classList.add('visible');
    sfxReveal.play().catch(e => console.log('SFX Fail:', e));
});

socket.on('round_end', () => {
    screenJudge.classList.add('hidden');
    document.getElementById('btn-start-round').style.display = 'inline-block';
    document.getElementById('btn-start-round').textContent = "Start Next Round";
    document.getElementById('round-state').textContent = "Round Ended. Check Scores.";
    
    // Reset Timer Visual
    timerFill.style.transition = 'none';
    timerFill.style.width = '100%';
});

socket.on('answer_stats', (data) => {
    answerProgress.textContent = `Answers: ${data.submitted} / ${data.total}`;
});

socket.on('game_over', (data) => {
    screenJudge.classList.add('hidden');
    screenWinner.classList.remove('hidden');
    
    // data.winners is array
    const names = data.winners.map(w => w.nickname).join(', ');
    document.getElementById('winner-name').textContent = names;
});


// --- Functions ---
function renderLobbyList(players) {
    playerListLobby.innerHTML = '';
    Object.values(players).forEach(p => {
        if(p.isHost) return; 
        const li = document.createElement('li');
        li.textContent = `${p.nickname} ${p.active?'':'(Inactive)'}`;
        if(!p.active) li.style.color = '#555';
        playerListLobby.appendChild(li);
    });
}

function renderRaceTrack(players) {
    const activeP = Object.values(players).filter(p => !p.isHost);
    
    raceTrack.innerHTML = '<div class="goal-line">GOAL</div>';
    
    activeP.forEach(p => {
        const lane = document.createElement('div');
        lane.className = 'race-lane';
        if(!p.active) lane.style.opacity = '0.3'; 
        
        // Label Group at bottom
        const labelGroup = document.createElement('div');
        labelGroup.className = 'lane-label-group';
        
        const label = document.createElement('div');
        label.className = 'lane-label';
        label.textContent = p.nickname;
        
        const scoreLabel = document.createElement('div');
        scoreLabel.style.fontSize = '0.8rem';
        scoreLabel.textContent = `${p.score}pts`;
        
        labelGroup.appendChild(label);
        labelGroup.appendChild(scoreLabel);
        lane.appendChild(labelGroup);

        // Player Avatar (Absolute)
        const player = document.createElement('div');
        player.className = 'race-player';
        player.textContent = p.nickname.substring(0,2).toUpperCase();
        
        // Math: 0 score = near bottom (above label), Target score = near top (goal line)
        // Clamp score at 0 visually so they don't fall off the track
        const visualScore = Math.max(0, p.score);
        const progress = targetScore > 0 ? Math.min(visualScore / targetScore, 1) : 0;
        
        // Adjust range: 50px (bottom) to 100% (top)
        const pct = progress * 90; 
        player.style.bottom = `calc(50px + ${pct}%)`;
        
        lane.appendChild(player);
        raceTrack.appendChild(lane);
    });
}

function updateProgressText(answers, players) {
   // Helper if needed
}

window.judge = (score) => {
    if (!currentJudgeUserId) return;
    
    document.getElementById('judge-controls').classList.add('hidden');
    document.getElementById('judge-wait').classList.remove('hidden');
    
    socket.emit('host_judge', { targetUserId: currentJudgeUserId, scoreDelta: score });
};
