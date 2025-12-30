const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');
const os = require('os');
const QRCode = require('qrcode');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Serve static files
app.use(express.static(path.join(__dirname, 'public')));

// Load Questions
let questions = [];
try {
  const data = fs.readFileSync(path.join(__dirname, 'questions.json'), 'utf8');
  questions = JSON.parse(data);
} catch (err) {
  console.error("Failed to load questions:", err);
  questions = [];
}

// Game State
let gameState = {
  status: 'lobby', // lobby, answering, judging, result
  
  // Players map KEYED BY UUID (not socket id)
  players: {}, // userId -> { userId, socketId, nickname, score, active, isHost }
  
  // Settings
  hostId: null, // UUID of the host
  targetScore: 10,
  timerDuration: 60,
  
  // Round Data
  assignedQuestions: {}, // userId -> questionObject
  answers: {}, // userId -> { text, revealed: false }
  
  // Judgment
  judgmentQueue: [], // Array of userIds
  currentJudgeIndex: 0,
  
  // Question Deck
  remainingQuestions: [],
};

// Helper: socketId to userId lookup
const socketToUser = {}; 

// Helper: Get Local IP
function getLocalExternalIP() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if ('IPv4' === iface.family && !iface.internal) {
        return iface.address;
      }
    }
  }
  return 'localhost';
}

function shuffle(array) {
  let currentIndex = array.length,  randomIndex;
  while (currentIndex != 0) {
    randomIndex = Math.floor(Math.random() * currentIndex);
    currentIndex--;
    [array[currentIndex], array[randomIndex]] = [
      array[randomIndex], array[currentIndex]];
  }
  return array;
}

// Helper: Broadcast full player list
function broadcastPlayerList() {
    io.emit('player_list', gameState.players);
}

