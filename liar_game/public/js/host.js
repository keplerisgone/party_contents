console.log("Host script loaded");
const socket = io();

// State
let myUserId = localStorage.getItem('liar_hostId');
if (!myUserId) {
    myUserId = 'host_' + Math.random().toString(36).substr(2, 9);
    localStorage.setItem('liar_hostId', myUserId);
}
let currentStatus = 'lobby';
let latestPlayers = {};
let currentSecret = { category: '', word: '', liarId: null };

// Audio
const bgm = new Audio('/assets/bgm_liar.mp3');
bgm.loop = true;

// DOM Elements
const screens = {
    lobby: document.getElementById('screen-lobby'),
    game: document.getElementById('screen-game')
};
const views = {
    assignment: document.getElementById('view-assignment'),
    explanation: document.getElementById('view-explanation'),
    discussion: document.getElementById('view-discussion'),
    voting: document.getElementById('view-voting'),
    result: document.getElementById('view-result')
};

// --- Initialization ---
socket.on('connect', () => {
    console.log("Socket connected:", socket.id);
    // Identify as Host
    socket.emit('join_game', { userId: myUserId, isHost: true });
});

// --- Listeners: Host Controls ---
document.getElementById('btn-start').addEventListener('click', () => {
    const time = document.getElementById('setting-time').value;
    socket.emit('host_action', { type: 'SET_TIMER', seconds: parseInt(time) });
    socket.emit('host_action', { type: 'START_GAME' });
});

document.getElementById('btn-next').addEventListener('click', () => {
    socket.emit('host_action', { type: 'NEXT_PHASE' });
});

document.getElementById('btn-reveal').addEventListener('click', () => {
    if (currentStatus === 'result_verify') {
        socket.emit('host_action', { type: 'SAVE_TARGET' });
    } else {
        socket.emit('host_action', { type: 'REVEAL_RESULT' });
    }
});

document.getElementById('btn-reset').addEventListener('click', () => {
    socket.emit('host_action', { type: 'RESET' });
});

document.getElementById('btn-exit-game').addEventListener('click', () => {
    if (confirm("Are you sure you want to EXIT the game? Everyone will be disconnected.")) {
        socket.emit('host_action', { type: 'EXIT_GAME' });
    }
});

document.getElementById('btn-show-secret').addEventListener('click', () => {
    if (!currentSecret.word) {
        alert("게임이 시작되지 않았습니다.");
        return;
    }
    const liarName = latestPlayers[currentSecret.liarId]?.nickname || 'Unknown';
    alert(`[진행자용 비밀 확인]\n\n주제: ${currentSecret.category}\n정답 단어: ${currentSecret.word}\n\n라이어: ${liarName}`);
});

const currentWordEl = document.getElementById('current-word');
if (currentWordEl) {
    currentWordEl.addEventListener('click', (e) => {
        e.target.classList.toggle('blur');
    });
}

// Audio Controls
 document.getElementById('btn-bgm-toggle').addEventListener('click', () => {
    if (bgm.paused) bgm.play();
    else bgm.pause();
});
document.getElementById('bgm-vol').addEventListener('input', (e) => {
    bgm.volume = e.target.value;
});

// --- Socket Events ---

socket.on('host_room_info', (data) => {
    console.log("Received QR info:", data);
    document.getElementById('qr-code').src = data.qr;
    document.getElementById('join-url').textContent = data.url;
    // Ensure lobby is shown
    document.getElementById('lobby-qr-container').classList.remove('hidden');
});

socket.on('state_update', (state) => {
    console.log("State updated:", state.status);
    latestPlayers = state.players;
    render(state);
});

socket.on('timer_update', (time) => {
    document.getElementById('timer-display').textContent = time;
});

socket.on('game_result', (data) => {
    document.getElementById('liar-identity').classList.remove('hidden');
    document.getElementById('liar-name').textContent = data.liarNickname;
    document.getElementById('liar-word').textContent = data.word.word;
    document.getElementById('btn-reveal').classList.add('hidden');
    document.getElementById('btn-reset').classList.remove('hidden');
});

socket.on('live_votes', (votes) => {
    renderVotes(votes);
});

socket.on('host_secrets', (data) => {
    if (data.word) {
        // Store secret
        currentSecret = {
            category: data.word.category,
            word: data.word.word,
            liarId: data.liarId
        };
        // Update DOM
        if (document.getElementById('current-category')) 
            document.getElementById('current-category').textContent = data.word.category;
        
        if (document.getElementById('current-word'))
            document.getElementById('current-word').textContent = data.word.word;
    }
});

socket.on('game_reset', () => {
    location.reload();
});

// --- Render Logic ---

