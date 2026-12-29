/** Draws the simulated person for the camera preview: a few lines by lamplight. */
const W = 480;
const H = 240;

export class Sketch {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.talking = false;
    this.blinkUntil = 0;
    this.lean = 0;
    this.here = 1;
  }

  blink() {
    this.blinkUntil = performance.now() + 150;
  }

  draw(person) {
    const g = this.ctx;
    const t = performance.now() / 1000;
    const pressed = person.scene === 'pressure';
    const late = person.scene === 'late';
    this.here += ((person.scene === 'away' ? 0 : 1) - this.here) * 0.16;
    this.lean += ((pressed ? 9 : late ? 14 : 0) - this.lean) * 0.08;

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#2b221b';
    g.fillRect(0, 0, W, H);
    const lamp = g.createRadialGradient(96, 60, 4, 96, 60, 260);
    lamp.addColorStop(0, 'rgba(233,168,107,.5)');
    lamp.addColorStop(1, 'rgba(233,168,107,0)');
    g.fillStyle = lamp;
    g.fillRect(0, 0, W, H);

    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.lineWidth = 4;
    // The chair stays when the person goes.
    g.strokeStyle = 'rgba(240,231,217,.22)';
    g.beginPath();
    g.moveTo(178, H);
    g.lineTo(178, 150);
    g.quadraticCurveTo(178, 126, 204, 126);
    g.lineTo(276, 126);
    g.quadraticCurveTo(302, 126, 302, 150);
    g.lineTo(302, H);
    g.stroke();
    if (this.here < 0.02) return this.frame();

    g.globalAlpha = this.here;
    g.translate((1 - this.here) * 150, this.lean + Math.sin(t * 1.3) * 1.6);
    g.strokeStyle = '#f0e7d9';
    g.fillStyle = '#3a2c21';
    g.beginPath();
    g.moveTo(132, H + 20);
    g.bezierCurveTo(138, 182, 190, 178, 214, 168);
    g.lineTo(266, 168);
    g.bezierCurveTo(290, 178, 342, 182, 348, H + 20);
    g.fill();
    g.stroke();
    g.beginPath();
    g.ellipse(240, 102, 45, 57, 0, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.beginPath(); // hair
    g.moveTo(196, 92);
    g.bezierCurveTo(196, 30, 284, 30, 284, 92);
    g.bezierCurveTo(268, 66, 222, 64, 196, 92);
    g.fillStyle = '#f0e7d9';
    g.fill();

    const shut = performance.now() < this.blinkUntil;
    const open = shut ? 0.5 : late ? 2.6 : 5;
    g.fillStyle = '#f0e7d9';
    for (const x of [222, 258]) {
      g.beginPath();
      g.ellipse(x, 104, 5, open, 0, 0, Math.PI * 2);
      g.fill();
      g.lineWidth = 3;
      g.beginPath();
      const inner = x < 240 ? 1 : -1;
      g.moveTo(x - 8, 91 + (pressed ? 3 * inner : 0));
      g.lineTo(x + 8, 91 + (pressed ? -3 * inner : 0));
      g.stroke();
    }
    g.beginPath();
    if (this.talking) g.ellipse(240, 134, 9, 3 + 4 * Math.abs(Math.sin(t * 9)), 0, 0, Math.PI * 2);
    else {
      g.moveTo(230, 134);
      g.quadraticCurveTo(240, pressed ? 129 : late ? 134 : 139, 250, 134);
    }
    g.stroke();
    g.globalAlpha = 1;
    return this.frame();
  }

  frame() {
    return { width: W, height: H, data: this.ctx.getImageData(0, 0, W, H).data };
  }
}
