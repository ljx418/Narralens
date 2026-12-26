const g = document.querySelector("canvas").getContext("2d");
const [bg, ink, red, sea] = spec.palette;
const rect = (x, y, w, h, c) => {
  g.fillStyle = c;
  g.fillRect(x, y, w, h);
};
function dot(x, y, r, c) {
  g.fillStyle = c;
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fill();
}
function txt(s, x, y, z, c = ink, font = "sans-serif", align = "left") {
  g.fillStyle = c;
  g.font = "bold " + z + "px " + font;
  g.textAlign = align;
  g.fillText(s, x, y);
}
function path(d, c, w = 0) {
  let p = new Path2D(d);
  if (w) {
    g.strokeStyle = c;
    g.lineWidth = w;
    g.stroke(p);
  } else {
    g.fillStyle = c;
    g.fill(p);
  }
}
function at(x, y, k, r, fn) {
  g.save();
  g.translate(x, y);
  g.scale(k, k);
  g.rotate(r);
  fn();
  g.restore();
}
function umbrella(x, y, k, outline = false, r = 0) {
  at(x, y, k, r, () => {
    path("M0 -122 V96 q0 54 -42 30 l-4 -13", ink, 8);
    let dome =
      "M-184 0 Q-160 -100 0 -104 Q155 -99 184 0 Q138 -26 92 0 Q46 -26 0 0 Q-46 -26 -92 0 Q-138 -26 -184 0Z";
    path(dome, red, outline ? 5 : 0);
    path(
      "M-92 0 Q-77 -90 0 -104 Q76 -85 92 0 M0 -104 V0",
      outline ? red : ink + "70",
      3,
    );
  });
}
function street(x, y, w, h, u, person, night) {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.translate(x, y);
  g.scale(w / 900, h / 540);
  const fill = night ? "#0a1b2c" : "#112e33",
    sun = night ? "#ffcc81" : "#f29b54";
  let sky = g.createLinearGradient(0, 0, 0, 500);
  sky.addColorStop(0, night ? "#02091a" : "#f9e2b9");
  sky.addColorStop(0.6, night ? "#327081" : "#bad6c4");
  sky.addColorStop(1, fill);
  rect(0, 0, 900, 540, sky);
  dot(716, 110, 67, night ? "#d4eeef28" : sun);
  for (let j = 0; j < 26; j++) {
    let a = j * 39 - 48 * u,
      b = 100 + 60 * Math.sin(8 * j);
    rect(a, b, 38, 320, night ? "#123143" : "#729c9e");
    for (let n = 0; n < 9; n++)
      if ((j + n) % 3)
        rect(
          a + 7 + (n % 2) * 16,
          b + 15 + Math.floor(n / 2) * 22,
          8,
          11,
          sun + "85",
        );
  }
  rect(0, 355, 900, 190, fill);
  for (let j = 0; j < 260; j++) {
    let a = (j * 89) % 894,
      b = 362 + ((j * 41) % 181);
    rect(
      a + 6 * Math.sin(j + u * 9),
      b,
      4 + (j % 19),
      2,
      j % 4 ? sea + "60" : sun + "80",
    );
  }
  for (let j = 0; j < 4; j++) {
    let a = 252 * j - 282 * u;
    rect(a, 193, 10, 174, fill);
    rect(a - 4, 188, 35, 9, fill);
    if (night) {
      let lamp = g.createRadialGradient(a + 25, 204, 1, a + 25, 204, 110);
      lamp.addColorStop(0, "#fffbc4");
      lamp.addColorStop(0.1, "#ffce7622");
      lamp.addColorStop(1, "#ffbb4700");
      rect(a - 85, 94, 220, 220, lamp);
    }
    rect(a + 16, 197, 16, 7, sun);
  }
  rect(0, 294, 900, 9, fill);
  rect(0, 330, 900, 6, fill);
  for (let j = 0; j < 20; j++) rect(j * 52 - 52 * u, 300, 4, 60, fill);
  if (person) {
    let a = 438 + u * 213,
      b = 266 + 2 * Math.sin(u * 33);
    for (let j of [-1, 1])
      path(
        "M" + a + " " + (b + 92) + "l" + j * 22 * Math.sin(u * 27) + " 52h10",
        night ? "#020814" : fill,
        11,
      );
    dot(a, b + 10, 21, fill);
    path(
      "M" + a + " " + (b + 9) + "l-45 98h70Z",
      night ? "#142235" : "#ffcc58",
    );
    umbrella(a + 9, b - 2, 0.65, false, -0.07);
    path(
      "M" + (a + 9) + " " + (b + 8) + "v77q0 18 -20 0",
      night ? "#142235" : "#ffcc58",
      13,
    );
    for (let n = 0; n < 33; n++)
      rect(
        a + 36 * Math.sin(n * 55 + u * 7) - 27,
        b + 154 + n * 3,
        10 + (n % 40),
        1 + (n % 3),
        red + "70",
      );
  }
  g.restore();
}
const text = ["这张照片，删吗？", "同名。伞呢？", "多停几次。", "先留着。"];
function scene({ i, t, u, layout }) {
  const on = i !== 1,
    kind = layout;
  if (kind === "cinema") {
    street(0, 0, 1280, 720, t / 16, on, true);
    rect(0, 0, 1280, 64, bg);
    rect(0, 592, 1280, 128, bg);
    txt(text[i], 75, 670, 50);
    if (i === 2)
      for (let j = 0; j < 5; j++)
        rect(
          619 + 76 * j,
          640,
          j < Math.ceil(u * 5) ? 60 : 19,
          6,
          j === 2 ? red : sea,
        );
  } else if (kind === "comic") {
    let k = 1 + 0.14 * Math.exp(-u * 12) * Math.sin(u * 24);
    path("M0 0H515L322 720H0Z", ink);
    for (let j = 0; j < 19; j++)
      path(
        "M121 367 L" +
          (140 + 700 * Math.cos(j * 0.35)) +
          " " +
          (360 + 700 * Math.sin(j * 0.35)),
        bg,
        3,
      );
    at(850, 315, k, -0.09, () => {
      txt(text[i].split("，")[0], 9, 6, 106, red, "sans-serif", "center");
      txt(text[i].split("，")[0], 0, 0, 106, ink, "sans-serif", "center");
      if (!i) txt("删吗？", 70, 158, 137, ink, "sans-serif", "center");
    });
    dot(238, 356, 169, bg);
    if (on) umbrella(246, 357, 0.85, false, -0.3 + 0.12 * u);
    else txt("？", 250, 449, 247, red, "serif", "center");
    if (i === 2)
      for (let j = 0; j < 5; j++)
        if (j <= u * 5)
          umbrella(580 + j * 135, 490, 0.32, false, j * 0.1 - 0.2);
  } else if (kind === "draft") {
    for (let j = 0; j < 43; j++) rect(62 + j * 27, 75, 2, j % 5 ? 12 : 29, sea);
    txt(text[i], 70, 215, 68);
    txt("IMG_0718", 71, 322, 48, ink, "monospace");
    txt(on ? "JPG" : "MP4", 71, 387, 43, red, "monospace");
    for (let j = 0; j < 5; j++) {
      let x = 73 + j * 89;
      rect(x, 510, 77, 4, sea);
      if (i === 2 && j <= 5 * u) rect(x, 480, 77, 27, j === 2 ? red : ink);
    }
    at(904, 345, 1, 0, () => {
      for (let j of [150, 222]) {
        g.beginPath();
        g.arc(0, 0, j, 0, 7);
        g.strokeStyle = sea;
        g.lineWidth = 1;
        g.stroke();
      }
      rect(-285, 0, 570, 2, sea);
      rect(0, -234, 2, 470, sea);
      if (on) umbrella(0, 0, 1.2, true);
      else {
        g.setLineDash([7, 12]);
        umbrella(0, 0, 1.2, true);
        g.setLineDash([]);
        path("M-172 146L172 -146", ink, 6);
      }
      rect(-224 + u * 448, -219, 3, 438, red);
    });
  } else {
    txt(text[i].split("，")[0], 63, 281, 77);
    if (!i) txt("删吗？", 63, 426, 108, red);
    else
      txt(
        i === 2 ? "0   25   50   75   95%" : "IMG_0718",
        68,
        375,
        32,
        sea,
        "monospace",
      );
    at(866, 335, 1, -0.08 + 0.03 * u, () => {
      rect(-311, -221, 657, 495, "#00000033");
      rect(-325, -235, 657, 495, "#fffbec");
      street(-310, -220, 626, 392, u, on, false);
      txt(
        on ? "IMG_0718.JPG" : "IMG_0718.MP4",
        -298,
        231,
        32,
        ink,
        "monospace",
      );
    });
  }
  txt("画面示意", 1204, 672, 36, ink, "sans-serif", "right");
}
window.film = styleScene(g, spec, 16, scene);
film.frame(0);
