/**
 * ─────────────────────────────────────────────────────────────────
 *  gestureManager.js
 *  Module: Gesture Classification & State Machine
 *
 *  Responsibilities:
 *    - Receive raw landmarks from HandTracker each frame
 *    - Classify gesture into: IDLE | DRAWING | PINCH
 *    - Apply hysteresis (debounce) to prevent mode flickering
 *    - Expose current gesture state + smoothed tip position
 *    - Compute pinch center for MOVE mode
 *    - Apply exponential moving average (EMA) smoothing
 * ─────────────────────────────────────────────────────────────────
 */

const GestureManager = (() => {
  /* ── Gesture Types ── */
  const GESTURE = {
    IDLE:    'IDLE',
    DRAWING: 'DRAWING',
    PINCH:   'PINCH',
  };

  /* ── State ── */
  let _currentGesture  = GESTURE.IDLE;
  let _prevGesture     = GESTURE.IDLE;
  let _gestureFrames   = 0;      // Frames current gesture has held
  const GESTURE_DEBOUNCE = 4;   // Must hold gesture for N frames to switch

  /* ── Smoothed positions (EMA) ── */
  let _smoothedTip   = null;     // { x, y } — index fingertip
  let _smoothedPinch = null;     // { x, y } — pinch center

  /* ── EMA alpha (0 = max smooth, 1 = no smooth) ── */
  const ALPHA_TIP   = 0.38;
  const ALPHA_PINCH = 0.35;

  /* ── Thresholds ── */
  const PINCH_THRESHOLD = 0.072;   // Normalized distance thumb<->index = pinch
  const EXTEND_THRESHOLD = 0.045;  // Min extension to consider a finger "up"

  /**
   * update
   * Main entry point. Called each frame with latest landmarks.
   *
   * @param {Array|null} landmarks  - 21 normalized {x,y,z} points, or null
   * @returns {{ gesture, tipPos, pinchPos, landmarks }}
   */
  function update(landmarks) {
    if (!landmarks) {
      _reset();
      return _state(null);
    }

    const gesture = _classify(landmarks);
    _updateDebounce(gesture);

    // Update smoothed positions
    _updateSmoothedPositions(landmarks);

    return _state(landmarks);
  }

  /**
   * _classify
   * Analyzes landmark geometry to determine raw gesture.
   */
  function _classify(lm) {
    const thumbTip  = lm[4];
    const indexTip  = lm[8];

    // ── Pinch check (highest priority) ──
    const pinchDist = _dist(thumbTip, indexTip);
    if (pinchDist < PINCH_THRESHOLD) {
      return GESTURE.PINCH;
    }

    // ── Finger extension check ──
    const indexUp  = _isFingerExtended(lm, 5, 6, 7, 8);
    const middleUp = _isFingerExtended(lm, 9, 10, 11, 12);
    const ringUp   = _isFingerExtended(lm, 13, 14, 15, 16);
    const pinkyUp  = _isFingerExtended(lm, 17, 18, 19, 20);

    // ── Drawing: ONLY index finger extended, rest closed ──
    if (indexUp && !middleUp && !ringUp && !pinkyUp) {
      return GESTURE.DRAWING;
    }

    return GESTURE.IDLE;
  }

  /**
   * _isFingerExtended
   * Checks if a finger is extended by comparing tip Y to PIP Y.
   * Works in normalized image coordinates (Y increases downward).
   *
   * @param {Array}  lm        - Landmarks
   * @param {number} mcp       - Metacarpal index
   * @param {number} pip       - Proximal interphalangeal
   * @param {number} dip       - Distal interphalangeal
   * @param {number} tip       - Fingertip
   */
  function _isFingerExtended(lm, mcp, pip, dip, tip) {
    // Finger is extended when tip is above (lower Y) than pip by threshold
    const tipY  = lm[tip].y;
    const pipY  = lm[pip].y;
    const mcpY  = lm[mcp].y;

    // Extension: tip should be significantly higher than PIP
    return (pipY - tipY) > EXTEND_THRESHOLD || (mcpY - tipY) > EXTEND_THRESHOLD * 2;
  }

  /**
   * _updateDebounce
   * Hysteresis: prevents rapid gesture switching by requiring
   * a gesture to hold for GESTURE_DEBOUNCE consecutive frames.
   */
  function _updateDebounce(rawGesture) {
    if (rawGesture === _prevGesture) {
      _gestureFrames++;
    } else {
      _gestureFrames = 0;
      _prevGesture   = rawGesture;
    }

    if (_gestureFrames >= GESTURE_DEBOUNCE) {
      _currentGesture = rawGesture;
    }
  }

  /**
   * _updateSmoothedPositions
   * Applies EMA to tip and pinch positions.
   * EMA: new = alpha * raw + (1 - alpha) * previous
   */
  function _updateSmoothedPositions(lm) {
    // Index fingertip (landmark 8) in canvas-relative coords
    const rawTip = { x: lm[8].x, y: lm[8].y };
    if (!_smoothedTip) {
      _smoothedTip = { ...rawTip };
    } else {
      _smoothedTip.x = ALPHA_TIP * rawTip.x + (1 - ALPHA_TIP) * _smoothedTip.x;
      _smoothedTip.y = ALPHA_TIP * rawTip.y + (1 - ALPHA_TIP) * _smoothedTip.y;
    }

    // Pinch center = midpoint of thumb tip (4) and index tip (8)
    const rawPinch = {
      x: (lm[4].x + lm[8].x) / 2,
      y: (lm[4].y + lm[8].y) / 2,
    };
    if (!_smoothedPinch) {
      _smoothedPinch = { ...rawPinch };
    } else {
      _smoothedPinch.x = ALPHA_PINCH * rawPinch.x + (1 - ALPHA_PINCH) * _smoothedPinch.x;
      _smoothedPinch.y = ALPHA_PINCH * rawPinch.y + (1 - ALPHA_PINCH) * _smoothedPinch.y;
    }
  }

  /**
   * _dist
   * Euclidean distance between two normalized landmarks.
   */
  function _dist(a, b) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  /**
   * _reset
   * Clear state when no hand is detected.
   */
  function _reset() {
    _currentGesture = GESTURE.IDLE;
    _prevGesture    = GESTURE.IDLE;
    _gestureFrames  = 0;
    // Keep smoothed positions — they'll be stale but won't cause errors
  }

  /**
   * _state
   * Returns a standardized snapshot of current gesture state.
   */
  function _state(landmarks) {
    return {
      gesture:   _currentGesture,
      tipPos:    _smoothedTip    ? { ..._smoothedTip }    : null,
      pinchPos:  _smoothedPinch  ? { ..._smoothedPinch }  : null,
      landmarks,
      isDrawing: _currentGesture === GESTURE.DRAWING,
      isPinch:   _currentGesture === GESTURE.PINCH,
      isIdle:    _currentGesture === GESTURE.IDLE,
    };
  }

  /**
   * getGesture
   * Returns current gesture string.
   */
  function getGesture() {
    return _currentGesture;
  }

  /* ── Public API ── */
  return {
    update,
    getGesture,
    GESTURE,
  };
})();

window.GestureManager = GestureManager;
