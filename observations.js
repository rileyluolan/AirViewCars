(() => {
  const data = window.AIRVIEW_OBSERVATIONS;
  if (!data) return;

  const units = {azimuth: '°', elevation: '°', range: ' m'};
  const measurement = (value, unit) => value.toFixed(1).replace('-', '−') + unit;

  function showMeasurements(panel, view) {
    panel.querySelectorAll('[data-angle]').forEach(field => {
      const key = field.dataset.angle;
      field.textContent = measurement(view[key], units[key]);
    });
  }

  function showPhoto(panel, view, alt) {
    const image = panel.querySelector('img');
    if (image.getAttribute('src') !== view.src) image.src = view.src;
    image.alt = alt;
    showMeasurements(panel, view);
    return image;
  }

  function setPressed(options, selected) {
    options.forEach(option => option.setAttribute('aria-pressed', String(option === selected)));
  }

  function vehiclePosition({azimuth, elevation, range}) {
    const direction = azimuth * Math.PI / 180;
    const pitch = elevation * Math.PI / 180;
    const groundRange = range * Math.cos(pitch);
    return [
      groundRange * Math.cos(direction),
      groundRange * Math.sin(direction),
      range * Math.sin(pitch),
    ];
  }

  const defaultAngle = {yaw: Math.PI / 7, pitch: Math.PI / 6};

  function frustumCorners(centre, length) {
    // As in the paper's overview, the glyph points toward the vehicle.
    const distance = Math.hypot(...centre);
    const horizontal = Math.hypot(centre[0], centre[1]);
    const forward = centre.map(value => -value / distance);
    const right = [-centre[1] / horizontal, centre[0] / horizontal, 0];
    const up = [-right[1] * centre[2] / distance, right[0] * centre[2] / distance, horizontal / distance];
    return [[-1,-1], [1,-1], [1,1], [-1,1]].map(([x, y]) => centre.map((value, axis) =>
      value + length * (forward[axis] + x * .54 * right[axis] + y * .36 * up[axis])));
  }

  function drawPositionMap(canvas, coordinates, current, angle, route, moving) {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const context = canvas.getContext('2d');
    if (!context || !width || !height) return [];
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(width * pixelRatio) || canvas.height !== Math.round(height * pixelRatio)) {
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
    }
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    context.clearRect(0, 0, width, height);

    // Orthographic projection of the vehicle frame. X points to the front, Y to the left.
    const {yaw, pitch} = angle;
    const sinYaw = Math.sin(yaw);
    const cosYaw = Math.cos(yaw);
    const sinPitch = Math.sin(pitch);
    const cosPitch = Math.cos(pitch);
    const scale = Math.min((width - 18) / 115, (height - 24) / (50 * (1 + sinPitch)));
    const origin = [width / 2, height / 2 + 25 * (1 - sinPitch) * scale];

    function project([x, y, z]) {
      return [
        origin[0] + (x * sinYaw - y * cosYaw) * scale,
        origin[1] - ((x * cosYaw + y * sinYaw) * sinPitch + z * cosPitch) * scale,
      ];
    }

    function trace(points) {
      context.beginPath();
      context.moveTo(...project(points[0]));
      for (let i = 1; i < points.length; i++) context.lineTo(...project(points[i]));
    }

    function stroke(points, color, dash = [], weight = 1) {
      context.setLineDash(dash);
      context.strokeStyle = color;
      context.lineWidth = weight;
      trace(points);
      context.stroke();
    }

    function ring(radius, z) {
      return Array.from({length: 65}, (_, i) => {
        const angle = i * Math.PI / 32;
        return [radius * Math.cos(angle), radius * Math.sin(angle), z];
      });
    }

    function circle(center, radius, color) {
      context.fillStyle = color;
      context.beginPath();
      context.arc(...center, radius, 0, 2 * Math.PI);
      context.fill();
    }

    const radius = 50 * scale;
    context.beginPath();
    context.ellipse(...origin, radius, radius, 0, Math.PI, 2 * Math.PI);
    context.ellipse(...origin, radius, radius * sinPitch, 0, 0, Math.PI);
    context.closePath();
    context.fillStyle = '#6aa9d20c';
    context.fill();
    context.strokeStyle = '#89b4ce76';
    context.lineWidth = 1;
    context.stroke();
    trace(ring(50, 0));
    context.fillStyle = '#6994ba13';
    context.fill();
    for (let ground = 10; ground <= 50; ground += 10) {
      stroke(ring(ground, 0), ground === 50 ? '#82aec487' : '#547c9950');
    }
    for (const latitude of [30, 60]) {
      const radians = latitude * Math.PI / 180;
      stroke(ring(50 * Math.cos(radians), 50 * Math.sin(radians)), '#7ea8c355');
    }
    for (let spoke = 0; spoke < 8; spoke++) {
      const az = spoke * Math.PI / 4;
      const meridian = Array.from({length: 25}, (_, i) => {
        const el = i * Math.PI / 48;
        const horizontal = 50 * Math.cos(el);
        return [horizontal * Math.cos(az), horizontal * Math.sin(az), 50 * Math.sin(el)];
      });
      stroke(meridian, '#6c9bb951');
      stroke([[0, 0, 0], meridian[0]], '#557c9959');
    }

    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = '#b9d0e1';
    context.font = '13px Arial, sans-serif';
    for (const [label, x, y] of [['Front', 57, 0], ['Rear', -57, 0], ['Left', 0, 57], ['Right', 0, -57]]) {
      const [px, py] = project([x, y, 0]);
      context.fillText(label, Math.min(width - 20, Math.max(20, px)), Math.min(height - 8, Math.max(8, py)));
    }

    const position = moving || coordinates[current];
    if (route) {
      stroke(route.points, '#b6d7ee75', [4, 4], 1.2);
      const travelled = Math.floor(route.progress * (route.points.length - 1));
      stroke([...route.points.slice(0, travelled + 1), position], '#ffd28fce', [], 1.6);
    }
    const [x, y] = position;
    const foot = [x, y, 0];
    stroke([[0, 0, 0], position], '#ffd28f9b');
    stroke([[0, 0, 0], foot, position], '#86b7d686', [3, 4]);
    circle(project(foot), 2.5, '#b0c7d999');
    circle(origin, 5, '#142639');
    circle(origin, 2.65, '#c7e6ff');

    function drawCamera(centre, emphasis) {
      const corners = frustumCorners(centre, emphasis ? 5.7 : 4.5);
      const shade = emphasis ? '#ffd28f' : '#8dc7ebc4';
      trace(corners);
      context.fillStyle = emphasis ? '#ffd28f4a' : '#9edaff20';
      context.fill();
      stroke([...corners, corners[0]], shade, [], emphasis ? 1.45 : 1);
      corners.forEach(corner => stroke([centre, corner], shade, [], emphasis ? 1.3 : 1));
      circle(project(centre), emphasis ? 2.4 : 1.6, shade);
    }

    const depth = ([x, y, z]) => -(x * cosYaw + y * sinYaw) * cosPitch + z * sinPitch;
    const ranked = coordinates.map((centre, i) => ({i, centre, depth: depth(centre)}));
    ranked.sort((a, b) => a.depth - b.depth).forEach(({i, centre}) => {
      if (i !== current) drawCamera(centre, false);
    });
    if (moving) drawCamera(coordinates[current], false);
    drawCamera(position, true);

    return coordinates.map((centre, i) => {
      const [x, y] = project(centre);
      return [x / width * 100, y / height * 100, i === current ? coordinates.length + 1 : ranked.findIndex(view => view.i === i)];
    });
  }

  function setupAtlas(atlas) {
    const captureOptions = [...atlas.querySelectorAll('[data-capture]')];
    const photo = atlas.querySelector('.atlas-photograph');
    const medium = atlas.querySelector('[data-atlas-medium]');
    const name = atlas.querySelector('[data-atlas-name]');
    const slider = atlas.querySelector('#view-slider');
    const counter = atlas.querySelector('[data-atlas-index]');
    const play = atlas.querySelector('[data-atlas-play]');
    const plot = atlas.querySelector('.atlas-plot');
    const canvas = plot.querySelector('canvas');
    const pointLayer = plot.querySelector('.atlas-points');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let renderer;
    try {
      renderer = window.createAirViewFlightRenderer?.(photo.querySelector('.flight-canvas'));
    } catch (error) {
      console.warn('3D flight preview:', error.message);
    }
    let capture;
    let coordinates;
    let points;
    let pose;
    let index = 0;
    let angle = {...defaultAngle};
    let drag;
    let flight;
    let route;
    let playing = false;
    let nextFlight;

    function drawMap() {
      const moving = flight && route.progress < 1 ? vehiclePosition(pose) : null;
      drawPositionMap(canvas, coordinates, index, angle, route, moving).forEach(([x, y, depth], i) => {
        points[i].style.left = x + '%';
        points[i].style.top = y + '%';
        points[i].style.zIndex = depth;
      });
    }

    function markDestination(next) {
      index = next;
      const view = capture.views[index];
      slider.value = index + 1;
      slider.setAttribute('aria-valuetext',
        `View ${index + 1} of ${capture.views.length}, azimuth ${measurement(view.azimuth, '°')}, ` +
        `elevation ${measurement(view.elevation, '°')}, distance ${measurement(view.range, ' metres')}`);
      counter.value = `${index + 1} / ${capture.views.length}`;
      setPressed(points, points[index]);
    }

    function photograph() {
      return showPhoto(photo, capture.views[index], `Drone photograph ${index + 1} of one ${capture.name}`);
    }

    function stopReplay() {
      clearTimeout(nextFlight);
      playing = false;
      play.textContent = 'Play views';
      play.setAttribute('aria-pressed', 'false');
    }

    function scheduleNext() {
      if (playing) nextFlight = setTimeout(() => flyTo((index + 1) % capture.views.length), 800);
    }

    function showArrived() {
      delete photo.dataset.flying;
      medium.textContent = 'Drone photograph';
    }

    function flyTo(next) {
      if (index === next) return;
      if (flight) cancelAnimationFrame(flight.frame);
      const from = pose;
      const target = capture.views[next];
      const change = (target.azimuth - from.azimuth + 540) % 360 - 180;
      function positionAt(t) {
        return {
          azimuth: (from.azimuth + change * t + 540) % 360 - 180,
          elevation: from.elevation + (target.elevation - from.elevation) * t,
          range: from.range + (target.range - from.range) * t,
        };
      }
      route = {
        points: Array.from({length: 33}, (_, i) => vehiclePosition(positionAt(i / 32))),
        progress: 0,
      };
      const move = {};
      flight = move;
      markDestination(next);
      drawMap();

      function arrive() {
        if (flight !== move) return;
        route.progress = 1;
        pose = target;
        drawMap();
        const image = photograph();
        const finish = () => {
          if (flight !== move) return;
          flight = undefined;
          showArrived();
          scheduleNext();
        };
        if (image.decode) image.decode().then(finish, finish);
        else finish();
      }
      if (reduced.matches) {
        arrive();
        return;
      }

      const duration = Math.min(2450, 950 + Math.abs(change) * 5.3 + Math.abs(target.range - from.range) * 12);
      function animate(model) {
        if (flight !== move) return;
        if (!model) medium.textContent = 'Camera path preview';
        let start;
        function frame(now) {
          if (flight !== move) return;
          start ??= now;
          const t = Math.min(1, (now - start) / duration);
          const eased = t * t * (3 - 2 * t);
          pose = positionAt(eased);
          route.progress = eased;
          if (model && renderer.draw(model, pose)) {
            photo.dataset.flying = '';
            medium.textContent = '3D flight preview';
            showMeasurements(photo, pose);
          }
          drawMap();
          if (t < 1) move.frame = requestAnimationFrame(frame);
          else arrive();
        }
        move.frame = requestAnimationFrame(frame);
      }

      if (renderer) {
        if (!photo.hasAttribute('data-flying')) medium.textContent = 'Loading 3D view';
        renderer.load(capture.reconstruction).then(animate);
      } else animate(null);
    }

    function chooseView(next) {
      stopReplay();
      flyTo(next);
    }

    function selectCapture(option) {
      stopReplay();
      if (flight) cancelAnimationFrame(flight.frame);
      flight = route = undefined;
      capture = data.captures[Number(option.dataset.capture)];
      setPressed(captureOptions, option);
      name.textContent = capture.name;
      coordinates = capture.views.map(vehiclePosition);
      points = capture.views.map((view, i) => {
        const point = document.createElement('button');
        point.type = 'button';
        point.className = 'atlas-point';
        point.tabIndex = -1;
        const label = `View ${i + 1}, ${measurement(view.azimuth, '°')} azimuth, ` +
          `${measurement(view.elevation, '°')} elevation, ${measurement(view.range, ' m')}`;
        point.setAttribute('aria-label', label);
        point.title = label;
        point.addEventListener('click', () => chooseView(i));
        return point;
      });
      pointLayer.replaceChildren(...points);
      slider.max = capture.views.length;
      pose = capture.views[0];
      markDestination(0);
      photograph();
      showArrived();
      drawMap();
      if (renderer && !reduced.matches && atlas.getBoundingClientRect().top < window.innerHeight) {
        void renderer.load(capture.reconstruction);
      }
    }

    function rotate(yaw, pitch) {
      angle = {yaw, pitch: Math.max(Math.PI / 15, Math.min(Math.PI / 3, pitch))};
      drawMap();
    }

    captureOptions.forEach(option => option.addEventListener('click', () => selectCapture(option)));
    atlas.querySelector('[data-atlas-reset]').addEventListener('click', () => rotate(defaultAngle.yaw, defaultAngle.pitch));
    plot.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0) return;
      drag = {id: event.pointerId, x: event.clientX, y: event.clientY, angle, rotated: false};
    });
    plot.addEventListener('pointermove', event => {
      if (drag?.id !== event.pointerId) return;
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      if (!drag.rotated && Math.hypot(dx, dy) < 4) return;
      if (!drag.rotated) {
        drag.rotated = true;
        plot.dataset.dragging = '';
        plot.setPointerCapture(event.pointerId);
      }
      rotate(drag.angle.yaw + dx * .011, drag.angle.pitch - dy * .008);
    });
    function release(event) {
      if (drag?.id !== event.pointerId) return;
      drag = undefined;
      delete plot.dataset.dragging;
    }
    plot.addEventListener('pointerup', release);
    plot.addEventListener('pointercancel', release);
    plot.addEventListener('lostpointercapture', release);
    plot.addEventListener('pointerleave', event => { if (!drag?.rotated) release(event); });
    const rotations = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1]};
    plot.addEventListener('keydown', event => {
      if (event.target !== plot || !rotations[event.key]) return;
      event.preventDefault();
      const [dx, dy] = rotations[event.key];
      rotate(angle.yaw + dx * Math.PI / 18, angle.pitch + dy * Math.PI / 36);
    });
    slider.addEventListener('input', () => chooseView(Number(slider.value) - 1));
    play.addEventListener('click', () => {
      if (playing) {
        stopReplay();
        return;
      }
      playing = true;
      play.textContent = 'Pause views';
      play.setAttribute('aria-pressed', 'true');
      if (!flight) flyTo((index + 1) % capture.views.length);
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) stopReplay(); });
    if ('IntersectionObserver' in window) {
      const visibility = new IntersectionObserver(([entry]) => {
        if (!entry.isIntersecting) stopReplay();
        else if (renderer && !reduced.matches) void renderer.load(capture.reconstruction);
      });
      visibility.observe(atlas);
    }
    atlas.dataset.ready = '';
    selectCapture(captureOptions[0]);
    if ('ResizeObserver' in window) new ResizeObserver(drawMap).observe(plot);
    else window.addEventListener('resize', drawMap);
  }

  function setupComparisons(section) {
    const buttons = [...section.querySelectorAll('[data-pair]')];
    const panels = [...section.querySelectorAll('[data-pair-photo]')];

    function choosePair(button) {
      const pair = data.comparisons[Number(button.dataset.pair)];
      setPressed(buttons, button);
      panels.forEach(panel => {
        const model = panel.querySelector('figcaption').textContent.trim();
        showPhoto(panel, pair[panel.dataset.pairPhoto], `${pair.label} aerial photograph of a ${model}`);
      });
    }

    buttons.forEach(button => button.addEventListener('click', () => choosePair(button)));
    choosePair(buttons[0]);
    section.dataset.ready = '';
  }

  setupAtlas(document.getElementById('camera-atlas'));
  setupComparisons(document.getElementById('compare-models'));
})();
