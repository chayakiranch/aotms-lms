import * as T from '../vendor/three-r180/studio.js';

// A fixed, 16:10 illustrative UI. Draw once at display resolution, then mipmap
// so lesson titles and icons remain stable under camera motion.
function lessonsPreview(desktop) {
  const canvas = document.createElement('canvas');
  canvas.width = desktop ? 1920 : 1280;
  canvas.height = canvas.width * 5 / 8;
  const c = canvas.getContext('2d');
  c.scale(canvas.width / 1280, canvas.width / 1280);
  const box = (x, y, w, h, radius, color) => {
    c.fillStyle = color;
    c.beginPath();
    c.roundRect(x, y, w, h, radius);
    c.fill();
  };
  const text = (label, x, y, size, color = '#f5f8ff', weight = 600) => {
    c.fillStyle = color;
    c.font = weight + ' ' + size + 'px Inter, sans-serif';
    c.fillText(label, x, y);
  };
  const muted = '#9baed3';
  box(0, 0, 1280, 800, 0, '#091125');
  box(0, 0, 228, 800, 0, '#0f1931');
  text('AOTMS', 36, 70, 36, '#ffffff', 800);
  box(18, 208, 192, 60, 13, '#275fe6');
  ['Overview', 'My lessons', 'Study plan', 'Progress', 'Certificates'].forEach((name, i) => {
    const y = 170 + i * 76;
    const ink = i === 1 ? '#fff' : muted;
    const icon = new Path2D([
      'M1 1h8v8H1zM15 1h8v8h-8zM1 15h8v8H1zM15 15h8v8h-8z',
      'M1 3l11 3 11-3v17l-11 3-11-3zM12 6v17',
      'M2 5h20v17H2zM2 11h20M7 1v7M17 1v7',
      'M3 22V12m8 10V3m8 19V8',
      'M12 17a8 8 0 110-16 8 8 0 010 16zm-5-2v9l5-3 5 3v-9'
    ][i]);
    c.save();
    c.translate(35, y - 20);
    c.lineWidth = 2;
    c.strokeStyle = ink;
    c.stroke(icon);
    c.restore();
    text(name, 75, y, 21, ink, 500);
  });
  text('My lessons', 272, 86, 56);
  text('Sample preview', 960, 74, 25, muted, 500);
  box(1180, 37, 56, 56, 28, '#284e9c');
  text('A', 1198, 74, 26);
  const cover = c.createLinearGradient(270, 138, 1150, 425);
  cover.addColorStop(0, '#183da2');
  cover.addColorStop(0.5, '#102c7f');
  cover.addColorStop(1, '#060e44');
  box(268, 130, 968, 312, 25, cover);
  c.save();
  c.clip();
  for (let i = 0; i < 90; i++) {
    c.strokeStyle = 'hsla(' + (220 - i * 0.4) + ',100%,68%,' + (0.15 + i / 200) + ')';
    c.lineWidth = 1.8;
    c.beginPath();
    c.moveTo(570, 480 + i);
    c.bezierCurveTo(940, 480 - i * 3, 987, 55 + i * 5, 1280, 94 + i);
    c.stroke();
  }
  c.restore();
  text('PYTHON ESSENTIALS    /    03', 308, 194, 24, '#98dfff', 700);
  text('Working with lists', 306, 275, 57);
  box(308, 321, 264, 74, 37, 'white');
  text('Resume lesson', 339, 368, 27, '#0a214e');
  text('Course lessons', 270, 510, 33);
  text('2 of 4 complete', 1022, 508, 26, muted, 500);
  c.lineCap = 'round';
  ['First steps', 'Variables', 'Working with lists', 'Loops'].forEach((label, i) => {
    const x = 268 + i % 2 * 492;
    const y = 540 + Math.floor(i / 2) * 116;
    box(x, y, 476, 100, 18, i === 2 ? '#193b80' : '#121f3a');
    box(x + 24, y + 24, 52, 52, 26, i < 2 ? '#14484d' : '#244989');
    if (i < 2) {
      c.beginPath();
      c.moveTo(x + 38, y + 50);
      c.lineTo(x + 47, y + 59);
      c.lineTo(x + 63, y + 41);
      c.lineWidth = 5;
      c.strokeStyle = '#65f0cd';
      c.stroke();
    } else {
      text('0' + (i + 1), x + 34, y + 59, 24);
    }
    text(label, x + 98, y + 60, 31, i === 3 ? muted : '#fff');
  });
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = desktop ? 4 : 2;
  return texture;
}