function render(state) {
    currentStatus = state.status;
    document.getElementById('host-status').textContent = state.status.toUpperCase();

    // Screen Switching
    if (state.status === 'lobby') {
        screens.lobby.classList.remove('hidden');
        screens.game.classList.add('hidden');
        renderPlayerList(state.players);
    } else {
        screens.lobby.classList.add('hidden');
        screens.game.classList.remove('hidden');
        
        // Hide all views first
        Object.values(views).forEach(v => v.classList.add('hidden'));
        
        // Show current view
        if (views[state.status]) views[state.status].classList.remove('hidden');
        
        // Update specific view content
        if (state.status === 'explanation') {
            renderExplanations(state.explanations, 'explanation-list');
        } else if (state.status === 'discussion') {
            renderExplanations(state.explanations, 'discussion-list');
        }

// ...

function renderExplanations(list, elementId) {
    const el = document.getElementById(elementId);
    if (!el) return;
    el.innerHTML = '';
    list.forEach(item => {
        const li = document.createElement('li');
        li.innerHTML = `<strong>${item.nickname}:</strong> ${item.text}`;
        el.appendChild(li);
    });
}
        const btnNext = document.getElementById('btn-next');
        const btnReveal = document.getElementById('btn-reveal');
        
        btnNext.classList.remove('hidden');
        btnReveal.classList.add('hidden'); 
        btnNext.textContent = "NEXT PHASE";
        
        if (state.status === 'revote') {
             if (views['voting']) views['voting'].classList.remove('hidden');
             document.querySelector('#view-voting h2').textContent = "Re-Vote (Tie)";
        }

        if (state.status.startsWith('result')) {
            if (views['result']) views['result'].classList.remove('hidden');
            
            const targetName = state.players[state.targetId]?.nickname || 'None';
            const targetDiv = document.getElementById('execution-target');
            const resultDiv = document.getElementById('liar-identity');
            
            // Phase Logic
            if (state.status === 'result_verify') {
                targetDiv.textContent = `Most Voted: ${targetName}`;
                targetDiv.style.color = 'white';
                resultDiv.classList.add('hidden');
                
                // Show EXECUTE and SAVE
                btnNext.textContent = "EXECUTE (Kill)";
                btnNext.classList.remove('hidden');
                
                btnReveal.textContent = "SAVE (Pass)";
                btnReveal.classList.remove('hidden');
                btnReveal.style.backgroundColor = '#2ecc71'; // Green for save
            }
            else if (state.status === 'result_saved') {
                targetDiv.textContent = `${targetName} Saved.`;
                resultDiv.classList.remove('hidden');
                resultDiv.innerHTML = `<span style="color:#f1c40f; font-size: 2rem;">Moving to Next Round...</span>`;
                
                btnNext.textContent = "Start Next Round";
            }
            else if (state.status === 'result_liar_open') {
                const isLiar = (state.targetId === state.liarId);
                targetDiv.textContent = `${targetName} is...`;
                resultDiv.classList.remove('hidden');
                // Use larger text
                resultDiv.innerHTML = isLiar 
                    ? `<div style="color:red; font-size: 3rem; font-weight:bold;">LIAR!</div>` 
                    : `<div style="color:#2ecc71; font-size: 3rem; font-weight:bold;">CITIZEN</div>`;
                
                if (isLiar) {
                     // Caught Liar -> End Game
                     btnNext.textContent = "Finish Game";
                } else {
                     // Incorrect -> Reveal Real Liar
                     btnNext.textContent = "Reveal Real Liar";
                }
            }
            else if (state.status === 'result_final') {
                targetDiv.textContent = "Real Liar was:";
                // resultDiv.classList.remove('hidden'); // Already removed
                const liarName = state.players[state.liarId]?.nickname || 'Unknown';
                
                // Show Word
                resultDiv.innerHTML = `
                    <div style="color:red; font-size: 3rem; margin-bottom: 20px;">${liarName}</div>
                    <div style="font-size: 1.5rem; color: #aaa;">Secret Word was:</div>
                    <div style="font-size: 2.5rem; color: white;">${currentSecret.word || 'Unknown'}</div>
                `;
                
                btnNext.textContent = "Back to Lobby";
            }
        } else {
            // Reset common elements
            if(document.querySelector('#view-voting h2')) 
                document.querySelector('#view-voting h2').textContent = "Voting";
        }
    }
}

function renderPlayerList(players) {
    const list = document.getElementById('player-list');
    list.innerHTML = '';
    const count = Object.values(players).filter(p => !p.isHost).length;
    document.getElementById('player-count').textContent = count;
    
    Object.values(players).forEach(p => {
        if (p.isHost) return;
        const li = document.createElement('li');
        li.textContent = p.nickname;
        list.appendChild(li);
        
        // Add fake avatar or styling
        li.style.padding = "5px 10px";
        li.style.background = "rgba(255,255,255,0.1)";
        li.style.margin = "5px";
        li.style.borderRadius = "20px";
        li.style.display = "inline-block";
    });
}

function renderExplanations(list, elementId) {
    const el = document.getElementById(elementId);
    if (!el) return;
    el.innerHTML = '';
    list.forEach(item => {
        const li = document.createElement('li');
        li.innerHTML = `<strong>${item.nickname}:</strong> ${item.text}`;
        el.appendChild(li);
    });
}

function renderVotes(votes) {
    console.log("Rendering votes logic:", votes);
    const graph = document.getElementById('voting-graph');
    graph.innerHTML = '';
    
    // Count votes
    const counts = {};
    Object.values(votes).forEach(target => {
        counts[target] = (counts[target] || 0) + 1;
    });
    
    for (const [targetId, count] of Object.entries(counts)) {
        const div = document.createElement('div');
        const nickname = latestPlayers[targetId]?.nickname || 'Unknown';
        div.textContent = `${nickname} : ${count}표`;
        div.style.margin = "5px 0";
        div.style.fontSize = "1.2rem";
        div.style.background = "rgba(255,255,255,0.1)";
        div.style.padding = "5px 10px";
        div.style.borderRadius = "5px";
        div.style.width = "fit-content";
        graph.appendChild(div);
    }
}
