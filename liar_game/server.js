const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Serve static files
app.use(express.static(path.join(__dirname, 'public')));

// Load Words
let wordsDB = [];
try {
    const data = fs.readFileSync(path.join(__dirname, 'words.json'), 'utf8');
    wordsDB = JSON.parse(data);
} catch (err) {
    console.error("Failed to load words:", err);
    // Fallback
    wordsDB = [{ category: "Default", words: ["Apple", "Banana"] }];
}

// Game State
let gameState = {
    status: 'lobby', // lobby, assignment, explanation, discussion, voting, result
    players: {}, // userId -> { userId, socketId, nickname, avatar, role(hidden), isHost }
    
    // Game Data
    liarId: null,
    currentWord: null, // { category, word }
    
    // Flow Data
    explanations: [], // { userId, nickname, text }
    votes: {}, // userId -> targetId
    
    // Settings
    discussionTime: 60, // seconds
    timer: null,
    timerValue: 0
};

// Helper: socketId to userId
const socketToUser = {};

function broadcastState() {
    // Send public state to everyone
    // We explicitly exclude 'role' and 'currentWord' from general broadcast to prevent cheating
    const publicPlayers = {};
    for (const [uid, p] of Object.entries(gameState.players)) {
        publicPlayers[uid] = { 
            userId: p.userId, 
            nickname: p.nickname, 
            isHost: p.isHost,
            // active: p.active // If we implement connection tracking
        };
    }

    io.emit('state_update', {
        status: gameState.status,
        players: publicPlayers,
        timerValue: gameState.timerValue,
        // Only send necessary data for current phase
        explanations: gameState.status === 'explanation' || gameState.status === 'discussion' || gameState.status === 'voting' || gameState.status === 'revote' ? gameState.explanations : [],
        voteCounts: (gameState.status.startsWith('result') || gameState.status === 'revote') ? getVoteCounts() : null,
        revoteCandidates: gameState.revoteCandidates,
        targetId: gameState.targetId,
        // Only reveal Liar ID in final stages
        liarId: (gameState.status === 'result_liar_open' || gameState.status === 'result_final' || gameState.status === 'result_saved') ? gameState.liarId : null
    });
}

function getVoteCounts() {
    const counts = {};
    // Initialize 0
    Object.keys(gameState.players).forEach(uid => { if(!gameState.players[uid].isHost) counts[uid] = 0; });
    
    Object.values(gameState.votes).forEach(targetId => {
        if (counts[targetId] !== undefined) counts[targetId]++;
    });
    return counts;
}

function startTimer(seconds) {
    if (gameState.timer) clearInterval(gameState.timer);
    gameState.timerValue = seconds;
    
    gameState.timer = setInterval(() => {
        gameState.timerValue--;
        io.emit('timer_update', gameState.timerValue);
        
        if (gameState.timerValue <= 0) {
            clearInterval(gameState.timer);
            // Timer end logic?
            // Usually we just let it sit at 0 until Host clicks next
        }
    }, 1000);
}

