declare module 'vanta/dist/vanta.fog.min' {
  import type * as THREE from 'three';

  export interface VantaFogOptions {
    el: HTMLElement | string;
    THREE?: typeof THREE;
    mouseControls?: boolean;
    touchControls?: boolean;
    gyroControls?: boolean;
    minHeight?: number;
    minWidth?: number;
    highlightColor?: number;
    midtoneColor?: number;
    lowlightColor?: number;
    baseColor?: number;
    blurFactor?: number;
    speed?: number;
    zoom?: number;
    scale?: number;
    scaleMobile?: number;
  }

  export interface VantaEffectInstance {
    destroy: () => void;
    resize?: () => void;
    setOptions?: (options: Partial<VantaFogOptions>) => void;
  }

  export default function FOG(options: VantaFogOptions): VantaEffectInstance;
}
