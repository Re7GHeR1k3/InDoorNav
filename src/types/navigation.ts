import type { Node, Edge } from '@xyflow/react';

export interface ArUcoNodeData extends Record<string, unknown> {
    aruco_id: number;
    label: string;
    onResizeMarker?: (newSize: number) => void;
}

export interface FloorplanNodeData extends Record<string, unknown> {
    imageUrl: string;
    isInteractive?: boolean;
}

export interface CorridorEdgeData extends Record<string, unknown> {
    distanceMeters: number;
    azimuthDeg: number;
}

export type AppNode =
    | Node<ArUcoNodeData, 'aruco'>
    | Node<FloorplanNodeData, 'floorplan'>;

export type AppEdge = Edge<CorridorEdgeData>;

export interface SerializedNode {
    aruco_id: number;
    label: string;
    x: number;
    y: number;
    neighbors: string[];
}

export interface GpsAnchor {
    latitude: number;
    longitude: number;
    geofence_radius_meters: number;
}

export interface FloorplanMeta {
    storage_path: string;
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface IndoorMapJSON {
    schema_version: string;
    building_info: {
        name: string;
        floor_level: number;
        gps_anchor: GpsAnchor;
    };
    calibration: {
        px_per_meter: number;
        north_offset_deg: number;
    };
    floorplan?: FloorplanMeta;
    nodes: Record<string, SerializedNode>;
}

export interface SavedMapRecord {
    id: string;
    building_name: string;
    floor_level: number;
    latitude: number;
    longitude: number;
    geofence_radius_meters: number;
    map_json: IndoorMapJSON;
    created_at?: string;
}