io.on('connection', (socket) => {
    console.log('Socket connected:', socket.id);

    // Identify
    socket.on('join_game', ({ userId, nickname, isHost }) => {
        console.log(`User join: ${userId} (Host: ${isHost})`);
        if (isHost) {
            // Register Host
            gameState.players[userId] = {
                userId, socketId: socket.id, nickname: nickname || 'Host', isHost: true
            };
            
            // Generate QR
            const interfaces = require('os').networkInterfaces();
            let localIP = 'localhost';
            for (const name of Object.keys(interfaces)) {
                for (const iface of interfaces[name]) {
                    if ('IPv4' === iface.family && !iface.internal) {
                        localIP = iface.address;
                        break;
                    }
                }
            }
            const joinUrl = `http://${localIP}:${PORT}/client.html`;
            QRCode.toDataURL(joinUrl, (err, url) => {
                if (err) console.error("QR Gen Error:", err);
                else {
                     console.log("QR Generated for:", joinUrl);
                     socket.emit('host_room_info', { qr: url, url: joinUrl });
                }
            });

            // If Host reconnected, send secrets
            if (gameState.currentWord) {
                 console.log("Sending secrets to host:", gameState.currentWord);
                 socket.emit('host_secrets', { 
                     liarId: gameState.liarId, 
                     word: gameState.currentWord 
                 });
            }

        } else {
            // Register Player
            if (!gameState.players[userId]) {
                gameState.players[userId] = {
                    userId, socketId: socket.id, nickname: nickname || 'Anon', isHost: false
                };
            } else {
                // Reconnect
                gameState.players[userId].socketId = socket.id;
                gameState.players[userId].nickname = nickname || gameState.players[userId].nickname;
            }
        }
        socketToUser[socket.id] = userId;
        broadcastState();
    });
    
    socket.on('disconnect', () => {
        const userId = socketToUser[socket.id];
        if (userId) {
            // We don't remove player, just maybe mark inactive?
            // For party game, keeping them in list is usually safer.
            delete socketToUser[socket.id];
        }
    });

    // --- Host Controls ---
    socket.on('host_action', (action) => {
        // Verify Host
        const senderId = socketToUser[socket.id];
        if (!gameState.players[senderId]?.isHost) return;

        switch(action.type) {
            case 'START_GAME':
                startGame();
                break;
            case 'NEXT_PHASE':
                advancePhase();
                break;
            case 'SET_TIMER':
                gameState.discussionTime = action.seconds;
                break;
            case 'REVEAL_RESULT':
                // Logic to show who was liar
                gameState.status = 'result';
                broadcastState();
                io.emit('game_result', { 
                    liarId: gameState.liarId, 
                    word: gameState.currentWord,
                    liarNickname: gameState.players[gameState.liarId]?.nickname
                });
                break;
            case 'RESET':
                resetGame();
                break;
            case 'SAVE_TARGET':
                gameState.status = 'result_saved';
                broadcastState();
                break;
            case 'EXIT_GAME':
                // Full Reset including disconnecting users conceptually (or just full reload)
                io.emit('game_reset');
                resetGame(); 
                // Clear players? Maybe not, just reset state so they can rejoin or be in lobby
                // In You Quiz, it reloaded everyone.
                gameState.players = {}; // Clear players for fresh start?
                // Re-add host
                if (gameState.players[senderId]) delete gameState.players[senderId]; // Logic is tricky if we clear all.
                // Let's just reset game state variables and force reload on clients.
                // Host will reload themselves via client-side logic.
                break;
        }
    });

    // --- Player Actions ---
    // --- Player Actions ---
    socket.on('change_nickname', (newNick) => {
        const userId = socketToUser[socket.id];
        if (userId && gameState.players[userId]) {
            gameState.players[userId].nickname = newNick;
            broadcastState();
        }
    });

    socket.on('check_role', () => {
        const userId = socketToUser[socket.id];
        if (!userId || !gameState.players[userId]) return;
        
        // Allow check in all active game phases
        if (gameState.status === 'lobby' || gameState.status === 'result') return;

        const isLiar = (userId === gameState.liarId);
        const data = {
            role: isLiar ? 'liar' : 'citizen',
            category: gameState.currentWord?.category,
            word: isLiar ? null : gameState.currentWord?.word
        };
        
        socket.emit('role_info', data);
    });

    socket.on('submit_explanation', (text) => {
        const userId = socketToUser[socket.id];
        if (!userId || gameState.status !== 'explanation') return;
        
        // Update explanation
        const player = gameState.players[userId];
        const existing = gameState.explanations.find(e => e.userId === userId);
        if (existing) existing.text = text;
        else gameState.explanations.push({ userId, nickname: player.nickname, text: text.substring(0, 50) });
        
        broadcastState(); 
    });

    socket.on('vote', (targetId) => {
        const userId = socketToUser[socket.id];
        console.log(`[DEBUG] Vote received from ${socket.id} (User: ${userId}) for ${targetId}`);
        console.log(`[DEBUG] Current Status: ${gameState.status}`);
        
        if (!userId) { console.log("[DEBUG] Vote rejected: No UserID"); return; }
        if (gameState.status !== 'voting' && gameState.status !== 'revote') { console.log("[DEBUG] Vote rejected: Wrong Phase"); return; }
        if (gameState.players[userId].isHost) { console.log("[DEBUG] Vote rejected: Is Host"); return; }

        // If Revote, check if target is in candidates
        if (gameState.status === 'revote') {
            if (!gameState.revoteCandidates || !gameState.revoteCandidates.includes(targetId)) return;
        }

        gameState.votes[userId] = targetId;
        
        // Notify All Hosts (in case of stale data)
        Object.values(gameState.players).forEach(p => {
             if (p.isHost && p.socketId) {
                 console.log(`[DEBUG] Notifying Host ${p.socketId} (User: ${p.userId})`);
                 io.to(p.socketId).emit('live_votes', gameState.votes);
             }
        });
        
        socket.emit('vote_confirmed', targetId);
    });
});

