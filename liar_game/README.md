# Liar Game (Party Web App)

A real-time, interactive party game built with Node.js and Socket.io, designed for a Host (TV/Screen) and multiple Clients (Mobile Phones).

## 🎮 Game Overview

Players are assigned a role: **Citizen** or **Liar**.
*   **Citizens** receive a specific word (e.g., "Elephant" in "Animals").
*   **The Liar** receives *no word* but knows the category.
*   Goal (Citizens): Identify the Liar.
*   Goal (Liar): Blend in and guess the word.

## ✨ Key Features

### 📡 Real-time Synchronization
*   **QR Code Join**: Host screen generates a dynamic QR code for easy mobile entry.
*   **Live Voting**: Host sees a real-time bar graph of votes as players submit them.
*   **State Management**: All clients automatically switch screens based on the Host's game phase.

### 🗳️ Advanced Voting & Logic
*   **Tie-Breaker (Revote)**: If the top vote is tied, the game automatically enters a "Revote" phase, restricting choices to only the tied candidates.
*   **Two-Step Voting (Client)**: Players select a target and must explicitly click "SUBMIT VOTE" to confirm. Votes can be changed before submission (and updated after).
*   **Kill vs. Save**: The Host has the ultimate decision power on the most voted player:
    *   **EXECUTE**: Reveal the player's identity (Liar or Citizen).
    *   **SAVE**: Skip execution and immediately start the next round (useful for "One More Chance" house rules).

### 🛠️ User Experience
*   **Nickname Change**: Players can change their nickname in the lobby.
*   **Secret Check**: Host can discreetly check the current word and the Liar's identity at any time.
*   **Role Security**: Role cards on client devices are hidden by default and only revealed on click/tap to prevent screen peeking.

## 🔄 Game Flow (Phases)

1.  **LOBBY**: Players join via QR code. Host controls BGM and settings.
2.  **ASSIGNMENT**: Roles are distributed. Players check their secret word.
3.  **EXPLANATION**: Players type a short description of their word. Host displays these on the big screen.
4.  **DISCUSSION**: A timer runs while players debate. Instructions and previous explanations are visible.
5.  **VOTING**: Players vote for the suspected Liar. Host views live results.
6.  **RESULT (Verification)**:
    *   The most voted player is presented.
    *   **If Tie**: Back to **Revote**.
    *   **Host Action**: Choose to **EXECUTE** or **SAVE**.
7.  **RESULT (Outcome)**:
    *   **If Skipped (Savings)**: Game proceeds to the next round immediately.
    *   **If Executed**: Player's role is revealed.
        *   If **Liar Caught**: Game Over (Citizens Win).
        *   If **Innocent**: Option to reveal the Real Liar.
8.  **FINAL**: The Secret Word and Real Liar are revealed. Host can return to Lobby.

## 💻 Technical Stack

*   **Backend**: Node.js, Express
*   **Communication**: Socket.io (WebSockets)
*   **Frontend**: HTML5, Vanilla JS, CSS3
*   **Utils**: `qrcode` (NPM) for joining.

## 🚀 How to Run

```bash
# Install dependencies
npm install

# Start the server
npm start
```
*   **Host URL**: `http://localhost:3001/host.html`
*   **Client URL**: `http://localhost:3001/client.html` (or via QR Code)
