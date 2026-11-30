import { createClient } from '@supabase/supabase-js';
import type { IndoorMapJSON, SavedMapRecord } from '../types/navigation';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY in .env');
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

const FLOORPLANS_BUCKET = 'floorplans';
const SIGNED_URL_TTL_SECONDS = 60 * 60; // 1 час

const MIME_TO_EXT: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
};

interface SaveMapRpcResult {
    id: string;
    old_storage_path: string | null;
}

export async function deleteFloorplanImage(storagePath: string): Promise<void> {
    if (!storagePath.startsWith('maps/')) return;

    const { error } = await supabase.storage
        .from(FLOORPLANS_BUCKET)
        .remove([storagePath]);

    if (error) {
        console.warn('Floorplan file was not removed from Storage:', error.message);
    }
}

export async function uploadFloorplanImage(
    file: File
): Promise<{ storagePath: string; signedUrl: string }> {
    const ext = MIME_TO_EXT[file.type];
    if (!ext) {
        throw new Error('Only PNG, JPEG, or WEBP images are allowed.');
    }

    if (file.size > 10 * 1024 * 1024) {
        throw new Error('File is too large. Maximum size is 10 MB.');
    }

    const {
        data: { user },
        error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
        throw new Error('Access denied: user is not authenticated.');
    }

    const randomPart = Math.random().toString(36).slice(2, 10);
    const storagePath = `maps/${user.id}/${Date.now()}_${randomPart}.${ext}`;

    const { error: uploadError } = await supabase.storage
        .from(FLOORPLANS_BUCKET)
        .upload(storagePath, file, {
            contentType: file.type,
            upsert: false,
        });

    if (uploadError) {
        throw new Error(`Failed to upload floorplan: ${uploadError.message}`);
    }

    const signedUrl = await getFloorplanSignedUrl(storagePath);
    return { storagePath, signedUrl };
}

export async function getFloorplanSignedUrl(storagePath: string): Promise<string> {
    const { data, error } = await supabase.storage
        .from(FLOORPLANS_BUCKET)
        .createSignedUrl(storagePath, SIGNED_URL_TTL_SECONDS);

    if (error || !data?.signedUrl) {
        throw new Error(error?.message || 'Failed to generate signed URL');
    }

    return data.signedUrl;
}

export async function saveIndoorMapToSupabase(
    buildingName: string,
    floorLevel: number,
    latitude: number,
    longitude: number,
    geofenceRadiusMeters: number,
    mapJson: IndoorMapJSON,
    mapId: string | null = null
): Promise<string> {
    const { data, error } = await supabase.rpc('save_map_rpc', {
        p_building_name: buildingName,
        p_floor_level: floorLevel,
        p_latitude: latitude,
        p_longitude: longitude,
        p_geofence_radius_meters: geofenceRadiusMeters,
        p_graph_data: mapJson,
        p_map_id: mapId,
    });

    if (error) {
        throw new Error(error.message);
    }

    const result = data as SaveMapRpcResult | null;
    if (!result?.id) {
        throw new Error('Server did not return saved map ID.');
    }

    // Если при Update Map загрузили новый план этажа — удаляем старый файл из Storage
    const newStoragePath = mapJson.floorplan?.storage_path ?? null;
    if (
        result.old_storage_path &&
        result.old_storage_path !== newStoragePath
    ) {
        await deleteFloorplanImage(result.old_storage_path);
    }

    return result.id;
}

export async function fetchSavedMaps(): Promise<SavedMapRecord[]> {
    const { data, error } = await supabase
        .from('indoor_maps')
        .select(
            'id, building_name, floor_level, latitude, longitude, geofence_radius_meters, graph_data, updated_at'
        )
        .order('updated_at', { ascending: false });

    if (error) {
        throw new Error(error.message);
    }

    return (data ?? []).map((row) => ({
        id: row.id as string,
        building_name: row.building_name as string,
        floor_level: row.floor_level as number,
        latitude: row.latitude as number,
        longitude: row.longitude as number,
        geofence_radius_meters: Number(row.geofence_radius_meters),
        map_json: row.graph_data as IndoorMapJSON,
        updated_at: row.updated_at as string,
    }));
}

export async function deleteMapFromSupabase(mapId: string): Promise<void> {
    const { data: storagePath, error } = await supabase.rpc('delete_map_rpc', {
        p_map_id: mapId,
    });

    if (error) {
        throw new Error(`Failed to delete map: ${error.message}`);
    }

    if (typeof storagePath === 'string' && storagePath.startsWith('maps/')) {
        await deleteFloorplanImage(storagePath);
    }
}