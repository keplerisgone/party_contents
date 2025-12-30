const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const multer = require('multer');
const sharp = require('sharp');
const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');
const { v4: uuidv4 } = require('uuid');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const morgan = require('morgan');
const os = require('os');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

const PORT = 3000;
const UPLOAD_DIR = path.join(__dirname, 'uploads');
const PUBLIC_DIR = path.join(__dirname, 'public');

// --- Configuration ---

// Standardize coordinates to 0-100% (0-100)
const GRID_SIZE = 100;

// State to track placed images (for collision avoidance logic)
// Each item: { id, x, y, width, height, rotation, zIndex }
const placedImages = [];
let zIndexCounter = 1;

// Ensure directories exist
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR);

// --- Middleware ---
app.use(cors());
app.use(morgan('dev'));
app.use(express.static(PUBLIC_DIR));
app.use('/uploads', express.static(UPLOAD_DIR));

// Rate limiting for uploads
const uploadLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100, // Limit each IP to 100 requests per windowMs
    message: 'Too many uploads from this IP, please try again later.'
});
app.use('/upload', uploadLimiter);

// File Upload Config
const storage = multer.memoryStorage(); // Process in memory with Sharp first
const upload = multer({
    storage: storage,
    limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
    fileFilter: (req, file, cb) => {
        const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
        if (allowedTypes.includes(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error('Invalid file type. Only JPEG, PNG, WEBP, and GIF are allowed.'));
        }
    }
});

// --- Helper Functions ---

function getLocalIp() {
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                return iface.address;
            }
        }
    }
    return 'localhost';
}

function calculateRationalPosition() {
    // Strategy: Gaussian-like distribution centered at 50,50
    // But ensure not TOO close to existing ones if possible.

    const maxAttempts = 10;
    let bestCandidate = null;
    let maxMinDist = -1;

    for (let i = 0; i < maxAttempts; i++) {
        // Generate random coordinate with bias towards center
        // Box-Muller transform for normal distribution
        const u = 1 - Math.random(); 
        const v = Math.random();
        const z = Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
        
        // Standard deviation spread. 
        // 50 is center. width is 100.
        // Let's us s.d = 15. So 99% fall within +/- 45 (5 to 95)
        let x = 50 + z * 15;
        let y = 50 + (Math.sqrt(-2.0 * Math.log(1 - Math.random())) * Math.cos(2.0 * Math.PI * Math.random())) * 15;

        // Clamp to 10-90 to avoid edges
        x = Math.max(10, Math.min(90, x));
        y = Math.max(10, Math.min(90, y));

        // Calculate overlap/distance with existing
        let minDist = 1000;
        if (placedImages.length === 0) {
            minDist = 100; // First image, good to go
        } else {
            for (const img of placedImages) {
                const d = Math.sqrt(Math.pow(img.x - x, 2) + Math.pow(img.y - y, 2));
                if (d < minDist) minDist = d;
            }
        }

        if (minDist > maxMinDist) {
            maxMinDist = minDist;
            bestCandidate = { x, y };
        }
    }


    // Restore rotation as requested (-15 to 15 degrees)
    const rotation = (Math.random() * 30) - 15;

    return {
        x: bestCandidate.x,
        y: bestCandidate.y,
        rotation
    };
}

// --- Routes ---

app.post('/upload', upload.single('photo'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'No file uploaded' });
        }

        const filename = `${Date.now()}-${uuidv4()}.webp`;
        const filepath = path.join(UPLOAD_DIR, filename);

        // Process image
        await sharp(req.file.buffer)
            .resize({ width: 800, withoutEnlargement: true }) // Reasonable max width
            .rotate() // Auto-rotate based on EXIF
            .webp({ quality: 80 })
            .withMetadata(false) // Strip metadata
            .toFile(filepath);

        // Calculate position
        const pos = calculateRationalPosition();
        
        const imageData = {
            id: uuidv4(),
            src: `/uploads/${filename}`,
            x: pos.x,
            y: pos.y,
            rotation: pos.rotation,
            zIndex: zIndexCounter++
        };

        placedImages.push(imageData);
        // Keep memory clean - maybe limit to last 100?
        if (placedImages.length > 200) placedImages.shift();

        // Broadcast
        io.emit('new_image', imageData);

        res.json({ success: true, data: imageData });

    } catch (err) {
        console.error("Upload error:", err);
        res.status(500).json({ error: 'Processing failed' });
    }
});

app.get('/api/history', (req, res) => {
    // Send recent images for a newly connected client
    res.json(placedImages);
});

// --- Socket.io ---
const WALL_PASSWORD = "1234"; // Simple password for demo

io.on('connection', (socket) => {
    console.log('Client connected:', socket.id);

    // Handle Move
    socket.on('move_image', (data) => {
        // data: { id, x, y, password }
        if (data.password !== WALL_PASSWORD) {
            console.log("Unauthorized move attempt");
            return;
        }

        const img = placedImages.find(img => img.id === data.id);
        if (img) {
            img.x = data.x;
            img.y = data.y;
            // Broadcast to all clients (including sender, to confirm)
            io.emit('image_moved', { id: data.id, x: data.x, y: data.y });
        }
    });

    // Handle Delete
    socket.on('delete_image', (data) => {
        // data: { id, password } (Changed signature to object)
        if (data.password !== WALL_PASSWORD) {
            console.log("Unauthorized delete attempt");
            return;
        }

        const id = data.id;
        const index = placedImages.findIndex(img => img.id === id);
        if (index !== -1) {
            const img = placedImages[index];
            placedImages.splice(index, 1);
            
            // Optional: Delete file logic could go here, but for safety in this demo we just remove record
            // If we want to really delete:
            const filePath = path.join(__dirname, img.src); // img.src starts with /uploads/
             if (fs.existsSync(filePath)) {
                 fs.unlink(filePath, (err) => {
                     if (err) console.error("Failed to delete file:", err);
                 });
             }

            io.emit('image_deleted', id);
        }
    });
});

// --- Start Server ---
const localIp = getLocalIp();
const url = `http://${localIp}:${PORT}`;

server.listen(PORT, '0.0.0.0', async () => {
    console.log(`Server running at ${url}`);
    
    // Generate QR Code for terminal
    console.log("Scan this code to access:");
    const qrString = await QRCode.toString(url, { type: 'terminal' });
    console.log(qrString);
});
