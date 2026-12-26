// Contact print motifs for an OpenFilm Canvas scene. No clock or files of its own.
function contactPrint({ g, tr, l, dot, rect, poly, E, colors }) {
  function clip(x, y, s, r, t) {
    const { ink, red, paper, sea } = colors();
    tr(x, y, s, r, () => {
      g.lineCap = "round";
      for (let k of [-1, 1]) {
        l(
          [
            [k * 11, 28],
            [k * 19, 46],
            [k * 31 + 8 * Math.sin(6 * t), 44],
          ],
          ink,
          5,
        );
        l(
          [
            [k * 24, -4],
            [k * 45, -15 - 12 * Math.sin(4 * t)],
          ],
          ink,
          5,
        );
      }
      g.beginPath();
      g.moveTo(-10, -16);
      g.lineTo(-10, 10);
      g.bezierCurveTo(-10, 30, 14, 30, 14, 10);
      g.lineTo(14, -31);
      g.bezierCurveTo(14, -60, -25, -60, -25, -31);
      g.lineTo(-25, 9);
      g.bezierCurveTo(-25, 55, 28, 55, 28, 9);
      g.lineTo(28, -26);
      g.lineWidth = 8;
      g.strokeStyle = ink;
      g.stroke();
      for (let k of [-1, 1]) {
        dot(k * 12, -8, 11, paper);
        dot(k * 12 + 4, -8, 5, red);
      }
    });
  }
  function grid(n, k, t, video) {
    const { ink, red, paper, sea } = colors();
    for (let i = 0; i < n; i++) {
      const cols = video ? 15 : 12,
        a = i % cols,
        b = Math.floor(i / cols),
        x = 75 + a * 43,
        y = 154 + b * 41;
      let h = E(t, i * 0.019, i * 0.019 + 0.42);
      if (!h) continue;
      tr(x, y, h, 0, () => {
        rect(0, 0, 35, 31, i < k ? red : sea);
        if (video) {
          poly(
            [
              [12, 7],
              [12, 24],
              [26, 15],
            ],
            paper,
          );
        } else {
          rect(4, 4, 27, 18, paper);
          poly(
            [
              [4, 22],
              [14, 10],
              [22, 16],
              [31, 7],
              [31, 22],
            ],
            i < k ? red : sea,
          );
        }
      });
    }
  }
  return { clip, grid };
}
