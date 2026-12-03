import type {
    AppEdge,
    AppNode,
    GpsAnchor,
    IndoorMapJSON,
    SerializedNode,
} from '../types/navigation';
import { calculateAzimuthDeg, calculateDistanceMeters } from './geometry';

export const FLOORPLAN_NODE_ID = 'floorplan_bg_node';

interface SerializeGraphParams {
    buildingName: string;
    floorLevel: number;
    gpsAnchor: GpsAnchor;
    pxPerMeter: number;
    northOffsetDeg: number;
    nodes: AppNode[];
    edges: AppEdge[];
}

export function validateIndoorMapJSON(
    data: unknown
): { valid: true; json: IndoorMapJSON } | { valid: false; error: string } {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        return { valid: false, error: 'Map JSON is empty or not an object.' };
    }

    const obj = data as Record<string, unknown>;

    if (!obj.building_info || typeof obj.building_info !== 'object') {
        return { valid: false, error: 'Missing or invalid "building_info" section.' };
    }

    const info = obj.building_info as Record<string, unknown>;
    if (typeof info.name !== 'string' || typeof info.floor_level !== 'number' || !Number.isFinite(info.floor_level)) {
        return { valid: false, error: 'Invalid building name or floor level in map JSON.' };
    }

    if (!info.gps_anchor || typeof info.gps_anchor !== 'object') {
        return { valid: false, error: 'Missing "gps_anchor" section in map JSON.' };
    }

    const gps = info.gps_anchor as Record<string, unknown>;
    if (
        typeof gps.latitude !== 'number' ||
        !Number.isFinite(gps.latitude) ||
        gps.latitude < -90 ||
        gps.latitude > 90 ||
        typeof gps.longitude !== 'number' ||
        !Number.isFinite(gps.longitude) ||
        gps.longitude < -180 ||
        gps.longitude > 180 ||
        typeof gps.geofence_radius_meters !== 'number' ||
        !Number.isFinite(gps.geofence_radius_meters) ||
        gps.geofence_radius_meters <= 0
    ) {
        return { valid: false, error: 'Corrupted GPS coordinates or geofence radius.' };
    }

    if (!obj.calibration || typeof obj.calibration !== 'object') {
        return { valid: false, error: 'Missing "calibration" section in map JSON.' };
    }

    const cal = obj.calibration as Record<string, unknown>;
    if (
        typeof cal.px_per_meter !== 'number' ||
        !Number.isFinite(cal.px_per_meter) ||
        cal.px_per_meter <= 0 ||
        typeof cal.north_offset_deg !== 'number' ||
        !Number.isFinite(cal.north_offset_deg)
    ) {
        return { valid: false, error: 'Corrupted calibration values in map JSON.' };
    }

    if (obj.floorplan !== undefined) {
        if (!obj.floorplan || typeof obj.floorplan !== 'object') {
            return { valid: false, error: 'Corrupted "floorplan" metadata.' };
        }
        const fp = obj.floorplan as Record<string, unknown>;
        if (
            typeof fp.storage_path !== 'string' ||
            typeof fp.x !== 'number' ||
            !Number.isFinite(fp.x) ||
            typeof fp.y !== 'number' ||
            !Number.isFinite(fp.y) ||
            typeof fp.width !== 'number' ||
            !Number.isFinite(fp.width) ||
            fp.width <= 0 ||
            typeof fp.height !== 'number' ||
            !Number.isFinite(fp.height) ||
            fp.height <= 0
        ) {
            return { valid: false, error: 'Corrupted floorplan dimensions or path.' };
        }
    }

    if (!obj.nodes || typeof obj.nodes !== 'object' || Array.isArray(obj.nodes)) {
        return { valid: false, error: 'Missing or invalid "nodes" dictionary.' };
    }

    const nodesDict = obj.nodes as Record<string, unknown>;
    for (const [nodeId, rawNode] of Object.entries(nodesDict)) {
        if (!rawNode || typeof rawNode !== 'object' || Array.isArray(rawNode)) {
            return { valid: false, error: `Corrupted node entry "${nodeId}".` };
        }
        const n = rawNode as Record<string, unknown>;
        if (
            typeof n.aruco_id !== 'number' ||
            !Number.isInteger(n.aruco_id) ||
            n.aruco_id < 0 ||
            typeof n.label !== 'string' ||
            typeof n.x !== 'number' ||
            !Number.isFinite(n.x) ||
            typeof n.y !== 'number' ||
            !Number.isFinite(n.y) ||
            !Array.isArray(n.neighbors) ||
            !n.neighbors.every((nb) => typeof nb === 'string')
        ) {
            return { valid: false, error: `Invalid fields in node "${nodeId}".` };
        }
    }

    return { valid: true, json: data as IndoorMapJSON };
}

