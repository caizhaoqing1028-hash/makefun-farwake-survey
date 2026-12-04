// The made places among the worlds: relay stations (where data is uploaded), ancient relics,
// spatial anomalies, derelict wrecks and the Lattice, the source of the signal. Each has a shape
// you can tell apart at a glance and moves a little so it reads as alive.

/** A relay station: a turning ring with a hub, solar wings and blinking beacons. */
export function drawStation(ctx, x, y, r, time) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(time * 0.25);
  ctx.strokeStyle = '#9fb6c9';
  ctx.lineWidth = Math.max(1.5, r * 0.18);
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#4a5d70';
  ctx.lineWidth = Math.max(1, r * 0.06);
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85);
    ctx.stroke();
  }
  ctx.fillStyle = '#2c4a7a';
  ctx.fillRect(-r * 1.9, -r * 0.18, r * 0.8, r * 0.36);
  ctx.fillRect(r * 1.1, -r * 0.18, r * 0.8, r * 0.36);
  ctx.fillStyle = '#d6e2ee';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.32, 0, Math.PI * 2);
  ctx.fill();
  const blink = Math.sin(time * 4) > 0;
  ctx.fillStyle = blink ? '#ffb347' : '#5a3a10';
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85, Math.max(1.5, r * 0.09), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 2.2);
  g.addColorStop(0, 'rgba(255, 179, 71, 0.25)');
  g.addColorStop(1, 'rgba(255, 179, 71, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r * 2.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** A relic: a dark obelisk with glowing glyph lines and shards orbiting it. */
export function drawRelic(ctx, x, y, r, time, scanned) {
  ctx.save();
  ctx.translate(x, y);
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 2.4);
  g.addColorStop(0, 'rgba(255, 200, 90, 0.35)');
  g.addColorStop(1, 'rgba(255, 200, 90, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r * 2.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#1c1a24';
  ctx.strokeStyle = '#ffcf7a';
  ctx.lineWidth = Math.max(1, r * 0.06);
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.3);
  ctx.lineTo(r * 0.42, 0);
  ctx.lineTo(0, r * 1.3);
  ctx.lineTo(-r * 0.42, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = scanned ? '#ffe2a8' : `rgba(255, 207, 122, ${0.5 + 0.5 * Math.sin(time * 3)})`;
  for (let i = -2; i <= 2; i += 1) {
    ctx.beginPath();
    ctx.moveTo(-r * 0.2, i * r * 0.35);
    ctx.lineTo(r * 0.2, i * r * 0.35 + r * 0.08);
    ctx.stroke();
  }
  for (let i = 0; i < 3; i += 1) {
    const a = time * 0.8 + (i * Math.PI * 2) / 3;
    const sx = Math.cos(a) * r * 1.4;
    const sy = Math.sin(a) * r * 0.6;
    ctx.fillStyle = '#ffcf7a';
    ctx.beginPath();
    ctx.moveTo(sx, sy - r * 0.18);
    ctx.lineTo(sx + r * 0.1, sy);
    ctx.lineTo(sx, sy + r * 0.18);
    ctx.lineTo(sx - r * 0.1, sy);
    ctx.fill();
  }
  ctx.restore();
}

/** An anomaly: a violet swirl folding in on itself. */
export function drawAnomaly(ctx, x, y, r, time) {
  ctx.save();
  ctx.translate(x, y);
  ctx.globalCompositeOperation = 'lighter';
  for (let arm = 0; arm < 5; arm += 1) {
    ctx.strokeStyle = `rgba(${180 + arm * 12}, ${110 + arm * 20}, 255, ${0.55 - arm * 0.07})`;
    ctx.lineWidth = Math.max(1, r * (0.14 - arm * 0.018));
    ctx.beginPath();
    for (let k = 0; k <= 40; k += 1) {
      const t = k / 40;
      const a = time * (1.2 + arm * 0.15) + arm * 1.256 + t * 5.5;
      const rad = r * (0.15 + t * 1.25);
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 0.7);
  g.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
  g.addColorStop(0.3, 'rgba(196, 139, 255, 0.6)');
  g.addColorStop(1, 'rgba(196, 139, 255, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.7, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** A wreck: a broken hull in two pieces drifting apart, with a flickering light. */
export function drawWreck(ctx, x, y, r, time) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(time * 0.12);
  ctx.fillStyle = '#56606b';
  ctx.strokeStyle = '#2a3038';
  ctx.lineWidth = Math.max(1, r * 0.06);
  ctx.beginPath();
  ctx.moveTo(-r * 1.2, -r * 0.3);
  ctx.lineTo(-r * 0.1, -r * 0.4);
  ctx.lineTo(r * 0.05, -r * 0.05);
  ctx.lineTo(-r * 0.15, r * 0.35);
  ctx.lineTo(-r * 1.2, r * 0.3);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.rotate(0.4);
  ctx.translate(r * 0.55, r * 0.2);
  ctx.beginPath();
  ctx.moveTo(-r * 0.1, -r * 0.35);
  ctx.lineTo(r * 0.8, -r * 0.2);
  ctx.lineTo(r * 1.0, 0);
  ctx.lineTo(r * 0.8, r * 0.2);
  ctx.lineTo(0, r * 0.3);
  ctx.lineTo(r * 0.1, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  if (Math.sin(time * 9) + Math.sin(time * 5.3) > 0.6) {
    ctx.fillStyle = '#ff5a5a';
    ctx.beginPath();
    ctx.arc(r * 0.7, 0, Math.max(1.5, r * 0.1), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** The Lattice: nested turning frames of light, the oldest thing in the cluster. */
export function drawSignalSource(ctx, x, y, r, time, decoded) {
  ctx.save();
  ctx.translate(x, y);
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 3);
  g.addColorStop(0, decoded ? 'rgba(255, 210, 120, 0.5)' : 'rgba(120, 240, 255, 0.45)');
  g.addColorStop(1, 'rgba(120, 240, 255, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r * 3, 0, Math.PI * 2);
  ctx.fill();
  const frames = [
    { sides: 6, rad: 1.0, speed: 0.3, color: 'rgba(120, 240, 255, 0.9)' },
    { sides: 3, rad: 0.78, speed: -0.5, color: 'rgba(255, 190, 90, 0.9)' },
    { sides: 6, rad: 0.55, speed: 0.8, color: 'rgba(160, 255, 230, 0.9)' },
    { sides: 4, rad: 0.32, speed: -1.2, color: 'rgba(255, 255, 255, 0.95)' },
  ];
  for (const frame of frames) {
    ctx.strokeStyle = frame.color;
    ctx.lineWidth = Math.max(1, r * 0.05);
    ctx.beginPath();
    for (let i = 0; i <= frame.sides; i += 1) {
      const a = time * frame.speed + (i * Math.PI * 2) / frame.sides;
      const px = Math.cos(a) * r * frame.rad;
      const py = Math.sin(a) * r * frame.rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  const pulse = (time * 0.7) % 1;
  ctx.strokeStyle = `rgba(120, 240, 255, ${0.6 * (1 - pulse)})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, r * (1 + pulse * 2.2), 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}
