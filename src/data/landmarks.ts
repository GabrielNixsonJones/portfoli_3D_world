import generatedData from './generated_landmarks.json';

export interface LandmarkDef {
  id: string;
  title: string;
  zone: string;
  subtitle: string;
  description: string;
  position: [number, number, number];
  bubbleHeight: number;
  radius: number;
  cameraOffset: [number, number, number];
}

export interface WorldManifest {
  spawn: {
    position: [number, number, number];
    rotationY: number;
  };
  waterLevel: number;
  landmarks: LandmarkDef[];
}

export const WORLD_MANIFEST: WorldManifest = generatedData as WorldManifest;
