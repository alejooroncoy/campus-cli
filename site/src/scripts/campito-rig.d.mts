import type { Object3D } from 'three';

/** Controlador del rig v2 (campito-rig.mjs): la postura se pide en grados, centímetros y porcentajes. */
export type Pose = Record<string, any>;
export function crearCampito(modelo: Object3D): {
  huesos: Record<string, Object3D>;
  posar(pose: Pose, juego?: boolean): Pose;
  actualizar(dt: number, entrada?: { x?: number; z?: number; correr?: boolean; saltar?: boolean; camara?: number | null }): Pose;
  reiniciar(): Pose;
};
