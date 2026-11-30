import {
    useState,
    useCallback,
    useMemo,
    useEffect,
    type FC,
    type ChangeEvent,
    type MouseEvent,
} from 'react';
import {
    ReactFlow,
    Background,
    BackgroundVariant,
    Controls,
    MiniMap,
    useNodesState,
    useEdgesState,
    addEdge,
    ReactFlowProvider,
    useReactFlow,
    type Connection,
    type NodeTypes,
    type EdgeTypes,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
    Upload,
    Save,
    Code,
    MapPin,
    MousePointer,
    QrCode,
    Trash2,
    Move,
    LogOut,
    FolderOpen,
    FilePlus,
    X,
    Ruler,
} from 'lucide-react';

import type {
    AppNode,
    AppEdge,
    GpsAnchor,
    IndoorMapJSON,
    SavedMapRecord,
    FloorplanMeta,
} from '../../types/navigation';
import { CustomArUcoNode } from './CustomArUcoNode';
import { CustomCorridorEdge } from './CustomCorridorEdge';
import { FloorplanNode } from './FloorplanNode';
import { NodeSidebar } from './NodeSidebar';
import { GpsPickerModal } from '../gps/GpsPickerModal';
import {
    saveIndoorMapToSupabase,
    fetchSavedMaps,
    deleteMapFromSupabase,
    uploadFloorplanImage,
    getFloorplanSignedUrl,
    supabase,
} from '../../api/supabaseClient';
import {
    calculateDistanceMeters,
    calculateAzimuthDeg,
} from '../../utils/geometry';
import {
    serializeGraphToJSON,
    deserializeGraphFromJSON,
    FLOORPLAN_NODE_ID,
} from '../../utils/graphSerializer';

type EditorTool = 'select' | 'add_aruco' | 'move_floorplan' | 'delete';