// Equirectangular linear HDR radiance. Narrow strips define the milled edges,
// and a broad overhead softbox lights the palm rest. The rig stays world-fixed.
function studioLight(renderer) {
  const width = 512, height = 256;
  const pixels = new Uint16Array(width * height * 4);
  const lights = [
    // longitude, elevation, half-width, half-height, linear RGB
    [-1.45, 0.32, 0.11, 0.65, 2.4, 9, 22],
    [1.36, 0.12, 0.085, 0.78, 9.2, 6, 17],
    [-0.58, 1.15, 0.92, 0.36, 1.4, 1.65, 2.1],
    [-2.18, 0.36, 0.23, 0.32, 0.22, 2.8, 12],
    [-2.8, 0.58, 0.58, 0.18, 1.4, 1.85, 2.9],
    [-2.47, 0.29, 0.065, 0.34, 1.4, 6, 20],
    [-2.92, 0.39, 0.065, 0.19, 1.6, 3.2, 8.6],
    [-2.74, 0.06, 0.24, 0.06, 0.2, 0.58, 1.8],
    [0.02, -0.27, 0.72, 0.12, 1.8, 2.2, 3.0],
    [2.65, 0.7, 0.24, 0.11, 4.4, 5.1, 7],
    [0.48, 0.12, 0.48, 0.07, 1.9, 2.3, 3.1]
  ];
  const half = T.DataUtils.toHalfFloat;
  // The rectangular lights are separable. Evaluate longitude once per column
  // and skip strips outside each row while preserving HDR accumulation order.
  const strips = lights.map(([az, el, w, h, red, green, blue]) => {
    const horizontal = new Float64Array(width);
    for (let x = 0; x < width; x++) {
      const longitude = (0.5 - 2 * (x / width - 0.5)) * Math.PI;
      const dx = Math.abs(longitude - az);
      horizontal[x] = Math.min(dx, 2 * Math.PI - dx) / w;
    }
    return { el, h, red, green, blue, horizontal, vertical: 0 };
  });
  const row = [];
  for (let y = 0; y < height; y++) {
    const elevation = Math.PI * (y / height - 0.5);
    row.length = 0;
    for (const strip of strips) {
      strip.vertical = Math.abs(elevation - strip.el) / strip.h;
      if (strip.vertical < 1.1) row.push(strip);
    }
    for (let x = 0; x < width; x++) {
      let r = 0.085, g = 0.105, b = 0.15;
      for (let j = 0; j < row.length; j++) {
        const { horizontal, vertical, red, green, blue } = row[j];
        if (horizontal[x] >= 1.1) continue;
        const amount = Math.min(1, (1.1 - Math.max(horizontal[x], vertical)) * 4);
        r += red * amount;
        g += green * amount;
        b += blue * amount;
      }
      const i = 4 * (y * width + x);
      pixels[i] = half(r);
      pixels[i + 1] = half(g);
      pixels[i + 2] = half(b);
      pixels[i + 3] = half(1);
    }
  }
  const hdr = new T.DataTexture(pixels, width, height, T.RGBAFormat, T.HalfFloatType);
  hdr.mapping = T.EquirectangularReflectionMapping;
  hdr.needsUpdate = true;
  const pmrem = new T.PMREMGenerator(renderer);
  try {
    return pmrem.fromEquirectangular(hdr);
  } finally {
    hdr.dispose();
    pmrem.dispose();
  }
}

