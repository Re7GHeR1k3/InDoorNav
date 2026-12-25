import { describe, expect, it, vi } from 'vitest';
import type {
    AppEdge,
    AppNode,
    GpsAnchor,
    IndoorMapJSON,
} from '../types/navigation';
import {
    FLOORPLAN_NODE_ID,
    deserializeGraphFromJSON,
    serializeGraphToJSON,
    validateIndoorMapJSON,
} from './graphSerializer';

const baseGpsAnchor: GpsAnchor = {
    latitude: 54.3525,
    longitude: 18.6477,
    geofence_radius_meters: 30,
};

function makeArucoNode(
    id: string,
    arucoId: number,
    label: string,
    x: number,
    y: number
): AppNode {
    return {
        id,
        type: 'aruco',
        position: { x, y },
        data: { aruco_id: arucoId, label },
    };
}

function makeValidMapJSON(): IndoorMapJSON {
    return {
        schema_version: '1.0',
        building_info: {
            name: 'Main Building',
            floor_level: 0,
            gps_anchor: { ...baseGpsAnchor },
        },
        calibration: {
            px_per_meter: 40,
            north_offset_deg: 0,
        },
        floorplan: {
            storage_path: 'maps/user-1/plan.png',
            x: 450,
            y: 320,
            width: 700,
            height: 500,
        },
        nodes: {
            node_1: {
                aruco_id: 2,
                label: 'Entrance',
                x: 0,
                y: 0,
                neighbors: ['node_2'],
            },
            node_2: {
                aruco_id: 7,
                label: 'Hallway',
                x: 80,
                y: 0,
                neighbors: ['node_1'],
            },
        },
    };
}