io.on('connection', (socket) => {
  console.log('Socket connected:', socket.id);

  // 1. Identify User (Client sends their UUID)
  socket.on('identify', (userId) => {
      // Is this a known user?
      if (gameState.players[userId]) {
          // RECONNECTION
          console.log(`User ${userId} reconnected as ${socket.id}`);
          
          // Update socket link
          const oldSocketId = gameState.players[userId].socketId;
          if (oldSocketId) delete socketToUser[oldSocketId];
          
          gameState.players[userId].socketId = socket.id;
          gameState.players[userId].active = true;
          socketToUser[socket.id] = userId;
          
          // Restore Host status if applicable
          if (gameState.players[userId].isHost) {
              gameState.hostId = userId; // Confirm
          }
          
          // Send current state to reconnected user
          socket.emit('restore_session', {
              player: gameState.players[userId],
              status: gameState.status,
              question: gameState.assignedQuestions[userId] || null, 
              hasAnswered: !!gameState.answers[userId], // boolean
              roundInfo: (gameState.status !== 'lobby') ? { duration: gameState.timerDuration, targetScore: gameState.targetScore } : null
          });

          // Check if game was stuck waiting for this user?
          // If status is answering, check if everyone is done now that I'm back?
          if (gameState.status === 'answering') {
              const submitCount = Object.keys(gameState.answers).length;
              const activeUserCount = Object.values(gameState.players).filter(p => !p.isHost && p.active).length;
              
              if (submitCount >= activeUserCount && activeUserCount > 0) {
                 // Trigger next phase if we were the missing link
                 if (gameState.timer) clearTimeout(gameState.timer);
                 setTimeout(() => startJudgingPhase(), 500);
              }
          }
          
      } else {
          // NEW USER
          // Allow joining only if Lobby or if it's the Host claiming spot?
          // Actually, we allow "identify" always, but "join_game" (becoming a player) is restricted.
          // Create a temporary record or wait for 'join_game'?
          // Let's create a placeholder but NOT mark as participating yet?
          // For simplicity in this logic: We just register the link.
          socketToUser[socket.id] = userId;
          
          // If we are in lobby, we can pre-create the slot? 
          // No, let wait for join_game or host_init.
      }
      broadcastPlayerList();
  });

  socket.on('disconnect', () => {
    const userId = socketToUser[socket.id];
    if (userId && gameState.players[userId]) {
        console.log(`User ${userId} disconnected`);
        if (gameState.status === 'lobby') {
            // In lobby, decided to leave? 
            // Only if they haven't explicitly "joined" maybe? 
            // User asked: "Even if disconnected, store it, reconnect if same user"
            // So we DON'T delete even in Lobby? 
            // But "Refresh" creates ghost? 
            // If they refresh, they come back with SAME UUID. So it's fine.
            // If they close browser and never come back, they stay in lobby? 
            // Let's keep them in lobby but mark inactive.
             gameState.players[userId].active = false;
        } else {
            gameState.players[userId].active = false;
        }
    }
    delete socketToUser[socket.id];
    broadcastPlayerList();
  });

  // --- Lobby Actions ---
  socket.on('join_game', ({ userId, nickname }) => {
      // Validate
      if (gameState.status !== 'lobby') {
          // If this user WAS playing, it's a reconnect, handled in identify.
          // If this is a FRESH user trying to join mid-game:
          if (!gameState.players[userId]) {
              socket.emit('game_error', "Game Already Started!");
              return;
          }
      }
      
      // Register / Update
      if (!gameState.players[userId]) {
          gameState.players[userId] = {
              userId: userId,
              socketId: socket.id,
              nickname: nickname,
              score: 0,
              active: true,
              isHost: false
          };
      } else {
          gameState.players[userId].nickname = nickname;
          gameState.players[userId].active = true;
      }
      
      socketToUser[socket.id] = userId;
      broadcastPlayerList();
  });

  // --- Host Actions ---
  socket.on('host_init', ({ userId, hostName, targetScore, timerDuration }) => {
      // Clear previous host if any?
      // Register Host
      gameState.hostId = userId;
      gameState.targetScore = parseInt(targetScore);
      gameState.timerDuration = parseInt(timerDuration);
      
      // Ensure Host is in player list but marked
      gameState.players[userId] = {
          userId: userId,
          socketId: socket.id,
          nickname: hostName,
          score: 0,
          active: true,
          isHost: true
      };
      
      socketToUser[socket.id] = userId;

      // Reset scores of ALL non-host players
      Object.values(gameState.players).forEach(p => {
         if (!p.isHost) {
             p.score = 0;
             // p.active = false; // STOP Disconnecting them. Let them stay active.
         }
      });
      
      // Update everyone with new scores (0)
      // Update everyone with new scores (0)
      broadcastPlayerList();
      
      // FULL RESET of Game Data to prevent leaks
      // FULL RESET of Game Data to prevent leaks
      gameState.assignedQuestions = {};
      gameState.answers = {};
      gameState.judgmentQueue = [];
      gameState.currentJudgeIndex = 0;
      if (gameState.timer) clearTimeout(gameState.timer);
      
      // Reset Question Deck for new game
      gameState.remainingQuestions = shuffle([...questions]);
      console.log(`Deck reset. ${gameState.remainingQuestions.length} questions ready.`);

      
      // Instead of starting round, we tell clients the game is "Ready" (Preparation Phase)
      // Stay in Lobby Mode until Host clicks Start
      gameState.status = 'lobby'; 
      // io.emit('game_ready', ...); // Moved to host_start_game
      
      // Generate QR Code for Players to Join
      const localIP = getLocalExternalIP();
      const port = 3002;
      const joinUrl = `http://${localIP}:3002/client.html`;
      
      QRCode.toDataURL(joinUrl, (err, url) => {
          if (!err) {
              socket.emit('host_address', { ip: localIP, port: 3002, qr: url, url: joinUrl });
          }
      });
  });

  socket.on('host_start_game', () => {
      const senderId = socketToUser[socket.id];
      if (senderId !== gameState.hostId) return;
      
      gameState.status = 'ready';
      io.emit('game_ready', { targetScore: gameState.targetScore });
  });

  socket.on('host_exit', () => {
       const senderId = socketToUser[socket.id];
       if (senderId !== gameState.hostId) return;

       // Hard Reset
       gameState.status = 'lobby';
       gameState.players = {}; // Wipe players
       gameState.assignedQuestions = {};
       gameState.answers = {};
       gameState.judgmentQueue = [];
       gameState.hostId = null;
       socketToUser[socket.id] = undefined; // Actually we might break the socket link too
       // Ideally we just tell everyone "Game Closed"
       
       io.emit('game_reset');
       
       // Clear server timer
       if (gameState.timer) clearTimeout(gameState.timer);
  });

  socket.on('host_next_round', () => {
      // Verify sender is host
      const senderId = socketToUser[socket.id];
      if (senderId === gameState.hostId) {
          gameStartRound();
      }
  });

  socket.on('host_judge', ({ targetUserId, scoreDelta }) => { // Changed param to userId
      if (gameState.status !== 'judging') return;
      
      const p = gameState.players[targetUserId];
      if (p) {
          p.score += scoreDelta;
          
          // Notify the specific user
          if (p.socketId && p.active) {
              io.to(p.socketId).emit('score_popup', { added: scoreDelta, total: p.score });
          }
      }

      // Check Winner logic moved to end of round


      // Broadcast Reveal
      io.emit('judgment_reveal', {
          userId: targetUserId,
          nickname: p?.nickname,
          score: p?.score,
          delta: scoreDelta
      });

      // Next
      gameState.currentJudgeIndex++;
      if (gameState.currentJudgeIndex >= gameState.judgmentQueue.length) {
          // Check Winner HERE after all judgments
          const winners = Object.values(gameState.players).filter(p => !p.isHost && p.score >= gameState.targetScore);
          
          if (winners.length > 0) {
              // Ties possible. Sort desc.
              winners.sort((a, b) => b.score - a.score);
              
              // Get highest score
              const maxScore = winners[0].score;
              // Filter all who have that score
              const topWinners = winners.filter(w => w.score === maxScore);
              
              gameState.status = 'result';
              io.emit('game_over', { winners: topWinners }); // Send Array
          } else {
              setTimeout(() => io.emit('round_end'), 2000);
          }
      } else {
          setTimeout(() => sendCurrentJudgment(null), 1500);
      }
      
      broadcastPlayerList();
  });

  // --- Client Actions ---
  socket.on('submit_answer', (text) => {
      const userId = socketToUser[socket.id];
      if (!userId || gameState.status !== 'answering') return;
      if (text.length > 100) return;
      
      gameState.answers[userId] = {
          text: text,
          revealed: false
      };
      
      // Notify stats
      const submitCount = Object.keys(gameState.answers).length;
      const activeUserCount = Object.values(gameState.players).filter(p => !p.isHost && p.active).length;
      
      io.emit('answer_stats', { submitted: submitCount, total: activeUserCount });

      // Check if ALL answered
      if (submitCount >= activeUserCount && activeUserCount > 0) {
          if (gameState.timer) clearTimeout(gameState.timer);
          // Small delay for UX?
          setTimeout(() => {
              startJudgingPhase();
          }, 500);
      }
  });

});

