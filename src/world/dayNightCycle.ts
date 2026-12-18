import * as THREE from 'three';

export interface AtmosphereState {
  hour: number;
  phase: string;
  skyTop: THREE.Color;
  skyMid: THREE.Color;
  skyHorizon: THREE.Color;
  fogColor: THREE.Color;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  keyLightColor: THREE.Color;
  keyLightIntensity: number;
  keyLightPos: THREE.Vector3;
  rimLightColor: THREE.Color;
  rimLightIntensity: number;
  oceanShallow: THREE.Color;
  oceanDeep: THREE.Color;
  oceanFoam: THREE.Color;
  oceanSpecColor: THREE.Color;
  oceanSpecStrength: number;
  cloudColor: THREE.Color;
  starOpacity: number;
  moonOpacity: number;
  sunOpacity: number;
  moonPos: THREE.Vector3;
  sunPos: THREE.Vector3;
  nightFactor: number;
}

interface Keyframe {
  hour: number;
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  keyColor: string;
  keyIntensity: number;
  rimColor: string;
  rimIntensity: number;
  oceanShallow: string;
  oceanDeep: string;
  oceanFoam: string;
  oceanSpecColor: string;
  oceanSpecStrength: number;
  cloudColor: string;
  starOpacity: number;
  moonOpacity: number;
  sunOpacity: number;
  nightFactor: number;
}

const PRESETS: Record<string, number> = {
  night: 22.0,
  midnight: 0.0,
  dawn: 6.25,
  sunrise: 6.25,
  day: 12.5,
  noon: 12.5,
  sunset: 18.25,
  dusk: 18.25,
};

