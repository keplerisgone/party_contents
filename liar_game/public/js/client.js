const socket = io();

// State
let myUserId = localStorage.getItem('liar_userId');
if (!myUserId) {
    myUserId = 'user_' + Math.random().toString(36).substr(2, 9);
    localStorage.setItem('liar_userId', myUserId);
}
let myNickname = localStorage.getItem('liar_nickname') || '';

// DOM
const screens = {
    login: document.getElementById('screen-login'),
    waiting: document.getElementById('screen-waiting'),
    assignment: document.getElementById('screen-assignment'),
    explanation: document.getElementById('screen-explanation'),
    discussion: document.getElementById('screen-discussion'),
    voting: document.getElementById('screen-voting'),
    result: document.getElementById('screen-result')
};
const overlay = document.getElementById('overlay-role');

// Init
if (myNickname) {
    document.getElementById('input-nick').value = myNickname;
}

socket.on('connect', () => {
    if (myNickname) {
        console.log("Auto-rejoining as", myNickname);
        socket.emit('join_game', { userId: myUserId, nickname: myNickname, isHost: false });
    }
});

// Listeners
document.getElementById('btn-join').addEventListener('click', () => {
    const nick = document.getElementById('input-nick').value.trim();
    if (!nick) return alert('Enter a nickname');
    
    myNickname = nick;
    localStorage.setItem('liar_nickname', myNickname);
    
    socket.emit('join_game', { userId: myUserId, nickname: myNickname, isHost: false });
    showScreen('waiting');
});

document.getElementById('btn-check-role').addEventListener('click', () => {
    socket.emit('check_role');
});

document.getElementById('btn-close-role').addEventListener('click', () => {
    overlay.classList.add('hidden');
});

document.getElementById('btn-submit-explain').addEventListener('click', () => {
    const text = document.getElementById('input-explain').value.trim();
    if (!text) return;
    socket.emit('submit_explanation', text);
    // Visual feedback?
    document.getElementById('input-explain').value = '';
    document.getElementById('btn-submit-explain').textContent = 'SENT!';
    document.getElementById('btn-submit-explain').disabled = true;
});

document.getElementById('btn-home').addEventListener('click', () => {
    location.reload();
});

// Socket Events
socket.on('state_update', (state) => {
    // Determine which screen to show based on state
    if (state.status === 'lobby') {
        // If we haven't joined yet, show login
        // But if we already joined (simple check: if we are in waiting or past), stick to waiting
        // Ideally we track 'connected' state
    }
    
    // Auto-navigation
    const currentView = Object.keys(screens).find(k => !screens[k].classList.contains('hidden'));
    
    // If game is in progress but we are in waiting/login
    if (state.status !== 'lobby' && (currentView === 'login' || currentView === 'waiting')) {
         // Auto-join logic if we exist in players?
         // Assuming we already emitted join_game on connect/click.
         // If server says we are joined (in state.players), move to screen.
         if (state.players[myUserId]) {
             // We are in game.
             if (state.status === 'assignment' || state.status === 'explanation' || state.status === 'discussion') {
                 // Try to restore role info
                 socket.emit('check_role');
             }
             // For voting, we just go to voting screen.
         }
    }

    switch(state.status) {
        case 'lobby':
            if (currentView === 'login') return; 
            showScreen('waiting');
            break;
        case 'assignment':
            if (currentView !== 'assignment') showScreen('assignment');
            break;
        case 'explanation':
            if (currentView !== 'explanation') {
                showScreen('explanation');
                // Reset form
                document.getElementById('input-explain').value = '';
                const btnEnv = document.getElementById('btn-submit-explain');
                btnEnv.textContent = 'SEND';
                btnEnv.disabled = false;
            }
            break;
        case 'discussion':
            if (currentView !== 'discussion') showScreen('discussion');
            break;
        case 'voting':
            if (currentView !== 'voting') {
                showScreen('voting');
                renderVoteList(state.players);
                document.querySelector('#screen-voting h2').textContent = "Vote for Liar";
            }
            break;
        case 'revote':
            showScreen('voting'); // Use voting screen
            renderVoteList(state.players, state.revoteCandidates);
            // Hint for user?
            document.querySelector('#screen-voting h2').textContent = "RE-VOTE";
            break;
        case 'result_verify':
        case 'result_liar_open':
        case 'result_final':
             showScreen('result'); // Use result screen logic if any (currently client just sees 'Wait for host' usually?)
             // Or we show result if we want. Liar game usually Host shows result.
             // Client just waits.
             break;
    }
    
    // Timer
    if (state.timerValue) {
        document.getElementById('timer-val').textContent = state.timerValue;
    }
});

