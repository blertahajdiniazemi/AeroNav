import type { Checkpoint, CheckpointType, LocalizedText, ZoneKind } from '@/lib/map-package/types';

export type RouteProfile = 'fastest' | 'shortest';

export interface RouteOptions {
  profile: RouteProfile;
  wheelchair: boolean;
  avoidStairs: boolean;
  avoidEscalators: boolean;
  elevatorsOnly: boolean;
  walkingSpeedMps?: number;
}

export const DEFAULT_ROUTE_OPTIONS: RouteOptions = {
  profile: 'fastest',
  wheelchair: false,
  avoidStairs: false,
  avoidEscalators: false,
  elevatorsOnly: false,
};

export interface RouteEndpoint {
  nodeId?: string;
  gateCode?: string;
  facilityId?: string;
}

export type InstructionType =
  | 'depart'
  | 'straight'
  | 'turn_left'
  | 'turn_right'
  | 'slight_left'
  | 'slight_right'
  | 'sharp_left'
  | 'sharp_right'
  | 'u_turn'
  | 'elevator_up'
  | 'elevator_down'
  | 'escalator_up'
  | 'escalator_down'
  | 'stairs_up'
  | 'stairs_down'
  | 'security'
  | 'passport'
  | 'customs'
  | 'moving_walkway'
  | 'skybridge'
  | 'enter'
  | 'exit'
  | 'arrive';

export interface Instruction {
  type: InstructionType;
  /** Walking distance covered by this instruction in metres (0 for turns and floor changes). */
  distanceM: number;
  floorId: string;
  nodeId: string;
  targetFloorId?: string;
  target?: LocalizedText;
  landmark?: LocalizedText;
  side?: 'left' | 'right' | 'ahead';
  checkpoint?: { id: string; type: CheckpointType; name: LocalizedText };
  text?: string;
}

export interface RouteResult {
  nodeIds: string[];
  edgeIds: string[];
  distanceM: number;
  durationS: number;
  floorIds: string[];
  floorChanges: number;
  zones: ZoneKind[];
  checkpoints: Checkpoint[];
  oneWay: boolean;
  geometry: GeoJSON.LineString;
  instructions: Instruction[];
}

export type RouteError = 'noRoute' | 'gateNotFound' | 'nodeNotFound' | 'sameStartAndEnd';

export type RouteOutcome = { ok: true; route: RouteResult } | { ok: false; error: RouteError };
