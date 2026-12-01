'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getVenueThemePalette,
  loadThreeModules,
  wgs84ToLocalMeters,
} from '@islegrid/maps';
import type {
  GeoPolygon,
  VenueInfoPoint,
  VenueLayerKey,
  VenueLayoutInput,
  VenueThemePreset,
} from '@islegrid/sdk';

export type CameraPreset = 'iso' | 'top' | 'front';

export interface VenueScene3DProps {
  venue: VenueLayoutInput;
  layers: Record<VenueLayerKey, boolean>;
  theme: VenueThemePreset;
  selectedId: string | null;
  onSelectInfo: (info: VenueInfoPoint | null) => void;
  onWebGLError?: () => void;
}

interface CameraController {
  setPreset: (preset: CameraPreset) => void;
  zoomBy: (factor: number) => void;
}

function densityColor(
  value: number,
  palette: ReturnType<typeof getVenueThemePalette>,
): string {
  if (value >= 75) return palette.densityHigh;
  if (value >= 45) return palette.densityMid;
  return palette.densityLow;
}

export function VenueScene3D({
  venue,
  layers,
  theme,
  onSelectInfo,
  onWebGLError,
}: VenueScene3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const groupRefs = useRef<
    Partial<Record<VenueLayerKey, { visible: boolean }>>
  >({});
  const cameraCtrlRef = useRef<CameraController | null>(null);
  const onSelectRef = useRef(onSelectInfo);
  useEffect(() => {
    onSelectRef.current = onSelectInfo;
  }, [onSelectInfo]);

  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    'loading',
  );
  const [modelStatus, setModelStatus] = useState<string | null>(null);

  // Synchronize layer visibility without rebuilding WebGL scene.
  useEffect(() => {
    for (const key of Object.keys(layers) as VenueLayerKey[]) {
      const grp = groupRefs.current[key];
      if (grp) grp.visible = layers[key];
    }
  }, [layers]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let cancelled = false;
    let rafId = 0;
    let cleanupFn: (() => void) | null = null;

    async function init() {
      if (!container) return;
      try {
        const { THREE, OrbitControls, GLTFLoader } = await loadThreeModules();
        if (cancelled) return;

        const palette = getVenueThemePalette(theme);
        const origin = {
          longitude: venue.location.longitude,
          latitude: venue.location.latitude,
        };

        const scene = new THREE.Scene();
        scene.background = new THREE.Color(palette.background);

        const width = Math.max(container.clientWidth, 320);
        const height = Math.max(container.clientHeight, 320);
        const camera = new THREE.PerspectiveCamera(
          44,
          width / height,
          0.5,
          1000,
        );
        camera.position.set(78, 66, 86);

        const isMobile =
          typeof window !== 'undefined' && window.innerWidth < 768;
        const renderer = new THREE.WebGLRenderer({
          antialias: !isMobile,
          powerPreference: isMobile ? 'low-power' : 'high-performance',
        });
        renderer.setPixelRatio(
          Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2),
        );
        renderer.setSize(width, height, true);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        container.innerHTML = '';
        container.appendChild(renderer.domElement);

        const controls = new OrbitControls(camera, renderer.domElement);
        const reducedMotion =
          typeof window !== 'undefined' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        controls.enableDamping = !reducedMotion;
        controls.dampingFactor = 0.08;
        controls.maxPolarAngle = Math.PI / 2 - 0.04;
        controls.minDistance = 24;
        controls.maxDistance = 260;
        controls.target.set(0, 2, 0);
        controls.update();

        cameraCtrlRef.current = {
          setPreset(preset) {
            if (preset === 'top') {
              camera.position.set(0, 145, 0.1);
            } else if (preset === 'front') {
              camera.position.set(0, 28, 118);
            } else {
              camera.position.set(78, 66, 86);
            }
            controls.target.set(0, 2, 0);
            controls.update();
          },
          zoomBy(factor) {
            const offset = new THREE.Vector3()
              .copy(camera.position)
              .sub(controls.target)
              .multiplyScalar(factor);
            const dist = offset.length();
            if (dist >= controls.minDistance && dist <= controls.maxDistance) {
              camera.position.copy(controls.target).add(offset);
              controls.update();
            }
          },
        };

        // Balanced architectural lighting
        scene.add(new THREE.AmbientLight('#ffffff', 0.65));
        scene.add(new THREE.HemisphereLight('#ffffff', '#1a1a1a', 0.55));
        const keyLight = new THREE.DirectionalLight('#ffffff', 0.9);
        keyLight.position.set(60, 110, 50);
        scene.add(keyLight);

        // Ground reference grid (160m x 160m)
        const grid = new THREE.GridHelper(
          160,
          32,
          palette.gridPrimary,
          palette.gridSecondary,
        );
        scene.add(grid);

        const clickableObjects: Array<InstanceType<typeof THREE.Object3D>> = [];

        const makeExtrusion = (
          polygon: GeoPolygon,
          depth: number,
          yOffset: number,
        ) => {
          const ring = polygon.coordinates[0] ?? [];
          const shape = new THREE.Shape();
          ring.forEach((pos, idx) => {
            const local = wgs84ToLocalMeters(pos, origin);
            if (idx === 0) shape.moveTo(local.x, -local.z);
            else shape.lineTo(local.x, -local.z);
          });
          shape.closePath();
          const geom = new THREE.ExtrudeGeometry(shape, {
            depth,
            bevelEnabled: false,
          });
          geom.rotateX(-Math.PI / 2);
          return { geom, yOffset };
        };

        // 1. Site boundary outline + Building Footprint group
        const footprintGroup = new THREE.Group();
        footprintGroup.visible = layers.footprint;
        const boundaryPts = (venue.boundary.coordinates[0] ?? []).map((pos) => {
          const local = wgs84ToLocalMeters(pos, origin);
          return new THREE.Vector3(local.x, 0.15, local.z);
        });
        if (boundaryPts.length >= 3) {
          const bGeom = new THREE.BufferGeometry().setFromPoints(boundaryPts);
          const bMat = new THREE.LineBasicMaterial({
            color: palette.boundary,
          });
          footprintGroup.add(new THREE.LineLoop(bGeom, bMat));
        }

        const { geom: fpGeom } = makeExtrusion(
          venue.buildingFootprint.polygon,
          venue.buildingFootprint.heightM,
          venue.buildingFootprint.baseElevationM ?? 0,
        );
        const fpMat = new THREE.MeshStandardMaterial({
          color: palette.footprint,
          roughness: 0.85,
          metalness: 0.05,
          transparent: true,
          opacity: 0.24,
        });
        const fpMesh = new THREE.Mesh(fpGeom, fpMat);
        fpMesh.position.y = venue.buildingFootprint.baseElevationM ?? 0;
        footprintGroup.add(fpMesh);

        const fpEdges = new THREE.LineSegments(
          new THREE.EdgesGeometry(fpGeom, 15),
          new THREE.LineBasicMaterial({
            color: palette.footprintEdge,
            transparent: true,
            opacity: 0.75,
          }),
        );
        fpEdges.position.y = venue.buildingFootprint.baseElevationM ?? 0;
        footprintGroup.add(fpEdges);

        // Optional external GLB / glTF model with procedural fallback
        if (venue.modelUrl) {
          setModelStatus('Loading GLB/glTF model…');
          const loader = new GLTFLoader();
          loader.load(
            venue.modelUrl,
            (gltf) => {
              if (cancelled) return;
              const box = new THREE.Box3().setFromObject(gltf.scene);
              const center = box.getCenter(new THREE.Vector3());
              gltf.scene.position.sub(center);
              gltf.scene.position.y = Math.max(0, -box.min.y);
              footprintGroup.add(gltf.scene);
              setModelStatus('GLB/glTF model loaded');
            },
            undefined,
            () => {
              if (!cancelled) {
                setModelStatus(
                  'GLB/glTF unavailable — showing procedural footprint',
                );
              }
            },
          );
        } else {
          setModelStatus(null);
        }
        scene.add(footprintGroup);

        // 2. Zones group
        const zonesGroup = new THREE.Group();
        zonesGroup.visible = layers.zones;
        for (const zone of venue.zones) {
          const { geom } = makeExtrusion(
            zone.polygon,
            zone.heightM,
            zone.floorElevationM ?? 0,
          );
          const color = zone.color ?? palette.zoneColors[zone.kind];
          const mat = new THREE.MeshStandardMaterial({
            color,
            roughness: 0.65,
            metalness: 0.1,
            transparent: true,
            opacity: 0.86,
          });
          const mesh = new THREE.Mesh(geom, mat);
          mesh.position.y = zone.floorElevationM ?? 0;
          const info: VenueInfoPoint = {
            id: zone.id,
            layer: 'zones',
            title: zone.name,
            subtitle: `Zone · ${zone.kind.replace(/_/g, ' ')}`,
            details: [
              { label: 'Height', value: `${zone.heightM} m` },
              {
                label: 'Floor elevation',
                value: `${zone.floorElevationM ?? 0} m`,
              },
              {
                label: 'Capacity',
                value:
                  zone.capacityEstimate != null
                    ? String(zone.capacityEstimate)
                    : 'Not verified',
              },
              ...(zone.description
                ? [{ label: 'Notes', value: zone.description }]
                : []),
            ],
          };
          mesh.userData = { info };
          zonesGroup.add(mesh);
          clickableObjects.push(mesh);

          const zEdge = new THREE.LineSegments(
            new THREE.EdgesGeometry(geom, 15),
            new THREE.LineBasicMaterial({
              color: palette.footprintEdge,
              transparent: true,
              opacity: 0.35,
            }),
          );
          zEdge.position.y = zone.floorElevationM ?? 0;
          zonesGroup.add(zEdge);
        }
        scene.add(zonesGroup);

        // 3. Parking group
        const parkingGroup = new THREE.Group();
        parkingGroup.visible = layers.parking;
        for (const lot of venue.parking) {
          const info: VenueInfoPoint = {
            id: lot.id,
            layer: 'parking',
            title: lot.name,
            subtitle: 'Parking area',
            coordinates: lot.coordinates,
            details: [
              {
                label: 'Spaces',
                value: lot.spaces != null ? String(lot.spaces) : 'Unverified',
              },
              {
                label: 'Accessible spaces',
                value:
                  lot.accessibleSpaces != null
                    ? String(lot.accessibleSpaces)
                    : 'Unverified',
              },
              ...(lot.distanceM != null
                ? [{ label: 'Distance to gate', value: `${lot.distanceM} m` }]
                : []),
              ...(lot.surface
                ? [{ label: 'Surface', value: lot.surface }]
                : []),
              ...(lot.description
                ? [{ label: 'Notes', value: lot.description }]
                : []),
            ],
          };
          if (lot.polygon) {
            const { geom } = makeExtrusion(lot.polygon, 0.35, 0);
            const mat = new THREE.MeshStandardMaterial({
              color: palette.parking,
              roughness: 0.9,
              metalness: 0.05,
            });
            const mesh = new THREE.Mesh(geom, mat);
            mesh.userData = { info };
            parkingGroup.add(mesh);
            clickableObjects.push(mesh);

            const edge = new THREE.LineSegments(
              new THREE.EdgesGeometry(geom, 15),
              new THREE.LineBasicMaterial({
                color: palette.boundary,
                transparent: true,
                opacity: 0.6,
              }),
            );
            parkingGroup.add(edge);
          } else {
            const local = wgs84ToLocalMeters(lot.coordinates, origin);
            const mesh = new THREE.Mesh(
              new THREE.BoxGeometry(3.2, 1.2, 3.2),
              new THREE.MeshStandardMaterial({ color: palette.parking }),
            );
            mesh.position.set(local.x, 0.6, local.z);
            mesh.userData = { info };
            parkingGroup.add(mesh);
            clickableObjects.push(mesh);
          }
        }
        scene.add(parkingGroup);

        // 4. Entrances / Gates group (cylinders)
        const entrancesGroup = new THREE.Group();
        entrancesGroup.visible = layers.entrances;
        for (const gate of venue.entrances) {
          const local = wgs84ToLocalMeters(gate.coordinates, origin);
          const mesh = new THREE.Mesh(
            new THREE.CylinderGeometry(1.4, 1.4, 4.2, 16),
            new THREE.MeshStandardMaterial({
              color: palette.markers.entrance,
              roughness: 0.4,
            }),
          );
          mesh.position.set(local.x, 2.1, local.z);
          const info: VenueInfoPoint = {
            id: gate.id,
            layer: 'entrances',
            title: gate.name,
            subtitle: `Entrance · ${gate.gateCode ?? gate.role}`,
            coordinates: gate.coordinates,
            details: [
              { label: 'Role', value: gate.role },
              ...(gate.laneCount != null
                ? [{ label: 'Lanes', value: String(gate.laneCount) }]
                : []),
              {
                label: 'Step-free accessible',
                value: gate.accessible ? 'Yes' : 'No / Unverified',
              },
              ...(gate.description
                ? [{ label: 'Notes', value: gate.description }]
                : []),
            ],
          };
          mesh.userData = { info };
          entrancesGroup.add(mesh);
          clickableObjects.push(mesh);
        }
        scene.add(entrancesGroup);

        // 5. Bathrooms group (blue cubes)
        const bathroomsGroup = new THREE.Group();
        bathroomsGroup.visible = layers.bathrooms;
        for (const wc of venue.bathrooms) {
          const local = wgs84ToLocalMeters(wc.coordinates, origin);
          const yBase = wc.level && wc.level > 1 ? 4.2 : 1.5;
          const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(2.4, 2.4, 2.4),
            new THREE.MeshStandardMaterial({
              color: palette.markers.bathroom,
              roughness: 0.4,
            }),
          );
          mesh.position.set(local.x, yBase, local.z);
          const info: VenueInfoPoint = {
            id: wc.id,
            layer: 'bathrooms',
            title: wc.name,
            subtitle: `Restrooms · Level ${wc.level ?? 1}`,
            coordinates: wc.coordinates,
            details: [
              {
                label: 'Accessible stalls',
                value: wc.accessible ? 'Yes' : 'No',
              },
              ...(wc.stallCount != null
                ? [{ label: 'Stalls', value: String(wc.stallCount) }]
                : []),
              ...(wc.description
                ? [{ label: 'Notes', value: wc.description }]
                : []),
            ],
          };
          mesh.userData = { info };
          bathroomsGroup.add(mesh);
          clickableObjects.push(mesh);
        }
        scene.add(bathroomsGroup);

        // 6. Emergency Exits group (red cones)
        const exitsGroup = new THREE.Group();
        exitsGroup.visible = layers.emergencyExits;
        for (const exit of venue.emergencyExits) {
          const local = wgs84ToLocalMeters(exit.coordinates, origin);
          const mesh = new THREE.Mesh(
            new THREE.ConeGeometry(1.7, 4.6, 12),
            new THREE.MeshStandardMaterial({
              color: palette.markers.emergencyExit,
              roughness: 0.35,
            }),
          );
          mesh.position.set(local.x, 2.3, local.z);
          const approved =
            venue.operatorApproval.approved && exit.operatorApproved;
          const info: VenueInfoPoint = {
            id: exit.id,
            layer: 'emergencyExits',
            title: exit.name,
            subtitle: `Emergency exit · ${exit.exitCode}`,
            coordinates: exit.coordinates,
            details: [
              {
                label: 'Operator approval',
                value: approved ? 'Approved' : 'NOT APPROVED',
              },
              ...(exit.widthM != null
                ? [{ label: 'Clear width', value: `${exit.widthM} m` }]
                : []),
              ...(exit.assemblyPoint
                ? [{ label: 'Assembly point', value: exit.assemblyPoint }]
                : []),
              ...(exit.description
                ? [{ label: 'Notes', value: exit.description }]
                : []),
            ],
            safetyWarning: approved
              ? undefined
              : 'Unapproved layout: do NOT use for real emergency navigation.',
          };
          mesh.userData = { info };
          exitsGroup.add(mesh);
          clickableObjects.push(mesh);
        }
        scene.add(exitsGroup);

        // 7. Accessibility group (spheres)
        const accessibilityGroup = new THREE.Group();
        accessibilityGroup.visible = layers.accessibility;
        for (const feat of venue.accessibility) {
          const local = wgs84ToLocalMeters(feat.coordinates, origin);
          const mesh = new THREE.Mesh(
            new THREE.SphereGeometry(1.55, 16, 12),
            new THREE.MeshStandardMaterial({
              color: palette.markers.accessibility,
              roughness: 0.35,
            }),
          );
          mesh.position.set(local.x, 2.2, local.z);
          const info: VenueInfoPoint = {
            id: feat.id,
            layer: 'accessibility',
            title: feat.name,
            subtitle: `Accessibility · ${feat.kind.replace(/_/g, ' ')}`,
            coordinates: feat.coordinates,
            details: [
              { label: 'Feature type', value: feat.kind.replace(/_/g, ' ') },
              ...(feat.description
                ? [{ label: 'Notes', value: feat.description }]
                : []),
            ],
          };
          mesh.userData = { info };
          accessibilityGroup.add(mesh);
          clickableObjects.push(mesh);
        }
        scene.add(accessibilityGroup);

        // 8. Optional Aggregated Crowd Density group (translucent prisms)
        const densityGroup = new THREE.Group();
        densityGroup.visible = layers.crowdDensity;
        if (venue.crowdDensity) {
          for (const cell of venue.crowdDensity.cells) {
            const local = wgs84ToLocalMeters(cell.coordinates, origin);
            const h = Math.max(0.8, (cell.density / 100) * 6.5);
            const mesh = new THREE.Mesh(
              new THREE.BoxGeometry(cell.widthM, h, cell.depthM),
              new THREE.MeshBasicMaterial({
                color: densityColor(cell.density, palette),
                transparent: true,
                opacity: 0.42,
              }),
            );
            mesh.position.set(local.x, h / 2 + 0.5, local.z);
            const info: VenueInfoPoint = {
              id: cell.id,
              layer: 'crowdDensity',
              title: cell.label ?? `Density cell ${cell.id}`,
              subtitle: `Aggregated crowd density (${venue.crowdDensity.dataKind})`,
              coordinates: cell.coordinates,
              details: [
                {
                  label: 'Value',
                  value: `${cell.density} (${venue.crowdDensity.unit})`,
                },
                { label: 'Classification', value: venue.crowdDensity.dataKind },
                {
                  label: 'Cell footprint',
                  value: `${cell.widthM} m × ${cell.depthM} m`,
                },
                { label: 'Method', value: venue.crowdDensity.methodologyNote },
              ],
            };
            mesh.userData = { info };
            densityGroup.add(mesh);
            clickableObjects.push(mesh);
          }
        }
        scene.add(densityGroup);

        groupRefs.current = {
          footprint: footprintGroup,
          zones: zonesGroup,
          parking: parkingGroup,
          entrances: entrancesGroup,
          bathrooms: bathroomsGroup,
          emergencyExits: exitsGroup,
          accessibility: accessibilityGroup,
          crowdDensity: densityGroup,
        };

        // Raycasting click/tap selection (distinguish drag from click)
        const raycaster = new THREE.Raycaster();
        const pointer = new THREE.Vector2();
        let downX = 0;
        let downY = 0;

        const onPointerDown = (e: PointerEvent) => {
          downX = e.clientX;
          downY = e.clientY;
        };

        const onPointerUp = (e: PointerEvent) => {
          if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
          const rect = renderer.domElement.getBoundingClientRect();
          pointer.set(
            ((e.clientX - rect.left) / rect.width) * 2 - 1,
            -((e.clientY - rect.top) / rect.height) * 2 + 1,
          );
          raycaster.setFromCamera(pointer, camera);
          const visibleTargets = clickableObjects.filter((obj) => {
            let cur: InstanceType<typeof THREE.Object3D> | null = obj;
            while (cur) {
              if (!cur.visible) return false;
              cur = null;
            }
            return true;
          });
          const hits = raycaster.intersectObjects(visibleTargets, false);
          for (const hit of hits) {
            const info = hit.object.userData?.info as
              VenueInfoPoint | undefined;
            if (info && groupRefs.current[info.layer]?.visible !== false) {
              onSelectRef.current(info);
              return;
            }
          }
        };

        renderer.domElement.addEventListener('pointerdown', onPointerDown);
        renderer.domElement.addEventListener('pointerup', onPointerUp);

        const resizeObserver = new ResizeObserver((entries) => {
          const entry = entries[0];
          if (!entry) return;
          const nextW = Math.max(entry.contentRect.width, 280);
          const nextH = Math.max(entry.contentRect.height, 280);
          camera.aspect = nextW / nextH;
          camera.updateProjectionMatrix();
          renderer.setSize(nextW, nextH, true);
        });
        resizeObserver.observe(container);

        const animate = () => {
          if (cancelled) return;
          rafId = window.requestAnimationFrame(animate);
          controls.update();
          renderer.render(scene, camera);
        };
        animate();
        setStatus('ready');

        cleanupFn = () => {
          window.cancelAnimationFrame(rafId);
          resizeObserver.disconnect();
          renderer.domElement.removeEventListener('pointerdown', onPointerDown);
          renderer.domElement.removeEventListener('pointerup', onPointerUp);
          controls.dispose();
          scene.traverse((obj) => {
            const maybeMesh = obj as unknown as {
              geometry?: { dispose: () => void };
              material?:
                { dispose: () => void } | Array<{ dispose: () => void }>;
            };
            maybeMesh.geometry?.dispose?.();
            if (Array.isArray(maybeMesh.material)) {
              maybeMesh.material.forEach((m) => m.dispose?.());
            } else {
              maybeMesh.material?.dispose?.();
            }
          });
          renderer.dispose();
          cameraCtrlRef.current = null;
        };
      } catch {
        if (!cancelled) {
          setStatus('error');
          onWebGLError?.();
        }
      }
    }

    void init();

    return () => {
      cancelled = true;
      cleanupFn?.();
    };
    // Rebuild scene only when venue or theme changes; layer toggles mutate `.visible` in-place.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [venue, theme]);

  const handlePreset = useCallback((preset: CameraPreset) => {
    cameraCtrlRef.current?.setPreset(preset);
  }, []);

  const handleZoom = useCallback((factor: number) => {
    cameraCtrlRef.current?.zoomBy(factor);
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden border border-white/15 bg-black">
      <div
        ref={mountRef}
        aria-label={`Interactive 3D layout for ${venue.name}`}
        className="h-full w-full cursor-grab active:cursor-grabbing"
      />

      {status === 'loading' && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/80 font-mono text-xs uppercase tracking-[0.14em] text-neutral-400">
          Initializing 3D WebGL scene…
        </div>
      )}

      {status === 'error' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/95 p-6 text-center">
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-white">
            WebGL unavailable
          </p>
          <p className="max-w-sm text-xs text-neutral-400">
            Switch to the interactive 2D architectural plan for full layer and
            information-point inspection.
          </p>
        </div>
      )}

      {/* Camera presets & zoom controls */}
      <div className="absolute right-3 top-3 flex flex-wrap gap-1.5">
        {(
          [
            ['iso', 'Iso'],
            ['top', 'Top'],
            ['front', 'Front'],
          ] as const
        ).map(([preset, label]) => (
          <button
            key={preset}
            type="button"
            onClick={() => handlePreset(preset)}
            className="border border-white/25 bg-black/85 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-neutral-200 backdrop-blur-sm transition-colors hover:border-white hover:bg-white hover:text-black"
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          aria-label="Zoom in"
          onClick={() => handleZoom(0.8)}
          className="border border-white/25 bg-black/85 px-2 py-1 font-mono text-xs text-neutral-200 hover:border-white hover:text-white"
        >
          +
        </button>
        <button
          type="button"
          aria-label="Zoom out"
          onClick={() => handleZoom(1.25)}
          className="border border-white/25 bg-black/85 px-2 py-1 font-mono text-xs text-neutral-200 hover:border-white hover:text-white"
        >
          −
        </button>
      </div>

      {/* Bottom hint bar */}
      <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-[0.12em] text-neutral-400">
        <span className="border border-white/15 bg-black/80 px-2.5 py-1">
          Drag to rotate · Scroll/pinch to zoom · Tap any element to inspect
        </span>
        {modelStatus && (
          <span className="border border-white/20 bg-black/85 px-2.5 py-1 text-neutral-200">
            {modelStatus}
          </span>
        )}
      </div>
    </div>
  );
}