describe('graphSerializer utilities', () => {
    it('UT-W07: serializeGraphToJSON builds valid IndoorMapJSON, rounds coordinates, and excludes floorplan node', () => {
        const floorplanNode: AppNode = {
            id: FLOORPLAN_NODE_ID,
            type: 'floorplan',
            position: { x: 450, y: 320 },
            data: { imageUrl: 'https://example.com/plan.png', isInteractive: false },
        };

        const nodes: AppNode[] = [
            floorplanNode,
            makeArucoNode('node_1', 1, 'Entrance', 100.6, 200.4),
            makeArucoNode('node_2', 2, 'Room 101', 250.2, 199.9),
        ];

        const json = serializeGraphToJSON({
            buildingName: 'Campus A',
            floorLevel: 1,
            gpsAnchor: baseGpsAnchor,
            pxPerMeter: 50,
            northOffsetDeg: 15,
            nodes,
            edges: [],
        });

        expect(json.schema_version).toBe('1.0');
        expect(json.building_info).toEqual({
            name: 'Campus A',
            floor_level: 1,
            gps_anchor: baseGpsAnchor,
        });
        expect(json.calibration).toEqual({
            px_per_meter: 50,
            north_offset_deg: 15,
        });
        expect(json.nodes[FLOORPLAN_NODE_ID]).toBeUndefined();
        expect(Object.keys(json.nodes)).toEqual(['node_1', 'node_2']);
        expect(json.nodes.node_1).toMatchObject({ x: 101, y: 200, aruco_id: 1, label: 'Entrance' });
        expect(json.nodes.node_2).toMatchObject({ x: 250, y: 200, aruco_id: 2, label: 'Room 101' });
    });

    it('UT-W08: serializeGraphToJSON writes symmetric undirected neighbors and ignores dangling edges', () => {
        const nodes: AppNode[] = [
            makeArucoNode('node_1', 1, 'Start', 0, 0),
            makeArucoNode('node_2', 2, 'End', 100, 0),
        ];

        const edges: AppEdge[] = [
            {
                id: 'edge_1_2',
                source: 'node_1',
                target: 'node_2',
                type: 'corridor',
                data: { distanceMeters: 2.5, azimuthDeg: 90 },
            },
            {
                id: 'edge_dangling',
                source: 'node_1',
                target: 'node_nonexistent',
                type: 'corridor',
                data: { distanceMeters: 1, azimuthDeg: 0 },
            },
        ];

        const json = serializeGraphToJSON({
            buildingName: 'Campus A',
            floorLevel: 0,
            gpsAnchor: baseGpsAnchor,
            pxPerMeter: 40,
            northOffsetDeg: 0,
            nodes,
            edges,
        });

        expect(json.nodes.node_1.neighbors).toEqual(['node_2']);
        expect(json.nodes.node_2.neighbors).toEqual(['node_1']);
    });

    it('UT-W09: deserializeGraphFromJSON restores ArUco nodes, nextArucoId, and locked floorplan layer', () => {
        const json = makeValidMapJSON();
        const onResizeMarker = vi.fn();
        const signedUrl = 'https://signed.example.com/plan.png';

        const result = deserializeGraphFromJSON(json, 52, onResizeMarker, signedUrl);

        expect(result.nextArucoId).toBe(8);

        const floorplan = result.nodes.find((n) => n.id === FLOORPLAN_NODE_ID);
        expect(floorplan).toBeDefined();
        expect(floorplan?.type).toBe('floorplan');
        expect(floorplan?.draggable).toBe(false);
        expect(floorplan?.selectable).toBe(false);
        expect(floorplan?.zIndex).toBe(-20);
        expect(floorplan?.className).toBe('layer-locked');
        expect(floorplan?.data).toMatchObject({ imageUrl: signedUrl, isInteractive: false });

        const arucoNodes = result.nodes.filter((n) => n.type === 'aruco');
        expect(arucoNodes).toHaveLength(2);
        expect(arucoNodes[0]).toMatchObject({
            id: 'node_1',
            width: 52,
            height: 52,
            data: { aruco_id: 2, label: 'Entrance' },
        });
    });

    it('UT-W10: deserializeGraphFromJSON deduplicates symmetric neighbors into one edge with computed metrics', () => {
        const json = makeValidMapJSON();
        const result = deserializeGraphFromJSON(json, 52, vi.fn());

        expect(result.edges).toHaveLength(1);
        expect(result.edges[0].source).toBe('node_1');
        expect(result.edges[0].target).toBe('node_2');
        expect(result.edges[0].data).toEqual({
            distanceMeters: 2,
            azimuthDeg: 90,
        });
    });

    it('UT-W11: validateIndoorMapJSON accepts a valid IndoorMapJSON object', () => {
        const valid = makeValidMapJSON();
        const result = validateIndoorMapJSON(valid);

        expect(result.valid).toBe(true);
        if (result.valid) {
            expect(result.json).toEqual(valid);
        }
    });

    it('UT-W12: validateIndoorMapJSON rejects out-of-range GPS coordinates and non-positive geofence radius', () => {
        const badLat = makeValidMapJSON();
        badLat.building_info.gps_anchor.latitude = 95;
        expect(validateIndoorMapJSON(badLat).valid).toBe(false);

        const badLng = makeValidMapJSON();
        badLng.building_info.gps_anchor.longitude = -181;
        expect(validateIndoorMapJSON(badLng).valid).toBe(false);

        const zeroRadius = makeValidMapJSON();
        zeroRadius.building_info.gps_anchor.geofence_radius_meters = 0;
        expect(validateIndoorMapJSON(zeroRadius).valid).toBe(false);

        const negativeRadius = makeValidMapJSON();
        negativeRadius.building_info.gps_anchor.geofence_radius_meters = -10;
        expect(validateIndoorMapJSON(negativeRadius).valid).toBe(false);
    });

    it('UT-W13: validateIndoorMapJSON rejects invalid calibration and non-positive floorplan dimensions', () => {
        const zeroScale = makeValidMapJSON();
        zeroScale.calibration.px_per_meter = 0;
        expect(validateIndoorMapJSON(zeroScale).valid).toBe(false);

        const nanScale = makeValidMapJSON();
        nanScale.calibration.px_per_meter = Number.NaN;
        expect(validateIndoorMapJSON(nanScale).valid).toBe(false);

        const zeroWidth = makeValidMapJSON();
        zeroWidth.floorplan!.width = 0;
        expect(validateIndoorMapJSON(zeroWidth).valid).toBe(false);

        const negativeHeight = makeValidMapJSON();
        negativeHeight.floorplan!.height = -50;
        expect(validateIndoorMapJSON(negativeHeight).valid).toBe(false);
    });

    it('UT-W14: validateIndoorMapJSON rejects invalid node fields (negative/non-integer aruco_id, invalid neighbors)', () => {
        const negativeId = makeValidMapJSON();
        negativeId.nodes.node_1.aruco_id = -1;
        expect(validateIndoorMapJSON(negativeId).valid).toBe(false);

        const floatId = makeValidMapJSON();
        floatId.nodes.node_1.aruco_id = 1.5;
        expect(validateIndoorMapJSON(floatId).valid).toBe(false);

        const nonArrayNeighbors = makeValidMapJSON();
        (nonArrayNeighbors.nodes.node_1 as unknown as Record<string, unknown>).neighbors = 'node_2';
        expect(validateIndoorMapJSON(nonArrayNeighbors).valid).toBe(false);

        const nonStringNeighbor = makeValidMapJSON();
        (nonStringNeighbor.nodes.node_1 as unknown as Record<string, unknown>).neighbors = [2];
        expect(validateIndoorMapJSON(nonStringNeighbor).valid).toBe(false);
    });
});