/**
 * ─────────────────────────────────────────────────────────────────
 *  handTracking.js
 *  Module: Hand Tracking via MediaPipe Hands
 *
 *  Responsibilities:
 *    - Initialize MediaPipe Hands with optimal settings
 *    - Manage webcam video stream via WebRTC
 *    - Process each frame and emit normalized landmark data
 *    - Render hand skeleton on the overlay canvas
 *    - Provide raw landmark positions to other modules
 * ─────────────────────────────────────────────────────────────────
 */

const HandTracker = (() => {
  /* ── Private State ── */
  let _hands       = null;
  let _camera      = null;
  let _videoEl     = null;
  let _overlayCtx  = null;
  let _canvasEl    = null;
  let _onResults   = null;
  let _isRunning   = false;

  /* ── Configuration ── */
  const CONFIG = {
    maxHands:           1,
    modelComplexity:    1,       // 0=lite, 1=full
    minDetectionConf:   0.75,
    minTrackingConf:    0.65,
  };

  /* ── Landmark indices (MediaPipe Hands) ── */
  const LM = {
    WRIST:       0,
    THUMB_CMC:   1, THUMB_MCP: 2, THUMB_IP: 3, THUMB_TIP: 4,
    INDEX_MCP:   5, INDEX_PIP: 6, INDEX_DIP: 7, INDEX_TIP: 8,
    MIDDLE_MCP:  9, MIDDLE_PIP:10, MIDDLE_DIP:11, MIDDLE_TIP:12,
    RING_MCP:   13, RING_PIP:  14, RING_DIP:  15, RING_TIP:  16,
    PINKY_MCP:  17, PINKY_PIP: 18, PINKY_DIP: 19, PINKY_TIP: 20,
  };

  /* ── Skeleton connections ── */
  const CONNECTIONS = [
    [0,1],[1,2],[2,3],[3,4],       // Thumb
    [0,5],[5,6],[6,7],[7,8],       // Index
    [0,9],[9,10],[10,11],[11,12],  // Middle
    [0,13],[13,14],[14,15],[15,16],// Ring
    [0,17],[17,18],[18,19],[19,20],// Pinky
    [5,9],[9,13],[13,17],          // Palm arc
  ];

  /* ── Color config for skeleton ── */
  const SKELETON_COLOR  = 'rgba(0, 220, 255, 0.55)';
  const JOINT_COLOR     = 'rgba(0, 255, 255, 0.75)';
  const TIP_COLOR       = 'rgba(255, 255, 255, 0.9)';
  const TIP_INDICES     = [4, 8, 12, 16, 20];

  /**
   * init
   * Sets up MediaPipe Hands and the Camera utility.
   *
   * @param {HTMLVideoElement}  videoEl   - Hidden <video> element
   * @param {HTMLCanvasElement} canvasEl  - Overlay canvas for skeleton
   * @param {Function}          callback  - Called each frame with landmark data
   */
  async function init(videoEl, canvasEl, callback) {
    _videoEl    = videoEl;
    _canvasEl   = canvasEl;
    _overlayCtx = canvasEl.getContext('2d');
    _onResults  = callback;

    // Initialize MediaPipe Hands
    _hands = new Hands({
      locateFile: (file) =>
        `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
    });

    _hands.setOptions({
      maxNumHands:               CONFIG.maxHands,
      modelComplexity:           CONFIG.modelComplexity,
      minDetectionConfidence:    CONFIG.minDetectionConf,
      minTrackingConfidence:     CONFIG.minTrackingConf,
    });

    _hands.onResults(_handleResults);

    // Start Camera
    _camera = new Camera(videoEl, {
      onFrame: async () => {
        if (_isRunning) {
          await _hands.send({ image: videoEl });
        }
      },
      width:  1280,
      height: 720,
    });

    await _camera.start();
    _isRunning = true;

    console.log('[HandTracker] MediaPipe Hands initialized ✓');
  }

  /**
   * _handleResults
   * Internal callback: processes MediaPipe output each frame.
   */
  function _handleResults(results) {
    // Resize overlay canvas to match its display size
    _syncCanvasSize();

    // Clear skeleton canvas
    _overlayCtx.clearRect(0, 0, _canvasEl.width, _canvasEl.height);

    if (!results.multiHandLandmarks || results.multiHandLandmarks.length === 0) {
      // No hand detected — notify with null
      if (_onResults) _onResults(null);
      return;
    }

    const landmarks = results.multiHandLandmarks[0];

    // Flip X for mirror effect
    const flippedLandmarks = landmarks.map(lm => ({
      x: 1 - lm.x,
      y: lm.y,
      z: lm.z,
    }));

    // Draw skeleton
    _drawSkeleton(flippedLandmarks);

    // Emit data to callback
    if (_onResults) _onResults(flippedLandmarks);
  }

  /**
   * _drawSkeleton
   * Renders the neon hand skeleton onto the overlay canvas.
   */
  function _drawSkeleton(landmarks) {
    const ctx = _overlayCtx;
    const W   = _canvasEl.width;
    const H   = _canvasEl.height;

    const toPixel = (lm) => ({
      x: lm.x * W,
      y: lm.y * H,
    });

    // Draw connections
    ctx.save();
    ctx.lineCap   = 'round';
    ctx.lineJoin  = 'round';
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = SKELETON_COLOR;
    ctx.shadowColor = 'rgba(0,255,255,0.5)';
    ctx.shadowBlur  = 6;

    for (const [a, b] of CONNECTIONS) {
      const pa = toPixel(landmarks[a]);
      const pb = toPixel(landmarks[b]);
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }

    // Draw joints
    for (let i = 0; i < landmarks.length; i++) {
      const p = toPixel(landmarks[i]);
      const isTip = TIP_INDICES.includes(i);

      ctx.beginPath();
      ctx.arc(p.x, p.y, isTip ? 4 : 2.5, 0, Math.PI * 2);
      ctx.fillStyle = isTip ? TIP_COLOR : JOINT_COLOR;
      ctx.shadowBlur = isTip ? 12 : 6;
      ctx.fill();
    }

    ctx.restore();
  }

  /**
   * _syncCanvasSize
   * Ensures canvas resolution matches its CSS display size.
   */
  function _syncCanvasSize() {
    const rect = _canvasEl.getBoundingClientRect();
    if (_canvasEl.width !== rect.width || _canvasEl.height !== rect.height) {
      _canvasEl.width  = rect.width;
      _canvasEl.height = rect.height;
    }
  }

  /**
   * stop
   * Halts the camera and MediaPipe processing.
   */
  function stop() {
    _isRunning = false;
    if (_camera) _camera.stop();
  }

  /* ── Public API ── */
  return {
    init,
    stop,
    LM,               // Landmark index map
    CONNECTIONS,      // Skeleton edges
  };
})();

window.HandTracker = HandTracker;
