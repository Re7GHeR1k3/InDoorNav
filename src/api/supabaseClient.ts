import { createClient } from '@supabase/supabase-js';
import type { IndoorMapJSON, SavedMapRecord } from '../types/navigation';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

if (!supabaseUrl || !supabaseAnonKey) {
    console.warn('Supabase URL or Anon Key is missing. Check your .env file.');
}

export const supabase = createClient(supabaseUrl || '', supabaseAnonKey || '');

const MAPS_TABLE = 'indoor_maps';
const FLOORPLANS_BUCKET = 'floorplans';
const SIGNED_URL_TTL_SECONDS = 3600; // 1 час

export async function getFloorplanSignedUrl(
    storagePath: string,
    expiresInSeconds: number = SIGNED_URL_TTL_SECONDS
): Promise<string> {
    const { data, error } = await supabase.storage
        .from(FLOORPLANS_BUCKET)
        .createSignedUrl(storagePath, expiresInSeconds);

    if (error || !data?.signedUrl) {
        throw new Error(error?.message || 'Failed to generate signed URL');
    }

    return data.signedUrl;
}

export async function uploadFloorplanImage(
    file: File
): Promise<{ storagePath: string; signedUrl: string }> {
    const fileExt = file.name.split('.').pop() || 'png';
    const storagePath = `maps/${Date.now()}_${Math.random().toString(36).slice(2)}.${fileExt}`;

    const { error: uploadError } = await supabase.storage
        .from(FLOORPLANS_BUCKET)
        .upload(storagePath, file, { upsert: false });

    if (uploadError) {
        throw new Error(`Floorplan upload failed: ${uploadError.message}`);
    }

    const signedUrl = await getFloorplanSignedUrl(storagePath);
    return { storagePath, signedUrl };
}

export async function fetchSavedMaps(): Promise<SavedMapRecord[]> {
    const { data, error } = await supabase
        .from(MAPS_TABLE)
        .select(
            'id, building_name, floor_level, latitude, longitude, geofence_radius_meters, graph_data, updated_at'
        )
        .order('updated_at', { ascending: false });

    if (error) {
        throw new Error(error.message);
    }

    return (data ?? []).map((row) => ({
        id: String(row.id),
        building_name: row.building_name,
        floor_level: row.floor_level,
        latitude: row.latitude,
        longitude: row.longitude,
        geofence_radius_meters: row.geofence_radius_meters,
        map_json: row.graph_data as IndoorMapJSON,
        created_at: row.updated_at,
    }));
}

export async function saveIndoorMapToSupabase(
    buildingName: string,
    floorLevel: number,
    latitude: number,
    longitude: number,
    geofenceRadiusMeters: number,
    graphData: IndoorMapJSON,
    existingMapId?: string | null
): Promise<string> {
    const { data, error } = await supabase.rpc('save_map_rpc', {
        p_building_name: buildingName,
        p_floor_level: floorLevel,
        p_lat: latitude,
        p_lng: longitude,
        p_radius: geofenceRadiusMeters,
        p_graph: graphData,
        p_map_id: existingMapId ?? null,
    });

    if (error) {
        throw new Error(error.message);
    }

    return String(data);
}

export async function deleteMapFromSupabase(mapId: string): Promise<void> {
    const { data: storagePath, error } = await supabase.rpc('delete_map_rpc', {
        p_map_id: mapId,
    });

    if (error) {
        throw new Error(`Failed to delete map: ${error.message}`);
    }

    // Подчищаем картинку плана этажа из Storage, чтобы не копился мусор
    if (typeof storagePath === 'string' && storagePath.startsWith('maps/')) {
        const { error: storageError } = await supabase.storage
            .from(FLOORPLANS_BUCKET)
            .remove([storagePath]);

        if (storageError) {
            console.warn('Map deleted, but floorplan file was not removed:', storageError.message);
        }
    }
}