function finishLaptop(model, desktop) {
  const screen = model.getObjectByName('screen');
  const body = model.getObjectByName('base');
  if (!screen?.isMesh || !body?.material.map) throw new Error('Unexpected laptop asset');
  const { position } = screen.geometry.attributes;
  // The original screen has four vertices in the local XZ plane and no UVs.
  const uv = [];
  for (let i = 0; i < position.count; i++) {
    uv.push(0.5 + position.getX(i) / 2, 0.5 + position.getZ(i) * 0.8);
  }
  screen.geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  screen.material.emissive.set(0xffffff);
  screen.material.emissiveMap = lessonsPreview(desktop);
  screen.material.envMapIntensity = 0.12;
  screen.material.roughness = 0.23;
  body.material.color.setRGB(0.86, 0.89, 1);
  body.material.envMapIntensity = 1.25;
  body.material.normalScale.setScalar(0.55);
  body.material.roughness = 0.88;
  body.material.map.anisotropy = desktop ? 8 : 2;
}

// The GLB's lid group owns both the metal shell and the screen. Its authored
// pose is fully open. Offset the pivot slightly to clear the keyboard deck.
function laptopPose(scene, display) {
  const lid = scene.getObjectByName('lid');
  const openAngle = lid.rotation.x;
  const radius = 0.0026;
  const pivotY = lid.position.y - radius * Math.cos(openAngle);
  const pivotZ = lid.position.z - radius * Math.sin(openAngle);
  return ({ hinge, wake }) => {
    const angle = openAngle * hinge;
    lid.rotation.x = angle;
    lid.position.y = pivotY + radius * Math.cos(angle);
    lid.position.z = pivotZ + radius * Math.sin(angle);
    display.emissiveIntensity = wake;
    display.emissiveMap.offset.y = (1 - wake) * 0.045;
  };
}

