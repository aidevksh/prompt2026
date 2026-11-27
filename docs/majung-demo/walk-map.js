"use strict";

function createStoryboardWalkMap(canvas) {
  const context = canvas.getContext("2d");
  if (!context) return { show() {}, mark() {}, clear() {} };

  const tileSize = 256;
  const tiles = new Map();
  let route = [];
  let fraction = 0;
  let view = null;

  function project([latitude, longitude]) {
    const radians = latitude * Math.PI / 180;
    return [
      (longitude + 180) / 360,
      (1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2,
    ];
  }

  function requestTile(zoom, column, row) {
    const key = `${zoom}/${column}/${row}`;
    if (tiles.has(key)) return tiles.get(key);

    const image = new Image();
    image.referrerPolicy = "strict-origin-when-cross-origin";
    const tile = { image, status: "loading" };
    tiles.set(key, tile);
    function settle(status) {
      tile.status = status;
      if (view?.tiles.some(({ tile: visible }) => visible === tile)) draw();
    }
    image.onload = () => settle("loaded");
    image.onerror = () => settle("failed");
    image.src = `https://tile.openstreetmap.org/${key}.png`;
    return tile;
  }

  function layout() {
    if (!route.length) return;
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;

    const xCoordinates = route.map(([x]) => x);
    const yCoordinates = route.map(([, y]) => y);
    const left = Math.min(...xCoordinates);
    const right = Math.max(...xCoordinates);
    const top = Math.min(...yCoordinates);
    const bottom = Math.max(...yCoordinates);
    const margin = Math.min(32, width / 5, height / 5);
    const fit = Math.min((width - 2 * margin) / (right - left), (height - 2 * margin) / (bottom - top));
    const zoom = Math.max(0, Math.min(19, Math.floor(Math.log2(fit / tileSize))));
    const worldSize = tileSize * 2 ** zoom;
    const originX = (left + right) / 2 * worldSize - width / 2;
    const originY = (top + bottom) / 2 * worldSize - height / 2;
    const points = route.map(([x, y]) => ({ x: x * worldSize - originX, y: y * worldSize - originY, distance: 0 }));
    for (let index = 1; index < points.length; index++) {
      const from = points[index - 1];
      const to = points[index];
      to.distance = from.distance + Math.hypot(to.x - from.x, to.y - from.y);
    }

    const visibleTiles = [];
    const tileCount = 2 ** zoom;
    const firstColumn = Math.max(0, Math.floor(originX / tileSize));
    const lastColumn = Math.min(tileCount, Math.ceil((originX + width) / tileSize));
    const firstRow = Math.max(0, Math.floor(originY / tileSize));
    const lastRow = Math.min(tileCount, Math.ceil((originY + height) / tileSize));
    for (let column = firstColumn; column < lastColumn; column++) {
      for (let row = firstRow; row < lastRow; row++) {
        visibleTiles.push({
          tile: requestTile(zoom, column, row),
          x: Math.round(column * tileSize - originX),
          y: Math.round(row * tileSize - originY),
        });
      }
    }

    const ratio = window.devicePixelRatio || 1;
    const pixelWidth = Math.round(width * ratio);
    const pixelHeight = Math.round(height * ratio);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    view = { width, height, points, tiles: visibleTiles };
    draw();
  }

  function positionOnRoute(points) {
    const distance = points.at(-1).distance * fraction;
    if (distance === 0) return points[0];
    const endIndex = points.findIndex((point) => point.distance >= distance);
    const from = points[endIndex - 1];
    const to = points[endIndex];
    const progress = (distance - from.distance) / (to.distance - from.distance);
    return { x: from.x + (to.x - from.x) * progress, y: from.y + (to.y - from.y) * progress };
  }

  function drawPin({ x, y }, radius, fill, outline, outlineWidth) {
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fillStyle = fill;
    context.fill();
    context.strokeStyle = outline;
    context.lineWidth = outlineWidth;
    context.stroke();
  }

  function draw() {
    if (!view) return;
    const { width, height, points, tiles } = view;
    context.fillStyle = "#eaf0ed";
    context.fillRect(0, 0, width, height);
    context.beginPath();
    for (let x = 0; x < width; x += 28) {
      context.moveTo(x, 0);
      context.lineTo(x, height);
    }
    for (let y = 0; y < height; y += 28) {
      context.moveTo(0, y);
      context.lineTo(width, y);
    }
    context.lineWidth = 1;
    context.strokeStyle = "#d5ded8";
    context.stroke();

    for (const { tile, x, y } of tiles) {
      if (tile.status === "loaded") context.drawImage(tile.image, x, y, tileSize, tileSize);
    }
    const status = tiles.some(({ tile }) => tile.status === "loaded") ? "map"
      : tiles.some(({ tile }) => tile.status === "loading") ? "loading" : "fallback";
    if (canvas.dataset.basemap !== status) canvas.dataset.basemap = status;

    context.beginPath();
    context.moveTo(points[0].x, points[0].y);
    for (const point of points.slice(1)) context.lineTo(point.x, point.y);
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = "#fff";
    context.lineWidth = 7;
    context.stroke();
    context.setLineDash([6, 5]);
    context.strokeStyle = "#23437d";
    context.lineWidth = 4;
    context.stroke();
    context.setLineDash([]);

    drawPin(points.at(-1), 12, "#fff", "#5b367f", 3);
    drawPin(positionOnRoute(points), 7, "#1459d9", "#fff", 3);
  }

  const resize = new ResizeObserver(layout);
  resize.observe(canvas);

  return {
    show(path) {
      route = path.map(project);
      fraction = 0;
      view = null;
      layout();
    },
    mark(progress) {
      fraction = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
      draw();
    },
    clear() {
      route = [];
      view = null;
      delete canvas.dataset.basemap;
      const bounds = canvas.getBoundingClientRect();
      context.clearRect(0, 0, bounds.width, bounds.height);
    },
  };
}