export function serializeGraphToJSON({
                                         buildingName,
                                         floorLevel,
                                         gpsAnchor,
                                         pxPerMeter,
                                         northOffsetDeg,
                                         nodes,
                                         edges,
                                     }: SerializeGraphParams): IndoorMapJSON {
    const arucoNodes = nodes.filter((n) => n.type === 'aruco');
    const validIds = new Set(arucoNodes.map((n) => n.id));
    const serializedNodes: Record<string, SerializedNode> = {};

    for (const node of arucoNodes) {
        const neighborSet = new Set<string>();

        for (const edge of edges) {
            if (edge.source === node.id && validIds.has(edge.target)) {
                neighborSet.add(edge.target);
            } else if (edge.target === node.id && validIds.has(edge.source)) {
                neighborSet.add(edge.source);
            }
        }

        serializedNodes[node.id] = {
            aruco_id: node.data.aruco_id,
            label: node.data.label,
            x: Math.round(node.position.x),
            y: Math.round(node.position.y),
            neighbors: Array.from(neighborSet),
        };
    }

    return {
        schema_version: '1.0',
        building_info: {
            name: buildingName,
            floor_level: floorLevel,
            gps_anchor: gpsAnchor,
        },
        calibration: {
            px_per_meter: pxPerMeter,
            north_offset_deg: northOffsetDeg,
        },
        nodes: serializedNodes,
    };
}

interface DeserializedGraph {
    nodes: AppNode[];
    edges: AppEdge[];
    nextArucoId: number;
}

export function deserializeGraphFromJSON(
    json: IndoorMapJSON,
    markerSize: number,
    onResizeMarker: (newSize: number) => void,
    resolvedFloorplanUrl?: string
): DeserializedGraph {
    const nodes: AppNode[] = [];
    const edges: AppEdge[] = [];
    const seenEdges = new Set<string>();

    const pxPerMeter = json.calibration?.px_per_meter || 40;
    const northOffsetDeg = json.calibration?.north_offset_deg || 0;

    if (json.floorplan && resolvedFloorplanUrl) {
        nodes.push({
            id: FLOORPLAN_NODE_ID,
            type: 'floorplan',
            position: { x: json.floorplan.x, y: json.floorplan.y },
            width: json.floorplan.width,
            height: json.floorplan.height,
            style: {
                width: json.floorplan.width,
                height: json.floorplan.height,
            },
            draggable: false,
            selectable: false,
            selected: false,
            connectable: false,
            zIndex: -20,
            className: 'layer-locked',
            data: {
                imageUrl: resolvedFloorplanUrl,
                isInteractive: false,
            },
        });
    }

    const rawNodes = json.nodes || {};
    let maxArucoId = 0;

    for (const [nodeId, nodeData] of Object.entries(rawNodes)) {
        if (nodeData.aruco_id > maxArucoId) {
            maxArucoId = nodeData.aruco_id;
        }

        nodes.push({
            id: nodeId,
            type: 'aruco',
            position: { x: nodeData.x, y: nodeData.y },
            width: markerSize,
            height: markerSize,
            style: { width: markerSize, height: markerSize },
            data: {
                aruco_id: nodeData.aruco_id,
                label: nodeData.label,
                onResizeMarker,
            },
        });
    }

    for (const [sourceId, sourceData] of Object.entries(rawNodes)) {
        for (const targetId of sourceData.neighbors || []) {
            const targetData = rawNodes[targetId];
            if (!targetData) continue;

            const edgeKey = [sourceId, targetId].sort().join('--');
            if (seenEdges.has(edgeKey)) continue;
            seenEdges.add(edgeKey);

            const sourcePos = { x: sourceData.x, y: sourceData.y };
            const targetPos = { x: targetData.x, y: targetData.y };

            edges.push({
                id: `edge_${sourceId}_${targetId}`,
                source: sourceId,
                target: targetId,
                type: 'corridor',
                data: {
                    distanceMeters: calculateDistanceMeters(sourcePos, targetPos, pxPerMeter),
                    azimuthDeg: calculateAzimuthDeg(sourcePos, targetPos, northOffsetDeg),
                },
            });
        }
    }

    return {
        nodes,
        edges,
        nextArucoId: maxArucoId + 1,
    };
}