// The reflection is rendered from a camera mirrored about the desk. Its
// footprint softens with distance from the chassis and is omitted on tablets.
function desk(reflection, isLight) {
  const material = new T.ShaderMaterial({
    uniforms: {
      mirror: { value: reflection?.texture || null },
      resolution: { value: [1, 1] },
      lightMode: { value: isLight ? 1.0 : 0.0 }
    },
    defines: reflection ? { REFLECT: 1 } : {},
    vertexShader: `
      varying vec3 world;
      void main(){
        world = (modelMatrix * vec4(position, 1.)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
      }`,
    fragmentShader: `
      varying vec3 world;
      uniform sampler2D mirror;
      uniform vec2 resolution;
      uniform float lightMode;
      float spot(vec2 p, vec2 scale) {
        p /= scale;
        return exp(-dot(p,p));
      }
      void main(){
        vec2 uv = gl_FragCoord.xy / resolution;
        vec2 p = world.xz;
        vec2 edge = abs(p) - vec2(.148,.104);
        float d = length(max(edge,0.)) - .008;
        float occlusion = smoothstep(-.005,.013,d)*.75 + smoothstep(0.,.06,d)*.25;
        float edgeFade = 1.-smoothstep(.19,.55,-p.y);
        if (lightMode > 0.5) {
          float tightShadow = pow(1. - occlusion, 1.55) * .54;
          float wideShadow = .16 * exp(-max(0., d) * 18.);
          float shadow = clamp(tightShadow + wideShadow, 0., .64);
          float cyanGlow = spot(p - vec2(-.16, -.035), vec2(.095, .19));
          float violetGlow = spot(p - vec2(.16, -.08), vec2(.095, .20));
          float studioGlowAlpha = clamp(cyanGlow * .09 + violetGlow * .09, 0., .14) * occlusion;
          vec3 shadowTint = vec3(.018, .032, .072);
          vec3 glowTint = vec3(.08, .36, .72) * cyanGlow + vec3(.32, .16, .68) * violetGlow;
          vec3 col = mix(shadowTint, glowTint, clamp(studioGlowAlpha / max(shadow + studioGlowAlpha, .001), 0., 1.));
          float alpha = clamp(shadow + studioGlowAlpha, 0., .66);
          #ifdef REFLECT
            vec3 blurred = vec3(0.);
            float radius = min(.028,.004 + max(d,0.) * .23);
            for (int i=0;i<12;i++) {
              float angle = float(i)*2.4;
              vec2 offset = vec2(cos(angle)*.22,sin(angle)) * radius * sqrt(float(i)/12.);
              blurred += texture2D(mirror,vec2(uv.x,1.-uv.y)+offset).rgb;
            }
            vec3 refl = (blurred / 12.) * exp(-max(0.,d) * 12.);
            float reflLum = dot(refl, vec3(.299, .587, .114));
            col += refl * vec3(.45, .64, .95) * .28 * occlusion;
            alpha = clamp(alpha + reflLum * .14 * occlusion, 0., .70);
          #endif
          alpha *= edgeFade;
          gl_FragColor = vec4(col, alpha);
          #include <colorspace_fragment>
          gl_FragColor.rgb *= gl_FragColor.a;
          return;
        }
        vec3 blue = vec3(.003,.052,.32);
        vec3 light = blue * spot(p-vec2(-.16,-.035),vec2(.065,.17));
        light += vec3(.045,.016,.12)*spot(p-vec2(.15,-.12),vec2(.06,.19));
        light += vec3(.003,.01,.065)*spot(p-vec2(0.,-.18),vec2(.29,.25));
        float grain = fract(sin(dot(floor(p*4900.),vec2(11.39,83.41)))*4382.23);
        light *= .74 + .52 * grain;
        #ifdef REFLECT
          vec3 blurred = vec3(0.);
          float radius = min(.028,.004 + max(d,0.) * .23);
          for (int i=0;i<12;i++) {
            float angle = float(i)*2.4;
            vec2 offset = vec2(cos(angle)*.22,sin(angle)) * radius * sqrt(float(i)/12.);
            blurred += texture2D(mirror,vec2(uv.x,1.-uv.y)+offset).rgb;
          }
          light += blurred * vec3(.07,.11,.21) / 12. * exp(-max(0.,d)*16.);
        #endif
        light += vec3(.0024,.0035,.006);
        gl_FragColor = vec4(light * (.08+.92*occlusion),edgeFade);
        #include <colorspace_fragment>
        gl_FragColor.rgb *= gl_FragColor.a;
      }`
  });
  const plane = new T.Mesh(new T.PlaneGeometry(2.8, 2.8), material);
  plane.rotation.x = -Math.PI / 2;
  return plane;
}

function release(scene) {
  const resources = new Set();
  scene.traverse(node => {
    if (!node.isMesh) return;
    resources.add(node.geometry);
    resources.add(node.material);
    for (const value of Object.values(node.material)) {
      if (value?.isTexture) resources.add(value);
    }
  });
  for (const resource of resources) {
    if (resource.isTexture) resource.image?.close?.();
    resource.dispose();
  }
  scene.clear();
}