const KEYFRAMES: Keyframe[] = [
  {
    hour: 0.0,
    skyTop: '#0b1736',
    skyMid: '#163160',
    skyHorizon: '#193660',
    hemiSky: '#7fb0fa',
    hemiGround: '#1a2944',
    hemiIntensity: 1.0,
    keyColor: '#f5ecd8',
    keyIntensity: 2.1,
    rimColor: '#5ea4ff',
    rimIntensity: 0.52,
    oceanShallow: '#1e8da6',
    oceanDeep: '#0b2d53',
    oceanFoam: '#d8f3ff',
    oceanSpecColor: '#f2f0d5',
    oceanSpecStrength: 0.5,
    cloudColor: '#d0dcef',
    starOpacity: 0.85,
    moonOpacity: 1.0,
    sunOpacity: 0.0,
    nightFactor: 1.0,
  },
  {
    hour: 4.8,
    skyTop: '#132248',
    skyMid: '#2d3b6b',
    skyHorizon: '#63537d',
    hemiSky: '#8fa3db',
    hemiGround: '#242e48',
    hemiIntensity: 0.96,
    keyColor: '#ffd2b2',
    keyIntensity: 1.55,
    rimColor: '#6b94d9',
    rimIntensity: 0.45,
    oceanShallow: '#228d9f',
    oceanDeep: '#10355d',
    oceanFoam: '#e4f4ff',
    oceanSpecColor: '#ffdfc0',
    oceanSpecStrength: 0.45,
    cloudColor: '#d5cbe0',
    starOpacity: 0.45,
    moonOpacity: 0.6,
    sunOpacity: 0.08,
    nightFactor: 0.78,
  },
  {
    hour: 6.3,
    skyTop: '#2b5797',
    skyMid: '#7c93c4',
    skyHorizon: '#ffa972',
    hemiSky: '#ffd9bc',
    hemiGround: '#544a42',
    hemiIntensity: 1.12,
    keyColor: '#ffcb8c',
    keyIntensity: 2.35,
    rimColor: '#75a6eb',
    rimIntensity: 0.48,
    oceanShallow: '#2fb7c8',
    oceanDeep: '#135785',
    oceanFoam: '#fff4eb',
    oceanSpecColor: '#ffd49c',
    oceanSpecStrength: 0.62,
    cloudColor: '#ffe3d2',
    starOpacity: 0.0,
    moonOpacity: 0.08,
    sunOpacity: 0.95,
    nightFactor: 0.25,
  },
  {
    hour: 9.5,
    skyTop: '#2a79de',
    skyMid: '#68b4f2',
    skyHorizon: '#bce5f7',
    hemiSky: '#dff6ff',
    hemiGround: '#6f7c61',
    hemiIntensity: 1.22,
    keyColor: '#fff6e0',
    keyIntensity: 2.55,
    rimColor: '#8cc7ff',
    rimIntensity: 0.42,
    oceanShallow: '#38d2d8',
    oceanDeep: '#0c77a8',
    oceanFoam: '#f4fcff',
    oceanSpecColor: '#fff7e0',
    oceanSpecStrength: 0.56,
    cloudColor: '#ffffff',
    starOpacity: 0.0,
    moonOpacity: 0.0,
    sunOpacity: 1.0,
    nightFactor: 0.0,
  },
  {
    hour: 13.0,
    skyTop: '#2570d8',
    skyMid: '#63b0f4',
    skyHorizon: '#c2e9fc',
    hemiSky: '#e4f8ff',
    hemiGround: '#758266',
    hemiIntensity: 1.25,
    keyColor: '#fff8ea',
    keyIntensity: 2.65,
    rimColor: '#91c9ff',
    rimIntensity: 0.4,
    oceanShallow: '#3ad5db',
    oceanDeep: '#0d7bad',
    oceanFoam: '#f6fdff',
    oceanSpecColor: '#fff9e6',
    oceanSpecStrength: 0.55,
    cloudColor: '#ffffff',
    starOpacity: 0.0,
    moonOpacity: 0.0,
    sunOpacity: 1.0,
    nightFactor: 0.0,
  },
  {
    hour: 16.8,
    skyTop: '#2a5dae',
    skyMid: '#6f92cc',
    skyHorizon: '#f2c89c',
    hemiSky: '#ffe3bd',
    hemiGround: '#595046',
    hemiIntensity: 1.15,
    keyColor: '#ffdd9e',
    keyIntensity: 2.45,
    rimColor: '#76a4e8',
    rimIntensity: 0.45,
    oceanShallow: '#2ebac7',
    oceanDeep: '#105c8c',
    oceanFoam: '#fff5ec',
    oceanSpecColor: '#ffdea6',
    oceanSpecStrength: 0.62,
    cloudColor: '#ffebd6',
    starOpacity: 0.0,
    moonOpacity: 0.05,
    sunOpacity: 1.0,
    nightFactor: 0.18,
  },
  {
    hour: 18.3,
    skyTop: '#1b2b60',
    skyMid: '#7c4878',
    skyHorizon: '#f2825e',
    hemiSky: '#ffb494',
    hemiGround: '#322b44',
    hemiIntensity: 1.05,
    keyColor: '#ff9a63',
    keyIntensity: 2.05,
    rimColor: '#698cd6',
    rimIntensity: 0.5,
    oceanShallow: '#279ab3',
    oceanDeep: '#11416e',
    oceanFoam: '#ffe9df',
    oceanSpecColor: '#ffa670',
    oceanSpecStrength: 0.68,
    cloudColor: '#f7b9ac',
    starOpacity: 0.25,
    moonOpacity: 0.45,
    sunOpacity: 0.85,
    nightFactor: 0.85,
  },
  {
    hour: 20.0,
    skyTop: '#0d1d45',
    skyMid: '#1a366b',
    skyHorizon: '#23426e',
    hemiSky: '#87b5fa',
    hemiGround: '#1c2a44',
    hemiIntensity: 1.02,
    keyColor: '#e8eeff',
    keyIntensity: 2.0,
    rimColor: '#5fa4ff',
    rimIntensity: 0.55,
    oceanShallow: '#2092ac',
    oceanDeep: '#0d325b',
    oceanFoam: '#dcf5ff',
    oceanSpecColor: '#f2f0d5',
    oceanSpecStrength: 0.52,
    cloudColor: '#d4dff2',
    starOpacity: 0.78,
    moonOpacity: 0.92,
    sunOpacity: 0.0,
    nightFactor: 1.0,
  },
  {
    hour: 22.0,
    skyTop: '#0b1838',
    skyMid: '#173262',
    skyHorizon: '#193660',
    hemiSky: '#85b6ff',
    hemiGround: '#1b2b46',
    hemiIntensity: 1.05,
    keyColor: '#fff2d6',
    keyIntensity: 2.25,
    rimColor: '#62a8ff',
    rimIntensity: 0.55,
    oceanShallow: '#1f90aa',
    oceanDeep: '#0c2f57',
    oceanFoam: '#dff7ff',
    oceanSpecColor: '#f5f1d4',
    oceanSpecStrength: 0.52,
    cloudColor: '#d8e3f5',
    starOpacity: 0.82,
    moonOpacity: 1.0,
    sunOpacity: 0.0,
    nightFactor: 1.0,
  },
  {
    hour: 24.0,
    skyTop: '#0b1736',
    skyMid: '#163160',
    skyHorizon: '#193660',
    hemiSky: '#7fb0fa',
    hemiGround: '#1a2944',
    hemiIntensity: 1.0,
    keyColor: '#f5ecd8',
    keyIntensity: 2.1,
    rimColor: '#5ea4ff',
    rimIntensity: 0.52,
    oceanShallow: '#1e8da6',
    oceanDeep: '#0b2d53',
    oceanFoam: '#d8f3ff',
    oceanSpecColor: '#f2f0d5',
    oceanSpecStrength: 0.5,
    cloudColor: '#d0dcef',
    starOpacity: 0.85,
    moonOpacity: 1.0,
    sunOpacity: 0.0,
    nightFactor: 1.0,
  },
];

