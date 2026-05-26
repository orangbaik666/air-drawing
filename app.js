/**
 * ─────────────────────────────────────────────────────────────────
 *  app.js
 *  Module: Application Orchestrator
 *
 *  Responsibilities:
 *    - Boot sequence & animated loading screen
 *    - Webcam permission handling
 *    - Initialize all sub-modules (HandTracker, GestureManager, DrawingEngine)
 *    - Main requestAnimationFrame render loop
 *    - FPS counter
 *    - UI event bindings (buttons, color picker, size slider)
 *    - Keyboard shortcuts (Z=undo, Y=redo, Del=clear)
 *    - Update HUD with gesture state
 * ─────────────────────────────────────────────────────────────────
 */

(async function App() {
  'use strict';

  /* ──────────────────────────────────────────
     1. DOM References
  ────────────────────────────────────────── */
  const $boot          = document.getElementById('boot-screen');
  const $bootBar       = document.getElementById('boot-bar');
  const $bootStatus    = document.getElementById('boot-status');
  const $app           = document.getElementById('app');
  const $webcam        = document.getElementById('webcam');
  const $drawCanvas    = document.getElementById('drawing-canvas');
  const $handCanvas    = document.getElementById('hand-canvas');
  const $gestureBadge  = document.getElementById('gesture-badge');
  const $fpsCounter    = document.getElementById('fps-counter');
  const $strokeCount   = document.getElementById('stroke-count');
  const $permOverlay   = document.getElementById('permission-overlay');
  const $btnGrant      = document.getElementById('btn-grant');
  const $btnUndo       = document.getElementById('btn-undo');
  const $btnRedo       = document.getElementById('btn-redo');
  const $btnClear      = document.getElementById('btn-clear');
  const $brushSize     = document.getElementById('brush-size');
  const $brushSizeVal  = document.getElementById('brush-size-val');

  /* ──────────────────────────────────────────
     2. State
  ────────────────────────────────────────── */
  let _isInitialized   = false;
  let _rafId           = null;
  let _lastGesture     = null;

  // FPS tracking
  let _fpsFrames       = 0;
  let _fpsLastTime     = performance.now();
  let _fpsDisplay      = 0;

  /* ──────────────────────────────────────────
     3. Boot Sequence
  ────────────────────────────────────────── */
  const BOOT_STEPS = [
    [10,  'LOADING NEURAL WEIGHTS...'],
    [25,  'CALIBRATING GESTURE ENGINE...'],
    [45,  'INITIALIZING MEDIAPIPE HANDS...'],
    [60,  'SETTING UP CANVAS RENDERER...'],
    [80,  'REQUESTING WEBCAM ACCESS...'],
    [95,  'WARMING UP TRACKING PIPELINE...'],
    [100, 'SYSTEM READY.'],
  ];

  async function runBootSequence() {
    for (const [pct, msg] of BOOT_STEPS) {
      $bootBar.style.width    = pct + '%';
      $bootStatus.textContent = msg;
      await _sleep(280 + Math.random() * 200);
    }
    await _sleep(400);
  }

  async function _sleep(ms) {
    return new Promise(r => setTimeout(r, ms));
  }

  /* ──────────────────────────────────────────
     4. WebRTC Camera Permission
  ────────────────────────────────────────── */
  async function requestCameraPermission() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width:       { ideal: 1280 },
          height:      { ideal: 720 },
          frameRate:   { ideal: 60, min: 30 },
          facingMode:  'user',
        },
        audio: false,
      });
      // Stop stream — MediaPipe Camera will manage it
      stream.getTracks().forEach(t => t.stop());
      return true;
    } catch (err) {
      console.warn('[App] Camera permission denied:', err);
      return false;
    }
  }

  /* ──────────────────────────────────────────
     5. Initialize All Modules
  ────────────────────────────────────────── */
  async function initModules() {
    // Init drawing engine first (no async)
    DrawingEngine.init($drawCanvas);

    // Hand tracking callback: runs each frame MediaPipe completes
    function onHandFrame(landmarks) {
      const gestureState = GestureManager.update(landmarks);
      DrawingEngine.processGestureState(gestureState);
      _updateHUD(gestureState);
    }

    // Init hand tracker (sets up MediaPipe + camera)
    await HandTracker.init($webcam, $handCanvas, onHandFrame);
  }

  /* ──────────────────────────────────────────
     6. Main Render Loop
     Called via requestAnimationFrame.
     Renders DrawingEngine canvas each frame.
  ────────────────────────────────────────── */
  function renderLoop(now) {
    _rafId = requestAnimationFrame(renderLoop);

    // Render drawing canvas
    DrawingEngine.render();

    // FPS counter (update every 500ms)
    _fpsFrames++;
    if (now - _fpsLastTime >= 500) {
      _fpsDisplay  = Math.round(_fpsFrames * 1000 / (now - _fpsLastTime));
      _fpsFrames   = 0;
      _fpsLastTime = now;
      $fpsCounter.textContent = String(_fpsDisplay).padStart(2, '0') + ' FPS';
      $fpsCounter.style.color = _fpsDisplay >= 45 ? '#00FF88'
                              : _fpsDisplay >= 25 ? '#FFAA00' : '#FF4400';
    }

    // Stroke count
    $strokeCount.textContent = DrawingEngine.getStrokeCount() + ' STROKES';
  }

  /* ──────────────────────────────────────────
     7. HUD Updates
  ────────────────────────────────────────── */
  function _updateHUD({ gesture }) {
    if (gesture === _lastGesture) return;
    _lastGesture = gesture;

    $gestureBadge.className = 'gesture-badge';
    switch (gesture) {
      case GestureManager.GESTURE.DRAWING:
        $gestureBadge.classList.add('drawing');
        $gestureBadge.textContent = '✦ DRAWING';
        break;
      case GestureManager.GESTURE.PINCH:
        $gestureBadge.classList.add('pinch');
        $gestureBadge.textContent = '✦ MOVE';
        break;
      default:
        $gestureBadge.classList.add('idle');
        $gestureBadge.textContent = 'IDLE';
    }
  }

  /* ──────────────────────────────────────────
     8. UI Event Bindings
  ────────────────────────────────────────── */
  function bindUI() {
    // Color swatches
    document.querySelectorAll('.color-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.color-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        DrawingEngine.setBrushColor(btn.dataset.color);
      });
    });

    // Brush size slider
    $brushSize.addEventListener('input', (e) => {
      const v = parseInt(e.target.value, 10);
      $brushSizeVal.textContent = v;
      DrawingEngine.setBrushSize(v);
    });

    // Undo / Redo / Clear buttons
    $btnUndo.addEventListener('click',  () => DrawingEngine.undo());
    $btnRedo.addEventListener('click',  () => DrawingEngine.redo());
    $btnClear.addEventListener('click', () => {
      if (confirm('Clear all strokes?')) DrawingEngine.clear();
    });

    // Camera permission button (fallback)
    $btnGrant.addEventListener('click', async () => {
      const granted = await requestCameraPermission();
      if (granted) {
        $permOverlay.classList.add('hidden');
        await initModules();
        _isInitialized = true;
      } else {
        alert('Camera access is required for gesture detection.');
      }
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      if (e.key === 'z' || e.key === 'Z') DrawingEngine.undo();
      if (e.key === 'y' || e.key === 'Y') DrawingEngine.redo();
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (confirm('Clear all strokes?')) DrawingEngine.clear();
      }
    });

    // Canvas resize handling
    window.addEventListener('resize', _onResize);
  }

  function _onResize() {
    // Hand canvas must stay in sync with wrapper
    const rect = $handCanvas.parentElement.getBoundingClientRect();
    $handCanvas.width  = rect.width;
    $handCanvas.height = rect.height;
  }

  /* ──────────────────────────────────────────
     9. App Entry Point
  ────────────────────────────────────────── */
  async function main() {
    // Run animated boot screen
    await runBootSequence();

    // Transition: hide boot, show app
    $boot.classList.add('fade-out');
    await _sleep(800);
    $boot.style.display = 'none';
    $app.classList.remove('hidden');

    // Bind all UI events
    bindUI();

    // Start render loop immediately (canvas will be empty until tracking starts)
    requestAnimationFrame(renderLoop);

    // Request camera & initialize tracking
    const cameraGranted = await requestCameraPermission();

    if (!cameraGranted) {
      // Show permission overlay as fallback
      $permOverlay.classList.remove('hidden');
      return;
    }

    await initModules();
    _isInitialized = true;

    console.log('[App] Air Drawing Board ready ✓');
  }

  // Kick it off
  main().catch(err => {
    console.error('[App] Startup error:', err);
    $bootStatus.textContent = 'ERROR: ' + err.message;
    $bootStatus.style.color = '#FF4400';
  });

})();
