# ✦ AIR DRAWING BOARD
### Gesture-Controlled Canvas — Computer Vision Web App

> Draw in mid-air using only your hand. No mouse. No touch. Just gestures.

---

## 🏗 Project Structure

```
air-drawing-board/
├── index.html          ← Entry point, HTML structure, CDN imports
├── style.css           ← Cyberpunk dark theme, HUD, animations
├── app.js              ← Orchestrator: boot, render loop, UI events
├── handTracking.js     ← MediaPipe Hands init, skeleton rendering
├── gestureManager.js   ← Gesture classification (DRAW/PINCH/IDLE)
├── drawingEngine.js    ← Canvas rendering, stroke mgmt, undo/redo
└── README.md           ← This file
```

---

## 🚀 Running the Project

### Option A: VS Code Live Server (Recommended)

1. Install the **Live Server** extension in VS Code
2. Right-click `index.html` → **Open with Live Server**
3. App opens at `http://127.0.0.1:5500`

### Option B: Python HTTP Server

```bash
cd air-drawing-board
python3 -m http.server 8080
# Open http://localhost:8080
```

### Option C: Node.js HTTP Server

```bash
npm install -g serve
cd air-drawing-board
serve .
# Open http://localhost:3000
```

> ⚠️ **Important**: Must be served over HTTP/HTTPS — `file://` protocol blocks WebRTC camera access.

---

## 📦 Dependencies

All dependencies are loaded via CDN — **no npm install required**.

| Package | Version | Purpose |
|---|---|---|
| `@mediapipe/hands` | latest | Hand landmark detection |
| `@mediapipe/camera_utils` | latest | Webcam access wrapper |
| `@mediapipe/drawing_utils` | latest | (Utility, optionally used) |

CDN source: `cdn.jsdelivr.net/npm/@mediapipe/...`

> MediaPipe WASM files are loaded lazily. First load may take 3–5s to download the ML model (~8MB).

---

## 🎯 Gesture Logic Explained

### Landmark System
MediaPipe Hands detects **21 landmarks** per hand in normalized (0.0–1.0) coordinates. Key indices used:

```
 0 = WRIST
 4 = THUMB_TIP
 8 = INDEX_TIP    ← Drawing cursor
 5 = INDEX_MCP    ← Base of index
 6 = INDEX_PIP    ← Joint of index
12 = MIDDLE_TIP
16 = RING_TIP
20 = PINKY_TIP
```

### DRAWING Mode (☝)
**Trigger**: Index finger extended, all others closed
```
Detection logic:
  indexUp  = tip.y < pip.y by threshold  → true
  middleUp = false
  ringUp   = false
  pinkyUp  = false
  → GESTURE.DRAWING
```
The smoothed INDEX_TIP position is used as the brush cursor.

### PINCH / MOVE Mode (🤏)
**Trigger**: Distance between THUMB_TIP and INDEX_TIP < 0.072 (normalized)
```
pinchDist = euclidean(lm[4], lm[8])
if (pinchDist < 0.072) → GESTURE.PINCH
```
The midpoint between thumb and index becomes the drag handle.
Collision detection (hit radius 40px) picks the nearest stroke.

### IDLE Mode (✋)
Any other configuration — no drawing or moving occurs.

### Hysteresis (Anti-flicker)
Each gesture must be held for **4 consecutive frames** before the mode switches. This prevents flickering between modes during transitions.

---

## 🖌 Drawing Engine Architecture

### Stroke Data Structure
```js
class Stroke {
  id:     string    // Unique ID
  color:  string    // Hex color
  size:   number    // Brush radius in pixels
  points: [{x,y}]  // Canvas pixel coordinates
}
```

### Smooth Line Rendering
Lines use **quadratic Bezier midpoint smoothing**:
```
for each point[i]:
  midX = (point[i].x + point[i+1].x) / 2
  midY = (point[i].y + point[i+1].y) / 2
  ctx.quadraticCurveTo(point[i].x, point[i].y, midX, midY)
```
This creates smooth curves without explicit spline math.

### Neon Glow Effect
Each stroke renders in **3 passes**:
1. **Outer glow**: wide blur, 25% opacity, 3.5x line width
2. **Mid glow**: medium blur, 45% opacity, 2x line width
3. **Core line**: no blur, 100% opacity, base width

### EMA Smoothing
Position smoothing uses exponential moving average:
```
smooth.x = α × raw.x + (1 − α) × smooth.x
```
- Tip alpha: `0.38` (moderate response, low jitter)
- Pinch alpha: `0.35` (slightly smoother for dragging)

---

## ⚡ Performance Optimizations

| Technique | Implementation |
|---|---|
| MediaPipe tracking | Runs async alongside RAF loop |
| Canvas clear strategy | `clearRect` only (no full reset) |
| Point deduplication | Skip point if moved < 2px from last |
| Hysteresis | 4-frame debounce prevents mode churn |
| Canvas layer separation | Hand skeleton on separate canvas |
| EMA smoothing | Reduces landmark jitter before rendering |
| `will-change: transform` | Hint to GPU for canvas compositing |

---

## 🌐 Deploy to Vercel

```bash
# Install Vercel CLI
npm i -g vercel

# From project directory
cd air-drawing-board
vercel

# Follow prompts:
# - Framework: Other
# - Root: ./
# - Build command: (leave empty)
# - Output directory: ./
```

After deploy, your app will be at `https://your-project.vercel.app`

### vercel.json (optional, for HTTPS headers)
```json
{
  "headers": [
    {
      "source": "/(.*)",
      "headers": [
        { "key": "Cross-Origin-Embedder-Policy", "value": "require-corp" },
        { "key": "Cross-Origin-Opener-Policy", "value": "same-origin" }
      ]
    }
  ]
}
```

---

## 🌐 Deploy to Netlify

1. Go to [netlify.com](https://netlify.com)
2. Drag & drop the `air-drawing-board/` folder onto the deploy zone
3. Done! Get instant HTTPS URL.

Or via CLI:
```bash
npm i -g netlify-cli
cd air-drawing-board
netlify deploy --prod --dir=.
```

---

## 🔑 Keyboard Shortcuts

| Key | Action |
|---|---|
| `Z` | Undo last stroke |
| `Y` | Redo undone stroke |
| `Delete` / `Backspace` | Clear canvas (with confirm) |

---

## 🛡 Privacy

- **No video is recorded** or uploaded
- All ML inference runs **100% locally** in your browser via WebAssembly
- MediaPipe model is loaded from CDN once and cached by browser
- No backend, no server-side processing

---

## 🐛 Troubleshooting

**Camera not starting?**
- Must be served over `http://localhost` or `https://` (not `file://`)
- Check browser permissions: Settings → Privacy → Camera

**High latency?**
- Lower `modelComplexity` from `1` to `0` in `handTracking.js`
- Reduce webcam resolution to 640×480

**Gestures not detected?**
- Ensure good lighting — MediaPipe performs best with even, front-facing light
- Keep hand 40–70cm from camera
- Increase `minDetectionConfidence` threshold slightly if false positives

**Lines are jagged?**
- Try increasing EMA alpha values slightly (closer to 0.5) in `gestureManager.js`
- Or reduce `ALPHA_TIP` if the brush feels too laggy

---

## 📄 License

MIT — use freely in personal and commercial projects.