const MapEditorInner: FC = () => {
    const { screenToFlowPosition } = useReactFlow();

    const [activeTool, setActiveTool] = useState<EditorTool>('add_aruco');
    const [currentMapId, setCurrentMapId] = useState<string | null>(null);

    const [buildingName, setBuildingName] = useState<string>('');
    const [floorLevel, setFloorLevel] = useState<number>(0);
    const [floorplanUrl, setFloorplanUrl] = useState<string>('');
    const [floorplanStoragePath, setFloorplanStoragePath] = useState<string>('');
    const [floorplanFile, setFloorplanFile] = useState<File | null>(null);
    const [floorplanDimensions, setFloorplanDimensions] = useState<{
        width: number;
        height: number;
    }>({ width: 650, height: 450 });
    const [markerSize, setMarkerSize] = useState<number>(52);

    const [pxPerMeter, setPxPerMeter] = useState<number>(40);
    const [northOffsetDeg, setNorthOffsetDeg] = useState<number>(0);

    const [nextArucoId, setNextArucoId] = useState<number>(1);

    const [gpsAnchor, setGpsAnchor] = useState<GpsAnchor>({
        latitude: 54.35249339443582,
        longitude: 18.647663636751613,
        geofence_radius_meters: 30,
    });
    const [isGpsModalOpen, setIsGpsModalOpen] = useState(false);
    const [isLoadModalOpen, setIsLoadModalOpen] = useState(false);
    const [savedMaps, setSavedMaps] = useState<SavedMapRecord[]>([]);
    const [isLoadingMaps, setIsLoadingMaps] = useState(false);
    const [deletingMapId, setDeletingMapId] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);

    const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
    const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
    const [edgeLengthInput, setEdgeLengthInput] = useState<string>('');
    const [exportedJson, setExportedJson] = useState<IndoorMapJSON | null>(null);

    const [nodes, setNodes, onNodesChange] = useNodesState<AppNode>([]);
    const [edges, setEdges, onEdgesChange] = useEdgesState<AppEdge>([]);

    const nodeTypes: NodeTypes = useMemo(
        () => ({
            aruco: CustomArUcoNode,
            floorplan: FloorplanNode,
        }),
        []
    );

    const edgeTypes: EdgeTypes = useMemo(
        () => ({
            corridor: CustomCorridorEdge,
        }),
        []
    );

    // Синхронизация подложки плана этажа
    useEffect(() => {
        if (!floorplanUrl) return;
        const isInteractive = activeTool === 'move_floorplan';

        setNodes((nds) => {
            const existing = nds.find((n) => n.id === FLOORPLAN_NODE_ID);
            if (existing) {
                return nds.map((n): AppNode =>
                    n.id === FLOORPLAN_NODE_ID && n.type === 'floorplan'
                        ? {
                            ...n,
                            draggable: isInteractive,
                            selectable: isInteractive,
                            selected: isInteractive,
                            className: isInteractive ? '' : 'layer-locked',
                            data: {
                                ...n.data,
                                imageUrl: floorplanUrl,
                                isInteractive,
                            },
                        }
                        : n
                );
            }

            const bgNode: AppNode = {
                id: FLOORPLAN_NODE_ID,
                type: 'floorplan',
                position: { x: 450, y: 320 },
                width: floorplanDimensions.width,
                height: floorplanDimensions.height,
                style: {
                    width: floorplanDimensions.width,
                    height: floorplanDimensions.height,
                },
                draggable: isInteractive,
                selectable: isInteractive,
                selected: isInteractive,
                connectable: false,
                zIndex: -20,
                className: isInteractive ? '' : 'layer-locked',
                data: {
                    imageUrl: floorplanUrl,
                    isInteractive,
                },
            };
            return [bgNode, ...nds];
        });
    }, [floorplanUrl, floorplanDimensions, activeTool, setNodes]);

    // Синхронизация размера маркеров ArUco
    useEffect(() => {
        setNodes((nds) =>
            nds.map((node): AppNode =>
                node.type === 'aruco'
                    ? {
                        ...node,
                        width: markerSize,
                        height: markerSize,
                        style: {
                            ...node.style,
                            width: markerSize,
                            height: markerSize,
                        },
                        data: {
                            ...node.data,
                            onResizeMarker: (newSize: number) => setMarkerSize(newSize),
                        },
                    }
                    : node
            )
        );
    }, [markerSize, setNodes]);

    // Автопересчет длины и азимута всех ребер при движении маркеров или смене масштаба
    useEffect(() => {
        setEdges((eds) =>
            eds.map((edge) => {
                const sourceNode = nodes.find((n) => n.id === edge.source);
                const targetNode = nodes.find((n) => n.id === edge.target);
                if (!sourceNode || !targetNode) return edge;

                const distanceMeters = calculateDistanceMeters(
                    sourceNode.position,
                    targetNode.position,
                    pxPerMeter
                );
                const azimuthDeg = calculateAzimuthDeg(
                    sourceNode.position,
                    targetNode.position,
                    northOffsetDeg
                );

                return { ...edge, data: { distanceMeters, azimuthDeg } };
            })
        );
    }, [nodes, pxPerMeter, northOffsetDeg, setEdges]);

    const handleFloorplanUpload = (e: ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        const allowedTypes = ['image/png', 'image/jpeg', 'image/webp'];
        if (!allowedTypes.includes(file.type)) {
            alert('Security Error: Only PNG, JPEG or WEBP images are allowed!');
            return;
        }

        if (file.size > 10 * 1024 * 1024) {
            alert('File is too large! Maximum allowed size is 10 MB.');
            return;
        }

        const objectUrl = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            const baseWidth = 700;
            const aspect = img.naturalHeight / (img.naturalWidth || 1);
            const calculatedHeight = Math.round(baseWidth * aspect);

            setFloorplanDimensions({ width: baseWidth, height: calculatedHeight });
            setFloorplanFile(file);
            setFloorplanStoragePath('');
            setNodes((nds) => nds.filter((n) => n.id !== FLOORPLAN_NODE_ID));
            setFloorplanUrl(objectUrl);
        };
        img.src = objectUrl;
    };

    const clearCanvas = () => {
        setCurrentMapId(null);
        setBuildingName('');
        setFloorLevel(0);
        setFloorplanUrl('');
        setFloorplanStoragePath('');
        setFloorplanFile(null);
        setPxPerMeter(40);
        setNorthOffsetDeg(0);
        setNodes([]);
        setEdges([]);
        setNextArucoId(1);
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
        setEdgeLengthInput('');
        setExportedJson(null);
    };

    // Открыть модалку со списком карт из Supabase
    const handleOpenLoadModal = async () => {
        setIsLoadModalOpen(true);
        setIsLoadingMaps(true);
        try {
            const maps = await fetchSavedMaps();
            setSavedMaps(maps);
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : 'Failed to load maps';
            alert(`Error loading maps: ${message}`);
        } finally {
            setIsLoadingMaps(false);
        }
    };

    // Загрузить выбранную карту на холст (с точным восстановлением размеров подложки и масштаба)
    const handleSelectSavedMap = async (record: SavedMapRecord) => {
        const json = record.map_json;
        const storagePath = json.floorplan?.storage_path ?? '';
        let signedUrl = '';

        if (storagePath) {
            try {
                signedUrl = await getFloorplanSignedUrl(storagePath);
            } catch (err: unknown) {
                const message =
                    err instanceof Error ? err.message : 'Failed to load floorplan';
                alert(`Warning: could not load floorplan image (${message})`);
            }
        }

        const { nodes: loadedNodes, edges: loadedEdges, nextArucoId: nextId } =
            deserializeGraphFromJSON(
                json,
                markerSize,
                (newSize: number) => setMarkerSize(newSize),
                signedUrl || undefined
            );

        // Применяем сохраненные координаты и размеры подложки плана этажа
        const patchedNodes = json.floorplan
            ? loadedNodes.map((n): AppNode =>
                n.id === FLOORPLAN_NODE_ID && n.type === 'floorplan'
                    ? {
                        ...n,
                        position: { x: json.floorplan!.x, y: json.floorplan!.y },
                        width: json.floorplan!.width,
                        height: json.floorplan!.height,
                        style: {
                            ...n.style,
                            width: json.floorplan!.width,
                            height: json.floorplan!.height,
                        },
                    }
                    : n
            )
            : loadedNodes;

        setCurrentMapId(record.id);
        setBuildingName(json.building_info?.name ?? record.building_name);
        setFloorLevel(json.building_info?.floor_level ?? record.floor_level);
        setGpsAnchor(
            json.building_info?.gps_anchor ?? {
                latitude: record.latitude,
                longitude: record.longitude,
                geofence_radius_meters: record.geofence_radius_meters,
            }
        );
        setPxPerMeter(json.calibration?.px_per_meter ?? 40);
        setNorthOffsetDeg(json.calibration?.north_offset_deg ?? 0);

        setFloorplanFile(null);
        setFloorplanStoragePath(storagePath);
        if (json.floorplan && signedUrl) {
            setFloorplanDimensions({
                width: json.floorplan.width,
                height: json.floorplan.height,
            });
            setFloorplanUrl(signedUrl);
        } else {
            setFloorplanUrl('');
        }

        setNodes(patchedNodes);
        setEdges(loadedEdges);
        setNextArucoId(nextId);
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
        setEdgeLengthInput('');
        setExportedJson(json);
        setActiveTool('select');
        setIsLoadModalOpen(false);
    };

    // Удалить карту из Supabase (через защищенный delete_map_rpc + очистка Storage)
    const handleDeleteSavedMap = async (mapId: string, mapTitle: string) => {
        const confirmed = window.confirm(
            `Delete "${mapTitle}"? This action cannot be undone.`
        );
        if (!confirmed) return;

        setDeletingMapId(mapId);
        try {
            await deleteMapFromSupabase(mapId);
            setSavedMaps((prev) => prev.filter((item) => item.id !== mapId));

            if (currentMapId === mapId) {
                clearCanvas();
            }
        } catch (err: unknown) {
            const message =
                err instanceof Error ? err.message : 'Failed to delete map';
            alert(`Error deleting map: ${message}`);
        } finally {
            setDeletingMapId(null);
        }
    };

    // Сбросить редактор для создания новой карты
    const handleNewMap = () => {
        if (nodes.length > 0 && !confirm('Clear canvas and start a new map?')) {
            return;
        }
        clearCanvas();
    };

    const handlePaneClick = useCallback(
        (event: MouseEvent) => {
            setSelectedEdgeId(null);
            if (activeTool === 'add_aruco') {
                const position = screenToFlowPosition({
                    x: event.clientX,
                    y: event.clientY,
                });

                // Подбираем первый свободный aruco_id, чтобы избежать коллизий с ручным вводом
                const usedIds = new Set(
                    nodes
                        .filter((n) => n.type === 'aruco')
                        .map((n) => n.data.aruco_id)
                );
                let freeId = nextArucoId;
                while (usedIds.has(freeId)) {
                    freeId += 1;
                }

                const newId = `node_${Date.now()}`;
                const newNode: AppNode = {
                    id: newId,
                    type: 'aruco',
                    position: { x: position.x, y: position.y },
                    width: markerSize,
                    height: markerSize,
                    style: { width: markerSize, height: markerSize },
                    data: {
                        aruco_id: freeId,
                        label: `Marker ${freeId}`,
                        onResizeMarker: (newSize: number) => setMarkerSize(newSize),
                    },
                };

                setNodes((nds) => [...nds, newNode]);
                setNextArucoId(freeId + 1);
                setSelectedNodeId(newId);
            } else {
                setSelectedNodeId(null);
            }
        },
        [activeTool, nextArucoId, markerSize, nodes, screenToFlowPosition, setNodes]
    );

    const onConnect = useCallback(
        (connection: Connection) => {
            const sourceNode = nodes.find((n) => n.id === connection.source);
            const targetNode = nodes.find((n) => n.id === connection.target);
            if (!sourceNode || !targetNode) return;

            const distanceMeters = calculateDistanceMeters(
                sourceNode.position,
                targetNode.position,
                pxPerMeter
            );
            const azimuthDeg = calculateAzimuthDeg(
                sourceNode.position,
                targetNode.position,
                northOffsetDeg
            );

            const newEdge: AppEdge = {
                ...connection,
                id: `edge_${connection.source}_${connection.target}_${Date.now()}`,
                type: 'corridor',
                data: { distanceMeters, azimuthDeg },
            };

            setEdges((eds) => addEdge(newEdge, eds));
        },
        [nodes, pxPerMeter, northOffsetDeg, setEdges]
    );

    // Обновление свойств маркера с защитой от дубликатов aruco_id
    const handleUpdateNode = (
        id: string,
        updatedData: { aruco_id?: number; label?: string }
    ) => {
        let nextData = updatedData;

        if (updatedData.aruco_id !== undefined) {
            const parsedId = Math.floor(updatedData.aruco_id);
            if (!Number.isFinite(parsedId) || parsedId < 0) {
                alert('ArUco ID must be a non-negative integer.');
                return;
            }

            const isDuplicate = nodes.some(
                (n) =>
                    n.type === 'aruco' &&
                    n.id !== id &&
                    n.data.aruco_id === parsedId
            );
            if (isDuplicate) {
                alert(
                    `ArUco ID ${parsedId} is already used by another marker on this floor.`
                );
                return;
            }

            nextData = { ...updatedData, aruco_id: parsedId };
        }

        setNodes((nds) =>
            nds.map((node): AppNode =>
                node.id === id && node.type === 'aruco'
                    ? { ...node, data: { ...node.data, ...nextData } }
                    : node
            )
        );
    };

    const handleDeleteNode = useCallback(
        (id: string) => {
            setNodes((nds) => nds.filter((n) => n.id !== id));
            setEdges((eds) => eds.filter((e) => e.source !== id && e.target !== id));
            setSelectedNodeId(null);
            setSelectedEdgeId(null);
        },
        [setNodes, setEdges]
    );

    const selectedNode = useMemo(() => {
        const found = nodes.find((n) => n.id === selectedNodeId);
        return found && found.type === 'aruco' ? found : null;
    }, [nodes, selectedNodeId]);

    // Данные о выбранном ребре для калибровки масштаба
    const selectedEdgeInfo = useMemo(() => {
        if (!selectedEdgeId) return null;
        const edge = edges.find((e) => e.id === selectedEdgeId);
        if (!edge) return null;

        const sourceNode = nodes.find((n) => n.id === edge.source);
        const targetNode = nodes.find((n) => n.id === edge.target);
        if (
            !sourceNode ||
            !targetNode ||
            sourceNode.type !== 'aruco' ||
            targetNode.type !== 'aruco'
        ) {
            return null;
        }

        const dx = targetNode.position.x - sourceNode.position.x;
        const dy = targetNode.position.y - sourceNode.position.y;
        const pixelDist = Math.hypot(dx, dy);

        return {
            edge,
            sourceLabel: sourceNode.data.label || `Marker ${sourceNode.data.aruco_id}`,
            targetLabel: targetNode.data.label || `Marker ${targetNode.data.aruco_id}`,
            pixelDist,
            currentMeters:
                edge.data?.distanceMeters ??
                calculateDistanceMeters(
                    sourceNode.position,
                    targetNode.position,
                    pxPerMeter
                ),
        };
    }, [selectedEdgeId, edges, nodes, pxPerMeter]);

    // Текущие размеры плана этажа (в пикселях и в метрах по калибровке)
    const currentFloorplanSize = useMemo(() => {
        const bgNode = nodes.find((n) => n.id === FLOORPLAN_NODE_ID);
        if (!bgNode) return null;

        const w =
            bgNode.measured?.width ??
            bgNode.width ??
            (typeof bgNode.style?.width === 'number'
                ? bgNode.style.width
                : floorplanDimensions.width);
        const h =
            bgNode.measured?.height ??
            bgNode.height ??
            (typeof bgNode.style?.height === 'number'
                ? bgNode.style.height
                : floorplanDimensions.height);

        return {
            widthPx: Math.round(w),
            heightPx: Math.round(h),
            widthMeters: Number((w / pxPerMeter).toFixed(2)),
            heightMeters: Number((h / pxPerMeter).toFixed(2)),
        };
    }, [nodes, floorplanDimensions, pxPerMeter]);

    // Применить реальную длину стены/коридора и пересчитать всю карту
    const handleApplyEdgeLength = () => {
        if (!selectedEdgeInfo) return;
        const realMeters = Number(edgeLengthInput.replace(',', '.'));
        if (!Number.isFinite(realMeters) || realMeters <= 0) {
            alert('Enter a valid length in meters (greater than 0).');
            return;
        }
        if (selectedEdgeInfo.pixelDist <= 0) {
            alert('Markers are overlapping — move them apart first.');
            return;
        }

        const newPxPerMeter = Number(
            (selectedEdgeInfo.pixelDist / realMeters).toFixed(4)
        );
        setPxPerMeter(newPxPerMeter);

        setEdges((eds) =>
            eds.map((edge) => {
                const src = nodes.find((n) => n.id === edge.source);
                const tgt = nodes.find((n) => n.id === edge.target);
                if (!src || !tgt) return edge;

                return {
                    ...edge,
                    data: {
                        distanceMeters: calculateDistanceMeters(
                            src.position,
                            tgt.position,
                            newPxPerMeter
                        ),
                        azimuthDeg: calculateAzimuthDeg(
                            src.position,
                            tgt.position,
                            northOffsetDeg
                        ),
                    },
                };
            })
        );
    };

    const handleSaveMap = async () => {
        // Финальная проверка уникальности aruco_id перед сериализацией и сохранением
        const arucoIds = nodes
            .filter((n) => n.type === 'aruco')
            .map((n) => n.data.aruco_id);
        if (new Set(arucoIds).size !== arucoIds.length) {
            alert('Cannot save map: duplicate ArUco IDs detected on this floor.');
            return;
        }

        try {
            setIsSaving(true);

            // Если выбрана новая картинка с диска — загружаем в приватный бакет (maps/<uid>/...)
            let currentStoragePath = floorplanStoragePath;
            if (floorplanFile) {
                const uploaded = await uploadFloorplanImage(floorplanFile);
                currentStoragePath = uploaded.storagePath;
                setFloorplanStoragePath(uploaded.storagePath);
                setFloorplanUrl(uploaded.signedUrl);
                setFloorplanFile(null);
            }

            // Берем фактические текущие координаты и размеры подложки с холста
            const bgNode = nodes.find((n) => n.id === FLOORPLAN_NODE_ID);
            let floorplanMeta: FloorplanMeta | undefined;
            if (bgNode && currentStoragePath) {
                const w =
                    bgNode.measured?.width ??
                    bgNode.width ??
                    (typeof bgNode.style?.width === 'number'
                        ? bgNode.style.width
                        : floorplanDimensions.width);
                const h =
                    bgNode.measured?.height ??
                    bgNode.height ??
                    (typeof bgNode.style?.height === 'number'
                        ? bgNode.style.height
                        : floorplanDimensions.height);

                const roundedW = Math.round(w);
                const roundedH = Math.round(h);
                setFloorplanDimensions({ width: roundedW, height: roundedH });

                floorplanMeta = {
                    storage_path: currentStoragePath,
                    x: Math.round(bgNode.position.x),
                    y: Math.round(bgNode.position.y),
                    width: roundedW,
                    height: roundedH,
                };
            }

            // Синхронизируем дистанции в метрах прямо перед сериализацией
            const syncedEdges: AppEdge[] = edges.map((edge) => {
                const src = nodes.find((n) => n.id === edge.source);
                const tgt = nodes.find((n) => n.id === edge.target);
                if (!src || !tgt) return edge;
                return {
                    ...edge,
                    data: {
                        distanceMeters: calculateDistanceMeters(
                            src.position,
                            tgt.position,
                            pxPerMeter
                        ),
                        azimuthDeg: calculateAzimuthDeg(
                            src.position,
                            tgt.position,
                            northOffsetDeg
                        ),
                    },
                };
            });

            const baseJson = serializeGraphToJSON({
                buildingName: buildingName || 'Unnamed Building',
                floorLevel,
                gpsAnchor,
                pxPerMeter,
                northOffsetDeg,
                nodes,
                edges: syncedEdges,
            });

            const finalJson: IndoorMapJSON = {
                ...baseJson,
                ...(floorplanMeta ? { floorplan: floorplanMeta } : {}),
            };

            setExportedJson(finalJson);

            const savedId = await saveIndoorMapToSupabase(
                buildingName || 'Unnamed Building',
                floorLevel,
                gpsAnchor.latitude,
                gpsAnchor.longitude,
                gpsAnchor.geofence_radius_meters,
                finalJson,
                currentMapId
            );

            setCurrentMapId(savedId);
            alert(
                currentMapId
                    ? 'Map successfully updated in Supabase!'
                    : 'Map successfully saved to Supabase!'
            );
        } catch (err: unknown) {
            const errorMessage =
                err instanceof Error ? err.message : 'Access denied';
            alert(`Error saving to database: ${errorMessage}`);
        } finally {
            setIsSaving(false);
        }
    };

    const handleLogout = async () => {
        try {
            const { error } = await supabase.auth.signOut();
            if (error) {
                await supabase.auth.signOut({ scope: 'local' });
            }
        } catch (err) {
            console.error('Logout error:', err);
        } finally {
            Object.keys(localStorage).forEach((key) => {
                if (key.startsWith('sb-') && key.endsWith('-auth-token')) {
                    localStorage.removeItem(key);
                }
            });
            window.location.reload();
        }
    };

    return (
        <div
            style={{
                display: 'flex',
                flexDirection: 'column',
                width: '100vw',
                height: '100vh',
                overflow: 'hidden',
                backgroundColor: '#f8fafc',
            }}
        >
            {/* Верхняя панель инструментов */}
            <header
                style={{
                    height: 48,
                    backgroundColor: '#f1f5f9',
                    borderBottom: '1px solid #cbd5e1',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0 12px',
                    flexShrink: 0,
                }}
            >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span className="font-bold text-xs text-slate-700 mr-1">
                        InDoorNav
                    </span>

                    <button
                        type="button"
                        onClick={handleNewMap}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium border bg-white text-slate-700 border-slate-300 hover:bg-slate-100 transition"
                        title="New Map"
                    >
                        <FilePlus className="w-3.5 h-3.5" />
                        <span>New</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => void handleOpenLoadModal()}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium border bg-white text-slate-700 border-slate-300 hover:bg-slate-100 transition"
                        title="Load Saved Map"
                    >
                        <FolderOpen className="w-3.5 h-3.5 text-amber-600" />
                        <span>Load</span>
                    </button>

                    <div className="h-5 w-[1px] bg-slate-300 mx-1" />

                    <button
                        type="button"
                        onClick={() => setActiveTool('select')}
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium border transition ${
                            activeTool === 'select'
                                ? 'bg-blue-600 text-white border-blue-700 shadow-inner'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                        }`}
                    >
                        <MousePointer className="w-3.5 h-3.5" />
                        <span>Cursor</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setActiveTool('add_aruco')}
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium border transition ${
                            activeTool === 'add_aruco'
                                ? 'bg-blue-600 text-white border-blue-700 shadow-inner'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                        }`}
                    >
                        <QrCode className="w-3.5 h-3.5" />
                        <span>+ ArUco</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setActiveTool('move_floorplan')}
                        disabled={!floorplanUrl}
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium border transition ${
                            activeTool === 'move_floorplan'
                                ? 'bg-emerald-600 text-white border-emerald-700 shadow-inner'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100 disabled:opacity-40'
                        }`}
                    >
                        <Move className="w-3.5 h-3.5" />
                        <span>Move Photo</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setActiveTool('delete')}
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium border transition ${
                            activeTool === 'delete'
                                ? 'bg-red-600 text-white border-red-700 shadow-inner'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                        }`}
                    >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                    </button>

                    <div className="h-5 w-[1px] bg-slate-300 mx-1" />

                    <input
                        type="text"
                        value={buildingName}
                        onChange={(e) => setBuildingName(e.target.value)}
                        className="bg-white border border-slate-300 rounded px-2 py-1 text-xs text-slate-800 w-36"
                        placeholder="Building name"
                    />
                    <label className="text-xs text-slate-600 flex items-center gap-1">
                        Floor:
                        <input
                            type="number"
                            value={floorLevel}
                            onChange={(e) => setFloorLevel(Number(e.target.value))}
                            className="w-12 bg-white border border-slate-300 rounded px-1.5 py-1 text-xs font-mono"
                        />
                    </label>
                </div>

                {/* Правая группа кнопок */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <label className="cursor-pointer flex items-center gap-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-medium px-2.5 py-1.5 rounded transition">
                        <Upload className="w-3.5 h-3.5" />
                        <span>Floor Map</span>
                        <input
                            type="file"
                            accept="image/png, image/jpeg, image/webp"
                            onChange={handleFloorplanUpload}
                            className="hidden"
                        />
                    </label>

                    <button
                        type="button"
                        onClick={() => setIsGpsModalOpen(true)}
                        className="flex items-center gap-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-medium px-2.5 py-1.5 rounded transition"
                    >
                        <MapPin className="w-3.5 h-3.5 text-red-600" />
                        <span>
                            GPS ({gpsAnchor.latitude.toFixed(3)}, {gpsAnchor.longitude.toFixed(3)})
                        </span>
                    </button>

                    <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => void handleSaveMap()}
                        className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-medium px-3 py-1.5 rounded shadow-sm transition"
                    >
                        <Save className="w-3.5 h-3.5" />
                        <span>
                            {isSaving ? 'Saving...' : currentMapId ? 'Update Map' : 'Save Map'}
                        </span>
                    </button>

                    <button
                        type="button"
                        onClick={() => void handleLogout()}
                        className="flex items-center gap-1 bg-white hover:bg-red-50 text-slate-600 hover:text-red-600 border border-slate-300 text-xs font-medium px-2.5 py-1.5 rounded transition"
                        title="Sign Out"
                    >
                        <LogOut className="w-3.5 h-3.5" />
                    </button>
                </div>
            </header>

            {/* Основная рабочая область */}
            <div style={{ display: 'flex', flex: 1, minHeight: 0, width: '100%' }}>
                <div
                    style={{
                        flex: 1,
                        height: '100%',
                        backgroundColor: '#ffffff',
                        cursor: activeTool === 'add_aruco' ? 'crosshair' : 'default',
                    }}
                >
                    <ReactFlow
                        nodes={nodes}
                        edges={edges}
                        nodeOrigin={[0.5, 0.5]}
                        onNodesChange={onNodesChange}
                        onEdgesChange={onEdgesChange}
                        onConnect={onConnect}
                        nodeTypes={nodeTypes}
                        edgeTypes={edgeTypes}
                        onPaneClick={handlePaneClick}
                        onNodeClick={(_, node) => {
                            if (node.type !== 'aruco') return;
                            setSelectedEdgeId(null);
                            if (activeTool === 'delete') {
                                handleDeleteNode(node.id);
                            } else {
                                setSelectedNodeId(node.id);
                            }
                        }}
                        onEdgeClick={(_, edge) => {
                            if (activeTool === 'delete') {
                                setEdges((eds) => eds.filter((e) => e.id !== edge.id));
                                if (selectedEdgeId === edge.id) {
                                    setSelectedEdgeId(null);
                                    setEdgeLengthInput('');
                                }
                                return;
                            }
                            setSelectedNodeId(null);
                            setSelectedEdgeId(edge.id);
                            const currentMeters = edge.data?.distanceMeters;
                            setEdgeLengthInput(
                                typeof currentMeters === 'number' &&
                                Number.isFinite(currentMeters)
                                    ? String(Number(currentMeters.toFixed(2)))
                                    : ''
                            );
                        }}
                        style={{ backgroundColor: '#ffffff' }}
                    >
                        <Background
                            variant={BackgroundVariant.Lines}
                            color="#e2e8f0"
                            gap={24}
                            lineWidth={1}
                        />
                        <Controls />
                        <MiniMap
                            zoomable
                            pannable
                            style={{
                                backgroundColor: '#f8fafc',
                                border: '1px solid #cbd5e1',
                            }}
                        />
                    </ReactFlow>
                </div>

                <aside
                    style={{
                        width: 300,
                        height: '100%',
                        backgroundColor: '#f8fafc',
                        borderLeft: '1px solid #cbd5e1',
                        padding: 12,
                        overflowY: 'auto',
                        flexShrink: 0,
                    }}
                    className="space-y-3"
                >
                    {/* Контекстный блок калибровки масштаба — появляется при клике на ребро */}
                    {selectedEdgeInfo && (
                        <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2.5 shadow-sm">
                            <div className="flex items-center justify-between">
                                <span className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                                    <Ruler className="w-3.5 h-3.5 text-blue-600" />
                                    Scale Calibration
                                </span>
                                <div className="flex items-center gap-2">
                                    <span className="text-[11px] font-mono text-slate-500">
                                        {pxPerMeter.toFixed(1)} px/m
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSelectedEdgeId(null);
                                            setEdgeLengthInput('');
                                        }}
                                        className="text-slate-400 hover:text-slate-700"
                                        title="Close"
                                    >
                                        <X className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            </div>

                            {currentFloorplanSize && (
                                <div className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded px-2 py-1.5 flex items-center justify-between">
                                    <span>Floorplan:</span>
                                    <span className="font-mono font-medium text-slate-800">
                                        {currentFloorplanSize.widthMeters} × {currentFloorplanSize.heightMeters} m
                                        <span className="text-slate-400 ml-1">
                                            ({currentFloorplanSize.widthPx}×{currentFloorplanSize.heightPx}px)
                                        </span>
                                    </span>
                                </div>
                            )}

                            <div className="space-y-2 pt-1 border-t border-slate-100">
                                <div className="text-[11px] text-slate-600">
                                    Selected wall:{' '}
                                    <span className="font-semibold text-slate-800">
                                        {selectedEdgeInfo.sourceLabel} ↔ {selectedEdgeInfo.targetLabel}
                                    </span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                    <input
                                        type="number"
                                        step="0.1"
                                        min="0.1"
                                        value={edgeLengthInput}
                                        onChange={(e) => setEdgeLengthInput(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                handleApplyEdgeLength();
                                            }
                                        }}
                                        placeholder="Length in meters"
                                        className="flex-1 bg-white border border-slate-300 rounded px-2 py-1 text-xs font-mono text-slate-800"
                                    />
                                    <span className="text-xs text-slate-500">m</span>
                                    <button
                                        type="button"
                                        onClick={handleApplyEdgeLength}
                                        className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium px-2.5 py-1 rounded transition"
                                    >
                                        Apply
                                    </button>
                                </div>
                                <p className="text-[10px] text-slate-400">
                                    Recalculates distances for all corridors automatically.
                                </p>
                            </div>
                        </div>
                    )}

                    <NodeSidebar
                        selectedNode={selectedNode}
                        onUpdateNode={handleUpdateNode}
                        onDeleteNode={handleDeleteNode}
                    />

                    {exportedJson && (
                        <div className="bg-slate-900 text-slate-100 rounded-xl p-3 space-y-2">
                            <div className="flex items-center justify-between text-xs text-slate-400">
                                <span className="flex items-center gap-1 font-semibold text-emerald-400">
                                    <Code className="w-3.5 h-3.5" />
                                    Adjacency List JSON
                                </span>
                                <span>{Object.keys(exportedJson.nodes).length} nodes</span>
                            </div>
                            <pre className="text-[11px] font-mono overflow-x-auto max-h-56 text-emerald-300">
                                {JSON.stringify(exportedJson, null, 2)}
                            </pre>
                        </div>
                    )}
                </aside>
            </div>

            {/* Модалка загрузки сохраненной карты */}
            {isLoadModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
                    <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden">
                        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 bg-slate-50">
                            <h2 className="text-sm font-bold text-slate-800">
                                Load Map from Supabase
                            </h2>
                            <button
                                type="button"
                                onClick={() => setIsLoadModalOpen(false)}
                                className="text-slate-500 hover:text-slate-800"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="p-4 max-h-80 overflow-y-auto space-y-2">
                            {isLoadingMaps ? (
                                <p className="text-xs text-slate-500 text-center py-6">
                                    Loading saved maps...
                                </p>
                            ) : savedMaps.length === 0 ? (
                                <p className="text-xs text-slate-500 text-center py-6">
                                    No saved maps found in database.
                                </p>
                            ) : (
                                savedMaps.map((m) => (
                                    <div
                                        key={m.id}
                                        className="w-full rounded-lg border border-slate-200 hover:border-blue-500 hover:bg-blue-50/40 transition flex items-center justify-between overflow-hidden"
                                    >
                                        <button
                                            type="button"
                                            disabled={deletingMapId === m.id}
                                            onClick={() => void handleSelectSavedMap(m)}
                                            className="flex-1 text-left p-3 flex items-center justify-between disabled:opacity-40"
                                        >
                                            <div>
                                                <div className="text-xs font-bold text-slate-800">
                                                    {m.building_name}
                                                </div>
                                                <div className="text-[11px] text-slate-500">
                                                    Floor {m.floor_level} •{' '}
                                                    {Object.keys(m.map_json?.nodes || {}).length} markers
                                                    {m.map_json?.floorplan ? ' • With floorplan' : ''}
                                                </div>
                                            </div>
                                            <span className="text-xs font-medium text-blue-600 pr-2">
                                                Open →
                                            </span>
                                        </button>

                                        <button
                                            type="button"
                                            disabled={deletingMapId === m.id}
                                            onClick={() =>
                                                void handleDeleteSavedMap(
                                                    m.id,
                                                    `${m.building_name} (Floor ${m.floor_level})`
                                                )
                                            }
                                            title="Delete Map"
                                            className="p-3 text-slate-400 hover:text-red-600 hover:bg-red-50 border-l border-slate-200 disabled:opacity-40 transition"
                                        >
                                            <Trash2 className="w-4 h-4" />
                                        </button>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            )}

            <GpsPickerModal
                isOpen={isGpsModalOpen}
                onClose={() => setIsGpsModalOpen(false)}
                initialAnchor={gpsAnchor}
                onSave={(newAnchor) => setGpsAnchor(newAnchor)}
            />
        </div>
    );
};

export const MapCanvas: FC = () => (
    <ReactFlowProvider>
        <MapEditorInner />
    </ReactFlowProvider>
);