let myRoleData = null;

// ...

document.getElementById('btn-change-nick').addEventListener('click', () => {
    // Show login screen
    screens.waiting.classList.add('hidden');
    screens.login.classList.remove('hidden');
    document.getElementById('input-nick').focus();
});

// ...

socket.on('role_info', (data) => {
    myRoleData = data;
    // Pre-populate DOM but don't show overlay yet
    const title = document.getElementById('role-title');
    const cat = document.getElementById('role-category');
    const word = document.getElementById('role-word');
    
    cat.textContent = data.category;
    
    if (data.role === 'liar') {
        title.textContent = "라이어 (LIAR)";
        title.style.color = 'red';
        word.textContent = "???";
        document.querySelector('.role-card').style.border = '5px solid red';
    } else {
        title.textContent = "시민 (CITIZEN)";
        title.style.color = '#2ecc71';
        word.textContent = data.word;
        document.querySelector('.role-card').style.border = '5px solid #2ecc71';
    }
});

document.getElementById('btn-check-role').addEventListener('click', () => {
    // If we have data, show it. If not, fetch it.
    if (myRoleData) {
        overlay.classList.remove('hidden');
    } else {
        socket.emit('check_role');
        // We'll show it when data arrives? 
        // Or we can add a flag "show_on_arrival".
        // For now let's make the socket listener show it ONLY if we are clicking? 
        // No, let's just accept that 'assignment' phase auto-fetches.
        // If I make auto-fetch silent, I need to make sure the listener doesn't pop up.
        // I removed the `overlay.classList.remove` from the listener above.
        // So now it only populates.
        // But what if data arrives after click?
        // Simple: Check role always fetches. 
        // Let's make button click both fetch and show?
        socket.emit('check_role'); // Ensure freshness
        overlay.classList.remove('hidden');
    }
});

// Replaced by above block

socket.on('game_reset', () => {
    alert("Host has ended the game session.");
    localStorage.removeItem('liar_nickname'); // Optional: clear nick on full exit? Maybe keep it.
    // Let's keep nick for convenience.
    location.reload();
});

function showScreen(id) {
    Object.values(screens).forEach(s => s.classList.add('hidden'));
    screens[id].classList.remove('hidden');
}

// Update listeners: Remove old one for btn-check-role and fix overlay closing
// (Handled in previous tool call or assumed context)

// In socket listener: renderVoteList(state.players, state.revoteCandidates);

// Voting Logic
let selectedVoteId = null;

function renderVoteList(players, candidates = null) {
    const list = document.getElementById('vote-list');
    list.innerHTML = '';
    selectedVoteId = null;
    document.getElementById('btn-submit-vote').disabled = true;
    
    Object.values(players).forEach(p => {
        if (p.userId === myUserId) return; 
        if (p.isHost) return;
        
        if (candidates && !candidates.includes(p.userId)) return;

        const btn = document.createElement('button');
        btn.textContent = p.nickname;
        btn.className = 'vote-btn';
        btn.dataset.id = p.userId;
        
        btn.onclick = () => {
             // UI Selection
             document.querySelectorAll('.vote-btn').forEach(b => b.classList.remove('selected'));
             btn.classList.add('selected');
             selectedVoteId = p.userId;
             document.getElementById('btn-submit-vote').disabled = false;
        };
        list.appendChild(btn);
    });
}

document.getElementById('btn-submit-vote').addEventListener('click', () => {
    if (selectedVoteId) {
        socket.emit('vote', selectedVoteId);
    }
});

socket.on('vote_confirmed', (targetId) => {
    // Just visual feedback
    const btn = document.getElementById('btn-submit-vote');
    btn.textContent = "VOTE SUBMITTED";
    setTimeout(() => { btn.textContent = "SUBMIT VOTE"; }, 2000);
});
