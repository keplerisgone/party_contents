const socket = io();

// UI Elements
const screenLogin = document.getElementById('screen-login');
const screenWait = document.getElementById('screen-wait');
const screenAnswer = document.getElementById('screen-answer');
const inputNickname = document.getElementById('nickname');
const inputAnswer = document.getElementById('answer-input');
const questionText = document.getElementById('question-display');
const scoreDisplay = document.getElementById('my-score');
const timerFill = document.getElementById('timer-fill');

// State
let myScore = 0;
let myUserId = localStorage.getItem('tyq_userId');

// Generate UUID if missing
if (!myUserId) {
    myUserId = 'user_' + Math.random().toString(36).substr(2, 9);
    localStorage.setItem('tyq_userId', myUserId);
}

// 1. Connect & Identify
socket.on('connect', () => {
    console.log("Connected. Identifying as", myUserId);
    socket.emit('identify', myUserId);
});

// Restore Logic (if we were already playing)
socket.on('restore_session', (data) => {
    console.log("Session Restored:", data);
    
    // UI Restoration
    if (data.status === 'lobby') {
        screenLogin.classList.remove('hidden'); // Or maybe wait screen if we are just waiting?
        // Actually if we already have a nickname in data.player, we skip login
        if (data.player.nickname) {
             screenLogin.classList.add('hidden');
             screenWait.classList.remove('hidden');
             document.getElementById('wait-msg').textContent = `Welcome back, ${data.player.nickname}!`;
        }
    } else if (data.status === 'answering') {
        screenLogin.classList.add('hidden');
        screenWait.classList.add('hidden');
        screenAnswer.classList.remove('hidden');
        
        if (data.question) {
            questionText.textContent = data.question.question;
            
            // Check if we already answered? (Need server to send this info)
            // But we don't have that in `restore_session` payload yet.
            // If we did answer, disable input.
            if (data.hasAnswered) {
                 inputAnswer.disabled = true;
                 document.getElementById('btn-submit').classList.add('hidden');
                 document.getElementById('question-display').textContent = "Answer Sent! (Waiting for others)";
                 // Restore question text somewhere? Maybe append?
                 // Let's just say "Answer Sent".
            } else {
                 inputAnswer.disabled = false;
                 document.getElementById('btn-submit').classList.remove('hidden');
            }
        }
    } else if (data.status === 'ready') {
        screenLogin.classList.add('hidden');
        screenAnswer.classList.add('hidden');
        screenWait.classList.remove('hidden');
        document.getElementById('wait-msg').textContent = `Game Started! Target: ${data.roundInfo ? data.roundInfo.targetScore : '??'}pts.\nReady for next round...`;
    } else { // judging, result
        screenLogin.classList.add('hidden');
        screenAnswer.classList.add('hidden');
        screenWait.classList.remove('hidden');
        document.getElementById('wait-msg').textContent = "Game in progress...";
    }
    
    myScore = data.player.score;
    scoreDisplay.textContent = `Score: ${myScore}`;
});

// Login
document.getElementById('btn-join').addEventListener('click', () => {
    const nick = inputNickname.value.trim();
    if (nick) {
        socket.emit('join_game', { userId: myUserId, nickname: nick });
        screenLogin.classList.add('hidden');
        screenWait.classList.remove('hidden');
        document.getElementById('wait-msg').textContent = "Waiting for host...";
    }
});

// Submit Answer
document.getElementById('btn-submit').addEventListener('click', () => {
    const text = inputAnswer.value.trim();
    if (text) {
        socket.emit('submit_answer', text);
        inputAnswer.disabled = true;
        document.getElementById('btn-submit').classList.add('hidden');
        document.getElementById('question-display').textContent = "Answer Sent!";
    }
});

// Change Nickname
document.getElementById('btn-change-nick').addEventListener('click', () => {
    screenWait.classList.add('hidden');
    screenLogin.classList.remove('hidden');
    inputNickname.focus();
});

document.getElementById('btn-refresh').addEventListener('click', () => {
   location.reload(); 
});

// Socket Events
socket.on('game_error', (msg) => {
    alert(msg);
    location.reload();
});

socket.on('your_question', (q) => {
    // Reset from previous round
    screenWait.classList.add('hidden');
    screenAnswer.classList.remove('hidden');
    questionText.textContent = q.question;
    inputAnswer.disabled = false;
    inputAnswer.value = '';
    document.getElementById('btn-submit').classList.remove('hidden');
    inputAnswer.focus();
    document.getElementById('question-display').classList.remove('hidden');

    // Timer Animation (Get duration from server global or piggyback? Spec says separate event)
    // Actually server sends 'new_round_start' to everyone including clients?
    // Let's listen to 'new_round_start' for timer duration.
});

socket.on('new_round_start', (data) => {
    // Start Visual Timer
    if (timerFill) {
        timerFill.style.transition = 'none';
        timerFill.style.width = '100%';
        void timerFill.offsetWidth; // Force Reflow
        timerFill.style.transition = `width ${data.duration}s linear`;
        timerFill.style.width = '0%';
    }
});

socket.on('judgment_item', (data) => {
    screenAnswer.classList.add('hidden');
    screenWait.classList.remove('hidden');
    document.getElementById('wait-msg').textContent = "Host is judging answers...";
});

socket.on('game_ready', (data) => {
    screenLogin.classList.add('hidden');
    screenAnswer.classList.add('hidden'); // CRITICAL: Hide question screen
    screenWait.classList.remove('hidden');
    // Show 'Game Started' specific message
    document.getElementById('wait-msg').textContent = `Game Started! Target: ${data.targetScore}pts.\nReady for next round...`;
});

socket.on('judging_start', () => {
    // Stop Timer Animation
    if (timerFill) {
         timerFill.style.transition = 'none';
         timerFill.style.width = '100%'; // Or '0%'? User might want it to disappear or freeze.
         // 'unlimited' time means we shouldn't show a running valid timer.
         // Let's show it full or empty. Empty implies "time's up".
         // Full implies "plenty of time".
         timerFill.style.width = '0%'; 
    }
});

socket.on('round_end', () => {
    screenAnswer.classList.add('hidden');
    screenWait.classList.remove('hidden');
    document.getElementById('wait-msg').textContent = "Waiting for next round...";
});

socket.on('score_popup', (data) => {
    myScore = data.total;
    scoreDisplay.textContent = `Score: ${myScore}`;
    alert(`Wow! You got +${data.added} points!`);
});

socket.on('game_over', (data) => {
    // data.winners is array
    const names = data.winners.map(w => w.nickname).join(', ');
    alert(`Game Over! Winner(s): ${names}`);
    alert(`Game Over! Winner(s): ${names}`);
    location.reload();
});

socket.on('game_reset', () => {
    alert("Host has ended the game session.");
    localStorage.removeItem('tyq_userId'); // Force fresh user next time? User said "participate from scratch".
    location.reload();
});
