'use client';

import clsx from 'clsx';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, CirclePlus, Copy, FileUp, Hexagon, Image as ImageIcon, Layers, Link2, MousePointer2, Move, PenLine, Redo2, Route, Ruler, Save, Scissors, ShieldCheck, Sparkles, Trash2, Undo2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { useResolvedTheme } from '@/components/layout/ThemeManager';
import { AirportMap } from '@/components/map/AirportMap';
import { FloorSelector } from '@/components/map/FloorSelector';
import { MapControls } from '@/components/map/MapControls';
import type { EditorOverlay, PlaceProperties } from '@/components/map/style';
import type { AirportMapApi } from '@/components/map/useAirportMap';
import { Badge, Button, Card, Input, Select, Sheet, Switch, useToast } from '@/components/ui';
import { useAdmin, useAdminQuery } from '@/lib/admin/context';
import { placeCandidates, summarizeCandidates, type CandidatesSummary } from '@/lib/admin/candidates';
import { addEdge, addFeature, addFloor, addNode, deleteEdge, deleteFeatureAt, deleteNode, duplicateFloorGeometry, moveNode, newId, splitEdge, updateEdge, updateNode } from '@/lib/admin/draft';
import type { AdminValidationReport, GenerateGraphReport } from '@/lib/admin/types';
import { haversine, imageCorners, offsetMetres, pointInPolygon } from '@/lib/geo';
import { formatMetres, formatMinutes } from '@/lib/i18n/format';
import { CHECKPOINT_EDGE_TYPES, lt, type EdgeType, type Facility, type FacilityCategory, type FeatureKind, type Gate, type Locale, type LocalizedText, type LonLat, type MapPackage, type NavEdge, type NavNode, type NodeType, type SecurityZone, type ZoneKind } from '@/lib/map-package/types';
import { AppLink, useAppRouter } from '@/lib/navigation/router';
import { routes } from '@/lib/navigation/routes';
import { computeRoute } from '@/lib/routing';
import type { RouteResult } from '@/lib/routing/types';
import { AdminShell } from './AdminShell';
import { AirportSelect, ErrorNotice, errorMessage, Field, Loading, PageHeader, useAction, useAdminAirports } from './shared';
import { ReadinessBreakdown } from './ValidationScreen';

type Tool = 'select' | 'move' | 'addNode' | 'connect' | 'split' | 'polygon' | 'line' | 'measure' | 'delete';

const TOOLS: { key: Tool; icon: typeof Move }[] = [
  { key: 'select', icon: MousePointer2 },
  { key: 'move', icon: Move },
  { key: 'addNode', icon: CirclePlus },
  { key: 'connect', icon: Link2 },
  { key: 'split', icon: Scissors },
  { key: 'polygon', icon: Hexagon },
  { key: 'line', icon: PenLine },
  { key: 'measure', icon: Ruler },
  { key: 'delete', icon: Trash2 },
];
const TOOL_LABEL: Record<Tool, string> = { select: 'select', move: 'move', addNode: 'addNode', connect: 'connectNodes', split: 'splitCorridor', polygon: 'polygon', line: 'line', measure: 'measure', delete: 'delete' };

const NODE_TYPES: NodeType[] = ['corridor', 'junction', 'entrance', 'gate', 'facility', 'elevator', 'escalator', 'stairs', 'checkpoint', 'landmark'];
const EDGE_TYPES: EdgeType[] = ['corridor', 'door', 'elevator', 'escalator', 'stairs', 'moving_walkway', 'skybridge', 'shuttle', 'security_checkpoint', 'passport_control', 'customs'];
const ZONES: ZoneKind[] = ['landside', 'airside', 'airside_international', 'arrivals', 'arrivals_international', 'restricted', 'unknown'];
const POLYGON_KINDS: FeatureKind[] = ['corridor', 'room', 'building', 'checkpoint_area', 'restricted', 'void', 'exterior'];
const FACILITY_CATEGORIES: FacilityCategory[] = ['restaurant', 'cafe', 'fast_food', 'duty_free', 'fashion', 'electronics', 'shop', 'pharmacy', 'toilets', 'baby_care', 'family', 'prayer_room', 'smoking_area', 'lounge', 'charging', 'atm', 'currency_exchange', 'medical', 'information', 'taxi', 'train', 'bus', 'car_rental', 'parking', 'check_in', 'self_check_in', 'baggage_claim', 'baggage_services'];

/* ---------------------------------------------------------------- history */

function useHistory() {
  const [h, setH] = useState<{ present: MapPackage | null; past: MapPackage[]; future: MapPackage[] }>({ present: null, past: [], future: [] });
  const commit = useCallback((next: MapPackage) => setH((s) => ({ present: next, past: s.present ? [...s.past.slice(-79), s.present] : s.past, future: [] })), []);
  const reset = useCallback((p: MapPackage | null) => setH({ present: p, past: [], future: [] }), []);
  const undo = useCallback(() => setH((s) => (s.past.length && s.present ? { present: s.past[s.past.length - 1], past: s.past.slice(0, -1), future: [s.present, ...s.future] } : s)), []);
  const redo = useCallback(() => setH((s) => (s.future.length && s.present ? { present: s.future[0], past: [...s.past, s.present], future: s.future.slice(1) } : s)), []);
  return { pkg: h.present, commit, reset, undo, redo, canUndo: h.past.length > 0, canRedo: h.future.length > 0 };
}

/* ---------------------------------------------------------------- helpers */

const zoneAt = (pkg: MapPackage, floorId: string, pt: LonLat): ZoneKind => pkg.zones.find((z) => z.floorId === floorId && pointInPolygon(pt, z.geometry))?.zone ?? 'unknown';
const terminalAt = (pkg: MapPackage, pt: LonLat): string | null => pkg.terminals.find((tm) => tm.bounds && pt[0] >= tm.bounds[0][0] && pt[0] <= tm.bounds[1][0] && pt[1] >= tm.bounds[0][1] && pt[1] <= tm.bounds[1][1])?.id ?? null;
const pathLength = (pts: LonLat[]) => pts.reduce((s, p, i) => (i ? s + haversine(pts[i - 1], p) : 0), 0);

function addZone(pkg: MapPackage, z: Omit<SecurityZone, 'id'>): MapPackage {
  return { ...pkg, zones: [...pkg.zones, { ...z, id: newId('zone') }] };
}

/** A plan placed under the drawing tools: kept in memory only (never uploaded, saved or published). */
interface ReferenceImage {
  url: string;
  name: string;
  /** height / width of the image. */
  aspect: number;
  floorId: string | null;
  center: LonLat;
  widthM: number;
  rotation: number;
  opacity: number;
  source: string;
  permitted: boolean;
}

