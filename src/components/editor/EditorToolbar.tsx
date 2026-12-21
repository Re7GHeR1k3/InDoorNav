import type { ChangeEvent, FC } from 'react';
import {
    Upload,
    Save,
    MapPin,
    MousePointer,
    QrCode,
    Trash2,
    Move,
    LogOut,
    FolderOpen,
    FilePlus,
} from 'lucide-react';
import type { GpsAnchor } from '../../types/navigation';

export type EditorTool = 'select' | 'add_aruco' | 'move_floorplan' | 'delete';

export interface EditorToolbarProps {
    activeTool: EditorTool;
    onSelectTool: (tool: EditorTool) => void;
    buildingName: string;
    onBuildingNameChange: (value: string) => void;
    floorLevel: number;
    onFloorLevelChange: (value: number) => void;
    hasFloorplan: boolean;
    gpsAnchor: GpsAnchor;
    isSaving: boolean;
    isUpdatingExistingMap: boolean;
    onNewMap: () => void;
    onOpenLoadModal: () => void;
    onFloorplanUpload: (e: ChangeEvent<HTMLInputElement>) => void;
    onOpenGpsModal: () => void;
    onSaveMap: () => void;
    onLogout: () => void;
}

export const EditorToolbar: FC<EditorToolbarProps> = ({
                                                          activeTool,
                                                          onSelectTool,
                                                          buildingName,
                                                          onBuildingNameChange,
                                                          floorLevel,
                                                          onFloorLevelChange,
                                                          hasFloorplan,
                                                          gpsAnchor,
                                                          isSaving,
                                                          isUpdatingExistingMap,
                                                          onNewMap,
                                                          onOpenLoadModal,
                                                          onFloorplanUpload,
                                                          onOpenGpsModal,
                                                          onSaveMap,
                                                          onLogout,
                                                      }) => {
    return (
        <header
            style={{
                minHeight: 48,
                backgroundColor: '#f1f5f9',
                borderBottom: '1px solid #cbd5e1',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 6,
                padding: '6px 12px',
                flexShrink: 0,
            }}
        >
            <div
                style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: 6,
                }}
            >
                <span className="font-bold text-xs text-slate-700 mr-1 whitespace-nowrap">
                    InDoorNav
                </span>

                <button
                    type="button"
                    onClick={onNewMap}
                    className="flex items-center gap-1 px-2 py-1.5 rounded text-xs font-medium border bg-white text-slate-700 border-slate-300 hover:bg-slate-100 transition whitespace-nowrap"
                    title="New Map"
                >
                    <FilePlus className="w-3.5 h-3.5" />
                    <span>New</span>
                </button>

                <button
                    type="button"
                    onClick={onOpenLoadModal}
                    className="flex items-center gap-1 px-2 py-1.5 rounded text-xs font-medium border bg-white text-slate-700 border-slate-300 hover:bg-slate-100 transition whitespace-nowrap"
                    title="Load Saved Map"
                >
                    <FolderOpen className="w-3.5 h-3.5 text-amber-600" />
                    <span>Load</span>
                </button>

                <div className="h-5 w-[1px] bg-slate-300 mx-0.5" />

                <button
                    type="button"
                    onClick={() => onSelectTool('select')}
                    className={`flex items-center gap-1.5 px-2 py-1.5 rounded text-xs font-medium border transition whitespace-nowrap ${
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
                    onClick={() => onSelectTool('add_aruco')}
                    className={`flex items-center gap-1.5 px-2 py-1.5 rounded text-xs font-medium border transition whitespace-nowrap ${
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
                    onClick={() => onSelectTool('move_floorplan')}
                    disabled={!hasFloorplan}
                    className={`flex items-center gap-1.5 px-2 py-1.5 rounded text-xs font-medium border transition whitespace-nowrap ${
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
                    onClick={() => onSelectTool('delete')}
                    className={`flex items-center gap-1.5 px-2 py-1.5 rounded text-xs font-medium border transition whitespace-nowrap ${
                        activeTool === 'delete'
                            ? 'bg-red-600 text-white border-red-700 shadow-inner'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                </button>

                <div className="h-5 w-[1px] bg-slate-300 mx-0.5" />

                <input
                    type="text"
                    value={buildingName}
                    onChange={(e) => onBuildingNameChange(e.target.value)}
                    className="bg-white border border-slate-300 rounded px-2 py-1 text-xs text-slate-800 w-32"
                    placeholder="Building name"
                />
                <label className="text-xs text-slate-600 flex items-center gap-1 whitespace-nowrap">
                    Floor:
                    <input
                        type="number"
                        step="1"
                        value={Number.isFinite(floorLevel) ? floorLevel : ''}
                        onChange={(e) => {
                            const val = e.target.value;
                            onFloorLevelChange(val === '' ? Number.NaN : Number(val));
                        }}
                        className="w-12 bg-white border border-slate-300 rounded px-1.5 py-1 text-xs font-mono"
                    />
                </label>
            </div>

            <div
                style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: 6,
                }}
            >
                <label className="cursor-pointer flex items-center gap-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-medium px-2 py-1.5 rounded transition whitespace-nowrap">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Floor Map</span>
                    <input
                        type="file"
                        accept="image/png, image/jpeg, image/webp"
                        onChange={onFloorplanUpload}
                        className="hidden"
                    />
                </label>

                <button
                    type="button"
                    onClick={onOpenGpsModal}
                    className="flex items-center gap-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-medium px-2 py-1.5 rounded transition whitespace-nowrap"
                >
                    <MapPin className="w-3.5 h-3.5 text-red-600" />
                    <span>
                        GPS ({gpsAnchor.latitude.toFixed(3)}, {gpsAnchor.longitude.toFixed(3)})
                    </span>
                </button>

                <button
                    type="button"
                    disabled={isSaving}
                    onClick={onSaveMap}
                    className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-medium px-3 py-1.5 rounded shadow-sm transition whitespace-nowrap"
                >
                    <Save className="w-3.5 h-3.5" />
                    <span>
                        {isSaving
                            ? 'Saving...'
                            : isUpdatingExistingMap
                                ? 'Update Map'
                                : 'Save Map'}
                    </span>
                </button>

                <button
                    type="button"
                    onClick={onLogout}
                    className="flex items-center gap-1 bg-white hover:bg-red-50 text-slate-600 hover:text-red-600 border border-slate-300 text-xs font-medium px-2 py-1.5 rounded transition"
                    title="Sign Out"
                >
                    <LogOut className="w-3.5 h-3.5" />
                </button>
            </div>
        </header>
    );
};