export async function createStudio(canvas, gl, desktop, signal) {
  const url = new URL('../assets/landing/laptop.glb', import.meta.url);
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('Laptop unavailable (' + response.status + ')');
  const bytes = await response.arrayBuffer();
  signal.throwIfAborted();
  const { scene } = await new T.GLTFLoader().parseAsync(bytes, '');
  const camera = new T.PerspectiveCamera(30, 1.5, 0.02, 3);
  const reflected = camera.clone();
  let renderer, reflection, lighting;
  function dispose() {
    canvas.remove();
    release(scene);
    reflection?.dispose();
    lighting?.dispose();
    renderer?.dispose();
  }
  try {
    signal.throwIfAborted();
    finishLaptop(scene, desktop);
    renderer = new T.WebGLRenderer({ canvas, context: gl, alpha: true, antialias: desktop });
    renderer.setPixelRatio(desktop ? Math.min(devicePixelRatio * 1.25, 1.65) : 1);
    lighting = studioLight(renderer);
    scene.environment = lighting.texture;
    const key = new T.DirectionalLight(0xe1efff, 2.5);
    key.position.set(-1, 3, 1);
    scene.add(key);
    const rim = new T.DirectionalLight(0x448aff, 3.8);
    rim.position.set(-1.8, 0.5, -1.75);
    scene.add(rim);
    if (desktop) {
      const strip = new T.DirectionalLight(0x539fff, 0.38);
      strip.position.set(-0.6, 0.12, -1);
      scene.add(strip);
    }
    const isInitialLight = document.documentElement.dataset.theme === 'light';
    const lightEdgeLeft = new T.DirectionalLight(0x56d8ff, isInitialLight ? 0.85 : 0);
    lightEdgeLeft.position.set(-1.6, 0.65, -0.95);
    scene.add(lightEdgeLeft);
    const lightEdgeRight = new T.DirectionalLight(0xa78bfa, isInitialLight ? 0.95 : 0);
    lightEdgeRight.position.set(1.55, 0.75, -1.1);
    scene.add(lightEdgeRight);
    const lightFrontFill = new T.DirectionalLight(0xeef5ff, isInitialLight ? 0.42 : 0);
    lightFrontFill.position.set(0.2, 0.9, 1.8);
    scene.add(lightFrontFill);
    if (desktop) reflection = new T.WebGLRenderTarget(384, 256);
    const floor = desk(reflection, isInitialLight);
    scene.add(floor);
    // Let the browser present the opening between environment and model work.
    if (window.scheduler?.yield) await window.scheduler.yield();
    signal.throwIfAborted();
    // Submit the shader work ahead of the first visible frame. Avoid polling
    // for completion on a renderer that might be disposed during a resize.
    renderer.compile(scene, camera);
    if (window.scheduler?.yield) await window.scheduler.yield();
    signal.throwIfAborted();
    const body = scene.getObjectByName('base').material;
    const display = scene.getObjectByName('screen').material;
    const pose = laptopPose(scene, display);
    const maps = new Set([body.map, body.normalMap, body.roughnessMap, body.metalnessMap, display.emissiveMap]);
    for (const map of maps) {
      if (!map) continue;
      renderer.initTexture(map);
      if (window.scheduler?.yield) await window.scheduler.yield();
      signal.throwIfAborted();
    }
    let width, heightPx;
    function draw(progress, shot, w, h) {
      if (signal.aborted) return;
      if (width !== w || heightPx !== h) {
        width = w;
        heightPx = h;
        renderer.setSize(w, h, false);
        floor.material.uniforms.resolution.value = [canvas.width, canvas.height];
        camera.aspect = canvas.width / canvas.height;
        camera.updateProjectionMatrix();
      }
      pose(shot);
      // Orbit around the hinge and keep the desk, contact shadow and mirror
      // registered. Finish at the original framing for scroll and reverse.
      const turn = 1 - shot.turn;
      const yaw = 0.32 + (desktop ? 1.22 : 0.7) * turn - 0.24 * progress;
      // Give the lid headroom as its front edge swings up closest to the lens.
      const lift = Math.sin(Math.PI * shot.hinge) ** 2;
      const distance = 0.605 - 0.083 * turn - 0.035 * progress + 0.035 * lift;
      const height = 0.018 + 0.061 * shot.hinge + 0.016 * progress + 0.018 * lift;
      const targetZ = -0.032 * shot.hinge;
      camera.position.set(distance * Math.sin(yaw), 0.225 + 0.16 * turn + 0.054 * progress, distance * Math.cos(yaw));
      camera.lookAt(0, height, targetZ);
      if (reflection) {
        reflected.copy(camera);
        reflected.position.y *= -1;
        reflected.lookAt(0, -height, targetZ);
        floor.visible = false;
        renderer.setRenderTarget(reflection);
        renderer.render(scene, reflected);
        renderer.setRenderTarget(null);
        floor.visible = true;
      }
      renderer.render(scene, camera);
    }
    function setTheme(isLight) {
      floor.material.uniforms.lightMode.value = isLight ? 1.0 : 0.0;
      lightEdgeLeft.intensity = isLight ? 0.85 : 0;
      lightEdgeRight.intensity = isLight ? 0.95 : 0;
      lightFrontFill.intensity = isLight ? 0.42 : 0;
    }
    return { draw, dispose, setTheme };
  } catch (error) {
    dispose();
    throw error;
  }
}