const tmpColorA = new THREE.Color();
const tmpColorB = new THREE.Color();

function lerpColor(hexA: string, hexB: string, t: number, out = new THREE.Color()): THREE.Color {
  tmpColorA.set(hexA);
  tmpColorB.set(hexB);
  return out.copy(tmpColorA).lerp(tmpColorB, t);
}

export function normalizeHour(hour: number): number {
  const h = hour % 24;
  return h < 0 ? h + 24 : h;
}

export function parseDefaultTimeOfDay(raw?: string): number {
  if (!raw) return 22.0;
  const trimmed = raw.trim().toLowerCase();
  if (trimmed in PRESETS) {
    return PRESETS[trimmed];
  }
  const parsed = Number(trimmed);
  if (Number.isFinite(parsed)) {
    return normalizeHour(parsed);
  }
  return 22.0;
}

export function formatTimeOfDay(hour: number): string {
  const norm = normalizeHour(hour);
  let hh = Math.floor(norm);
  let mm = Math.round((norm - hh) * 60);
  if (mm >= 60) {
    mm = 0;
    hh = (hh + 1) % 24;
  }
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function getTimePhaseLabel(hour: number): string {
  const h = normalizeHour(hour);
  if (h >= 5.0 && h < 7.8) return 'Dawn';
  if (h >= 7.8 && h < 17.0) return 'Day';
  if (h >= 17.0 && h < 19.6) return 'Sunset';
  return 'Night';
}

export function sampleAtmosphere(rawHour: number): AtmosphereState {
  const hour = normalizeHour(rawHour);

  let k0 = KEYFRAMES[0];
  let k1 = KEYFRAMES[KEYFRAMES.length - 1];
  for (let i = 0; i < KEYFRAMES.length - 1; i++) {
    if (hour >= KEYFRAMES[i].hour && hour <= KEYFRAMES[i + 1].hour) {
      k0 = KEYFRAMES[i];
      k1 = KEYFRAMES[i + 1];
      break;
    }
  }

  const span = Math.max(0.0001, k1.hour - k0.hour);
  const rawT = THREE.MathUtils.clamp((hour - k0.hour) / span, 0, 1);
  const t = rawT * rawT * (3 - 2 * rawT);

  // Sun arc: rises East (+X) around 06:00, arcs across North/Zenith sky, sets West (-X) around 18:30
  const sunArc = ((hour - 6.0) / 12.5) * Math.PI;
  const sunPos = new THREE.Vector3(
    Math.cos(sunArc) * 195,
    Math.sin(sunArc) * 155,
    -135 - Math.sin(sunArc) * 35
  );

  // Moon arc: anchored at (-92, 118, -210) at 22:00 so it frames beside Summit Sanctuary
  const nightOffset = hour >= 12 ? hour - 22.0 : hour + 2.0; // 0 at 22:00
  const moonAngle = nightOffset * 0.14;
  const moonPos = new THREE.Vector3(
    -92 + Math.sin(moonAngle) * 75,
    Math.max(-20, 118 - Math.abs(nightOffset) * 7.5),
    -210 + Math.cos(moonAngle) * 12
  );

  // Keep DirectionalLight elevated above horizon so shadows glide continuously without flipping
  const dayFactor = THREE.MathUtils.lerp(k0.sunOpacity, k1.sunOpacity, t);
  const clampedSunLight = new THREE.Vector3(
    sunPos.x * 0.65,
    Math.max(42, sunPos.y * 0.8),
    sunPos.z * 0.72
  );
  const clampedMoonLight = new THREE.Vector3(-85, 112, -135);
  const keyLightPos = clampedMoonLight.clone().lerp(clampedSunLight, dayFactor);

  const skyHorizon = lerpColor(k0.skyHorizon, k1.skyHorizon, t);

  return {
    hour,
    phase: getTimePhaseLabel(hour),
    skyTop: lerpColor(k0.skyTop, k1.skyTop, t),
    skyMid: lerpColor(k0.skyMid, k1.skyMid, t),
    skyHorizon,
    fogColor: skyHorizon.clone(),
    hemiSky: lerpColor(k0.hemiSky, k1.hemiSky, t),
    hemiGround: lerpColor(k0.hemiGround, k1.hemiGround, t),
    hemiIntensity: THREE.MathUtils.lerp(k0.hemiIntensity, k1.hemiIntensity, t),
    keyLightColor: lerpColor(k0.keyColor, k1.keyColor, t),
    keyLightIntensity: THREE.MathUtils.lerp(k0.keyIntensity, k1.keyIntensity, t),
    keyLightPos,
    rimLightColor: lerpColor(k0.rimColor, k1.rimColor, t),
    rimLightIntensity: THREE.MathUtils.lerp(k0.rimIntensity, k1.rimIntensity, t),
    oceanShallow: lerpColor(k0.oceanShallow, k1.oceanShallow, t),
    oceanDeep: lerpColor(k0.oceanDeep, k1.oceanDeep, t),
    oceanFoam: lerpColor(k0.oceanFoam, k1.oceanFoam, t),
    oceanSpecColor: lerpColor(k0.oceanSpecColor, k1.oceanSpecColor, t),
    oceanSpecStrength: THREE.MathUtils.lerp(k0.oceanSpecStrength, k1.oceanSpecStrength, t),
    cloudColor: lerpColor(k0.cloudColor, k1.cloudColor, t),
    starOpacity: THREE.MathUtils.lerp(k0.starOpacity, k1.starOpacity, t),
    moonOpacity: THREE.MathUtils.lerp(k0.moonOpacity, k1.moonOpacity, t),
    sunOpacity: THREE.MathUtils.lerp(k0.sunOpacity, k1.sunOpacity, t),
    moonPos,
    sunPos,
    nightFactor: THREE.MathUtils.lerp(k0.nightFactor, k1.nightFactor, t),
  };
}
