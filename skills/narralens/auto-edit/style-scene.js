// A four-beat OpenFilm scene. Callbacks draw at 1280x720 in native canvas units.
function styleScene(ctx, settings, seconds, draw) {
  const { beats, texture, transition, palette, layout } = settings;
  const total = beats.reduce((a, b) => a + b, 0);
  const ends = beats.map(
    (_, i) =>
      (seconds * beats.slice(0, i + 1).reduce((a, b) => a + b, 0)) / total,
  );
  const mat = document.createElement("canvas");
  mat.width = mat.height = 240;
  const m = mat.getContext("2d");
  let seed = 3957,
    rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  if (texture === "grain") {
    for (let i = 0; i < 12000; i++) {
      m.fillStyle = rand() > 0.5 ? "#fffdec29" : "#13001426";
      m.fillRect(rand() * 240, rand() * 240, 2, 1);
    }
  } else if (texture === "grid") {
    m.fillStyle = palette[1] + "26";
    for (let i = 0; i < 240; i += 30) {
      m.fillRect(i, 0, 1, 240);
      m.fillRect(0, i, 240, 1);
    }
  } else if (texture === "dots") {
    m.fillStyle = palette[1] + "40";
    for (let x = 0; x < 240; x += 8)
      for (let y = 0; y < 240; y += 8) {
        m.beginPath();
        m.arc(x, y, 1.5, 0, 7);
        m.fill();
      }
  }
  const pattern = ctx.createPattern(mat, "repeat");
  function layer(i, t) {
    ctx.save();
    const a = ends[i - 1] || 0;
    ctx.fillStyle = palette[0];
    ctx.fillRect(0, 0, 1280, 720);
    draw({ i, t, u: (t - a) / (ends[i] - a), layout, palette });
    if (texture === "rain") {
      ctx.strokeStyle = "#cefaff52";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let j = 0; j < 260; j++) {
        let x = (j * 317 + Math.sin(j) * 37 - t * 91 + 12800) % 1310,
          y = ((j * 709 + t * (690 + (j % 7) * 70)) % 780) - 40;
        ctx.moveTo(x, y);
        ctx.lineTo(x - 3, y + 17 + (j % 17));
      }
      ctx.stroke();
    } else {
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, 1280, 720);
    }
    ctx.restore();
  }
  function frame(t) {
    t = Math.max(0, Math.min(seconds, t));
    let i = ends.findIndex((x) => t < x);
    if (i < 0) i = 3;
    let u = i
      ? (t - ends[i - 1]) / Math.min(0.55, (ends[i] - ends[i - 1]) * 0.22)
      : 1;
    if (u < 1 && transition !== "cut") {
      layer(i - 1, ends[i - 1]);
      ctx.save();
      let p = u * u * (3 - 2 * u);
      if (transition === "slide") ctx.translate(1280 * (1 - p), 0);
      if (transition === "scan") {
        ctx.beginPath();
        ctx.rect(0, 0, p * 1280, 720);
        ctx.clip();
      }
      if (transition === "fade") ctx.globalAlpha = p;
      layer(i, t);
      ctx.restore();
    } else layer(i, t);
  }
  return {
    width: 1280,
    height: 720,
    duration: seconds,
    ready: document.fonts.ready,
    frame,
  };
}
