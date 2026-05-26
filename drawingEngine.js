/**
 * ─────────────────────────────────────────────────────────────────
 *  drawingEngine.js
 *  Module: Canvas Drawing, Stroke Management, Undo/Redo
 *  + Spark Particle System (metal-on-metal friction effect)
 *
 *  Responsibilities:
 *    - Maintain a list of Stroke objects (each with coordinate array)
 *    - Handle drawing mode: append points to active stroke
 *    - Handle pinch/move mode: select & translate strokes
 *    - Render all strokes with neon glow effect
 *    - Provide undo / redo / clear operations
 *    - Smooth interpolation via quadratic Bezier rendering
 *    - Collision detection: pick stroke near pinch point
 *    - Spark particle system: emits sparks while drawing
 * ─────────────────────────────────────────────────────────────────
 */

const DrawingEngine = (() => {
  /* ── Canvas / Context ── */
  let _canvas  = null;
  let _ctx     = null;

  /* ── Stroke Storage ── */
  let _strokes       = [];   // Array of Stroke objects (committed)
  let _activeStroke  = null; // Stroke currently being drawn
  let _redoStack     = [];   // Undone strokes (redo buffer)

  /* ── Pinch/Move State ── */
  let _selectedStroke  = null;  // Stroke being moved
  let _pinchStartPos   = null;  // Where pinch began (normalized)
  let _strokeStartCopy = null;  // Deep copy of stroke points at pinch start

  /* ── Brush Settings ── */
  let _brushColor  = '#00FFFF';
  let _brushSize   = 3;

  /* ── Render State ── */
  let _lastPinchPos = null;

  /* ── Spark Particles ── */
  let _sparks = []; // Active spark particle array

  // Spark color variants — bright hot-metal tones
  const SPARK_COLORS = [
    '#FFFFFF',  // white hot core
    '#FFFFA0',  // yellow-white
    '#FFD700',  // gold
    '#FFA500',  // orange
  ];

  /**
   * Stroke
   * Data structure for a single drawn stroke.
   */
  class Stroke {
    constructor(color, size) {
      this.id      = Date.now() + Math.random();
      this.color   = color;
      this.size    = size;
      this.points  = [];  // Array of {x, y} in canvas pixels
    }

    addPoint(x, y) {
      this.points.push({ x, y });
    }

    translate(dx, dy) {
      for (const p of this.points) {
        p.x += dx;
        p.y += dy;
      }
    }

    getBounds() {
      if (!this.points.length) return null;
      let minX = Infinity, minY = Infinity;
      let maxX = -Infinity, maxY = -Infinity;
      for (const p of this.points) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      return { minX, minY, maxX, maxY };
    }

    distanceTo(px, py) {
      let minDist = Infinity;
      for (let i = 0; i < this.points.length - 1; i++) {
        const d = _pointToSegmentDist(
          px, py,
          this.points[i].x, this.points[i].y,
          this.points[i + 1].x, this.points[i + 1].y,
        );
        if (d < minDist) minDist = d;
      }
      if (this.points.length === 1) {
        const dx = px - this.points[0].x;
        const dy = py - this.points[0].y;
        minDist = Math.sqrt(dx * dx + dy * dy);
      }
      return minDist;
    }

    clone() {
      const s = new Stroke(this.color, this.size);
      s.id     = this.id;
      s.points = this.points.map(p => ({ ...p }));
      return s;
    }
  }

  /* ─────────────────────────────────────────
     SPARK PARTICLE SYSTEM
  ───────────────────────────────────────── */

  /**
   * _emitSparks
   * Spawns a burst of spark particles at (x, y).
   * Velocity is biased in the direction of travel (dx, dy)
   * so sparks fly "forward" like friction sparks.
   *
   * @param {number} x        - Pixel X origin
   * @param {number} y        - Pixel Y origin
   * @param {number} dx       - Movement delta X (for directional bias)
   * @param {number} dy       - Movement delta Y
   * @param {string} baseColor - Brush color (used to tint sparks)
   */
  function _emitSparks(x, y, dx, dy, baseColor) {
    // Scale spark count by how fast hand is moving
    const speed    = Math.sqrt(dx * dx + dy * dy);
    const count    = Math.floor(3 + speed * 0.5 + Math.random() * 5);
    const moveAngle = Math.atan2(dy, dx);

    for (let i = 0; i < count; i++) {
      // Spread angle: mostly forward, some sideways scatter
      const spread     = (Math.random() - 0.5) * Math.PI * 1.4;
      const angle      = moveAngle + spread;
      const spd        = 1.2 + Math.random() * 5.5;

      // Mix between brush color and hot-white spark colors
      const useBrushColor = Math.random() < 0.35;
      const color = useBrushColor
        ? baseColor
        : SPARK_COLORS[Math.floor(Math.random() * SPARK_COLORS.length)];

      _sparks.push({
        x,
        y,
        vx:    Math.cos(angle) * spd,
        vy:    Math.sin(angle) * spd - Math.random() * 1.5, // slight upward kick
        life:  1.0,
        decay: 0.045 + Math.random() * 0.07,   // how fast it fades
        size:  0.6 + Math.random() * 2.2,       // particle radius
        color,
        trail: [],                               // stores last N positions for streak
      });
    }

    // Occasional large "ember" spark — slower, lives longer
    if (Math.random() < 0.25) {
      const angle = moveAngle + (Math.random() - 0.5) * Math.PI;
      _sparks.push({
        x,
        y,
        vx:    Math.cos(angle) * (0.8 + Math.random() * 2),
        vy:    Math.sin(angle) * (0.8 + Math.random() * 2) - 2,
        life:  1.0,
        decay: 0.025 + Math.random() * 0.03,
        size:  2.5 + Math.random() * 2,
        color: '#FFFFA0',
        trail: [],
        isEmber: true,
      });
    }
  }

  /**
   * _updateAndDrawSparks
   * Each frame: update physics for all sparks, draw them, cull dead ones.
   */
  function _updateAndDrawSparks() {
    if (_sparks.length === 0) return;

    const ctx = _ctx;
    ctx.save();
    ctx.lineCap = 'round';

    const alive = [];

    for (const s of _sparks) {
      // ── Physics update ──
      s.trail.push({ x: s.x, y: s.y });
      if (s.trail.length > 5) s.trail.shift(); // keep last 5 positions

      s.x    += s.vx;
      s.y    += s.vy;
      s.vy   += s.isEmber ? 0.12 : 0.22;   // gravity (embers fall slower)
      s.vx   *= s.isEmber ? 0.98 : 0.95;   // air drag
      s.life -= s.decay;

      if (s.life <= 0) continue;  // cull dead spark
      alive.push(s);

      const alpha = Math.max(0, s.life);

      // ── Draw streak / trail ──
      if (s.trail.length >= 2) {
        ctx.beginPath();
        ctx.moveTo(s.trail[0].x, s.trail[0].y);
        for (let t = 1; t < s.trail.length; t++) {
          ctx.lineTo(s.trail[t].x, s.trail[t].y);
        }
        ctx.lineTo(s.x, s.y);
        ctx.strokeStyle = s.color;
        ctx.lineWidth   = s.size * 0.45 * alpha;
        ctx.globalAlpha = alpha * 0.55;
        ctx.shadowColor = s.color;
        ctx.shadowBlur  = 4;
        ctx.stroke();
      }

      // ── Draw spark head (bright dot) ──
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.size * alpha, 0, Math.PI * 2);
      ctx.fillStyle   = s.isEmber ? '#FFFFFF' : s.color;
      ctx.globalAlpha = alpha;
      ctx.shadowColor = s.color;
      ctx.shadowBlur  = s.isEmber ? 14 : 8;
      ctx.fill();

      // ── White hot core for embers ──
      if (s.isEmber && s.life > 0.5) {
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size * 0.4 * alpha, 0, Math.PI * 2);
        ctx.fillStyle   = '#FFFFFF';
        ctx.globalAlpha = alpha * 0.9;
        ctx.shadowBlur  = 6;
        ctx.fill();
      }
    }

    ctx.restore();
    _sparks = alive;
  }

  /* ─────────────────────────────────────────
     CORE ENGINE
  ───────────────────────────────────────── */

  function init(canvasEl) {
    _canvas = canvasEl;
    _ctx    = canvasEl.getContext('2d');
    _syncSize();
    window.addEventListener('resize', _syncSize);
  }

  function setBrushColor(color) { _brushColor = color; }
  function setBrushSize(size)   { _brushSize  = size;  }

  function getStrokeCount() {
    return _strokes.length + (_activeStroke ? 1 : 0);
  }

  /**
   * processGestureState
   * Main update — called each frame with gesture info from GestureManager.
   */
  function processGestureState({ gesture, tipPos, pinchPos, isDrawing, isPinch, isIdle }) {
    const W = _canvas.width;
    const H = _canvas.height;

    /* ─── DRAWING MODE ─── */
    if (isDrawing && tipPos) {
      const px = tipPos.x * W;
      const py = tipPos.y * H;

      if (!_activeStroke) {
        // Start new stroke — small initial spark burst
        _activeStroke = new Stroke(_brushColor, _brushSize);
        _activeStroke.addPoint(px, py);
        _redoStack = [];
        _emitSparks(px, py, 0, 0, _brushColor);

      } else {
        const last   = _activeStroke.points.at(-1);
        const dx     = px - last.x;
        const dy     = py - last.y;
        const distSq = dx * dx + dy * dy;

        if (distSq > 4) {
          _activeStroke.addPoint(px, py);

          // Emit sparks proportional to movement speed
          // Only emit every few pixels to avoid overdensity
          if (distSq > 9) {
            _emitSparks(px, py, dx, dy, _brushColor);
          }
        }
      }

    } else if (_activeStroke) {
      _commitActiveStroke();
    }

    /* ─── PINCH / MOVE MODE ─── */
    if (isPinch && pinchPos) {
      const px = pinchPos.x * W;
      const py = pinchPos.y * H;

      if (!_selectedStroke) {
        _selectedStroke = _pickStroke(px, py);
        if (_selectedStroke) {
          _pinchStartPos   = { x: px, y: py };
          _strokeStartCopy = _selectedStroke.clone();
        }
      } else {
        if (_pinchStartPos) {
          const dx = px - _pinchStartPos.x;
          const dy = py - _pinchStartPos.y;
          const src = _strokeStartCopy;
          for (let i = 0; i < _selectedStroke.points.length; i++) {
            _selectedStroke.points[i].x = src.points[i].x + dx;
            _selectedStroke.points[i].y = src.points[i].y + dy;
          }
        }
      }
      _lastPinchPos = { x: px, y: py };

    } else {
      if (_selectedStroke) {
        _selectedStroke  = null;
        _pinchStartPos   = null;
        _strokeStartCopy = null;
      }
      _lastPinchPos = null;
    }
  }

  /**
   * render
   * Full frame render: strokes → sparks.
   * Called via requestAnimationFrame in app.js.
   */
  function render() {
    if (!_ctx || !_canvas) return;
    _ctx.clearRect(0, 0, _canvas.width, _canvas.height);

    // 1. Committed strokes
    for (const stroke of _strokes) {
      _renderStroke(stroke, stroke === _selectedStroke);
    }

    // 2. Active drawing stroke
    if (_activeStroke && _activeStroke.points.length > 0) {
      _renderStroke(_activeStroke, false);
    }

    // 3. Spark particles (always on top)
    _updateAndDrawSparks();
  }

  /**
   * _renderStroke
   * 3-pass neon glow rendering with quadratic Bezier smoothing.
   */
  function _renderStroke(stroke, isSelected) {
    const ctx    = _ctx;
    const points = stroke.points;
    if (!points.length) return;

    const glowSize = stroke.size * 5 + 4;
    const alpha    = isSelected ? 1.0 : 0.92;

    ctx.save();
    ctx.lineCap  = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = isSelected ? _shiftHue(stroke.color, 160) : stroke.color;

    // Pass 0: wide outer glow
    // Pass 1: mid bloom
    // Pass 2: solid bright core
    const passes = [
      { blur: glowSize * 2.2, alpha: 0.22, width: 4.0 },
      { blur: glowSize,       alpha: 0.42, width: 2.2 },
      { blur: glowSize * 0.3, alpha: 1.0,  width: 1.0 },
    ];

    for (const pass of passes) {
      ctx.beginPath();
      ctx.shadowColor  = stroke.color;
      ctx.shadowBlur   = pass.blur;
      ctx.lineWidth    = stroke.size * pass.width;
      ctx.globalAlpha  = alpha * pass.alpha;
      _tracePath(ctx, points);
      ctx.stroke();
    }

    ctx.restore();
  }

  /**
   * _tracePath
   * Quadratic Bezier midpoint smoothing — eliminates jagged lines.
   */
  function _tracePath(ctx, points) {
    if (points.length === 1) {
      ctx.arc(points[0].x, points[0].y, ctx.lineWidth / 2, 0, Math.PI * 2);
      return;
    }
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length - 1; i++) {
      const midX = (points[i].x + points[i + 1].x) / 2;
      const midY = (points[i].y + points[i + 1].y) / 2;
      ctx.quadraticCurveTo(points[i].x, points[i].y, midX, midY);
    }
    ctx.lineTo(points.at(-1).x, points.at(-1).y);
  }

  /**
   * _pickStroke
   * Returns the nearest stroke within HIT_RADIUS pixels, or null.
   */
  function _pickStroke(px, py) {
    const HIT_RADIUS = 40;
    let closest  = null;
    let minDist  = HIT_RADIUS;
    for (let i = _strokes.length - 1; i >= 0; i--) {
      const d = _strokes[i].distanceTo(px, py);
      if (d < minDist) { minDist = d; closest = _strokes[i]; }
    }
    return closest;
  }

  function _commitActiveStroke() {
    if (_activeStroke && _activeStroke.points.length > 0) {
      _strokes.push(_activeStroke);
    }
    _activeStroke = null;
  }

  /* ── Undo / Redo / Clear ── */
  function undo() {
    if (_activeStroke) { _redoStack.push(_activeStroke); _activeStroke = null; return; }
    if (_strokes.length) _redoStack.push(_strokes.pop());
  }

  function redo() {
    if (_redoStack.length) _strokes.push(_redoStack.pop());
  }

  function clear() {
    _redoStack.push(..._strokes);
    _strokes        = [];
    _activeStroke   = null;
    _selectedStroke = null;
    _sparks         = []; // also clear lingering sparks
  }

  /* ── Internal Helpers ── */
  function _syncSize() {
    if (!_canvas) return;
    const rect = _canvas.getBoundingClientRect();
    _canvas.width  = rect.width;
    _canvas.height = rect.height;
  }

  function _pointToSegmentDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) {
      return Math.sqrt((px - ax) ** 2 + (py - ay) ** 2);
    }
    let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    return Math.sqrt((px - (ax + t * dx)) ** 2 + (py - (ay + t * dy)) ** 2);
  }

  function _shiftHue(hex, degrees) {
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;

    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h, s, l = (max + min) / 2;

    if (max === min) {
      h = s = 0;
    } else {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
        case g: h = ((b - r) / d + 2) / 6; break;
        case b: h = ((r - g) / d + 4) / 6; break;
      }
    }

    h = (h + degrees / 360) % 1;

    const hue2rgb = (p, q, t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1/6) return p + (q - p) * 6 * t;
      if (t < 1/2) return q;
      if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
      return p;
    };

    const q2 = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p2 = 2 * l - q2;
    const rr = Math.round(hue2rgb(p2, q2, h + 1/3) * 255);
    const gg = Math.round(hue2rgb(p2, q2, h) * 255);
    const bb = Math.round(hue2rgb(p2, q2, h - 1/3) * 255);

    return `#${rr.toString(16).padStart(2,'0')}${gg.toString(16).padStart(2,'0')}${bb.toString(16).padStart(2,'0')}`;
  }

  /* ── Public API ── */
  return {
    init,
    processGestureState,
    render,
    setBrushColor,
    setBrushSize,
    getStrokeCount,
    undo,
    redo,
    clear,
  };
})();

window.DrawingEngine = DrawingEngine;
