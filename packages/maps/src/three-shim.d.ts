/* Minimal strict TypeScript declarations for Three.js modules used by @islegrid/maps. */

declare module 'three' {
  export const DoubleSide: number;
  export const SRGBColorSpace: string;

  export class Color {
    constructor(color?: string | number);
    set(color: string | number): this;
  }

  export class Vector2 {
    x: number;
    y: number;
    constructor(x?: number, y?: number);
    set(x: number, y: number): this;
  }

  export class Vector3 {
    x: number;
    y: number;
    z: number;
    constructor(x?: number, y?: number, z?: number);
    set(x: number, y: number, z: number): this;
    copy(v: Vector3): this;
    sub(v: Vector3): this;
    add(v: Vector3): this;
    multiplyScalar(s: number): this;
    length(): number;
  }

  export class Box3 {
    min: Vector3;
    max: Vector3;
    setFromObject(object: Object3D): this;
    getSize(target: Vector3): Vector3;
    getCenter(target: Vector3): Vector3;
  }

  export class Object3D {
    name: string;
    visible: boolean;
    position: Vector3;
    rotation: {
      x: number;
      y: number;
      z: number;
      set(x: number, y: number, z: number): void;
    };
    scale: Vector3;
    userData: Record<string, unknown>;
    children: Object3D[];
    add(...objects: Object3D[]): this;
    remove(...objects: Object3D[]): this;
    traverse(callback: (obj: Object3D) => void): void;
  }

  export class Group extends Object3D {
    constructor();
  }

  export class Scene extends Object3D {
    background: Color | null;
    constructor();
  }

  export class Camera extends Object3D {}

  export class PerspectiveCamera extends Camera {
    aspect: number;
    constructor(fov?: number, aspect?: number, near?: number, far?: number);
    lookAt(x: number | Vector3, y?: number, z?: number): void;
    updateProjectionMatrix(): void;
  }

  export class Shape {
    constructor(points?: Vector2[]);
    moveTo(x: number, y: number): this;
    lineTo(x: number, y: number): this;
    closePath(): this;
  }

  export class BufferGeometry {
    setFromPoints(points: Vector3[]): this;
    rotateX(angle: number): this;
    dispose(): void;
  }

  export class ExtrudeGeometry extends BufferGeometry {
    constructor(
      shapes: Shape | Shape[],
      options?: { depth?: number; bevelEnabled?: boolean },
    );
  }

  export class BoxGeometry extends BufferGeometry {
    constructor(width?: number, height?: number, depth?: number);
  }

  export class CylinderGeometry extends BufferGeometry {
    constructor(
      radiusTop?: number,
      radiusBottom?: number,
      height?: number,
      radialSegments?: number,
    );
  }

  export class SphereGeometry extends BufferGeometry {
    constructor(
      radius?: number,
      widthSegments?: number,
      heightSegments?: number,
    );
  }

  export class ConeGeometry extends BufferGeometry {
    constructor(radius?: number, height?: number, radialSegments?: number);
  }

  export class PlaneGeometry extends BufferGeometry {
    constructor(width?: number, height?: number);
  }

  export class EdgesGeometry extends BufferGeometry {
    constructor(geometry: BufferGeometry, thresholdAngle?: number);
  }

  export class Material {
    transparent: boolean;
    opacity: number;
    dispose(): void;
  }

  export class MeshStandardMaterial extends Material {
    color: Color;
    constructor(params?: {
      color?: string | number;
      roughness?: number;
      metalness?: number;
      transparent?: boolean;
      opacity?: number;
      side?: number;
    });
  }

  export class MeshBasicMaterial extends Material {
    color: Color;
    constructor(params?: {
      color?: string | number;
      transparent?: boolean;
      opacity?: number;
      side?: number;
      wireframe?: boolean;
    });
  }

  export class LineBasicMaterial extends Material {
    color: Color;
    constructor(params?: {
      color?: string | number;
      transparent?: boolean;
      opacity?: number;
    });
  }

  export class Mesh extends Object3D {
    geometry: BufferGeometry;
    material: Material | Material[];
    castShadow: boolean;
    receiveShadow: boolean;
    constructor(geometry?: BufferGeometry, material?: Material | Material[]);
  }

  export class Line extends Object3D {
    geometry: BufferGeometry;
    material: Material;
    constructor(geometry?: BufferGeometry, material?: Material);
  }

  export class LineLoop extends Line {}

  export class LineSegments extends Line {}

  export class GridHelper extends Object3D {
    constructor(
      size?: number,
      divisions?: number,
      color1?: string | number,
      color2?: string | number,
    );
    dispose(): void;
  }

  export class AmbientLight extends Object3D {
    constructor(color?: string | number, intensity?: number);
  }

  export class DirectionalLight extends Object3D {
    constructor(color?: string | number, intensity?: number);
  }

  export class HemisphereLight extends Object3D {
    constructor(
      skyColor?: string | number,
      groundColor?: string | number,
      intensity?: number,
    );
  }

  export interface Intersection {
    distance: number;
    point: Vector3;
    object: Object3D;
  }

  export class Raycaster {
    setFromCamera(coords: Vector2, camera: Camera): void;
    intersectObjects(objects: Object3D[], recursive?: boolean): Intersection[];
  }

  export class WebGLRenderer {
    domElement: HTMLCanvasElement;
    outputColorSpace: string;
    constructor(params?: {
      antialias?: boolean;
      alpha?: boolean;
      powerPreference?: 'default' | 'high-performance' | 'low-power';
    });
    setPixelRatio(value: number): void;
    setSize(width: number, height: number, updateStyle?: boolean): void;
    render(scene: Scene, camera: Camera): void;
    dispose(): void;
  }
}

declare module 'three/examples/jsm/controls/OrbitControls.js' {
  import type { Camera, Vector3 } from 'three';

  export class OrbitControls {
    target: Vector3;
    enableDamping: boolean;
    dampingFactor: number;
    maxPolarAngle: number;
    minDistance: number;
    maxDistance: number;
    enablePan: boolean;
    constructor(object: Camera, domElement?: HTMLElement);
    update(): boolean;
    dispose(): void;
  }
}

declare module 'three/examples/jsm/loaders/GLTFLoader.js' {
  import type { Group } from 'three';

  export interface GLTFResult {
    scene: Group;
  }

  export class GLTFLoader {
    load(
      url: string,
      onLoad: (gltf: GLTFResult) => void,
      onProgress?: (event: ProgressEvent) => void,
      onError?: (error: unknown) => void,
    ): void;
  }
}
