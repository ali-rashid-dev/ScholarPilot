"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import type { CheckResult } from "@/lib/schemas";

export type HeroSceneResult = {
  id: string;
  status: CheckResult["status"];
  label?: string;
};

const bandColor: Record<CheckResult["status"], number> = {
  met: 0x7a8b5c,
  missing: 0xc9483a,
  expired: 0xc58b2a,
  unclear: 0x9b9187,
};

const demoSheets = Array.from({ length: 9 }, (_, index) => ({
  id: `demo-sheet-${index + 1}`,
  status: "unclear" as const,
  label: `Requirement ${index + 1}`,
}));

type Sheet = {
  id: string;
  label: string;
  root: THREE.Group;
  paper: THREE.Mesh;
  band: THREE.Mesh;
  baseY: number;
  phase: number;
  targetColor: THREE.Color;
  hopUntil: number;
};

export function HeroScene({ results }: { results: HeroSceneResult[] }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const hoveredRef = useRef<{
    label: string;
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: "low-power",
      });
    } catch {
      host.dataset.webglUnavailable = "true";
      return;
    }

    delete host.dataset.webglUnavailable;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(20, 1, 0.1, 100);
    camera.position.set(0, 0, 13);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.setAttribute("aria-hidden", "true");
    renderer.domElement.className = "hero-canvas";
    host.appendChild(renderer.domElement);

    scene.add(new THREE.AmbientLight(0xfff3e6, 2.25));
    const keyLight = new THREE.DirectionalLight(0xffefdf, 3.1);
    keyLight.position.set(-3, 5, 7);
    scene.add(keyLight);

    const application = new THREE.Group();
    scene.add(application);
    const sheetsGroup = new THREE.Group();
    application.add(sheetsGroup);
    const source = demoSheets;
    const sheets: Sheet[] = [];
    const paperGeometry = new THREE.BoxGeometry(1.48, 1.02, 0.045);
    const edgeGeometry = new THREE.EdgesGeometry(paperGeometry);
    const bandGeometry = new THREE.BoxGeometry(1.48, 0.12, 0.015);

    source.forEach((result, index) => {
      const spread = index - (source.length - 1) / 2;
      const root = new THREE.Group();
      root.position.set(spread * 0.9, -Math.abs(spread) * 0.13, -Math.abs(spread) * 0.12);
      root.rotation.z = spread * -0.045;
      sheetsGroup.add(root);

      const paperMaterial = new THREE.MeshStandardMaterial({
        color: 0xfffdfa,
        roughness: 0.86,
        metalness: 0,
      });
      const paper = new THREE.Mesh(paperGeometry, paperMaterial);
      paper.castShadow = false;
      root.add(paper);

      const edge = new THREE.LineSegments(
        edgeGeometry,
        new THREE.LineBasicMaterial({
          color: 0xe7d9ca,
          transparent: true,
          opacity: 0.8,
        }),
      );
      edge.position.z = 0.03;
      root.add(edge);

      const material = new THREE.MeshStandardMaterial({
        color: bandColor[result.status],
        roughness: 0.88,
        metalness: 0,
      });
      const band = new THREE.Mesh(bandGeometry, material);
      band.position.set(0, 0.45, 0.035);
      root.add(band);

      sheets.push({
        id: result.id,
        label: result.label ?? result.id,
        root,
        paper,
        band,
        baseY: root.position.y,
        phase: index * 0.72,
        targetColor: new THREE.Color(bandColor[result.status]),
        hopUntil: 0,
      });
    });

    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(4.5, 24),
      new THREE.MeshBasicMaterial({
        color: 0x9f6849,
        transparent: true,
        opacity: 0.09,
        depthWrite: false,
      }),
    );
    shadow.scale.set(1.35, 0.32, 1);
    shadow.position.set(0, -1.85, -0.8);
    application.add(shadow);

    const planeGeometry = new THREE.BufferGeometry();
    planeGeometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        [
          0, 0.17, 0, -0.46, -0.22, 0, 0.46, -0.22, 0,
          0, 0.17, 0, -0.1, -0.52, 0.02, 0.1, -0.52, 0.02,
        ],
        3,
      ),
    );
    planeGeometry.computeVertexNormals();
    const plane = new THREE.Mesh(
      planeGeometry,
      new THREE.MeshStandardMaterial({
        color: 0xd96c3f,
        roughness: 0.62,
        side: THREE.DoubleSide,
      }),
    );
    const planePath = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-4.2, 1.7, 1.5),
      new THREE.Vector3(-1.6, 2.1, 1.9),
      new THREE.Vector3(1.9, 1.8, 1.7),
      new THREE.Vector3(4.1, 0.9, 1.4),
      new THREE.Vector3(2.1, 0.55, 1.8),
      new THREE.Vector3(-1.6, 0.9, 1.6),
      new THREE.Vector3(-4.2, 1.7, 1.5),
    ]);
    application.add(plane);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2(-2, -2);
    const targetTilt = new THREE.Vector2();
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let isVisible = false;
    let frameId = 0;
    const startTime = performance.now();

    const renderFrame = (now: number) => {
      if (!isVisible || document.hidden) return;
      const seconds = (now - startTime) / 1000;
      const reduced = reducedMotion.matches;
      application.rotation.y += (targetTilt.x - application.rotation.y) * 0.045;
      application.rotation.x += (targetTilt.y - application.rotation.x) * 0.045;

      sheets.forEach((sheet) => {
        const material = sheet.band.material as THREE.MeshStandardMaterial;
        if (reduced) {
          material.color.copy(sheet.targetColor);
        } else {
          material.color.lerp(sheet.targetColor, Math.min(1, 16 / 60));
          const float = Math.sin(seconds * 0.8 + sheet.phase) * 0.065;
          const hop = now < sheet.hopUntil
            ? Math.sin(((sheet.hopUntil - now) / 600) * Math.PI) * 0.18
            : 0;
          sheet.root.position.y = sheet.baseY + float + hop;
          sheet.root.rotation.z +=
            (Math.sin(seconds * 0.45 + sheet.phase) * 0.018 -
              (sheet.root.rotation.z - sheet.phase * -0.035)) *
            0.025;
        }
      });

      if (!reduced) {
        const point = seconds * 0.035 % 1;
        const position = planePath.getPointAt(point);
        const tangent = planePath.getTangentAt(point);
        plane.position.copy(position);
        plane.rotation.set(0, 0, Math.atan2(tangent.y, tangent.x) * 0.22);
        plane.rotation.y = -tangent.x * 0.08;
      } else {
        plane.position.copy(planePath.getPointAt(0.08));
      }

      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(
        sheets
          .filter((sheet) => sheet.root.visible)
          .flatMap((sheet) => [sheet.paper, sheet.band]),
        false,
      )[0];
      if (hit) {
        const sheet = sheets.find(
          (item) => item.paper === hit.object || item.band === hit.object,
        );
        if (sheet) {
          const rect = host.getBoundingClientRect();
          if (hoveredRef.current?.label !== sheet.label) {
            hoveredRef.current = {
              label: sheet.label,
              x: hit.point.x * 24 + rect.width / 2,
              y: -hit.point.y * 24 + rect.height / 2 - 16,
            };
            const tooltip = host.querySelector<HTMLElement>(".hero-tooltip");
            if (tooltip) {
              tooltip.textContent = sheet.label;
              tooltip.style.left = `${Math.max(12, hoveredRef.current.x)}px`;
              tooltip.style.top = `${Math.max(12, hoveredRef.current.y)}px`;
            }
            host.dataset.hovering = "true";
          }
        }
      } else {
        hoveredRef.current = null;
        host.dataset.hovering = "false";
      }
      renderer.render(scene, camera);
      if (!reduced) frameId = window.requestAnimationFrame(renderFrame);
    };

    const start = () => {
      if (frameId) window.cancelAnimationFrame(frameId);
      frameId = window.requestAnimationFrame(renderFrame);
    };
    const observer = new IntersectionObserver(([entry]) => {
      isVisible = entry.isIntersecting;
      if (isVisible) start();
      else if (frameId) window.cancelAnimationFrame(frameId);
    });
    observer.observe(host);

    const resizeObserver = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (!width || !height) return;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      const aspect = Math.max(width / height, 1);
      camera.fov =
        (2 * Math.atan(Math.tan((28 * Math.PI) / 180) / aspect) * 180) /
        Math.PI;
      camera.updateProjectionMatrix();
      if (reducedMotion.matches) renderer.render(scene, camera);
    });
    resizeObserver.observe(host);

    const handleVisibility = () => {
      if (document.hidden) {
        window.cancelAnimationFrame(frameId);
      } else if (isVisible) {
        start();
      }
    };
    const handleMotionChange = () => {
      if (reducedMotion.matches) {
        window.cancelAnimationFrame(frameId);
        renderer.render(scene, camera);
      } else if (isVisible) {
        start();
      }
    };
    const handlePointerMove = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      targetTilt.set(pointer.x * 0.105, pointer.y * 0.08);
    };
    const handlePointerLeave = () => {
      pointer.set(-2, -2);
      targetTilt.set(0, 0);
      hoveredRef.current = null;
      host.dataset.hovering = "false";
    };
    const handleRequirementHover = (event: Event) => {
      const id = (event as CustomEvent<string | null>).detail;
      const sheet = sheets.find((item) => item.id === id);
      sheets.forEach((item) => {
        item.root.scale.setScalar(item === sheet ? 1.055 : 1);
      });
      if (isVisible) renderer.render(scene, camera);
    };
    const handleStatusUpdate = (event: Event) => {
      const updated = (event as CustomEvent<HeroSceneResult[]>).detail ?? [];
      const active = updated.length > 0 ? updated : demoSheets;
      sheets.forEach((sheet, index) => {
        const result = active[index];
        sheet.root.visible = result !== undefined;
        if (!result) return;
        sheet.id = result.id;
        sheet.label = result.label ?? result.id;
        const next = new THREE.Color(bandColor[result.status]);
        if (!next.equals(sheet.targetColor)) {
          sheet.targetColor.copy(next);
          sheet.hopUntil = performance.now() + 600;
        }
      });
      if (isVisible) start();
    };

    renderer.domElement.addEventListener("pointermove", handlePointerMove);
    renderer.domElement.addEventListener("pointerleave", handlePointerLeave);
    document.addEventListener("visibilitychange", handleVisibility);
    reducedMotion.addEventListener("change", handleMotionChange);
    window.addEventListener("scholarpilot:requirement-hover", handleRequirementHover);
    window.addEventListener("scholarpilot:hero-statuses", handleStatusUpdate);
    start();

    return () => {
      window.cancelAnimationFrame(frameId);
      observer.disconnect();
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener("pointermove", handlePointerMove);
      renderer.domElement.removeEventListener("pointerleave", handlePointerLeave);
      document.removeEventListener("visibilitychange", handleVisibility);
      reducedMotion.removeEventListener("change", handleMotionChange);
      window.removeEventListener("scholarpilot:requirement-hover", handleRequirementHover);
      window.removeEventListener("scholarpilot:hero-statuses", handleStatusUpdate);
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
          object.geometry.dispose();
          const materials = Array.isArray(object.material)
            ? object.material
            : [object.material];
          materials.forEach((material) => material.dispose());
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  useEffect(() => {
    const active = results.length > 0 ? results : demoSheets;
    window.dispatchEvent(
      new CustomEvent("scholarpilot:hero-statuses", { detail: active }),
    );
  }, [results]);

  return (
    <div ref={hostRef} className="hero-scene" aria-label="Illustration of the application as floating paper sheets">
      <div className="hero-static-fallback" aria-hidden="true">
        {Array.from({ length: 5 }, (_, index) => (
          <span key={index} style={{ ["--sheet-index" as string]: index }} />
        ))}
      </div>
      <span className="hero-tooltip" aria-hidden="true" />
    </div>
  );
}