function startGame() {
    // 1. Reset Round Data
    gameState.explanations = [];
    gameState.votes = {};
    if (gameState.timer) clearInterval(gameState.timer);
    
    // 2. Select Word
    const categoryObj = wordsDB[Math.floor(Math.random() * wordsDB.length)];
    const word = categoryObj.words[Math.floor(Math.random() * categoryObj.words.length)];
    gameState.currentWord = { category: categoryObj.category, word: word };
    
    // 3. Select Liar
    const players = Object.values(gameState.players).filter(p => !p.isHost);
    if (players.length < 3) {
        // Warning? But we proceed for testing
        // console.log("Not enough players, but proceeding");
    }
    const liar = players[Math.floor(Math.random() * players.length)];
    gameState.liarId = liar ? liar.userId : null;
    
    // 4. State -> Assignment
    gameState.status = 'assignment';
    broadcastState();
    
    // Notify Host
    const hostP = Object.values(gameState.players).find(p => p.isHost);
    if (hostP && hostP.socketId) {
        io.to(hostP.socketId).emit('host_secrets', { 
            liarId: gameState.liarId, 
            word: gameState.currentWord 
        });
    }
}

function advancePhase() {
    switch(gameState.status) {
        case 'assignment':
            gameState.status = 'explanation';
            break;
        case 'explanation':
            gameState.status = 'discussion';
            startTimer(gameState.discussionTime);
            break;
        case 'discussion':
            gameState.status = 'voting';
            if (gameState.timer) clearInterval(gameState.timer);
            gameState.votes = {}; // Clear votes for fresh start
            
            // Notify Host of cleared votes implies graph clear
            // But we need to find host first
            const hostP = Object.values(gameState.players).find(p => p.isHost);
            if (hostP) io.to(hostP.socketId).emit('live_votes', {});
            
            break;
        case 'voting':
        case 'revote':
             // Calculate votes
             const counts = {};
             // Only count active players?
             Object.values(gameState.votes).forEach(t => counts[t] = (counts[t]||0)+1);
             
             let max = -1;
             let winners = [];
             for (const [id, c] of Object.entries(counts)) {
                 if (c > max) { max = c; winners = [id]; }
                 else if (c === max) { winners.push(id); }
             }
             
             // Check Tie
             if (winners.length > 1 && gameState.status === 'voting') {
                 gameState.status = 'revote';
                 gameState.revoteCandidates = winners;
                 gameState.votes = {}; // Reset votes for revote
                 // Notify usage
                 break;
             }
             
             // If revote still has tie, or single winner
             gameState.status = 'result_verify';
             gameState.targetId = winners[0] || null; // Could be null if no votes
             gameState.voteCounts = counts; // Save for display
             break;
             
        case 'result_verify':
            gameState.status = 'result_liar_open';
            break;
            
        case 'result_liar_open':
             // If the accused was Liar -> End
             if (gameState.targetId === gameState.liarId) {
                 gameState.status = 'lobby'; // Or specific end handling
                 resetGame();
             } else {
                 gameState.status = 'result_final'; // Reveal real liar
             }
             break;
             
        case 'result_saved':
             startGame(); // User requested "Next Word" immediately
             break;
             
        case 'result_final':
             gameState.status = 'lobby';
             resetGame();
             break;
    }
    broadcastState();
}

function resetGame() {
    gameState.status = 'lobby';
    gameState.liarId = null;
    gameState.currentWord = null;
    gameState.explanations = [];
    gameState.votes = {};
    gameState.revoteCandidates = [];
    if (gameState.timer) clearInterval(gameState.timer);
    broadcastState();
}

const PORT = 3001; // Avoid conflict with 3000
server.listen(PORT, () => {
    // Get IP
    const interfaces = require('os').networkInterfaces();
    let localIP = 'localhost';
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if ('IPv4' === iface.family && !iface.internal) {
                localIP = iface.address;
                break;
            }
        }
    }
    console.log(`Liar Game Server running on port ${PORT}`);
    console.log(`Host: http://${localIP}:${PORT}/host.html`);
    console.log(`Client: http://${localIP}:${PORT}/client.html`);
});