function gameStartRound() {
    // Pick unique questions for Active Non-Host Players
    const activePlayers = Object.values(gameState.players).filter(p => !p.isHost && p.active);
    
    if (activePlayers.length === 0) return;
    
    activePlayers.forEach((p, index) => {
        // Ensure deck has cards
        if (gameState.remainingQuestions.length === 0) {
             console.log("Deck empty, replenishing...");
             gameState.remainingQuestions = shuffle([...questions]);
        }
        
        const q = gameState.remainingQuestions.pop();
        gameState.assignedQuestions[p.userId] = q;
        
        // Send to specific socket
        if (p.socketId) {
            io.to(p.socketId).emit('your_question', q);
        }
    });

    gameState.status = 'answering';
    
    io.emit('new_round_start', {
        duration: gameState.timerDuration,
        targetScore: gameState.targetScore,
        roundInfo: "New Round"
    });

    if (gameState.timer) clearTimeout(gameState.timer);
    gameState.timer = setTimeout(() => {
        startJudgingPhase();
    }, gameState.timerDuration * 1000);
}

function startJudgingPhase() {
    gameState.status = 'judging';
    const submitters = Object.keys(gameState.answers); // these are userIds
    gameState.judgmentQueue = shuffle(submitters);
    gameState.currentJudgeIndex = 0;
    
    io.emit('judging_start', { totalToJudge: gameState.judgmentQueue.length });
    
    // Clear Any Running Timer Logic
    if (gameState.timer) clearTimeout(gameState.timer);

    setTimeout(() => {
        sendCurrentJudgment(null); 
    }, 1000);
}

function sendCurrentJudgment(specificSocket) {
    if (gameState.currentJudgeIndex >= gameState.judgmentQueue.length) return;
    
    const targetUserId = gameState.judgmentQueue[gameState.currentJudgeIndex];
    if (!targetUserId) return;

    const data = {
        question: gameState.assignedQuestions[targetUserId],
        answer: gameState.answers[targetUserId],
        targetId: targetUserId, // Send userId as 'targetId'
        remaining: gameState.judgmentQueue.length - gameState.currentJudgeIndex
    };

    if (specificSocket) {
        specificSocket.emit('judgment_item', data);
    } else {
        io.emit('judgment_item', data);
    }
}

const PORT = 3002;
server.listen(PORT, () => {
    // Also print QR to console for convenience
    const localIP = getLocalExternalIP();
    console.log(`Server running on port ${PORT}`);
    console.log(`Host URL: http://${localIP}:${PORT}/host.html`);
    console.log(`Player URL: http://${localIP}:${PORT}/client.html`);
});
