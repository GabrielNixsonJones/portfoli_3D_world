import * as THREE from 'three';
import { LandmarkDef } from '../data/landmarks';

interface MarkerEntry {
  landmark: LandmarkDef;
  el: HTMLButtonElement;
  worldPos: THREE.Vector3;
}

export class MarkersOverlay {
  private readonly entries: MarkerEntry[] = [];
  private readonly tmpVec = new THREE.Vector3();

  constructor(
    container: HTMLElement,
    landmarks: LandmarkDef[],
    onSelect: (lm: LandmarkDef) => void
  ) {
    for (const lm of landmarks) {
      const btn = document.createElement('button');
      btn.className = 'world-bubble';
      btn.type = 'button';
      btn.innerHTML = `
        <span class="bubble-dot"></span>
        <span class="bubble-text">${lm.title}</span>
        <span class="bubble-prompt">E</span>
      `;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelect(lm);
      });
      container.appendChild(btn);

      this.entries.push({
        landmark: lm,
        el: btn,
        worldPos: new THREE.Vector3(
          lm.position[0],
          lm.position[1] + lm.bubbleHeight,
          lm.position[2]
        ),
      });
    }
  }

  public update(
    camera: THREE.PerspectiveCamera,
    activeId: string | null,
    discovered: Set<string>,
    hidden: boolean
  ): void {
    const w = window.innerWidth;
    const h = window.innerHeight;

    for (const entry of this.entries) {
      if (hidden) {
        entry.el.style.opacity = '0';
        entry.el.style.pointerEvents = 'none';
        continue;
      }

      this.tmpVec.copy(entry.worldPos).project(camera);
      const inFront = this.tmpVec.z >= -1 && this.tmpVec.z <= 1;
      const sx = (this.tmpVec.x * 0.5 + 0.5) * w;
      const sy = (-this.tmpVec.y * 0.5 + 0.5) * h;

      if (!inFront || sx < -120 || sx > w + 120 || sy < -80 || sy > h + 80) {
        entry.el.style.opacity = '0';
        entry.el.style.pointerEvents = 'none';
        continue;
      }

      const dist = camera.position.distanceTo(entry.worldPos);
      const scale = THREE.MathUtils.clamp(1.15 - dist * 0.0045, 0.72, 1.05);
      entry.el.style.opacity = '1';
      entry.el.style.pointerEvents = 'auto';
      entry.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%) scale(${scale.toFixed(3)})`;

      entry.el.classList.toggle('is-active', entry.landmark.id === activeId);
      entry.el.classList.toggle('is-discovered', discovered.has(entry.landmark.id));
    }
  }
}
