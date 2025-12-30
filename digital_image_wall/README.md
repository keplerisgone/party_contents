Digital Mood Board - Walkthrough
The Digital Mood Board is a real-time, interactive photo wall.

# 🚀 How to Run
Start the server:
```
cd /Users/zlzonpower/Documents/20_Project/21_Active/party_contents/digital_image_wall
npm start
```
Access the application:

- Main Wall (for Projector): Open http://localhost:3000/wall.html on the large screen.
- Upload Page (for Guests): Open http://localhost:3000 (or the IP address shown in terminal) on mobile devices.

# ✨ Features
## 1. Photo Upload
Guests can scan the QR code on the wall to access the upload page.

Photos are automatically resized and optimized.

Auto-Rotation: Vertical photos (e.g., from iPhones) are automatically corrected to display upright using EXIF data.
## 2. Interactive Wall
The Main Wall is now fully interactive for the host:


Select: Click any image to select it. A menu will appear.

Move: Click "Move" in the menu, then drag the image to a new location. Click again to drop it. The new position is saved instantly for everyone.

Delete: Click "Delete" in the menu to permanently remove an image from the wall.
## 3. Security (Admin Mode)
Locked by Default: Guests cannot move or delete images.

To Unlock: Click the Lock Icon in the bottom-left corner and enter the password (default: 1234).

Once unlocked, you can perform Move/Delete actions.
## 4. Real-time Sync
All actions (Upload, Move, Delete) are broadcast in real-time. If you have multiple screens showing the wall, they will all stay in sync.
> ⚠️ Notes
> Port: The server runs on port 3000. Ensure this port is free.
> Network: Guests must be on the same Wi-Fi network as the server to access the upload page via IP.
