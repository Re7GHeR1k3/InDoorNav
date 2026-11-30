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