function Section({ title, children, action }: { title: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="border-b border-line px-4 py-3 last:border-b-0">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/* ---------------------------------------------------------------- screen */

export function EditorScreen({ airportId }: { airportId: string | null }) {
  const t = useTranslations();
  const router = useAppRouter();
  const airports = useAdminAirports();
  if (!airportId) {
    return (
      <AdminShell title={t('admin.editor.title')}>
        <PageHeader title={t('admin.editor.title')} subtitle={t('admin.editor.intro')} />
        <Card className="max-w-lg p-4">
          <AirportSelect value="" onChange={(id) => id && router.push(routes.admin.editor(id))} airports={airports.data} allowEmpty />
          <ErrorNotice error={airports.error} />
        </Card>
      </AdminShell>
    );
  }
  return <Editor airportId={airportId} />;
}

function Editor({ airportId }: { airportId: string }) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const theme = useResolvedTheme();
  const toast = useToast();
  const { provider } = useAdmin();
  const { run, busy } = useAction();
  const draftQuery = useAdminQuery(`draft:${airportId}`, (p) => p.getDraft(airportId), [airportId]);
  const history = useHistory();
  const pkg = history.pkg;
  const savedRef = useRef<MapPackage | null>(null);
  const apiRef = useRef<AirportMapApi | null>(null);
  const fittedRef = useRef(false);

  const [floorId, setFloorId] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>('select');
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [drawing, setDrawing] = useState<LonLat[]>([]);
  const [measure, setMeasure] = useState<LonLat[]>([]);
  const [pointer, setPointer] = useState<LonLat | null>(null);
  const [layers, setLayers] = useState({ nodes: true, edges: true, zones: true, gates: true, facilities: true });
  const [nodeType, setNodeType] = useState<NodeType>('corridor');
  const [autoConnect, setAutoConnect] = useState(true);
  const [edgeType, setEdgeType] = useState<EdgeType>('corridor');
  const [edgeDirection, setEdgeDirection] = useState<'both' | 'oneway'>('both');
  const [edgeAccessible, setEdgeAccessible] = useState(true);
  const [drawKind, setDrawKind] = useState<string>('corridor');
  const [drawZone, setDrawZone] = useState<ZoneKind>('landside');
  const [testRoute, setTestRoute] = useState<RouteResult | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [report, setReport] = useState<AdminValidationReport | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [newFloorLevel, setNewFloorLevel] = useState('1');
  const [newFloorName, setNewFloorName] = useState('');
  const [copyTarget, setCopyTarget] = useState('');
  const [gateCode, setGateCode] = useState('');
  const [facilityCategory, setFacilityCategory] = useState<FacilityCategory>('toilets');
  const [facilityName, setFacilityName] = useState('');
  const [candidates, setCandidates] = useState<{ name: string; collection: GeoJSON.FeatureCollection; summary: CandidatesSummary } | null>(null);
  const [refImage, setRefImage] = useState<ReferenceImage | null>(null);
  const [candidatesError, setCandidatesError] = useState<string | null>(null);
  const [genReport, setGenReport] = useState<GenerateGraphReport | null>(null);
  const [genReportOpen, setGenReportOpen] = useState(false);

  /* candidates handed over from an IMDF import (/admin/editor/:id?candidates=<importId>) */
  const router = useAppRouter();
  const handoverId = router.search.get('candidates');
  useEffect(() => {
    if (!handoverId) return;
    let cancelled = false;
    provider
      .importCandidates(handoverId)
      .then((collection) => {
        if (cancelled) return;
        const summary = summarizeCandidates(collection);
        if (summary) setCandidates({ name: t('admin.editor.automation.fromImport'), collection, summary });
        else setCandidatesError(t('admin.editor.automation.candidatesInvalid'));
      })
      .catch((e: unknown) => {
        if (!cancelled) setCandidatesError(errorMessage(t, e));
      });
    return () => {
      cancelled = true;
    };
  }, [handoverId, provider]); // eslint-disable-line react-hooks/exhaustive-deps

  /* load draft */
  useEffect(() => {
    if (draftQuery.data !== null && draftQuery.data !== undefined) {
      history.reset(draftQuery.data);
      savedRef.current = draftQuery.data;
      setFloorId((f) => f ?? draftQuery.data!.floors.find((x) => x.level === 0)?.id ?? draftQuery.data!.floors[0]?.id ?? null);
    }
  }, [draftQuery.data, history.reset]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (pkg && !fittedRef.current && pkg.terminals.length) {
      const timer = setTimeout(() => {
        apiRef.current?.fitAll();
        fittedRef.current = true;
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [pkg]);

  const dirty = !!pkg && pkg !== savedRef.current;
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  /* derived */
  const floor = pkg?.floors.find((f) => f.id === floorId) ?? null;
  const selectedNode = pkg?.nodes.find((n) => n.id === selectedNodeIds[selectedNodeIds.length - 1]) ?? null;
  const selectedEdge = pkg?.edges.find((e) => e.id === selectedEdgeId) ?? null;
  const nodeGate = selectedNode ? pkg?.gates.find((g) => g.nodeId === selectedNode.id) ?? null : null;
  const nodeFacility = selectedNode ? pkg?.facilities.find((f) => f.nodeId === selectedNode.id) ?? null : null;
  const drawingActive = (tool === 'polygon' || tool === 'line') && drawing.length > 0;

  const overlay = useMemo<EditorOverlay | null>(() => {
    if (!pkg) return null;
    const draft = drawingActive ? (pointer ? [...drawing, pointer] : drawing) : null;
    const m = measure.length === 2 ? measure : measure.length === 1 && pointer ? [measure[0], pointer] : null;
    const referenceImage = refImage && refImage.permitted && refImage.source.trim() ? { url: refImage.url, coordinates: imageCorners(refImage.center, refImage.widthM, refImage.aspect, refImage.rotation), opacity: refImage.opacity, floorId: refImage.floorId } : null;
    return { nodes: pkg.nodes, edges: pkg.edges, selectedNodeIds, selectedEdgeId, draft, measure: m, showNodes: layers.nodes, showEdges: layers.edges, referenceImage };
  }, [pkg, drawing, drawingActive, pointer, measure, selectedNodeIds, selectedEdgeId, layers.nodes, layers.edges, refImage]);

  /* reference image (browser-local) */
  const onReferenceFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const url = typeof reader.result === 'string' ? reader.result : null;
      if (!url) return;
      const img = new Image();
      img.onload = () => {
        const c = apiRef.current?.getMap()?.getCenter();
        const b = pkg?.terminals[0]?.bounds;
        const center: LonLat = c ? [c.lng, c.lat] : b ? [(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2] : [0, 0];
        setRefImage({ url, name: file.name, aspect: img.naturalHeight / Math.max(1, img.naturalWidth), floorId, center, widthM: 200, rotation: 0, opacity: 0.6, source: '', permitted: false });
      };
      img.src = url;
    };
    reader.readAsDataURL(file);
  };
  const centreReference = () => {
    const c = apiRef.current?.getMap()?.getCenter();
    if (c && refImage) setRefImage({ ...refImage, center: [c.lng, c.lat], floorId });
  };
  const nudgeReference = (dx: number, dy: number) => {
    if (!refImage) return;
    setRefImage({ ...refImage, center: offsetMetres(refImage.center, dx, dy) });
  };
  const referenceVisible = !!refImage && refImage.permitted && refImage.source.trim().length > 0;
  const referenceFloor = refImage ? pkg?.floors.find((f) => f.id === refImage.floorId) ?? null : null;

  const measured = measure.length === 2 ? pathLength(measure) : measure.length === 1 && pointer ? pathLength([measure[0], pointer]) : null;
  const drawLength = drawingActive ? pathLength(pointer ? [...drawing, pointer] : drawing) : null;

  /* actions */
  const commit = history.commit;
  const clearSelection = () => {
    setSelectedNodeIds([]);
    setSelectedEdgeId(null);
  };
  const selectNode = (id: string, additive = false) => {
    setSelectedEdgeId(null);
    setSelectedNodeIds((s) => (additive ? [...s.filter((x) => x !== id), id] : [id]));
  };
  const connect = (p: MapPackage, from: string, to: string): MapPackage | null => {
    const r = addEdge(p, from, to, { type: edgeType, direction: edgeDirection, accessible: edgeAccessible });
    if ('error' in r) {
      toast(r.error === 'exists' ? t('admin.editor.edgeExists') : t('errors.generic'), 'warning');
      return null;
    }
    return r.pkg;
  };

  const onMapClick = (lngLat: LonLat) => {
    if (!pkg || !floorId) return;
    switch (tool) {
      case 'addNode': {
        const r = addNode(pkg, { floorId, coordinates: lngLat, type: nodeType, zone: zoneAt(pkg, floorId, lngLat), terminalId: terminalAt(pkg, lngLat), accessible: true });
        let next = r.pkg;
        const prev = selectedNode;
        if (autoConnect && prev && prev.floorId === floorId) next = connect(next, prev.id, r.node.id) ?? next;
        commit(next);
        selectNode(r.node.id);
        break;
      }
      case 'move': {
        if (selectedNode) {
          commit(moveNode(pkg, selectedNode.id, lngLat));
        }
        break;
      }
      case 'polygon':
      case 'line':
        setDrawing((d) => [...d, lngLat]);
        break;
      case 'measure':
        setMeasure((m) => (m.length === 1 ? [m[0], lngLat] : [lngLat]));
        break;
      default:
        clearSelection();
    }
  };

  const onNodeClick = (id: string) => {
    if (!pkg) return;
    switch (tool) {
      case 'delete': {
        if (pkg.gates.some((g) => g.nodeId === id) || pkg.facilities.some((f) => f.nodeId === id)) {
          toast(t('admin.editor.nodeReferenced'), 'warning');
          return;
        }
        commit(deleteNode(pkg, id));
        clearSelection();
        toast(t('admin.editor.nodeDeleted'), 'neutral');
        break;
      }
      case 'connect': {
        const prev = selectedNode;
        if (prev && prev.id !== id) {
          const next = connect(pkg, prev.id, id);
          if (next) {
            commit(next);
            toast(t('admin.editor.connected'), 'success');
          }
        }
        selectNode(id);
        break;
      }
      case 'split':
        break;
      default:
        selectNode(id, tool === 'select' && selectedNodeIds.length === 1 && selectedNodeIds[0] !== id);
    }
  };

  const onEdgeClick = (id: string) => {
    if (!pkg) return;
    switch (tool) {
      case 'delete':
        commit(deleteEdge(pkg, id));
        clearSelection();
        toast(t('admin.editor.edgeDeleted'), 'neutral');
        break;
      case 'split':
        commit(splitEdge(pkg, id));
        break;
      default:
        setSelectedNodeIds([]);
        setSelectedEdgeId(id);
    }
  };

  const onOverlayClick = (kind: 'node' | 'edge', id: string) => (kind === 'node' ? onNodeClick(id) : onEdgeClick(id));
  const onPlaceClick = (p: PlaceProperties) => {
    if (p.nodeId) onNodeClick(p.nodeId);
  };

  const finishShape = () => {
    if (!pkg || !floorId) return;
    if (tool === 'line') {
      if (drawing.length < 2) return;
      commit(addFeature(pkg, { kind: 'wall', floorId, terminalId: terminalAt(pkg, drawing[0]) ?? undefined, geometry: { type: 'LineString', coordinates: drawing } }));
    } else {
      if (drawing.length < 3) return;
      const ring = [...drawing, drawing[0]];
      const terminalId = terminalAt(pkg, drawing[0]);
      if (drawKind === 'zone') {
        commit(addZone(pkg, { floorId, terminalId, zone: drawZone, name: { en: `${drawZone} ${floor?.code ?? ''}`.trim() }, geometry: { type: 'Polygon', coordinates: [ring] } }));
      } else {
        const kind = drawKind as FeatureKind;
        commit(addFeature(pkg, { kind, floorId, terminalId: terminalId ?? undefined, zone: kind === 'restricted' ? 'restricted' : zoneAt(pkg, floorId, drawing[0]), geometry: { type: 'Polygon', coordinates: [ring] } }));
      }
    }
    setDrawing([]);
    toast(t('admin.editor.shapeAdded'), 'success');
  };
  const cancelShape = () => setDrawing([]);

  const deleteSelected = () => {
    if (!pkg) return;
    if (selectedEdge) onEdgeClickDelete(selectedEdge.id);
    else if (selectedNode) onNodeClickDelete(selectedNode.id);
  };
  const onEdgeClickDelete = (id: string) => {
    if (!pkg) return;
    commit(deleteEdge(pkg, id));
    clearSelection();
  };
  const onNodeClickDelete = (id: string) => {
    if (!pkg) return;
    if (pkg.gates.some((g) => g.nodeId === id) || pkg.facilities.some((f) => f.nodeId === id)) {
      toast(t('admin.editor.nodeReferenced'), 'warning');
      return;
    }
    commit(deleteNode(pkg, id));
    clearSelection();
  };

  /* keyboard shortcuts */
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.key === 'Escape') {
        setDrawing([]);
        setMeasure([]);
        clearSelection();
      } else if (e.key === 'Enter' && drawingActive) {
        e.preventDefault();
        finishShape();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && (selectedNode || selectedEdge)) {
        e.preventDefault();
        deleteSelected();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) history.redo();
        else history.undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        history.redo();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  });

  /* persistence */
  const save = async () => {
    if (!pkg) return;
    const saved = await run(() => provider.saveDraft(airportId, pkg), t('admin.editor.saved'));
    if (saved) savedRef.current = pkg;
    return saved;
  };
  const validate = async () => {
    if (!pkg) return;
    if (dirty) {
      const saved = await save();
      if (!saved) return;
    }
    const r = await run(() => provider.validate(airportId));
    if (r) {
      setReport(r);
      setReportOpen(true);
    }
  };
  const createDraft = async () => {
    const d = await run(() => provider.createDraft(airportId), t('admin.common.draftCreated'));
    if (d) draftQuery.refresh();
  };

  /* candidates from the OpenStreetMap converter and server-side graph generation */
  const onCandidatesFile = (file: File | undefined) => {
    setCandidatesError(null);
    if (!file) {
      setCandidates(null);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as GeoJSON.FeatureCollection;
        const summary = summarizeCandidates(parsed);
        if (!summary) {
          setCandidates(null);
          setCandidatesError(t('admin.editor.automation.candidatesInvalid'));
          return;
        }
        setCandidates({ name: file.name, collection: parsed, summary });
      } catch {
        setCandidates(null);
        setCandidatesError(t('admin.editor.automation.candidatesInvalid'));
      }
    };
    reader.readAsText(file);
  };
  const placeFromCandidates = () => {
    if (!pkg || !candidates) return;
    const categoryName = (category: FacilityCategory): LocalizedText => {
      const label = t(`facilities.categories.${category}`);
      return { en: label, [locale]: label };
    };
    const r = placeCandidates(pkg, candidates.collection, { source: pkg.version.sources[0]?.id ?? 'manual', categoryName });
    commit(r.pkg);
    toast(t('admin.editor.automation.placed', { gates: r.gates, facilities: r.facilities, entrances: r.entrances, connectors: r.connectors }), 'success');
    const skippedCount = Object.values(r.skipped).reduce((sum, n) => sum + (n ?? 0), 0);
    if (skippedCount > 0) toast(t('admin.editor.automation.skipped', { count: skippedCount }), 'warning');
    if (r.nodeIds.length > 0) {
      const last = r.pkg.nodes.find((n) => n.id === r.nodeIds[r.nodeIds.length - 1]);
      if (last) {
        setFloorId(last.floorId);
        selectNode(last.id);
      }
    }
  };
  const hasWalkableGeometry = !!pkg && pkg.features.features.some((f) => f.properties.kind === 'corridor' || f.properties.kind === 'building');
  const generateGraph = async () => {
    if (!pkg) return;
    if (dirty) {
      const saved = await save();
      if (!saved) return;
    }
    const r = await run(() => provider.generateGraph(airportId, { candidates: candidates?.collection ?? null, sourceRef: pkg.version.sources[0]?.id ?? null }), t('admin.editor.automation.generated'));
    if (r) {
      history.reset(r.draft);
      savedRef.current = r.draft;
      clearSelection();
      setTestRoute(null);
      setGenReport(r.report);
      setGenReportOpen(true);
    }
  };
  const showEdge = (edgeId: string) => {
    const edge = pkg?.edges.find((e) => e.id === edgeId);
    const node = edge ? pkg?.nodes.find((n) => n.id === edge.from) : undefined;
    if (!edge || !node) return;
    setFloorId(node.floorId);
    setSelectedNodeIds([]);
    setSelectedEdgeId(edge.id);
    apiRef.current?.flyToNode(node.id, 19);
    setGenReportOpen(false);
  };

  /* test route */
  const runTestRoute = () => {
    if (!pkg || selectedNodeIds.length < 2) return;
    const [a, b] = selectedNodeIds.slice(-2);
    const r = computeRoute(pkg, { nodeId: a }, { nodeId: b }, {});
    if (r.ok) {
      setTestRoute(r.route);
      setTestError(null);
      setTimeout(() => apiRef.current?.fitRoute(), 50);
    } else {
      setTestRoute(null);
      setTestError(t('admin.editor.noRouteFound'));
    }
  };

  /* node/edge property updates */
  const patchNode = (patch: Partial<NavNode>) => pkg && selectedNode && commit(updateNode(pkg, selectedNode.id, patch));
  const patchEdge = (patch: Partial<NavEdge>) => {
    if (!pkg || !selectedEdge) return;
    const next = { ...patch } as Partial<NavEdge>;
    if (patch.type) next.zoneTransition = CHECKPOINT_EDGE_TYPES.has(patch.type);
    commit(updateEdge(pkg, selectedEdge.id, next));
  };
  const makeGate = () => {
    if (!pkg || !selectedNode || !gateCode.trim()) return;
    const gate: Gate = { id: newId('gate'), code: gateCode.trim().toUpperCase(), terminalId: selectedNode.terminalId ?? pkg.terminals[0]?.id ?? '', floorId: selectedNode.floorId, zone: selectedNode.zone, coordinates: selectedNode.coordinates, nodeId: selectedNode.id, status: 'open' };
    const next = updateNode({ ...pkg, gates: [...pkg.gates, gate] }, selectedNode.id, { type: 'gate', refId: gate.id, name: { en: `Gate ${gate.code}` } });
    commit(next);
    setGateCode('');
  };
  const makeFacility = () => {
    if (!pkg || !selectedNode || !facilityName.trim()) return;
    const f: Facility = { id: newId('fac'), category: facilityCategory, name: { en: facilityName.trim() }, description: null, terminalId: selectedNode.terminalId, floorId: selectedNode.floorId, zone: selectedNode.zone, coordinates: selectedNode.coordinates, nodeId: selectedNode.id, openingHours: null, accessibility: { wheelchair: 'unknown' }, source: pkg.version.sources[0]?.id ?? 'manual', verifiedAt: null, sponsored: false };
    commit(updateNode({ ...pkg, facilities: [...pkg.facilities, f] }, selectedNode.id, { type: 'facility', refId: f.id, name: f.name }));
    setFacilityName('');
  };
  const removeReference = () => {
    if (!pkg || !selectedNode) return;
    commit(updateNode({ ...pkg, gates: pkg.gates.filter((g) => g.nodeId !== selectedNode.id), facilities: pkg.facilities.filter((f) => f.nodeId !== selectedNode.id) }, selectedNode.id, { refId: null, type: 'corridor' }));
  };

  const floorFeatures = useMemo(() => (pkg && floorId ? pkg.features.features.map((f, index) => ({ f, index })).filter((x) => x.f.properties.floorId === floorId) : []), [pkg, floorId]);
  const zoneLabel = (z: ZoneKind | 'restricted' | undefined) => (!z || z === 'unknown' ? t('common.labels.unknown') : t(`map.legend.${z}`));
  const cursor = tool === 'addNode' || tool === 'polygon' || tool === 'line' || tool === 'measure' || (tool === 'move' && selectedNode) ? 'crosshair' : tool === 'delete' ? 'not-allowed' : undefined;

  /* ------------------------------------------------------------ render */
  if (draftQuery.loading && !pkg) {
    return (
      <AdminShell title={t('admin.editor.title')}>
        <Loading />
      </AdminShell>
    );
  }
  if (!pkg) {
    return (
      <AdminShell title={t('admin.editor.title')}>
        <PageHeader title={t('admin.editor.title')} />
        <ErrorNotice error={draftQuery.error} />
        <Card className="max-w-lg p-4">
          <p className="text-sm text-muted">{t('admin.airports.noMapData')}</p>
          <div className="mt-3 flex gap-2">
            <Button onClick={createDraft} loading={busy}>
              {t('admin.common.createDraft')}
            </Button>
            <AppLink href={routes.admin.imports()}>
              <Button variant="outline">{t('admin.nav.imports')}</Button>
            </AppLink>
          </div>
        </Card>
      </AdminShell>
    );
  }

  const hint =
    tool === 'addNode' ? t('admin.editor.clickToPlace') : tool === 'move' ? t('admin.editor.clickToMove') : tool === 'connect' ? (selectedNode ? t('admin.editor.connectHint') : t('admin.editor.selectTwoNodes')) : tool === 'split' ? t('admin.editor.clickToSplit') : tool === 'delete' ? t('admin.editor.clickToDelete') : tool === 'polygon' || tool === 'line' ? t('admin.editor.drawHint') : tool === 'measure' ? t('admin.editor.measureHint') : null;

  return (
    <AdminShell
      fullBleed
      title={`${t('admin.editor.title')} · ${pkg.airport.iata}`}
      subtitle={`${pkg.airport.name} · ${t('admin.versions.draft')} ${pkg.version.version}`}
      actions={
        <>
          {dirty && <Badge tone="warning">{t('admin.editor.unsaved')}</Badge>}
          <Button size="sm" variant="outline" onClick={validate} loading={busy} icon={<ShieldCheck className="size-4" aria-hidden />}>
            <span className="hidden sm:inline">{t('admin.editor.tools.validate')}</span>
          </Button>
          <Button size="sm" onClick={save} loading={busy} disabled={!dirty} icon={<Save className="size-4" aria-hidden />}>
            <span className="hidden sm:inline">{t('admin.editor.saveDraft')}</span>
          </Button>
        </>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Map */}
        <div className="relative h-[52vh] min-h-72 lg:h-auto lg:flex-1">
          <AirportMap
            className="absolute inset-0"
            pkg={pkg}
            floorId={floorId}
            locale={locale}
            theme={theme}
            colorBlind={false}
            reducedMotion
            showZones={layers.zones}
            showFacilities={layers.facilities}
            showGates={layers.gates}
            route={testRoute}
            startNodeId={testRoute ? testRoute.nodeIds[0] : null}
            destinationNodeId={testRoute ? testRoute.nodeIds[testRoute.nodeIds.length - 1] : null}
            highlightNodeIds={selectedNodeIds}
            overlay={overlay}
            onOverlayClick={onOverlayClick}
            onPlaceClick={onPlaceClick}
            onMapClick={onMapClick}
            onPointerMove={drawingActive || measure.length === 1 ? setPointer : undefined}
            cursor={cursor}
            onApi={(api) => {
              apiRef.current = api;
            }}
          />
          {/* Toolbar */}
          <div role="toolbar" aria-label={t('admin.editor.title')} className="absolute left-3 top-3 z-10 flex max-w-[calc(100%-5rem)] flex-wrap gap-1 rounded-2xl bg-card/95 p-1.5 shadow-float">
            {TOOLS.map((tl) => (
              <button
                key={tl.key}
                type="button"
                title={t(`admin.editor.tools.${TOOL_LABEL[tl.key]}`)}
                aria-label={t(`admin.editor.tools.${TOOL_LABEL[tl.key]}`)}
                aria-pressed={tool === tl.key}
                onClick={() => {
                  setTool(tl.key);
                  setDrawing([]);
                  if (tl.key !== 'measure') setMeasure([]);
                }}
                className={clsx('flex size-9 items-center justify-center rounded-xl transition', tool === tl.key ? 'bg-brand text-brand-fg' : 'text-fg hover:bg-card-2')}
              >
                <tl.icon className="size-4.5" aria-hidden />
              </button>
            ))}
            <span className="mx-1 w-px self-stretch bg-line" aria-hidden />
            <button type="button" title={t('admin.editor.tools.undo')} aria-label={t('admin.editor.tools.undo')} onClick={history.undo} disabled={!history.canUndo} className="flex size-9 items-center justify-center rounded-xl text-fg hover:bg-card-2 disabled:opacity-40">
              <Undo2 className="size-4.5" aria-hidden />
            </button>
            <button type="button" title={t('admin.editor.tools.redo')} aria-label={t('admin.editor.tools.redo')} onClick={history.redo} disabled={!history.canRedo} className="flex size-9 items-center justify-center rounded-xl text-fg hover:bg-card-2 disabled:opacity-40">
              <Redo2 className="size-4.5" aria-hidden />
            </button>
          </div>
          {/* Hint / drawing status */}
          {(hint || drawingActive || measured !== null) && (
            <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex max-w-[70%] flex-col gap-1">
              {hint && <div className="rounded-xl bg-card/95 px-3 py-1.5 text-xs shadow-float">{hint}</div>}
              {drawingActive && (
                <div className="pointer-events-auto flex items-center gap-2 rounded-xl bg-card/95 px-3 py-1.5 text-xs shadow-float">
                  <span>{t('admin.editor.vertices', { count: drawing.length })}</span>
                  {drawLength !== null && <span className="text-muted">· {formatMetres(t, drawLength)}</span>}
                  <Button size="sm" onClick={finishShape} disabled={tool === 'line' ? drawing.length < 2 : drawing.length < 3} icon={<Check className="size-3.5" aria-hidden />}>
                    {t('admin.editor.finishShape')}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={cancelShape} icon={<X className="size-3.5" aria-hidden />}>
                    {t('common.actions.cancel')}
                  </Button>
                </div>
              )}
              {measured !== null && <div className="rounded-xl bg-card/95 px-3 py-1.5 text-xs font-medium shadow-float">{formatMetres(t, measured)}</div>}
            </div>
          )}
          <FloorSelector floors={pkg.floors} value={floorId} onChange={setFloorId} locale={locale} className="absolute right-3 top-3 z-10" />
          <MapControls api={apiRef.current} className="absolute bottom-3 right-3 z-10" onRecenter={() => (testRoute ? apiRef.current?.fitRoute() : apiRef.current?.fitAll())} />
        </div>

        {/* Side panel */}
        <aside className="flex min-h-0 flex-col overflow-y-auto border-t border-line bg-card lg:w-[360px] lg:border-l lg:border-t-0" aria-label={t('admin.editor.title')}>
          {/* Selection */}
          <Section title={selectedEdge ? t('admin.editor.edgeProperties') : selectedNode ? t('admin.editor.nodeProperties') : t('admin.editor.nothingSelected')} action={(selectedNode || selectedEdge) && <Button size="sm" variant="ghost" onClick={clearSelection} icon={<X className="size-3.5" aria-hidden />}>{t('common.actions.close')}</Button>}>
            {selectedEdge ? (
              <div className="flex flex-col gap-2">
                <p className="break-all font-mono text-[11px] text-muted">{selectedEdge.id}</p>
                <Select label={t('admin.editor.edgeType')} value={selectedEdge.type} onChange={(e) => patchEdge({ type: e.target.value as EdgeType })} options={EDGE_TYPES.map((x) => ({ value: x, label: t(`admin.editor.edgeTypes.${x}`) }))} />
                <Select label={t('admin.editor.direction')} value={selectedEdge.direction} onChange={(e) => patchEdge({ direction: e.target.value as 'both' | 'oneway' })} options={[{ value: 'both', label: t('admin.editor.both') }, { value: 'oneway', label: t('admin.editor.oneway') }]} />
                <Select label={t('common.labels.status')} value={selectedEdge.status} onChange={(e) => patchEdge({ status: e.target.value as 'open' | 'closed' })} options={[{ value: 'open', label: t('admin.editor.statusOpen') }, { value: 'closed', label: t('admin.editor.statusClosed') }]} />
                <Switch checked={selectedEdge.accessible} onChange={(v) => patchEdge({ accessible: v })} label={t('admin.editor.accessible')} />
                <div className="grid grid-cols-2 gap-2">
                  <Input label={t('admin.editor.distance')} value={selectedEdge.distanceM} readOnly />
                  <Input label={t('admin.editor.duration')} type="number" min={0} value={selectedEdge.durationS ?? ''} onChange={(e) => patchEdge({ durationS: e.target.value === '' ? null : Number(e.target.value) })} />
                </div>
                {CHECKPOINT_EDGE_TYPES.has(selectedEdge.type) && (
                  <Select label={t('map.legend.checkpoint')} value={selectedEdge.checkpointId ?? ''} onChange={(e) => patchEdge({ checkpointId: e.target.value || null })} options={[{ value: '', label: t('admin.common.none') }, ...pkg.checkpoints.map((c) => ({ value: c.id, label: `${lt(c.name, locale)} (${c.type})` }))]} />
                )}
                <p className="text-xs text-muted">
                  {selectedEdge.from} → {selectedEdge.to} · {selectedEdge.floorIds.join(', ')}
                </p>
                <Button size="sm" variant="danger" onClick={() => onEdgeClickDelete(selectedEdge.id)} icon={<Trash2 className="size-3.5" aria-hidden />} className="w-fit">
                  {t('common.actions.delete')}
                </Button>
              </div>
            ) : selectedNode ? (
              <div className="flex flex-col gap-2">
                <p className="break-all font-mono text-[11px] text-muted">{selectedNode.id}</p>
                <Select label={t('admin.editor.nodeType')} value={selectedNode.type} onChange={(e) => patchNode({ type: e.target.value as NodeType })} options={NODE_TYPES.map((x) => ({ value: x, label: t(`admin.editor.nodeTypes.${x}`) }))} />
                <Select label={t('admin.editor.zone')} value={selectedNode.zone} onChange={(e) => patchNode({ zone: e.target.value as ZoneKind })} options={ZONES.map((z) => ({ value: z, label: zoneLabel(z) }))} />
                <Select label={t('common.labels.terminal')} value={selectedNode.terminalId ?? ''} onChange={(e) => patchNode({ terminalId: e.target.value || null })} options={[{ value: '', label: t('admin.common.none') }, ...pkg.terminals.map((tm) => ({ value: tm.id, label: `${tm.code} · ${lt(tm.name, locale)}` }))]} />
                <Switch checked={selectedNode.accessible} onChange={(v) => patchNode({ accessible: v })} label={t('admin.editor.accessible')} />
                <div className="grid grid-cols-3 gap-2">
                  {(['en', 'sq', 'de'] as Locale[]).map((l) => (
                    <Input key={l} label={`${t('admin.editor.name')} (${l.toUpperCase()})`} value={selectedNode.name?.[l] ?? ''} onChange={(e) => patchNode({ name: { ...(selectedNode.name ?? { en: '' }), en: l === 'en' ? e.target.value : (selectedNode.name?.en ?? ''), [l]: e.target.value } })} />
                  ))}
                </div>
                <p className="text-xs text-muted">
                  {t('admin.editor.coordinates')}: {selectedNode.coordinates[1].toFixed(6)}, {selectedNode.coordinates[0].toFixed(6)} · {t('common.labels.floor')} {selectedNode.floorId}
                </p>
                {nodeGate ? (
                  <div className="rounded-xl bg-card-2 p-2 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span>
                        {t('common.labels.gateNamed', { code: nodeGate.code })} · <Badge>{nodeGate.status}</Badge>
                      </span>
                      <Button size="sm" variant="ghost" onClick={removeReference}>
                        {t('common.actions.remove')}
                      </Button>
                    </div>
                    <Select
                      label={t('common.labels.status')}
                      value={nodeGate.status}
                      onChange={(e) => commit({ ...pkg, gates: pkg.gates.map((g) => (g.id === nodeGate.id ? { ...g, status: e.target.value as Gate['status'] } : g)) })}
                      options={[{ value: 'open', label: t('common.labels.open') }, { value: 'closed', label: t('common.labels.closed') }, { value: 'unknown', label: t('common.labels.unknown') }]}
                    />
                  </div>
                ) : nodeFacility ? (
                  <div className="rounded-xl bg-card-2 p-2 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span>
                        {lt(nodeFacility.name, locale)} · {t(`facilities.categories.${nodeFacility.category}`)}
                      </span>
                      <Button size="sm" variant="ghost" onClick={removeReference}>
                        {t('common.actions.remove')}
                      </Button>
                    </div>
                    <Select
                      label={t('common.labels.category')}
                      value={nodeFacility.category}
                      onChange={(e) => commit({ ...pkg, facilities: pkg.facilities.map((f) => (f.id === nodeFacility.id ? { ...f, category: e.target.value as FacilityCategory } : f)) })}
                      options={FACILITY_CATEGORIES.map((c) => ({ value: c, label: t(`facilities.categories.${c}`) }))}
                    />
                    <Select
                      label={t('admin.editor.wheelchair')}
                      value={nodeFacility.accessibility.wheelchair}
                      onChange={(e) => commit({ ...pkg, facilities: pkg.facilities.map((f) => (f.id === nodeFacility.id ? { ...f, accessibility: { wheelchair: e.target.value as 'yes' | 'no' | 'unknown' } } : f)) })}
                      options={[{ value: 'yes', label: t('common.labels.yes') }, { value: 'no', label: t('common.labels.no') }, { value: 'unknown', label: t('common.labels.unknown') }]}
                    />
                  </div>
                ) : (
                  <div className="flex flex-col gap-2 rounded-xl bg-card-2 p-2">
                    <div className="flex items-end gap-2">
                      <Input label={t('admin.airports.addGate')} value={gateCode} onChange={(e) => setGateCode(e.target.value)} placeholder="A12" className="flex-1" />
                      <Button size="sm" variant="outline" onClick={makeGate} disabled={!gateCode.trim()}>
                        {t('common.actions.add')}
                      </Button>
                    </div>
                    <div className="flex items-end gap-2">
                      <Select label={t('admin.airports.addFacility')} value={facilityCategory} onChange={(e) => setFacilityCategory(e.target.value as FacilityCategory)} options={FACILITY_CATEGORIES.map((c) => ({ value: c, label: t(`facilities.categories.${c}`) }))} className="w-32" />
                      <Input aria-label={t('common.labels.name')} value={facilityName} onChange={(e) => setFacilityName(e.target.value)} placeholder={t('common.labels.name')} className="flex-1" />
                      <Button size="sm" variant="outline" onClick={makeFacility} disabled={!facilityName.trim()}>
                        {t('common.actions.add')}
                      </Button>
                    </div>
                  </div>
                )}
                <Button size="sm" variant="danger" onClick={() => onNodeClickDelete(selectedNode.id)} icon={<Trash2 className="size-3.5" aria-hidden />} className="w-fit">
                  {t('common.actions.delete')}
                </Button>
              </div>
            ) : (
              <p className="text-sm text-muted">{t('admin.editor.selectionHint')}</p>
            )}
          </Section>

          {/* New element defaults */}
          <Section title={t('admin.editor.defaults')}>
            <div className="flex flex-col gap-2">
              <Select label={t('admin.editor.nodeType')} value={nodeType} onChange={(e) => setNodeType(e.target.value as NodeType)} options={NODE_TYPES.map((x) => ({ value: x, label: t(`admin.editor.nodeTypes.${x}`) }))} />
              <Switch checked={autoConnect} onChange={setAutoConnect} label={t('admin.editor.autoConnect')} description={t('admin.editor.autoConnectHint')} />
              <Select label={t('admin.editor.edgeType')} value={edgeType} onChange={(e) => setEdgeType(e.target.value as EdgeType)} options={EDGE_TYPES.map((x) => ({ value: x, label: t(`admin.editor.edgeTypes.${x}`) }))} />
              <div className="grid grid-cols-2 gap-2">
                <Select label={t('admin.editor.direction')} value={edgeDirection} onChange={(e) => setEdgeDirection(e.target.value as 'both' | 'oneway')} options={[{ value: 'both', label: t('admin.editor.both') }, { value: 'oneway', label: t('admin.editor.oneway') }]} />
                <div className="flex items-end pb-1">
                  <Switch checked={edgeAccessible} onChange={setEdgeAccessible} label={t('admin.editor.accessible')} />
                </div>
              </div>
              <Select label={t('admin.editor.featureKind')} value={drawKind} onChange={(e) => setDrawKind(e.target.value)} options={[...POLYGON_KINDS.map((k) => ({ value: k, label: t(`admin.editor.featureKinds.${k}`) })), { value: 'zone', label: t('admin.editor.zone') }]} />
              {drawKind === 'zone' && <Select label={t('admin.editor.zone')} value={drawZone} onChange={(e) => setDrawZone(e.target.value as ZoneKind)} options={ZONES.map((z) => ({ value: z, label: zoneLabel(z) }))} />}
            </div>
          </Section>

          {/* Test route */}
          <Section title={t('admin.editor.testRoute')}>
            <p className="mb-2 text-xs text-muted">{t('admin.editor.testRouteHint')}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={runTestRoute} disabled={selectedNodeIds.length < 2} icon={<Route className="size-3.5" aria-hidden />}>
                {t('admin.editor.testRoute')}
              </Button>
              {testRoute && (
                <Button size="sm" variant="ghost" onClick={() => setTestRoute(null)}>
                  {t('common.actions.clear')}
                </Button>
              )}
            </div>
            {testRoute && (
              <p className="mt-2 text-sm">
                {formatMetres(t, testRoute.distanceM)} · {formatMinutes(t, testRoute.durationS)} · {t('common.labels.floorsChanged', { count: testRoute.floorChanges })}
                {testRoute.checkpoints.length > 0 && <span className="text-muted"> · {testRoute.checkpoints.map((c) => lt(c.name, locale)).join(', ')}</span>}
              </p>
            )}
            {testError && <p className="mt-2 text-sm text-danger">{testError}</p>}
          </Section>

          {/* Candidates and graph generation */}
          <Section title={t('admin.editor.automation.title')} action={<Sparkles className="size-4 text-muted" aria-hidden />}>
            <p className="mb-2 text-xs text-muted">{t('admin.editor.automation.intro')}</p>
            <Field label={t('admin.editor.automation.candidatesFile')} hint={candidates ? `${candidates.name} · ${t('admin.editor.automation.candidatesLoaded', { count: candidates.summary.total })}` : undefined}>
              <input type="file" accept=".geojson,.json,application/geo+json,application/json" onChange={(e) => onCandidatesFile(e.target.files?.[0])} className="block w-full text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-brand/10 file:px-3 file:py-2 file:text-sm file:font-medium file:text-brand-ink" />
            </Field>
            {candidatesError && <p className="mt-1 text-sm text-danger">{candidatesError}</p>}
            {candidates && (
              <p className="mt-1 text-xs text-muted">
                {t('admin.editor.automation.kinds', { gates: candidates.summary.byKind.gate, facilities: candidates.summary.byKind.facility, entrances: candidates.summary.byKind.entrance, connectors: candidates.summary.byKind.connector })}
                {candidates.summary.attribution ? ` · ${candidates.summary.attribution}` : ''}
              </p>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={placeFromCandidates} disabled={!candidates} icon={<FileUp className="size-3.5" aria-hidden />}>
                {t('admin.editor.automation.placeCandidates')}
              </Button>
              <Button size="sm" onClick={generateGraph} loading={busy} disabled={provider.mode !== 'api' || !hasWalkableGeometry} icon={<Sparkles className="size-3.5" aria-hidden />}>
                {t('admin.editor.automation.generateGraph')}
              </Button>
              {genReport && (
                <Button size="sm" variant="ghost" onClick={() => setGenReportOpen(true)}>
                  {t('admin.editor.automation.showReport')}
                </Button>
              )}
            </div>
            <p className="mt-2 text-xs text-muted">{provider.mode !== 'api' ? t('admin.editor.automation.backendOnly') : !hasWalkableGeometry ? t('admin.editor.automation.needsCorridors') : t('admin.editor.automation.generateHint')}</p>
          </Section>

          {/* Reference image: trace from a plan the operator allowed (kept in the browser only) */}
          <Section title={t('admin.editor.reference.title')} action={<ImageIcon className="size-4 text-muted" aria-hidden />}>
            <p className="mb-2 text-xs text-muted">{t('admin.editor.reference.intro')}</p>
            <Field label={t('admin.editor.reference.file')} hint={refImage ? refImage.name : undefined}>
              <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={(e) => onReferenceFile(e.target.files?.[0])} className="block w-full text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-brand/10 file:px-3 file:py-2 file:text-sm file:font-medium file:text-brand-ink" />
            </Field>
            {refImage && (
              <div className="mt-2 flex flex-col gap-2">
                <Input label={t('admin.editor.reference.source')} value={refImage.source} onChange={(e) => setRefImage({ ...refImage, source: e.target.value })} placeholder={t('admin.editor.reference.sourcePlaceholder')} />
                <Switch checked={refImage.permitted} onChange={(v) => setRefImage({ ...refImage, permitted: v })} label={t('admin.editor.reference.permission')} />
                {!referenceVisible ? (
                  <p className="text-xs text-muted">{t('admin.editor.reference.hidden')}</p>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <Input label={t('admin.editor.reference.width')} type="number" min={5} step={1} value={refImage.widthM} onChange={(e) => setRefImage({ ...refImage, widthM: Math.max(5, Number(e.target.value) || 5) })} />
                      <Input label={t('admin.editor.reference.rotation')} type="number" min={-180} max={180} step={1} value={refImage.rotation} onChange={(e) => setRefImage({ ...refImage, rotation: Number(e.target.value) || 0 })} />
                    </div>
                    <label className="flex flex-col gap-1 text-xs">
                      <span>{t('admin.editor.reference.opacity', { value: Math.round(refImage.opacity * 100) })}</span>
                      <input type="range" min={0.1} max={1} step={0.05} value={refImage.opacity} onChange={(e) => setRefImage({ ...refImage, opacity: Number(e.target.value) })} />
                    </label>
                    <div className="flex flex-wrap items-center gap-1">
                      <Button size="sm" variant="outline" onClick={centreReference} icon={<Move className="size-3.5" aria-hidden />}>
                        {t('admin.editor.reference.centre')}
                      </Button>
                      {(
                        [
                          ['up', 0, 1, ArrowUp],
                          ['down', 0, -1, ArrowDown],
                          ['left', -1, 0, ArrowLeft],
                          ['right', 1, 0, ArrowRight],
                        ] as const
                      ).map(([k, dx, dy, Icon]) => (
                        <Button key={k} size="sm" variant="ghost" title={t(`admin.editor.reference.nudge.${k}`)} aria-label={t(`admin.editor.reference.nudge.${k}`)} onClick={() => nudgeReference(dx, dy)} icon={<Icon className="size-3.5" aria-hidden />}>
                          <span className="sr-only">{t(`admin.editor.reference.nudge.${k}`)}</span>
                        </Button>
                      ))}
                      <Button size="sm" variant="ghost" onClick={() => setRefImage(null)} icon={<Trash2 className="size-3.5" aria-hidden />}>
                        {t('admin.editor.reference.remove')}
                      </Button>
                    </div>
                    <p className="text-xs text-muted">
                      {referenceFloor ? `${t('admin.editor.reference.floorHint', { floor: lt(referenceFloor.name, locale) })} ` : ''}
                      {t('admin.editor.reference.registerHint')}{' '}
                      <AppLink href={routes.admin.sources()} className="underline">
                        {t('admin.editor.reference.registerLink')}
                      </AppLink>
                    </p>
                  </>
                )}
              </div>
            )}
          </Section>

          {/* Layers */}
          <Section title={t('admin.editor.layers.title')} action={<Layers className="size-4 text-muted" aria-hidden />}>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1">
              {(['nodes', 'edges', 'zones', 'gates', 'facilities'] as const).map((k) => (
                <Switch key={k} checked={layers[k]} onChange={(v) => setLayers((l) => ({ ...l, [k]: v }))} label={t(`admin.editor.layers.${k}`)} />
              ))}
            </div>
          </Section>

          {/* Floors */}
          <Section title={t('admin.airports.floors')}>
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const level = Number.parseInt(newFloorLevel, 10);
                if (Number.isNaN(level) || pkg.floors.some((f) => f.level === level)) return;
                commit(addFloor(pkg, level, newFloorName.trim() ? { en: newFloorName.trim() } : undefined));
                setNewFloorName('');
                toast(t('admin.editor.newFloorAdded'), 'success');
              }}
            >
              <Input label={t('admin.editor.floorLevel')} type="number" value={newFloorLevel} onChange={(e) => setNewFloorLevel(e.target.value)} className="w-20" />
              <Input label={t('admin.editor.floorName')} value={newFloorName} onChange={(e) => setNewFloorName(e.target.value)} className="flex-1" />
              <Button size="sm" variant="outline" type="submit">
                {t('common.actions.add')}
              </Button>
            </form>
            {pkg.floors.length > 1 && floorId && (
              <div className="mt-2 flex items-end gap-2">
                <Select label={t('admin.editor.duplicateTo')} value={copyTarget} onChange={(e) => setCopyTarget(e.target.value)} options={[{ value: '', label: t('admin.common.selectFloor') }, ...pkg.floors.filter((f) => f.id !== floorId).map((f) => ({ value: f.id, label: `${f.code} · ${lt(f.name, locale)}` }))]} className="flex-1" />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!copyTarget}
                  icon={<Copy className="size-3.5" aria-hidden />}
                  onClick={() => {
                    commit(duplicateFloorGeometry(pkg, floorId, copyTarget));
                    toast(t('admin.editor.floorDuplicated'), 'success');
                  }}
                >
                  {t('admin.editor.tools.duplicateFloor')}
                </Button>
              </div>
            )}
          </Section>

          {/* Features on floor */}
          <Section title={`${t('admin.editor.features')} (${floorFeatures.length})`}>
            {floorFeatures.length === 0 ? (
              <p className="text-sm text-muted">{t('admin.editor.noFeatures')}</p>
            ) : (
              <ul className="max-h-56 overflow-y-auto text-sm">
                {floorFeatures.map(({ f, index }) => (
                  <li key={String(f.id ?? index)} className="flex items-center justify-between gap-2 border-b border-line py-1 last:border-b-0">
                    <span className="truncate">
                      {t(`admin.editor.featureKinds.${f.properties.kind}`)}
                      {f.properties.name ? ` · ${lt(f.properties.name, locale)}` : ''}
                      {f.properties.zone ? <span className="text-muted"> · {zoneLabel(f.properties.zone)}</span> : null}
                    </span>
                    <button type="button" className="shrink-0 rounded-lg p-1 text-muted hover:bg-card-2 hover:text-danger" aria-label={t('common.actions.delete')} onClick={() => commit(deleteFeatureAt(pkg, index))}>
                      <Trash2 className="size-3.5" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title={t('admin.editor.summary')}>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
              <dt className="text-muted">{t('admin.editor.layers.nodes')}</dt>
              <dd className="tabular-nums">{pkg.nodes.length}</dd>
              <dt className="text-muted">{t('admin.editor.layers.edges')}</dt>
              <dd className="tabular-nums">{pkg.edges.length}</dd>
              <dt className="text-muted">{t('admin.airports.gates')}</dt>
              <dd className="tabular-nums">{pkg.gates.length}</dd>
              <dt className="text-muted">{t('admin.airports.facilities')}</dt>
              <dd className="tabular-nums">{pkg.facilities.length}</dd>
              <dt className="text-muted">{t('admin.editor.layers.zones')}</dt>
              <dd className="tabular-nums">{pkg.zones.length}</dd>
              <dt className="text-muted">{t('admin.airports.floors')}</dt>
              <dd className="tabular-nums">{pkg.floors.length}</dd>
            </dl>
            <div className="mt-3 flex flex-wrap gap-2 text-xs">
              <AppLink href={routes.admin.validation(airportId)} className="text-brand-ink hover:underline">
                {t('admin.common.openValidation')} →
              </AppLink>
              <AppLink href={routes.admin.versions(airportId)} className="text-brand-ink hover:underline">
                {t('admin.common.openVersions')} →
              </AppLink>
              <AppLink href={routes.admin.airport(airportId)} className="text-brand-ink hover:underline">
                {t('admin.airports.edit')} →
              </AppLink>
            </div>
          </Section>
        </aside>
      </div>

      <Sheet open={reportOpen} onClose={() => setReportOpen(false)} title={t('admin.validation.title')} side="right">
        {report && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-2">
              <Badge tone={report.passed ? 'success' : 'danger'}>{report.passed ? t('admin.validation.passed') : t('admin.validation.failed')}</Badge>
              <Badge tone={report.errors.length ? 'danger' : 'neutral'}>{t('admin.validation.errors', { count: report.errors.length })}</Badge>
              <Badge tone={report.warnings.length ? 'warning' : 'neutral'}>{t('admin.validation.warnings', { count: report.warnings.length })}</Badge>
            </div>
            {report.licenceBlocked && <p className="rounded-xl bg-danger/10 p-2 text-sm text-danger">{t('admin.versions.blockedByLicence')}</p>}
            <ul className="flex flex-col gap-2 text-sm">
              {[...report.errors, ...report.warnings].slice(0, 25).map((i, idx) => (
                <li key={idx} className="rounded-xl bg-card-2 p-2">
                  <div className="flex items-center gap-2">
                    <Badge tone={report.errors.includes(i) ? 'danger' : 'warning'}>{t(`admin.validation.rules.${i.rule}`)}</Badge>
                  </div>
                  <p className="mt-1">{i.message}</p>
                  {i.refs.length > 0 && (
                    <button type="button" className="mt-1 break-all text-left font-mono text-[11px] text-brand-ink hover:underline" onClick={() => {
                      const node = pkg.nodes.find((n) => i.refs.includes(n.id));
                      if (node) {
                        setFloorId(node.floorId);
                        selectNode(node.id);
                        apiRef.current?.flyToNode(node.id, 19);
                        setReportOpen(false);
                      }
                    }}>
                      {i.refs.slice(0, 8).join(', ')}
                      {i.refs.length > 8 ? ' …' : ''}
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <ReadinessBreakdown score={report.readinessScore} />
            <AppLink href={routes.admin.validation(airportId)} className="text-sm text-brand-ink hover:underline">
              {t('admin.common.openValidation')} →
            </AppLink>
          </div>
        )}
      </Sheet>

      <Sheet open={genReportOpen} onClose={() => setGenReportOpen(false)} title={t('admin.editor.automation.report')} side="right">
        {genReport && (
          <div className="flex flex-col gap-4 text-sm">
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
              <dt className="text-muted">{t('admin.editor.layers.nodes')}</dt>
              <dd className="tabular-nums">{genReport.nodesCreated}</dd>
              <dt className="text-muted">{t('admin.editor.layers.edges')}</dt>
              <dd className="tabular-nums">{genReport.edgesCreated}</dd>
              <dt className="text-muted">{t('admin.editor.automation.replaced')}</dt>
              <dd className="tabular-nums">{genReport.nodesRemoved} / {genReport.edgesRemoved}</dd>
              <dt className="text-muted">{t('admin.editor.automation.checkpoints')}</dt>
              <dd className="tabular-nums">{genReport.checkpointsCreated}</dd>
              <dt className="text-muted">{t('admin.airports.gates')}</dt>
              <dd className="tabular-nums">{genReport.attached.gate ?? 0} + {genReport.gatesCreated}</dd>
              <dt className="text-muted">{t('admin.airports.facilities')}</dt>
              <dd className="tabular-nums">{genReport.attached.facility ?? 0} + {genReport.facilitiesCreated}</dd>
            </dl>
            {genReport.warnings.length > 0 && (
              <div>
                <h4 className="mb-1 font-medium">{t('admin.editor.automation.warnings')}</h4>
                <ul className="flex flex-col gap-1">
                  {genReport.warnings.map((w, idx) => (
                    <li key={idx} className="rounded-xl bg-warning/10 p-2">{w}</li>
                  ))}
                </ul>
              </div>
            )}
            {genReport.bridgedGaps.length > 0 && (
              <div>
                <h4 className="mb-1 font-medium">{t('admin.editor.automation.bridgedGaps')} ({genReport.bridgedGaps.length})</h4>
                <p className="mb-1 text-xs text-muted">{t('admin.editor.automation.bridgedGapsHint')}</p>
                <div className="flex flex-wrap gap-1">
                  {genReport.bridgedGaps.slice(0, 40).map((id) => (
                    <button key={id} type="button" className="rounded-lg bg-card-2 px-2 py-0.5 font-mono text-[11px] text-brand-ink hover:underline" onClick={() => showEdge(id)}>
                      {id}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {genReport.zoneChangesForReview.length > 0 && (
              <div>
                <h4 className="mb-1 font-medium">{t('admin.editor.automation.review')} ({genReport.zoneChangesForReview.length})</h4>
                <p className="mb-1 text-xs text-muted">{t('admin.editor.automation.reviewHint')}</p>
                <div className="flex flex-wrap gap-1">
                  {genReport.zoneChangesForReview.slice(0, 40).map((id) => (
                    <button key={id} type="button" className="rounded-lg bg-card-2 px-2 py-0.5 font-mono text-[11px] text-brand-ink hover:underline" onClick={() => showEdge(id)}>
                      {id}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {genReport.unattached.length > 0 && (
              <div>
                <h4 className="mb-1 font-medium">{t('admin.editor.automation.unattached')} ({genReport.unattached.length})</h4>
                <p className="mb-1 text-xs text-muted">{t('admin.editor.automation.unattachedHint')}</p>
                <ul className="max-h-48 overflow-y-auto font-mono text-[11px]">
                  {genReport.unattached.slice(0, 60).map((u, idx) => (
                    <li key={idx}>
                      {u.kind} {u.id ?? ''} {u.floorId ?? ''}
                      {u.reason ? <span className="text-muted"> · {u.reason}</span> : null}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Sheet>
    </AdminShell>
  );
}