// Paper and foil are shaded beneath the HTML typography. The parent supplies
// perspective for both layers, so text reflows and stays selectable at any zoom.
export function createPaper(canvas, gl) {
  const renderer = new T.WebGLRenderer({ canvas, context: gl });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(45, 1, 0.01, 5);
  camera.position.z = 1 / Math.tan(Math.PI / 8);
  const material = new T.ShaderMaterial({
    uniforms: { travel: { value: 0 }, aspect: { value: 1 } },
    vertexShader: `
      varying vec2 sheet;
      void main() {
        sheet = uv;
        vec3 p = position;
        // A shallow bow across the sheet catches the moving softbox.
        p.z += .013 * (1. - p.x*p.x) * cos(p.y * 2.);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.);
      }`,
    fragmentShader: `
      varying vec2 sheet;
      uniform float travel;
      uniform float aspect;
      float noise(vec2 p) {
        vec3 q = fract(p.xyx * vec3(.1031,.1030,.0973));
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      float stroke(float distance, float width) {
        return 1. - smoothstep(width, width + fwidth(distance), abs(distance));
      }
      void main() {
        vec2 p = (sheet-.5) * vec2(aspect,1.);
        vec2 edge = min(sheet,1.-sheet) * vec2(aspect,1.);
        float d = min(edge.x, edge.y);
        float fibre = noise(floor(p*vec2(630.,1970.))) - .5;
        float grain = noise(floor(p*1370.)) - .5;
        float roll = sin(4.*p.x + p.y*2. + travel*1.8);
        float sheen = exp(-pow(abs(p.x-.6*p.y+1.2-2.4*travel)*4.,2.));
        vec3 ivory = mix(vec3(.80,.735,.603), vec3(.99,.968,.891),
          .76+.13*roll-.22*length(p)+.17*sheen);
        ivory += grain*.06 + fibre*.032;
        float border = max(stroke(d-.031,.0019), stroke(d-.042,.00045));
        vec2 corner = edge - .048;
        float a = atan(corner.y,corner.x);
        float r = length(corner);
        float waves = stroke(sin(180.*r + 4.*sin(8.*a + r*18.)),.07);
        float engraving = waves * smoothstep(.04,.06,d) * (1.-smoothstep(.04,.29,r));
        vec3 foil = mix(vec3(.27,.119,.026),vec3(.97,.73,.31),
                        .36+.2*roll+.4*sheen+grain*.1);
        float medallion = stroke(r-.024,.001) * smoothstep(.023,.027,d);
        vec3 paper = mix(ivory, foil, max(max(border,medallion), engraving*.34));
        gl_FragColor = vec4(paper,1.);
        #include <colorspace_fragment>
      }`
  });
  const paper = new T.Mesh(new T.PlaneGeometry(2, 2, 48, 28), material);
  scene.add(paper);
  let width, height;
  return {
    draw(progress, shot, w, h) {
      if (width !== w || height !== h) {
        width = w;
        height = h;
        renderer.setSize(width, height, false);
        camera.aspect = material.uniforms.aspect.value = width / height;
        paper.scale.set(camera.aspect * 1.015, 1.015, 1);
        camera.updateProjectionMatrix();
      }
      material.uniforms.travel.value = progress;
      renderer.render(scene, camera);
    },
    dispose() {
      canvas.remove();
      release(scene);
      renderer.dispose();
    }
  };
}
