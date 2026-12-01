import type { EdgeRef } from './topo';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { CSS3DObject, CSS3DRenderer } from 'three/addons/renderers/CSS3DRenderer.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';
import { openSheetEditor, showSheet } from './sheetEditor';
import { askSave, baseName, initialFile, isDesktop, onCloseRequested, openFile, readFile, saveAs, setTitle, writeFile } from './desktop';
import { canAux, withAux, alignShift, shiftSketch, evalExpr, varsIn, applyParams, dropStale, changedNumbers, usesNames, PARAM_NAME, parseModel, roundCorners, THREAD_SPECS, esc, isSlot, slotLength, slotMoveEnd, slotPull, slotRadius, coplanarBounds, THREADS, cutParam, extendOpen, bulge3, ellipseFeature, type Dim, type BodyMeta, MATERIALS, type RefPlane, bodyOf, pushTo, movesAfter, type Move, type Combine, isFlat, alignTo, applyPush, movedCopy, ngonPts, ngonSidePts, rect3Pts, slotPts, contour, endTangent, keyPoints, movePoint, snapTo, bodyCopy, dirSnap, autoStep, noFace, linePlane, offsetFeature, regionFeature, syncRegions, sketchUsers, GROUND, isCut, isExtrude, outline, ownerOf, polyFeature, sketchFeature, tangentBulge, type EdgeOp, type Shell, type Extrude, type Con, type Feature, type Frame, type Grip, type RefMesh, type RefImage, ORIGIN, type Import, type Offset, type Remove, type Draft, type Sweep, type Vec, type Pattern, type PatternDir, patternCopies, fillGrid, spanOf, PRINT_HOLES, NUTS, nutTrap, rectSize, sketchArea, pullTogether, sameEdge, bounds } from './model';
import { fromBase64, isImageFile, isMeshFile, meshPositions, toBase64 } from './refmesh';
import type { BodyMesh, FromWorker, ToWorker } from './kernel.worker';
import type { SheetExtra } from './kernel';
import { GcsWrapper, init_planegcs_module } from '@salusoft89/planegcs';
import gcsWasm from '@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm?url';
import { solveSketch } from './sketchSolver';
import { pieceAt, piecePoints, trimFeatures, type Piece } from './trim';

type Tool = 'sphere' | 'text' | 'trim' | 'aux' | 'ellipse' | 'arc' | 'plane' | 'measure' | 'shell' | 'select' | 'rect' | 'circle' | 'ngon' | 'slot' | 'line' | 'spline';
const V = (a: ArrayLike<number>) => new THREE.Vector3().fromArray(a as number[]);
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const HINTS: Record<Tool, string> = {
  select: 'Ziehen oder anklicken · F1 = alle Bedienhinweise',
  rect:   'Klicken = Anfang, Maus bewegen, nochmal klicken = fertig (oder ziehen) · dabei „20x10“ tippen + Enter = genaues Maß · Ende = an der Maus fertig',
  sphere: 'Mittelpunkt klicken, Maus bewegen, nochmal klicken = fertig (oder ziehen) · dabei Zahl tippen + Enter = Radius',
  circle: 'Mittelpunkt klicken, Maus bewegen, nochmal klicken = fertig (oder ziehen) · dabei Zahl tippen + Enter = Radius',
  ngon:   'Mittelpunkt klicken (Über eine Seite: erste Ecke), nochmal klicken = fertig (oder ziehen) · dabei + / − = mehr/weniger Ecken · Zahl tippen + Enter = Radius bzw. Seitenlänge',
  ellipse: 'Mittelpunkt klicken, nochmal klicken = fertig (oder ziehen) · Zahl tippen + Enter = Halbachsen „a x b“',
  arc:    'Anfang, Ende, dann Punkt auf dem Bogen klicken · weiter mit Bogen oder L (Linie) · Klick auf den ersten Punkt = schließen · Esc = abbrechen',
  slot:   'Klicken, nochmal klicken (oder aufziehen) = Langloch mit runden Enden · Zahl tippen + Enter = Länge x Breite',
  plane:  'Fläche anklicken = Hilfsebene 10 mm davor · Ebene ziehen = Abstand ändern · darauf skizzieren wie auf einer Fläche',
  text:   'Text: Punkt auf Boden oder Fläche klicken (Anfang der Grundlinie) · auf einer Fläche wird graviert, sonst erhaben · Text, Größe und Höhe im Seitenfeld',
  measure: 'Zwei Punkte anklicken (Ecken und Kanten rasten ein) = Abstand; zwei Flächen = auch deren Winkel · dritter Klick beginnt neu',
  shell:  'Fläche des Körpers anklicken, die offen bleiben soll · Shift+Klick = weitere offene Fläche · Wandstärke im Seitenfeld',
  line:   'Punkte klicken · Zahl tippen + Enter = Länge in Mausrichtung · vom letzten Punkt aus ziehen = Bogen · Klick auf den ersten Punkt = Fläche · Doppelklick, Klick auf den letzten Punkt, Enter, Esc oder Rechtsklick = offene Linie fertig',
  trim:   'Stück einer Skizze anklicken = bis zu den nächsten Schnittpunkten entfernen; schließen sich die Reste, entsteht eine Fläche · Shift+Klick nahe dem Ende einer Hilfslinie = bis zur nächsten Linie verlängern',
  aux:    'Hilfslinie: Punkte klicken (bildet keine Fläche, nur zum Einrasten) · Enter = fertig · Klick auf den ersten Punkt = geschlossen · Esc = abbrechen',
  spline: 'Punkte klicken, die Kurve läuft glatt hindurch · Klick auf den ersten Punkt oder Enter = schließen · Esc = abbrechen',
};

// ---------- Szene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.prepend(renderer.domElement);
const el = renderer.domElement;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1e2126);
// Öffnungswinkel: normal 45°; „flach“ 2° aus großem Abstand wirkt orthografisch (Wände senkrecht zur Fläche verschwinden), ohne zweite Kamera
const FOV = 45, FLAT = 2, tanH = (f: number) => Math.tan(f * Math.PI / 360);
const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 5000);
scene.add(new THREE.HemisphereLight(0xffffff, 0x444455, 0.9));
const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(80, 150, 60); scene.add(sun);
// weiche Schatten auf einen unsichtbaren Boden, der nur den Schatten zeigt
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.3;
Object.assign(sun.shadow.camera, { left: -150, right: 150, top: 150, bottom: -150, near: 1, far: 500 });
const fill = new THREE.DirectionalLight(0xffffff, 0.5); fill.position.set(-100, 60, -80); scene.add(fill);
const shadowFloor = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), new THREE.ShadowMaterial({ opacity: 0.22, depthWrite: false })); // sonst verdeckt der Boden halbdurchsichtige Skizzen darunter
shadowFloor.rotation.x = -Math.PI / 2; shadowFloor.position.y = -0.03; shadowFloor.receiveShadow = true; shadowFloor.raycast = () => {};
scene.add(shadowFloor);
// Skins: Farben der Szene je Skin (Oberfläche: index.html, :root[data-skin]); Auswahl unter „Darstellung“
const SKINS = {
  graphit: { bg: 0x1e2126, g1: 0x555b66, g2: 0x3a3f48, fine: 0x2c3037, edge: 0x1a1d22 },
  hell: { bg: 0xe9ecf0, g1: 0x9aa3ae, g2: 0xc3c9d1, fine: 0xd9dde3, edge: 0x2e343d },
  nacht: { bg: 0x0f1624, g1: 0x3d5072, g2: 0x283753, fine: 0x1a2438, edge: 0x070b14 },
  kontrast: { bg: 0x000000, g1: 0x8a8a8a, g2: 0x4a4a4a, fine: 0x262626, edge: 0x000000 },
};
type Skin = keyof typeof SKINS;
const sk = () => SKINS[display.skin] ?? SKINS.graphit;
const grid = new THREE.GridHelper(400, 40, 0x555b66, 0x3a3f48); scene.add(grid);
const fine = new THREE.GridHelper(400, 400, 0x2c3037, 0x2c3037); fine.position.y = -0.01; scene.add(fine);
// Raster auf einer Fläche (Doppelklick): dort weiterskizzieren, auch über den Rand der Fläche hinaus
const faceGrid = new THREE.Group(); faceGrid.visible = false; scene.add(faceGrid);
const workMarks = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: 0xffffff, size: 5, sizeAttenuation: false, depthTest: false }));
workMarks.visible = false; workMarks.renderOrder = 2; workMarks.frustumCulled = false; scene.add(workMarks); // Rastpunkte der Fläche
let workFrame: Frame | null = null; // Ebene dazu, bleibt beim Weiterbauen gleich
let workHit: Hit | null = null; // Fläche, auf der das Raster liegt; neue Skizzen ins Leere landen dort statt auf dem Boden
let workPts: { p: Vec; mid: boolean }[] = []; // shortcut: beim Anlegen des Rasters berechnet, nach einem Umbau des Körpers erst mit neuem Raster aktuell // Rastpunkte der Fläche unter dem Raster (Mitte, Ecken, Kantenmitten, Kreismitten)
let workView: { c: THREE.Vector3; r: number } | null = null, lookBack: { p: THREE.Vector3; t: THREE.Vector3 } | null = null; // Raster-Mitte/-Größe; Ansicht vor „auf die Fläche schauen“
const bodyGroup = new THREE.Group(); scene.add(bodyGroup); // Körper aus dem Kern
const refGroup = new THREE.Group(); scene.add(refGroup); // Referenz-Netze (F2): halbdurchsichtig, nur Treffer für Messen und Skizzieren
const refCache = new Map<number, { data: string; obj: THREE.Group }>(); // je Schritt einmal dekodieren, nicht bei jedem Ziehen
const imgCache = new Map<number, { data: string; m: THREE.Mesh; aspect: number }>(); // Referenzbilder (F3)
function syncImages() {
  const want = live().filter((f): f is RefImage => f.type === 'image' && !f.hidden);
  for (const [id, c] of imgCache) if (!want.some(f => f.id === id && f.data === c.data)) { refGroup.remove(c.m); c.m.geometry.dispose(); (c.m.material as THREE.MeshBasicMaterial).map?.dispose(); imgCache.delete(id); }
  for (const f of want) {
    let c = imgCache.get(f.id);
    if (!c) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }));
      const cc = c = { data: f.data, m, aspect: 1 };
      const tex = new THREE.TextureLoader().load(f.data, t => { cc.aspect = t.image.height / t.image.width; syncImages(); });
      tex.colorSpace = THREE.SRGBColorSpace;
      (m.material as THREE.MeshBasicMaterial).map = tex;
      m.matrixAutoUpdate = false; m.renderOrder = -1;
      refGroup.add(m); imgCache.set(f.id, c);
    }
    const P = ORIGIN[f.pl], n = V(P.n), ctr = V(P.u).multiplyScalar(f.x).addScaledVector(V(P.v), f.y).addScaledVector(n, -0.02); // knapp hinter der Ebene: Skizzen darauf bleiben sichtbar
    c.m.matrix.makeBasis(V(P.u).multiplyScalar(f.w), V(P.v).multiplyScalar(f.w * c.aspect), n).setPosition(ctr);
    c.m.matrixWorldNeedsUpdate = true;
  }
}
// Punkt auf der Ebene eines Referenzbilds unter der Maus (Maßstab setzen)
function imagePoint(f: RefImage) {
  const P = ORIGIN[f.pl], q = ray.ray.intersectPlane(new THREE.Plane(V(P.n), 0), new THREE.Vector3());
  return q && [q.dot(V(P.u)), q.dot(V(P.v))];
}
let calib: { id: number; pts: number[][] } | null = null; // Maßstab: zwei Klicks auf bekannte Punkte im Bild
function syncRefs() {
  syncImages();
  const want = new Set(live().filter(f => f.type === 'mesh' && !f.hidden).map(f => f.id));
  for (const [id, r] of refCache) if (!want.has(id) || (getById(id) as RefMesh).data !== r.data) { refGroup.remove(r.obj); r.obj.traverse(o => (o as THREE.Mesh).geometry?.dispose()); refCache.delete(id); }
  for (const id of want) {
    if (refCache.has(id)) continue;
    const f = getById(id) as RefMesh, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(fromBase64(f.data), 3)); g.computeVertexNormals();
    const obj = new THREE.Group(), m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x8fc7a8, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }));
    m.userData.ref = id;
    obj.add(m, new THREE.LineSegments(new THREE.EdgesGeometry(g, 30), new THREE.LineBasicMaterial({ color: 0x4f8f6c })));
    refGroup.add(obj); refCache.set(id, { data: f.data, obj });
  }
}
const group = new THREE.Group(); scene.add(group);         // Skizzen und Auswahlrahmen
const preview = new THREE.Group(); scene.add(preview);
const handles = new THREE.Group(); scene.add(handles);     // Punkte der ausgewählten Skizze zum Ziehen
// Achsen wie in der Exportdatei (Z oben): X rot, Y grün (Szene −Z), Z blau (Szene +Y); knapp über dem Raster
const axes = ([[[1, 0, 0], 0xe05555], [[0, 0, -1], 0x55c060], [[0, 1, 0], 0x5588ee]] as const).map(([d, c]) => {
  const ends = [-200, 200].map(s => V(d).multiplyScalar(s).setY(d[1] ? s : 0.02));
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(ends), new THREE.LineBasicMaterial({ color: c }));
  scene.add(line);
  return { line, d: V(d) };
});
const snapMark = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 6), new THREE.MeshBasicMaterial({ color: 0xff9a3c, depthTest: false }));
snapMark.visible = false; snapMark.renderOrder = 2; scene.add(snapMark);
// Hilfslinien beim Ausrichten: vom Bezugspunkt zum Mauszeiger
const guides = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8, depthTest: false }));
guides.frustumCulled = false; scene.add(guides);
const snapTip = document.getElementById('snapTip')!;
const hideSnap = () => { snapMark.visible = false; guides.visible = false; snapTip.style.display = 'none'; };
// Beschriftung neben dem Einrastpunkt, wie in SketchUp
function showSnapTip(p: THREE.Vector3, text: string) {
  if (!display.snap.hints) return;
  const s = p.clone().project(camera), r = el.getBoundingClientRect();
  snapTip.textContent = text;
  snapTip.style.display = 'block';
  snapTip.style.left = `${r.left + (s.x + 1) / 2 * r.width + 12}px`;
  snapTip.style.top = `${r.top + (1 - s.y) / 2 * r.height - 22}px`;
}

// Eigene Listener VOR OrbitControls registrieren, damit Werkzeuge Linksklicks übernehmen können
el.addEventListener('pointerdown', onDown);
// Mausrad sanft: echte Raststufen sammeln, stepWheel gibt sie über mehrere Bilder an die Kamera weiter
const wheel = { left: 0, x: 0, y: 0, ctrl: false };
el.addEventListener('wheel', e => {
  if (!e.isTrusted) return;
  e.preventDefault(); e.stopImmediatePropagation();
  wheel.left += e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
  wheel.x = e.clientX; wheel.y = e.clientY; wheel.ctrl = e.ctrlKey;
}, { passive: false });
function stepWheel() {
  if (Math.abs(wheel.left) < 0.5) { wheel.left = 0; return; }
  const deltaY = wheel.left * 0.25;
  wheel.left -= deltaY;
  el.dispatchEvent(new WheelEvent('wheel', { deltaY, clientX: wheel.x, clientY: wheel.y, ctrlKey: wheel.ctrl, cancelable: true }));
}
const controls = new OrbitControls(camera, el);
controls.enableDamping = true;
controls.dampingFactor = 0.12; // kurzer Nachlauf: weich, aber das Modell bleibt dort stehen, wo man loslässt
controls.zoomToCursor = true; // Mausrad zoomt dorthin, wo die Maus steht
// Links gehört den Werkzeugen (Ziehen ins Leere = Rahmen), rechts drehen, Mitte verschieben, Rad zoomen (wie Shapr3D)
controls.mouseButtons = { LEFT: null as unknown as THREE.MOUSE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
function resetView() { camera.position.set(140, 110, 160); controls.target.set(0, 0, 0); }
resetView();

// ---------- Modell ----------
let features: Feature[] = [], nextId = 1, selId: number | null = null, tool: Tool = 'select';
let drag: any = null, ready = false;
const multi = new Set<number>();  // weitere ausgewählte Features (Strg/Shift+Klick)
let edgeSel: { at: Vec; dir: Vec; body?: number }[] = []; // angeklickte Kanten, zum gemeinsamen Runden/Fasen
const clearSel = () => { selId = selBody = null; multi.clear(); edgeSel = []; };
// Muster und ihre Quellen gelten zusammen als markiert: Klick auf ein Exemplar zeigt alle, auch die Quelle (M1)
const isSel = (id: number) => id === selId || multi.has(id);
const marked = (id: number) => isSel(id) || live().some(p => p.type === 'pattern' && !p.hidden && (p.id === id ? p.src.some(isSel) : p.src.includes(id) && isSel(p.id)));
// Strg/Shift+Klick: Schritt in die Auswahl aufnehmen oder herausnehmen; fällt der erste weg, rückt der nächste nach
function toggleSel(id: number) {
  if (selId === null) selId = id;
  else if (id !== selId) multi.has(id) ? multi.delete(id) : multi.add(id);
  else { const [next] = multi; selId = next ?? null; if (next !== undefined) multi.delete(next); }
}
// Alle sichtbaren Skizzen/Features auswählen, die pass erfüllen (Rahmen, Strg+A, „Alle Kreise“)
function selectWhere(pass: (f: Extrude) => boolean, add = false) {
  if (!add) { clearSel(); detachGizmo(); }
  const hit = live().filter((f): f is Extrude => isExtrude(f) && !f.hidden && pass(f)).map(f => f.id);
  for (const id of hit) { if (selId === null) selId = id; else if (id !== selId) multi.add(id); }
  refresh();
  return hit.length;
}
// Jeder Stand merkt sich die Datei, zu der er gehört: Rückgängig über ein Öffnen hinweg darf nicht in die andere Datei speichern (A3)
const undoStack: { s: string; path: string | null }[] = [], redoStack: typeof undoStack = [];
let meta: Record<number, BodyMeta> = {}; // Name, Sichtbarkeit, Farbe, Werkstoff je Körper
let roll: number | null = null; // Rückspul-Marke: nur die Schritte davor werden berechnet, neue Schritte kommen dorthin
const live = () => roll === null ? features : features.slice(0, roll);
function add(...fs: Feature[]) { if (roll === null) features.push(...fs); else { features.splice(roll, 0, ...fs); roll += fs.length; } }
let sheetDims: Dim[] = []; // Maße der Zeichnung (Maß-Editor), gehören zum Modell
let sheetX: SheetExtra = {}; // Schnitt und Einzelheit der Zeichnung (F8), gehören zum Modell
const snapshot = () => JSON.stringify({ features, nextId, meta, roll, dims: sheetDims, ...Object.keys(params).length && { params }, ...Object.keys(sheetX).length && { sheet: sheetX } });
// Höchstens 100 Schritte zurück: jeder Eintrag ist das ganze Modell (mit eingebetteter STEP-Datei schnell über 0,5 MB)
function pushHistory() { undoStack.push({ s: snapshot(), path: filePath }); if (undoStack.length > 100) undoStack.shift(); redoStack.length = 0; }
function load(s: string) { const d = parseModel(s); features = d.features; nextId = d.nextId; meta = d.meta; roll = d.roll; sheetDims = d.dims; sheetX = d.sheet; params = d.params; renderParams(); }
function restore(s: string) { load(s); selId = null; refresh(); }
function undo() { if (undoStack.length) { redoStack.push({ s: snapshot(), path: filePath }); step(undoStack.pop()!); } }
function redo() { if (redoStack.length) { undoStack.push({ s: snapshot(), path: filePath }); step(redoStack.pop()!); } }
function step(h: { s: string; path: string | null }) { restore(h.s); if (h.path !== filePath) setFile(h.path); }
// Fehlgeschlagenes automatisches Speichern (Speicher voll) bleibt im Hinweis sichtbar, sonst geht das Modell beim Neuladen verloren
let saveWarning = '';
function save() {
  try { localStorage.setItem('openform', snapshot()); saveWarning = ''; }
  catch { saveWarning = ' · ⚠ Automatisches Speichern fehlgeschlagen (Modell zu groß), bitte „Speichern“ benutzen'; }
}
let hintAuto = false; // Hinweis zeigt nur den Grundtext: Lage unter der Maus darf ihn ersetzen, Meldungen nicht
function showHint(text: string) { hintAuto = text === HINTS[tool]; $('hint').textContent = text + saveWarning; }
const HELP = 'Fläche ziehen = extrudieren / Größe ändern · senkrecht auf eine Skizze geschaut: ziehen = verschieben · Kante wegziehen = runden, hineinschieben = fasen · Punkte einer ausgewählten Skizze ziehen · Linksziehen ins Leere = Rahmen auswählen · Strg/Shift+Klick = einzeln dazu/weg · Strg+A = alles · rechts ziehen = drehen · Mitte ziehen = verschieben';
const pullHint = (f: Extrude) => sketchFacing(f) ? 'ziehen = Skizze verschieben · Shift = frei · schräg draufschauen = hochziehen' : 'ziehen = hochziehen oder hineindrücken · senkrecht draufschauen = verschieben';
// Ein Satz zur Lage unter der Maus (T10.13)
function hoverHint(h: { face: Hit | null; edge: EdgeHit | null }) {
  if (!hintAuto || drag) return;
  const g = h.face?.grip, f = g && g.f;
  const hh = ray.intersectObjects(handles.children)[0]?.object.userData;
  const text = hh?.edgeArrow ? 'in den Körper = runden · raus = fasen · zurück auf 0 = scharf' : hh?.push ? pullHint(getById(hh.push) as Extrude) : hh?.pnew ? 'ziehen = Muster in diese Richtung · mit Alt = nach beiden Seiten' : hh?.pk ? 'ziehen = Abstand des Musters ändern · mit Alt = nach beiden Seiten' : hh ? 'ziehen = Punkt verschieben'
    : h.edge ? 'ziehen = runden · hinein = fasen'
    : !h.face ? 'ziehen = Rahmen auswählen · rechts ziehen = drehen'
    : !g || g.part === 'import' ? 'ziehen = Fläche versetzen'
    : f && isExtrude(f) && isFlat(f) ? pullHint(f)
    : g.part === 'edge' ? 'ziehen = Maß der Rundung oder Fase ändern'
    : g.part === 'plane' ? 'ziehen = Abstand der Ebene ändern'
    : g.part === 'r' ? 'ziehen = Radius ändern'
    : g.part === 'end' ? 'ziehen = Höhe ändern'
    : 'ziehen = Seite verschieben';
  $('hint').textContent = text + saveWarning;
}
// Warnung, die auch die nächste Kern-Meldung überdauert
let notice = '';
function showNotice(text: string) { notice = text; showHint(text); }
const getById = (id: number) => features.find(f => f.id === id);
const getSel = () => selId === null ? undefined : getById(selId);

// Mitte einer Skizze in ihren Ebenenkoordinaten (Pfeile von Ziehen und Muster)
const sketchMid = (f: Extrude) => f.type === 'circle' ? [f.p.cx, f.p.cy] : f.type === 'rect' ? [f.p.x + f.p.w / 2, f.p.y + f.p.h / 2]
  : (c => [0, 1].map(k => c.reduce((a, p) => a + p[k], 0) / c.length))(contour(f.pts!, f.smooth));
// Halbe Ausdehnung längs X und Y der Skizze, von der Mitte aus (Muster-Pfeile sitzen knapp außerhalb)
const halfExt = (f: Extrude) => { const [cx, cy] = sketchMid(f); return f.type === 'circle' ? [f.p.r, f.p.ry ?? f.p.r] : f.type === 'rect' ? [Math.abs(f.p.w) / 2, Math.abs(f.p.h) / 2]
  : [0, 1].map(k => Math.max(...contour(f.pts!, f.smooth).map(p => Math.abs(p[k] - (k ? cy : cx))))); };
function shapeOf(f: Extrude) {
  const s = new THREE.Shape(), p = f.p;
  if (f.type === 'rect') {
    s.moveTo(p.x, p.y); s.lineTo(p.x + p.w, p.y); s.lineTo(p.x + p.w, p.y + p.h); s.lineTo(p.x, p.y + p.h); s.closePath();
  } else if (f.type === 'circle') s.absellipse(p.cx, p.cy, p.r, p.ry ?? p.r, 0, Math.PI * 2, false);
  else s.setFromPoints(contour(f.pts!, f.smooth).map(([x, y]) => new THREE.Vector2(x, y)));
  return s;
}

// Skizzen, Vorschau und Auswahlrahmen kommen aus Three.js; der eigentliche Körper aus dem Kern
function buildMesh(f: Extrude, kind: 'sketch' | 'preview' | 'outline' | 'add' | 'cut') {
  let g: THREE.BufferGeometry;
  if (f.ball && kind !== 'outline') g = new THREE.SphereGeometry(f.p.r, 48, 24).translate(f.p.cx, f.p.cy, 0); // beim Aufziehen und Ziehen als Kugel; ausgewählt bleibt der Umriss als Ring
  else if (Math.abs(f.d) < 1e-6) g = new THREE.ShapeGeometry(shapeOf(f), 64);
  else {
    g = new THREE.ExtrudeGeometry(shapeOf(f), { depth: Math.abs(f.d), bevelEnabled: false, curveSegments: 64 });
    if (f.d < 0) g.translate(0, 0, f.d);
  }
  const sel = marked(f.id);
  const mat = new THREE.MeshStandardMaterial({
    color: kind === 'add' ? 0x4cd964 : kind === 'cut' ? 0xff4d4d : sel ? 0xff9a3c : 0x4da3ff, transparent: true,
    opacity: kind === 'outline' ? 0 : kind === 'add' || kind === 'cut' ? 0.3 : 0.4, depthWrite: false, depthTest: kind !== 'cut',
    side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  const mesh = new THREE.Mesh(g, mat);
  const eg = new THREE.EdgesGeometry(g, 20), edges = fatLine(eg.attributes.position.array, { color: sel ? 0xffa64d : 0x4da3ff, depthTest: kind !== 'outline' });
  eg.dispose();
  mesh.add(edges);
  if (kind !== 'sketch') mesh.raycast = () => {};
  mesh.matrixAutoUpdate = false;
  mesh.matrix.makeBasis(V(f.u), V(f.v), V(f.n)).setPosition(V(f.o));
  mesh.userData.id = f.id;
  return mesh;
}

function bodyMesh(m: BodyMesh) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.vertices, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3));
  g.setIndex(new THREE.BufferAttribute(m.triangles, 1));
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
    color: 0xc9ced6, roughness: 0.6, metalness: 0.1, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
  }));
  const eg = new THREE.BufferGeometry();
  eg.setAttribute('position', new THREE.BufferAttribute(m.lines, 3));
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.add(new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }))); // unsichtbar, zum Anklicken
  const fat = new LineSegments2(new LineSegmentsGeometry().setPositions(m.lines), new LineMaterial({ color: sk().edge, linewidth: 1.6 }));
  fat.raycast = () => {};
  mesh.add(fat);
  // Hervorheben beim Überfahren: teilen sich die Puffer des Körpers, zeigen per drawRange nur eine Fläche bzw. Kante
  const hf = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({
    color: 0xff9a3c, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  hf.geometry.setAttribute('position', g.attributes.position); hf.geometry.setIndex(g.index);
  const he = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xff9a3c, depthTest: false }));
  he.geometry.setAttribute('position', eg.attributes.position);
  for (const o of [hf, he]) { o.visible = false; o.raycast = () => {}; o.renderOrder = 3; mesh.add(o); }
  // Schnittfläche: im Schnitt sieht man durch die Öffnung auf die Innenseiten; einfarbig wirken sie wie eine gefüllte Fläche
  const cap = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xd9822b, side: THREE.BackSide }));
  cap.raycast = () => {}; cap.visible = false; mesh.add(cap);
  Object.assign(mesh.userData, { body: m.body, faces: m.faces, edges: m.edges, hf, he, fat, cap });
  return mesh;
}

// Markierte Kante: die ganze B-Rep-Kante in eigener Farbe, bis sie abgewählt wird; ohne Treffer der Punkt wie bei einer Rundung
function edgeLine(a: { at: Vec }) {
  let best: { pos: ArrayLike<number>; r: number[]; dist: number } | null = null;
  const at = V(a.at), seg = new THREE.Line3(), q = new THREE.Vector3();
  for (const mesh of bodyGroup.children) {
    const pos = (mesh.children[0] as THREE.LineSegments).geometry.attributes.position.array, gr: Int32Array = mesh.userData.edges;
    for (let k = 0; k < gr.length; k += 2) for (let i = gr[k]; i < gr[k] + gr[k + 1]; i += 2) {
      seg.start.fromArray(pos, i * 3); seg.end.fromArray(pos, i * 3 + 3);
      const dist = seg.closestPointToPoint(at, true, q).distanceTo(at);
      if (dist < 0.05 && (!best || dist < best.dist)) best = { pos, r: [gr[k], gr[k + 1]], dist };
    }
  }
  if (!best) return edgeMarker(a);
  const pts = Array.prototype.slice.call(best.pos, best.r[0] * 3, (best.r[0] + best.r[1]) * 3);
  const l = new LineSegments2(new LineSegmentsGeometry().setPositions(pts), new LineMaterial({ color: 0x29b6f6, linewidth: 3, depthTest: false }));
  l.raycast = () => {}; l.renderOrder = 3;
  return l;
}
// Ausgewählte Rundung/Fase: Punkt auf der ursprünglichen Kante
function edgeMarker(f: { at: Vec }) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.8, 16, 8), new THREE.MeshBasicMaterial({ color: 0xff9a3c, depthTest: false }));
  m.position.fromArray(f.at);
  m.raycast = () => {};
  return m;
}

function disposeGroup(gr: THREE.Object3D) {
  gr.traverse((o: any) => { o.geometry?.dispose(); o.material?.dispose(); });
  gr.clear();
}
// ---------- Kern (Web Worker) ----------
// Höchstens eine Berechnung gleichzeitig; Änderungen während des Rechnens werden zur nächsten zusammengefasst
const worker = new Worker(new URL('./kernel.worker.ts', import.meta.url), { type: 'module' });
const send = (m: ToWorker) => worker.postMessage(m);
// Export erst, wenn nichts mehr wartet: sonst überholt er die laufende Berechnung und die Datei hat die letzte Änderung nicht (A4)
let waitExport: ToWorker | null = null;
const sendExport = (m: ToWorker) => { if (!busy && !pending) return exportNow(m); waitExport = m; showNotice('Export wartet, bis fertig gerechnet ist …'); };
// Rote Schritte oder zurückgespult: die Datei sähe fertig aus, ist es aber nicht → nachfragen (A21). force = schon bestätigt
function exportNow(m: ToWorker) {
  const bad = [...problems].filter(([, p]) => p.bad).map(([id]) => `#${id}`);
  const why = [bad.length ? `Schritt ${bad.join(', ')} ist fehlgeschlagen und fehlt im Teil.` : '', roll !== null ? 'Das Modell ist zurückgespult, spätere Schritte fehlen.' : ''].filter(Boolean).join(' ');
  if (m.type === 'export' && !m.force && why && !confirm(`${why} Trotzdem exportieren?`)) return;
  send(m.type === 'export' ? { ...m, skip: hiddenBodies() } : m);
}
const hiddenBodies = () => bodyIds.filter(b => meta[b]?.hidden); // ausgeblendete Körper: nicht in Export und Zeichnung
let busy = false, pending = false;
let pathPreview: Sweep | null = null; // Zug, dessen Pfad gerade gezeichnet wird: wird zur Vorschau mitberechnet
let sentKey = ''; // zuletzt gerechnete Schritte: Auswahl, Ansicht, Baum ändern nichts am Körper
function requestBuild() {
  if (!ready || busy) { pending = true; return; }
  pending = false;
  const fs = pathPreview ? [...live(), pathPreview] : live(), key = JSON.stringify(fs);
  if (key === sentKey) return applyDisplay(); // sonst vernetzt der Kern bei jedem Klick den ganzen Körper neu (Sieb: ~1 s); Hervorhebung trotzdem nachziehen
  busy = true; sentKey = key;
  send({ type: 'build', features: fs });
}
worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
  if (data.type === 'ready') { ready = true; setTool(tool); requestBuild(); }
  else if (data.type === 'error') $('hint').textContent = 'CAD-Kern konnte nicht geladen werden: ' + data.message;
  else if (data.type === 'built') {
    measurePtsCache = null;
    if (!data.meshes.length) sentKey = ''; // gescheitert oder leer: nächster Anlass rechnet wieder
    disposeGroup(bodyGroup);
    for (const m of data.meshes) bodyGroup.add(bodyMesh(m));
    bodyGroup.updateMatrixWorld(true);
    fitGrid();
    bodyIds = data.meshes.map(m => m.body);
    bodyVol = Object.fromEntries(data.meshes.map(m => [m.body, m.volume]));
    if (selBody !== null && !bodyIds.includes(selBody)) { selBody = null; renderPanel(); }
    if (gizmo.object) attachGizmo(gizmo.mode as 'translate' | 'rotate'); // Griffe an die neue Lage setzen
    applyDisplay();
    bodyTotal = data.volume ? { v: data.volume, a: data.area } : null;
    problems = new Map(data.unsure.map(id => [id, { bad: false, why: 'Bezug nur unsicher wiedergefunden – bitte prüfen' }]));
    for (const [id, why] of data.errors) problems.set(id, { bad: true, why });
    confirms = new Map(data.confirm);
    if (selId !== null && confirms.has(selId) !== !!panel.querySelector('.confirm')) renderPanel(); // Knopf ein-/ausblenden
    renderTree();
    showHint(data.errors.length ? data.errors.map(([id, why]) => `Schritt #${id}: ${why}`).join(' · ') : notice || (poly?.path !== undefined ? pathHint() : HINTS[tool]));
    if (!data.fixes.length || pending) notice = ''; // folgt noch ein Lauf mit nachgetragenen Bezügen, Meldung bis dahin stehen lassen
    busy = false;
    // Vom Kern nachgetragene Bezüge und mitgewanderte Lagen übernehmen (kein Rückgängig-Schritt, ergibt sich aus dem Modell).
    // Liegt schon eine neuere Änderung an, verwerfen: der nächste Lauf rechnet sie neu.
    // shortcut: danach rechnet der Kern einmal mehr (ohne neue Korrekturen); erst bei langsamen Modellen spürbar → Netz direkt behalten
    if (data.fixes.length && !pending) {
      for (const [id, p] of data.fixes) { const f = features.find(g => g.id === id); if (f) Object.assign(f, p); }
      if (data.fixes.some(([id, p]) => id === selId && 'd' in p)) renderPanel(); // neu gerechnete Tiefe (durch alles) im Feld zeigen
      rebuild(); save();
    } else if (pending) requestBuild();
    if (!busy && !pending && waitExport) { const m = waitExport; waitExport = null; exportNow(m); }
  } else if (data.type === 'notice') showNotice(data.text);
  else if (data.type === 'sheet') showSheet(data);
  else if (data.type === 'projected') projected(data.lines);
  else if (data.type === 'maxEdge') { // größtes machbares Maß übernehmen (I2), Strg+Z holt das alte zurück
    const f = getById(data.id);
    if (data.r && f && isEdgeOp(f)) { pushHistory(); f.r = data.r; refresh(); showNotice(`Geht bis ${len(data.r)} – übernommen (Strg+Z = zurück)`); }
    else showNotice('Auch mit sehr kleinem Maß nicht machbar – Kante oder Nachbarschritte prüfen');
  }
  else if (data.invalid?.length) { if (confirm(`Körper ${data.invalid.map(b => `#${b}`).join(', ')} ist ungültig, die Datei kann Löcher haben und sich nicht fertigen lassen. Trotzdem exportieren?`)) sendExport({ type: 'export', format: data.format, force: true }); }
  else if (data.blob && data.format === 'dxf') data.blob.text().then(t => download('zeichnung.dxf', new Blob([svgToDXF(t)], { type: 'application/dxf' })));
  else if (data.blob && data.format === 'svg' && printNext) { printNext = false; data.blob.text().then(printSVG); }
  else if (data.blob) download(data.format === 'svg' ? 'zeichnung.svg' : `modell.${data.format}`, data.blob);
  else alert(data.error ? `Export fehlgeschlagen: ${data.error}` : 'Noch kein Körper vorhanden.');
};

function rebuild() {
  syncRegions(features); // Bereiche übernehmen geänderte frühere Skizzen, bevor gerechnet und gezeichnet wird
  requestBuild();
  syncRefs();
  disposeGroup(group);
  const L = live(), users = sketchUsers(L);
  L.forEach((f, i) => {
    if (f.type === 'plane' && !f.hidden) return void group.add(planeMesh(f));
    const u = users.get(f.id); // schon zu einer Form verbraucht: nur zeigen, wenn sie oder die Form markiert ist
    if (u && !marked(f.id) && !u.some(marked) && drag?.f !== f) return;
    if (f.type === 'import' || f.hidden) return;
    const M = moveMatrix(movesAfter(L, i));
    if (f.type === 'pattern') { // Kopien flacher Skizzen zeigen (Körper-Kopien rechnet der Kern), ausgewählt als Umriss; Klick wählt das Muster
      const on = marked(f.id);
      for (const src of f.src.map(id => L.find(g => g.id === id))) {
        if (!src || !isExtrude(src) || src.hidden || noFace(src) || !isFlat(src) && !on) continue;
        for (const P of patternCopies(f)) {
          const o = buildMesh(P.copy(src, f.id), isFlat(src) ? 'sketch' : 'outline');
          delete o.userData.id; o.userData.pat = f.id; o.userData.src = src.id; o.userData.key = P.key;
          o.matrix.premultiply(M); // buildMesh setzt die Lage schon in die Matrix
          group.add(o);
        }
      }
      return;
    }
    const o =f.type === 'sweep' ? (f.id === selId ? pathLine(f) : null)
      : !isExtrude(f) ? ('at' in f && (f.id === selId || multi.has(f.id)) ? edgeMarker(f) : null)
      : noFace(f) ? auxLine(f)
      : isFlat(f) ? buildMesh(f, 'sketch')
      : drag?.kind === 'push' && drag.started && (drag.f === f || drag.more?.some((o: { f: Feature }) => o.f === f)) ? buildMesh(f, isCut(f) ? 'cut' : 'add')
      : marked(f.id) ? buildMesh(f, 'outline') : null;
    if (!o) return;
    if (o.matrixAutoUpdate) o.updateMatrix();
    o.matrixAutoUpdate = false;
    o.matrix.premultiply(M);
    group.add(o);
  });
  for (const a of edgeSel) group.add(edgeLine(a));
  group.updateMatrixWorld(true);
  disposeGroup(handles);
  const s = getSel();
  // Punkte einer Vieleck-Skizze bzw. des Pfads eines Zugs zum Ziehen (Pfadpunkt 0 hängt am Profil und bleibt)
  const k = s && (isExtrude(s) && (s.type === 'poly' || s.type === 'line') || s.type === 'sweep') && !movesAfter(features, features.indexOf(s)).length ? s as Extrude | Sweep : null;
  if (k) k.pts!.forEach(([x, y], i) => {
    if (k.type === 'sweep' && i === 0) return;
    const on = corner?.id === k.id && corner.i === i; // angeklickte Ecke (F1)
    const m = new THREE.Mesh(new THREE.SphereGeometry((on ? 7 : 5) * pxSize(), 12, 6), new THREE.MeshBasicMaterial({ color: on ? 0xff9a3c : 0xffd2a8, depthTest: false }));
    m.position.copy(V(k.o).addScaledVector(V(k.u), x).addScaledVector(V(k.v), y));
    m.renderOrder = 1;
    m.userData.i = i;
    handles.add(m);
  });
  // ⇕-Pfeil über der Mitte der ausgewählten Skizze bzw. ihrer Deckfläche: ziehen = hoch oder hinein (M2)
  const ps = s?.type === 'pattern' ? getById(s.src[0]) : s; // Muster ausgewählt: Pfeil an der Quelle, alle Kopien folgen
  if (ps && isExtrude(ps) && !noFace(ps) && !ps.rev && !ps.hidden) {
    const [cx, cy] = sketchMid(ps), r = pxSize(), M = moveMatrix(movesAfter(live(), live().indexOf(ps)));
    for (const k of [1, -1]) {
      const m = new THREE.Mesh(new THREE.ConeGeometry(6 * r, 12 * r, 16), new THREE.MeshBasicMaterial({ color: 0x4d8dff, depthTest: false }));
      m.position.copy(V(ps.o).addScaledVector(V(ps.u), cx).addScaledVector(V(ps.v), cy).addScaledVector(V(ps.n), ps.d + (k > 0 ? 30 : 17) * r));
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), V(ps.n).multiplyScalar(k));
      m.applyMatrix4(M); m.renderOrder = 1; m.userData.push = ps.id;
      m.userData.a = V(ps.o).addScaledVector(V(ps.u), cx).addScaledVector(V(ps.v), cy).addScaledVector(V(ps.n), ps.d).applyMatrix4(M);
      handles.add(m);
    }
  }
  // Muster: Pfeil je Richtung am letzten Exemplar, ziehen = Abstand (T6.6)
  const src = s?.type === 'pattern' ? getById(s.src[0]) : undefined;
  if (s?.type === 'pattern' && !s.rot && !s.mir && src && isExtrude(src)) for (const k of ['a', 'b'] as const) {
    const d = s[k];
    if (!d || d.n < 2) continue;
    const c = sketchMid(src);
    const dir = V(d.ax).multiplyScalar(Math.sign(d.d) || 1), r = pxSize();
    const m = new THREE.Mesh(new THREE.ConeGeometry(6 * r, 16 * r, 16), new THREE.MeshBasicMaterial({ color: 0xff9a3c, depthTest: false }));
    m.position.copy(V(src.o).addScaledVector(V(src.u), c[0]).addScaledVector(V(src.v), c[1]).addScaledVector(V(d.ax), d.d * (d.n - 1)).addScaledVector(dir, 22 * r));
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    const Ms = moveMatrix(movesAfter(live(), live().indexOf(s)));
    m.applyMatrix4(Ms); m.userData.a = m.position.clone().addScaledVector(dir.clone().transformDirection(Ms), -22 * r); // Körper später verschoben/gedreht: Pfeil geht mit
    m.renderOrder = 1;
    m.userData.pk = k;
    handles.add(m);
  }
  // Neue Muster-Richtung direkt am Modell (M3): Skizze im Muster-Werkzeug = 4 Pfeile (±X, ±Y der Skizze), Muster mit einer Richtung = 2 Pfeile quer
  const fresh = s && isExtrude(s) && !noFace(s) && patView?.mode === 'lin' && patView.key === `s${s.id}` ? s : null;
  const one = s?.type === 'pattern' && !s.rot && !s.mir && (!s.b || s.b.n < 2) && src && isExtrude(src) ? s : null;
  const base = fresh ?? (one ? src as Extrude : null);
  if (base) {
    const [cx, cy] = sketchMid(base), [hu, hv] = halfExt(base), r = pxSize(), M = moveMatrix(movesAfter(live(), live().indexOf(fresh ?? one!)));
    const dirs: [Vec, number][] = one ? [[crossDir(one), 0], [crossDir(one).map(x => -x) as Vec, 0]] : [[base.u, hu], [base.u.map(x => -x) as Vec, hu], [base.v, hv], [base.v.map(x => -x) as Vec, hv]];
    for (const [ax, h] of dirs) {
      const off = one ? Math.abs(V(ax).dot(V(base.u))) * hu + Math.abs(V(ax).dot(V(base.v))) * hv : h;
      const m = new THREE.Mesh(new THREE.ConeGeometry(6 * r, 16 * r, 16), new THREE.MeshBasicMaterial({ color: 0xff9a3c, depthTest: false }));
      m.position.copy(V(base.o).addScaledVector(V(base.u), cx).addScaledVector(V(base.v), cy).addScaledVector(V(base.n), base.d).addScaledVector(V(ax), off + 18 * r));
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), V(ax));
      m.applyMatrix4(M); m.renderOrder = 1; m.userData.pnew = ax;
      m.userData.a = V(base.o).addScaledVector(V(base.u), cx).addScaledVector(V(base.v), cy).addScaledVector(V(base.n), base.d).addScaledVector(V(ax), off).applyMatrix4(M);
      handles.add(m);
    }
  }
  // ⇔-Pfeil an der markierten Kante bzw. Rundung/Fase: in den Körper = runden, raus = fasen, durch 0 = Art wechselt
  const ea = edgeArrowAt();
  if (ea) for (const k of [1, -1]) {
    const r = pxSize(), m = new THREE.Mesh(new THREE.ConeGeometry(6 * r, 11 * r, 16), new THREE.MeshBasicMaterial({ color: 0x4d8dff, depthTest: false }));
    m.position.copy(ea.P).addScaledVector(ea.out, k * 7 * r);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), ea.out.clone().multiplyScalar(k));
    m.renderOrder = 1; m.userData.edgeArrow = true; m.userData.a = ea.P.clone();
    handles.add(m);
  }
  const px = pxSize();
  for (const m of handles.children) Object.assign(m.userData, { px0: px, p0: m.position.clone(), a: m.userData.a ?? m.position.clone(), k: 1 });
  handles.updateMatrixWorld(true);
  buildDims();
}
// Griffe behalten beim Zoomen ihre Größe auf dem Bildschirm (sonst riesig nach dem Hineinzoomen): um ihren Ankerpunkt skalieren
function scaleHandles() {
  const px = pxSize();
  for (const m of handles.children) {
    const u = m.userData, k = px / u.px0;
    if (!u.p0 || Math.abs(k - u.k) < 1e-3) continue;
    u.k = k; m.scale.setScalar(k); m.position.copy(u.a).addScaledVector(u.p0.clone().sub(u.a), k); m.updateMatrixWorld(true);
  }
}
// Trimmen (Klick) bzw. Verlängern (Shift+Klick) der offenen Hilfslinie unter der Maus; Schnitte mit allen Linien der Ebene
function trimAt(e: PointerEvent) {
  if (!e.shiftKey) {
    const t = trimTarget();
    if (!t) return showHint('Hier liegt keine Skizzenlinie, die sich trimmen lässt (Ellipse und Spline gehen nicht, nur flache Skizzen)');
    pushHistory();
    ({ features, nextId } = trimFeatures(features, t, nextId));
    clearSel(); disposeGroup(preview); refresh();
    const now = getById(t.f.id);
    if (now && isExtrude(now) && now.type === 'poly' && !now.open && !now.aux) showNotice('Umriss geschlossen: Die Fläche lässt sich jetzt hochziehen');
    return;
  }
  const f = auxPick !== null ? getById(auxPick) : undefined;
  if (!f || !isExtrude(f) || !f.open) return showHint('Nur offene Hilfslinien lassen sich trimmen und verlängern');
  const p = planeHit(f);
  if (!p) return;
  const q = toLocal(f, p), pts = f.pts!, segs = snapSegs(f).map(s => s.map(x => toLocal(f, V(x))));
  const end = Math.hypot(q[0] - pts[0][0], q[1] - pts[0][1]) < Math.hypot(q[0] - pts.at(-1)![0], q[1] - pts.at(-1)![1]) ? 0 : 1;
  const out = extendOpen(pts, end, segs);
  if (!out) return showHint('In Verlängerung liegt keine Linie');
  pushHistory(); f.pts = out; delete f.src; refresh(); // von Hand geändert: wandert nicht mehr mit
}
// Stück unter der Maus: nächste flache Skizze innerhalb von 8 Pixeln
function trimTarget() {
  const fs = live().filter((f): f is Extrude => isExtrude(f) && !f.hidden && isFlat(f) && !f.and);
  let best: Piece | null = null;
  for (const f of fs) {
    const q = planeHit(f), p = q && pieceAt(f, fs, toLocal(f, q));
    if (p && p.dist < 8 * pxSize() && (!best || p.dist < best.dist)) best = p;
  }
  return best;
}
function showTrim() {
  disposeGroup(preview);
  const t = trimTarget();
  if (!t) return;
  const pts = piecePoints(t).map(([x, y]) => V(t.f.o).addScaledVector(V(t.f.u), x).addScaledVector(V(t.f.v), y));
  preview.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xff5a5a, depthTest: false })));
}
// Kanten des Körpers unter dem Flächenraster als Hilfslinien in dessen Ebene legen (je Kante eine Linie, deckungsgleiche nur einmal).
// Der Kern projiziert aus dem B-Rep (Kreise exakt) und liefert je Kante einen Bezug, über den die Linie mit dem Körper mitwandert (T5.5)
let projectFor: { pl: Frame; body: number } | null = null;
function projectEdges() {
  if (!workHit || workHit.body === undefined) return showHint('Erst mit Doppelklick oder Leertaste ein Raster auf eine Fläche legen, dann P');
  projectFor = { pl: planeFor(workHit), body: workHit.body };
  send({ type: 'project', ...projectFor });
}
function projected(lines: { pts: number[][]; closed: boolean; src: EdgeRef | null }[]) {
  const at = projectFor;
  projectFor = null;
  if (!at) return;
  if (!lines.length) return showHint('Keine Kanten zu projizieren');
  const out = lines.map((l, i) => ({ id: nextId + i, ...structuredClone(at.pl), type: 'poly', p: {}, pts: l.pts, d: 0, onFace: true, aux: true,
    ...!l.closed && { open: true }, ...l.src && { src: l.src }, body: at.body, name: 'Projektion' }) as Extrude);
  pushHistory(); nextId += out.length; add(...out); refresh();
  const fixed = lines.filter(l => !l.src).length;
  showNotice(`${out.length} Kanten als Hilfslinien projiziert${fixed ? ` · ${fixed} ohne eindeutigen Bezug, bleiben fest` : ''}`);
}
// Dicke Linie aus Paaren von Punkten (x, y, z, x, y, z, …); nimmt keine Klicks an
function fatLine(pos: ArrayLike<number>, opts: ConstructorParameters<typeof LineMaterial>[0]) {
  const l = new LineSegments2(new LineSegmentsGeometry().setPositions(pos as number[]), new LineMaterial({ linewidth: 2, depthTest: false, ...opts }));
  l.raycast = () => {};
  l.renderOrder = 1;
  return l;
}
const pairsOf = (pts: THREE.Vector3[]) => pts.slice(1).flatMap((p, i) => [...pts[i].toArray(), ...p.toArray()]);
// Hilfslinie gestrichelt in Neongrün, auch ausgewählt (nie Orange/Blau wie Skizzen; hebt sich von hellen Flächen und dunklem Grund ab), offene Skizzenlinie durchgezogen.
// Sichtbar ist die dicke Linie; die unsichtbare dünne bleibt zum Anklicken, userData.aux = ID
function auxLine(f: Extrude) {
  const pts = (f.pts ? contour(f.pts, f.smooth, !f.open) : shapeOf(f).getPoints(32).map(v => [v.x, v.y])).map(([x, y]) => V(f.o).addScaledVector(V(f.u), x).addScaledVector(V(f.v), y));
  if (!f.open) pts.push(pts[0]);
  const color = f.aux ? 0x7dff2e : f.id === selId ? 0xffa64d : 0x4da3ff, r = pxSize();
  const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ transparent: true, opacity: 0, depthTest: false, depthWrite: false }));
  const fat = fatLine(pairsOf(pts), { color, dashed: !!f.aux, dashSize: 9 * r, gapSize: 6 * r });
  if (f.aux) fat.computeLineDistances();
  l.add(fat);
  if (f.aux && f.open) for (const p of [pts[0], pts[pts.length - 1]]) { // Endpunkte immer sichtbar, nicht anklickbar
    const m = new THREE.Mesh(new THREE.SphereGeometry(5 * r, 12, 6), new THREE.MeshBasicMaterial({ color, depthTest: false }));
    m.position.copy(p);
    m.renderOrder = 2;
    m.raycast = () => {};
    l.add(m);
  }
  l.renderOrder = 1;
  l.userData.aux = f.id;
  return l;
}
// Pfad eines Zugs als Linie (nur wenn ausgewählt, zum Bearbeiten der Punkte)
function pathLine(f: Sweep) {
  const pts = outline(f.pts, !!f.closed).map(([x, y]) => V(f.o).addScaledVector(V(f.u), x).addScaledVector(V(f.v), y));
  if (f.closed) pts.push(pts[0]);
  const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xffd2a8, depthTest: false }));
  l.renderOrder = 1;
  return l;
}
// Bewegungen als Matrix: x' = R(q)·(x − c) + c + t, in Reihenfolge
function moveMatrix(moves: Move[]) {
  const M = new THREE.Matrix4();
  for (const m of moves) {
    const c = V(m.c);
    M.premultiply(new THREE.Matrix4().makeTranslation(c.clone().negate()))
      .premultiply(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().fromArray(m.q)))
      .premultiply(new THREE.Matrix4().makeScale(m.s ?? 1, m.s ?? 1, m.s ?? 1))
      .premultiply(new THREE.Matrix4().makeTranslation(c.add(V(m.t))));
  }
  return M;
}
// ---------- Abhängigkeiten: Löser (planegcs, WASM) einmal laden, danach synchron ----------
let gcs: GcsWrapper | null = null;
init_planegcs_module({ locateFile: () => gcsWasm }).then((m: any) => { gcs = new GcsWrapper(new m.GcsSystem()); },
  (e: unknown) => console.warn('Skizzen-Löser nicht geladen', e));
// Abhängigkeiten der Skizze f erfüllen, fixed bleiben stehen. false = widerspricht sich, f bleibt unverändert
function constrain(f: Extrude, fixed: number[]) {
  if (!f.cons?.length || !gcs) return true;
  const out = solveSketch(gcs, f.pts!, f.cons, fixed);
  if (out) f.pts = out;
  return !!out;
}

// Hilfsebene als halbdurchsichtiges Quadrat (60 mm), anklickbar zum Skizzieren und Verschieben
function planeMesh(f: RefPlane) {
  const sel = f.id === selId || multi.has(f.id), g = new THREE.PlaneGeometry(60, 60);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: sel ? 0xff9a3c : 0x8cc4ff, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false }));
  m.add(new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: sel ? 0xff9a3c : 0x8cc4ff })));
  m.children[0].raycast = () => {};
  m.matrixAutoUpdate = false;
  m.matrix.makeBasis(V(f.u), V(f.v), V(f.n)).setPosition(V(f.c).addScaledVector(V(f.n), f.off));
  m.userData.id = f.id;
  return m;
}

function refresh() { dropStale(features, params); rebuild(); renderPanel(); renderTree(); save(); }

// ---------- Feature-Baum: alle Schritte in Reihenfolge; anklicken = auswählen, ↑ = früher, ● = ein/aus ----------
const tree = $('tree');
let moreOpen = false; // „Mehr“ im Seitenfeld bleibt über Neuzeichnen hinweg offen
let bodyTotal: { v: number; a: number } | null = null; // Volumen und Oberfläche aller Körper, vom Kern gemeldet
// Schritte mit Problemen, vom Kern gemeldet: bad = nicht berechnet, sonst Bezug nur unsicher gefunden
let problems = new Map<number, { bad: boolean; why: string }>();
let confirms = new Map<number, Record<string, unknown>>(); // gelbe Schritte: Bezug auf das Gefundene, „Bezug übernehmen“ schreibt ihn ins Feature
let bodyIds: number[] = [], selBody: number | null = null; // vorhandene Körper (vom Kern) und der ausgewählte
let bodyVol: Record<number, number> = {}; // Volumen je Körper in mm³
const bodyName = (b: number) => meta[b]?.name || `Körper #${b}`;
// Masse in g aus Volumen (mm³) und Dichte (g/cm³); ohne Werkstoff leer
const massText = (b: number) => { const d = MATERIALS[meta[b]?.mat ?? '']; return d && bodyVol[b] ? ` · ${(bodyVol[b] / 1000 * d).toFixed(1)} g` : ''; };
function nameOf(f: Feature) {
  if (f.name) return f.name;
  if (f.type === 'import') return 'Import';
  if (f.type === 'shell') return 'Schale';
  if (f.type === 'split') return `${bodyName(f.body)} teilen`;
  if (f.type === 'drop') return `${bodyName(f.body)} löschen`;
  if (f.type === 'mesh') return `Referenz ${f.name}`;
  if (f.type === 'image') return `Bild ${f.name}`;
  if (f.type === 'loft') return 'Übergang';
  if (f.type === 'pattern') return f.mir ? 'Spiegeln' : f.rot ? `Kreis-Muster ${f.a.n}` : `Muster ${f.a.n}${f.b && f.b.n > 1 ? ` × ${f.b.n}` : ''}`;
  if (f.type === 'sweep') return f.sub ? 'Zug (abziehen)' : 'Zug entlang Pfad';
  if (f.type === 'offset') return 'Fläche versetzen';
  if (f.type === 'remove') return 'Fläche löschen';
  if (f.type === 'draft') return 'Schräge';
  if (f.type === 'plane') return 'Ebene';
  if (f.type === 'move') return `${bodyName(f.body)} ${f.s ? f.s < 0 ? 'spiegeln' : 'skalieren' : 'bewegen'}`;
  if (f.type === 'combine') return `#${f.a} ${{ fuse: '+', cut: '−', common: '∩' }[f.op]} #${f.b}`;
  if (f.type === 'text') return `Text „${f.text.length > 12 ? f.text.slice(0, 12) + '…' : f.text}“`;
  if (!isExtrude(f)) return f.type === 'fillet' ? 'Rundung' : 'Fase';
  if (f.aux) return f.pts ? 'Hilfslinie' : 'Konstruktion';
  if (f.type === 'line') return f.rib ? 'Rippe' : 'Linie';
  if (f.ball) return 'Kugel';
  if (f.rev) return f.sub ? 'Nut' : 'Drehkörper';
  if (isSlot(f)) return 'Langloch';
  if (Math.abs(f.d) < 1e-6) return 'Skizze';
  if (f.p.ry) return isCut(f) ? 'Tasche' : 'Ellipse';
  return isCut(f) ? (f.type === 'circle' ? 'Bohrung' : 'Tasche') : f.and ? 'Bereich' : f.smooth ? 'Spline' : { rect: 'Rechteck', circle: 'Kreis', poly: 'Profil' }[f.type];
}
function renderTree() {
  tree.innerHTML = '<button id="treeTgl" title="Baum ein-/ausklappen">▾</button>' + (bodyIds.length ? '<h3>Körper</h3>' + bodyIds.map(b =>
    `<div class="row${b === selBody ? ' on' : ''}${meta[b]?.hidden ? ' off' : ''}" data-b="${b}"><span></span>` +
    `<button data-a="eye" title="ein-/ausblenden">${meta[b]?.hidden ? '○' : '●'}</button></div>`).join('') : '') +
    `<h3>Schritte${bodyTotal ? ` · ${volText(bodyTotal.v)} · ${display.unit === 'in' ? areaText(bodyTotal.a) : `${(bodyTotal.a / 100).toFixed(1)} cm²`}` : ''}</h3>` + (roll !== null ? `<button class="rollEnd">⏭ zurückgespult – alle Schritte berechnen</button>` : '') + (features.map((f, i) =>
    `<div draggable="true" class="row${f.id === selId || multi.has(f.id) ? ' on' : ''}${f.hidden ? ' off' : ''}${roll !== null && i >= roll ? ' later' : ''}${problems.has(f.id) ? problems.get(f.id)!.bad ? ' bad' : ' unsure' : ''}" data-i="${i}" title="Doppelklick = umbenennen · ziehen = Reihenfolge ändern"><span></span>` +
    `<button data-a="roll" title="bis hier zurückspulen">⏮</button><button data-a="eye" title="ein-/ausschalten">${f.hidden ? '○' : '●'}</button></div>`).join('')
    || '<em>Noch keine Schritte</em>');
  tree.append(paramsEl);
  $('treeTgl').onclick = () => { const on = tree.classList.toggle('mini'); try { localStorage.setItem('openform-treeMini', on ? '1' : ''); } catch {} };
  tree.querySelector<HTMLButtonElement>('.rollEnd')?.addEventListener('click', () => { pushHistory(); roll = null; refresh(); });
  tree.querySelectorAll<HTMLElement>('.row[data-b]').forEach(row => {
    const b = +row.dataset.b!;
    row.querySelector('span')!.textContent = bodyName(b) + massText(b); // Name als Text, nicht als HTML
    row.onclick = ev => {
      if ((ev.target as HTMLElement).dataset.a === 'eye') { pushHistory(); (meta[b] ??= {}).hidden = !meta[b].hidden; refresh(); return applyDisplay(); }
      clearSel(); selBody = b; detachGizmo(); refresh();
    };
  });
  tree.querySelectorAll<HTMLElement>('.row[data-i]').forEach(row => {
    const i = +row.dataset.i!, f = features[i], span = row.querySelector('span')!;
    span.textContent = (problems.has(f.id) ? '⚠ ' : '') + (f.name ? `${f.name}` : `${nameOf(f)} #${f.id}`);
    if (problems.has(f.id)) span.title = problems.get(f.id)!.why; // Grund beim Überfahren
    span.ondblclick = () => { // umbenennen; leer = wieder Standardname
      span.contentEditable = 'true'; span.textContent = nameOf(f); span.focus(); getSelection()?.selectAllChildren(span);
      span.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); span.blur(); } };
      span.onblur = () => { const t = span.textContent!.trim(); delete f.name; if (t && t !== nameOf(f)) { pushHistory(); f.name = t; } refresh(); };
    };
    row.ondragstart = e => e.dataTransfer!.setData('text/plain', String(i));
    row.ondragover = e => e.preventDefault();
    row.ondrop = e => { // Schritt an diese Stelle verschieben
      e.preventDefault();
      const from = +e.dataTransfer!.getData('text/plain');
      if (from === i || isNaN(from)) return;
      pushHistory(); features.splice(i, 0, ...features.splice(from, 1)); refresh();
    };
  });
  tree.querySelectorAll<HTMLElement>('.row[data-i]').forEach(row => row.onclick = ev => {
    const i = +row.dataset.i!, f = features[i], a = (ev.target as HTMLElement).dataset.a;
    if ((ev.target as HTMLElement).isContentEditable) return;
    if (a === 'eye') { pushHistory(); f.hidden = !f.hidden; }
    else if (a === 'roll') { pushHistory(); roll = i + 1 >= features.length ? null : i + 1; }
    else if (ev.shiftKey || ev.ctrlKey) toggleSel(f.id);
    else { clearSel(); selId = f.id; detachGizmo(); }
    refresh();
  });
}

// ---------- Eingabe-Helfer ----------
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function setRay(e: PointerEvent) {
  const r = el.getBoundingClientRect();
  ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
  ray.setFromCamera(ndc, camera);
  if (isOrtho()) { // parallele Strahlen wie bei einer orthografischen Kamera (setFromCamera kennt nur die Perspektive dieses Objekts)
    ray.ray.origin.set(ndc.x, ndc.y, -1).unproject(camera);
    ray.ray.direction.set(0, 0, -1).transformDirection(camera.matrixWorld);
  }
}
// Treffer auf Fläche (Körper oder Skizze) und auf Körperkante. Flache Skizzen liegen auf Flächen und haben Vorrang;
// eine Kante zählt, wenn sie höchstens ein paar Pixel neben dem Mauszeiger und nicht hinter der Fläche liegt.
type Hit = { point: THREE.Vector3; n: THREE.Vector3; grip: Grip | null; free?: boolean; body?: number; tri?: number[]; pat?: number; patSrc?: number; skipAt?: { pat: number; key: string } | null }; // skipAt = getroffenes Muster-Exemplar (I4) // pat = Kopie aus diesem Muster, patSrc = ihre Quellskizze // tri = Dreiecke der B-Rep-Fläche [Anfang, Anzahl] im Index
type EdgeHit = { at: Vec; dir: Vec; body?: number };
let lastPick: { fh?: THREE.Intersection; eh?: THREE.Intersection } = {};
// Getroffene Fläche bzw. Kante orange hervorheben (ganze B-Rep-Fläche/Kante), Skizzen etwas kräftiger
let hoverSketch: THREE.Mesh | null = null;
const range = (groups: Int32Array, i: number) => { for (let k = 0; k < groups.length; k += 2) if (i >= groups[k] && i < groups[k] + groups[k + 1]) return [groups[k], groups[k + 1]]; };
function setHover(on: boolean) {
  for (const m of bodyGroup.children) m.userData.hf.visible = m.userData.he.visible = false;
  if (hoverSketch) { (hoverSketch.material as THREE.MeshStandardMaterial).opacity = 0.4; hoverSketch = null; }
  const { fh, eh } = lastPick;
  if (!on) return;
  if (eh) {
    const m = eh.object.parent!, r = m.userData.edges && range(m.userData.edges, eh.index!);
    if (r) { m.userData.he.geometry.setDrawRange(r[0], r[1]); m.userData.he.visible = true; }
  } else if (fh?.object.userData.hf) {
    const r = range(fh.object.userData.faces, fh.faceIndex! * 3);
    if (r) { fh.object.userData.hf.geometry.setDrawRange(r[0], r[1]); fh.object.userData.hf.visible = true; }
  } else if (fh?.object.userData.id) {
    hoverSketch = fh.object as THREE.Mesh;
    (hoverSketch.material as THREE.MeshStandardMaterial).opacity = 0.6;
  }
}
let auxPick: number | null = null;
let axisFor: number | null = null; // Skizze, deren Drehachse gerade per Kantenklick gewählt wird
let patPickBody: number | null = null; // Körper, für dessen Muster gerade ein Bezug angeklickt wird
let patPickFor: number | null = null, patRef: { ax: Vec; c: Vec; label: string } | null = null; // Bezug für Muster/Spiegeln
function pick(): { face: Hit | null; edge: EdgeHit | null } {
  const px = pxSize();
  ray.params.Line.threshold = 6 * px;
  const hs = ray.intersectObjects([...bodyGroup.children.filter(m => m.visible), ...group.children, ...[...refCache.values()].map(r => r.obj.children[0])], true); // Raycaster prüft Sichtbarkeit nicht
  auxPick = hs.find(h => h.object.userData.aux)?.object.userData.aux ?? null; // Hilfslinie unter der Maus (keine Körperkante)
  const faces = hs.filter(h => h.face);
  const areaOf = (h: THREE.Intersection) => { const g = getById(h.object.userData.id ?? h.object.userData.src); return g && isExtrude(g) ? sketchArea(g) : Infinity; };
  const fh = faces.filter(h => (h.object.userData.id || h.object.userData.pat) && h.distance < faces[0].distance + 0.05).sort((a, b) => areaOf(a) - areaOf(b))[0] ?? faces[0];
  // Beim Greifen schlägt eine flache Skizze unter der Maus die Kante: Bei flachem Blick liegt deren Fangbereich sonst über der Skizze, statt einer Bohrung entstand eine Fase
  const sf = features.find(f => f.id === fh?.object.userData.id), onSketch = tool === 'select' && !poly && !xfPick && axisFor === null && patPickFor === null && patPickBody === null && !!sf && isExtrude(sf) && isFlat(sf);
  const eh = onSketch ? undefined : hs.find(h => !h.face && !h.object.userData.aux);
  let face: Hit | null = null, edge: EdgeHit | null = null;
  lastPick = { fh, eh: eh && (!fh || eh.distance < fh.distance + 12 * px) ? eh : undefined };
  if (fh) {
    const n = fh.face!.normal.clone().transformDirection(fh.object.matrixWorld).normalize();
    const id = fh.object.userData.id, f = features.find(f => f.id === id);
    patHit = null;
    const grip: Grip | null = fh.object.userData.ref ? null : f && isExtrude(f) ? { f, part: 'end', k: 1 } : f?.type === 'plane' ? { f, part: 'plane', k: 0 } : ownerOf(live(), fh.point.toArray(), n.toArray(), 0.15, fh.object.userData.body) ?? patternGrip(fh.point.toArray(), n.toArray());
    const sk = f && isExtrude(f) ? f : null; // flache Skizze: deren Körper
    face = { point: fh.point.clone(), n, grip, body: sk ? sk.body : fh.object.userData.body, tri: fh.object.userData.faces && range(fh.object.userData.faces, fh.faceIndex! * 3), pat: fh.object.userData.pat, patSrc: fh.object.userData.src, skipAt: fh.object.userData.key ? { pat: fh.object.userData.pat, key: fh.object.userData.key } : patHit };
  }
  if (eh && (!fh || eh.distance < fh.distance + 12 * px)) {
    const pos = (eh.object as THREE.LineSegments).geometry.attributes.position as THREE.BufferAttribute;
    const a = new THREE.Vector3().fromBufferAttribute(pos, eh.index!), b = new THREE.Vector3().fromBufferAttribute(pos, eh.index! + 1);
    const at = new THREE.Line3(a, b).closestPointToPoint(eh.point, true, new THREE.Vector3()); // genau auf die Kante legen
    edge = { at: at.toArray() as Vec, dir: b.sub(a).normalize().toArray() as Vec, body: eh.object.parent?.userData.body };
  }
  return { face, edge };
}
// Fläche einer Muster-Kopie im Körper: zurück auf die Quelle schieben und dort suchen, damit Ziehen die Quelle (und alle Kopien) ändert
let patHit: { pat: number; key: string } | null = null; // Exemplar, das patternGrip zuletzt getroffen hat (für Alt+Klick = weglassen)
function patternGrip(P: number[], n: number[]): Grip | null {
  const L = live();
  patHit = null;
  for (const p of L) if (p.type === 'pattern' && !p.hidden)
    for (const C of patternCopies(p)) {
      const g = ownerOf(L.filter(f => p.src.includes(f.id)), C.back(P as Vec), C.backDir(n as Vec));
      if (g) { patHit = { pat: p.id, key: C.key }; return g; }
    }
  return null;
}
function planeHit(pl: Frame) {
  const P = new THREE.Plane().setFromNormalAndCoplanarPoint(V(pl.n), V(pl.o));
  return ray.ray.intersectPlane(P, new THREE.Vector3());
}
function toLocal(pl: Frame, p: THREE.Vector3) { const d = p.clone().sub(V(pl.o)); return [d.dot(V(pl.u)), d.dot(V(pl.v))]; }
const gridStep = () => (display.grid || autoStep(pxSize() / U())) * U(); // Rastergröße in mm; Auswahl unten links und Auto zählen in der Anzeigeeinheit (0 = Auto nach Zoom)
const pullStep = () => Math.min((U() > 1 ? 0.05 : 0.5) * U(), gridStep()); // Raster beim Ziehen von Höhe, Radius, Abstand
// Einheit nur für Anzeige und Eingabe; das Modell rechnet immer in mm
const U = () => display.unit === 'in' ? 25.4 : 1;
const uval = (mm: number) => +(mm / U()).toFixed(4);                             // Wert für Eingabefelder; 4 Stellen fangen nur Rechenrauschen ab
const fmt = (mm: number) => String(uval(mm));                                    // Zahl in der Anzeigeeinheit, ungerundet (5.75, nicht 5.8)
const len = (mm: number) => `${fmt(mm)} ${display.unit}`;                        // mit Einheit
const rough = (mm: number) => `≈ ${(mm / U()).toFixed(U() > 1 ? 4 : 2)} ${display.unit}`; // Länge aus dem Anzeige-Netz, nur angenähert
// Eingabe → mm; Zahl oder Ausdruck mit Parametern (F7), Fehler als Hinweis
const mmOf = (inp: HTMLInputElement) => {
  if (!inp.value.trim()) return NaN;
  try { return evalExpr(inp.value, varsIn(params, U())) * U(); } catch (e) { showNotice(e instanceof Error ? e.message : String(e)); return NaN; }
};
const snap = (x: number, e: PointerEvent, s = gridStep()) => e.shiftKey || !display.snap.grid ? x : Math.round(x / s) * s;
// Parameter s auf der Geraden P0 + s*D, der dem Mausstrahl am nächsten liegt
function lineParam(P0: THREE.Vector3, D: THREE.Vector3) {
  const R0 = ray.ray.origin, E = ray.ray.direction, w0 = P0.clone().sub(R0);
  const b = D.dot(E), d = D.dot(w0), e = E.dot(w0), den = 1 - b * b;
  return Math.abs(den) < 1e-6 ? null : (b * e - d) / den;
}
const hud = $('hud');
function showHud(e: PointerEvent, text: string) { hud.style.display = 'block'; hud.style.left = e.clientX + 16 + 'px'; hud.style.top = e.clientY + 16 + 'px'; hud.textContent = text; }

// Richtung von der Kante ins Freie: Summe der Normalen der beiden angrenzenden Flächen (stimmt auch an Innenecken)
// Wo der Kanten-Pfeil sitzt: markierte Kante (noch ohne Rundung) oder ausgewählte Rundung/Fase. Nach dem Runden liegt der
// Kantenpunkt nicht mehr am Körper, dann zeigt der Pfeil quer zur Kante zum Betrachter hin
function edgeArrowAt() {
  const s = getSel(), a = s && isEdgeOp(s) ? s : edgeSel[0];
  if (!a) return null;
  const P = V(a.at), view = camera.position.clone().sub(P).normalize();
  const op = s && isEdgeOp(s) ? s : null;
  return { a, op, P, out: (op ? nearestNormal(P, op.body) : edgeOutward(P)) || V(a.dir).cross(view).cross(V(a.dir)).normalize() };
}
function edgeOutward(at: THREE.Vector3): THREE.Vector3 | null {
  const tri = new THREE.Triangle(), q = new THREE.Vector3(), n = new THREE.Vector3(), normals: THREE.Vector3[] = [];
  for (const mesh of bodyGroup.children as THREE.Mesh[]) {
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute, idx = mesh.geometry.index!;
    for (let i = 0; i < idx.count && normals.length < 2; i += 3) {
      tri.setFromAttributeAndIndices(pos, idx.getX(i), idx.getX(i + 1), idx.getX(i + 2));
      if (tri.closestPointToPoint(at, q).distanceTo(at) > 0.05) continue;
      tri.getNormal(n);
      if (!normals.some(m => m.dot(n) > 0.99)) normals.push(n.clone());
    }
  }
  return normals.length === 2 ? normals[0].add(normals[1]).normalize() : null;
}
// Nach dem Runden/Fasen gibt es die Kante nicht mehr: Normale der nächsten Fläche zeigt ebenso ins Freie (konvex wie konkav)
function nearestNormal(at: THREE.Vector3, body?: number): THREE.Vector3 | null {
  const tri = new THREE.Triangle(), q = new THREE.Vector3(), n = new THREE.Vector3();
  let best = Infinity;
  for (const mesh of bodyGroup.children as THREE.Mesh[]) {
    if (body !== undefined && mesh.userData.body !== body) continue;
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute, idx = mesh.geometry.index!;
    for (let i = 0; i < idx.count; i += 3) {
      tri.setFromAttributeAndIndices(pos, idx.getX(i), idx.getX(i + 1), idx.getX(i + 2));
      const d = tri.closestPointToPoint(at, q).distanceTo(at);
      if (d < best) { best = d; tri.getNormal(n); }
    }
  }
  return best < Infinity ? n : null;
}
// Kantenzug mit Vorzeichen: Achse in der Bildebene, die ins Freie zeigt; Wert = v0 − Weg entlang der Achse (in den Körper = +)
function edgeStart(d: any) {
  const view = camera.position.clone().sub(d.P0).normalize(), dir = V(d.f ? d.f.dir : d.edge.dir);
  const out = (d.f ? nearestNormal(d.P0, d.f.body) : edgeOutward(d.P0)) ?? dir.clone().cross(view).cross(dir);
  let ax = out.clone().addScaledVector(view, -out.dot(view));
  if (ax.length() < 0.2 * out.length()) ax = dir.clone().cross(view).cross(dir); // Achse zeigt zum Betrachter: quer zur Kante nehmen
  d.ax = ax.normalize(); d.s0 = edgeS(d); d.v0 = d.f ? (d.f.type === 'fillet' ? d.f.r : -d.f.r) : 0;
}
const edgeS = (d: any) => ray.ray.closestPointToPoint(d.P0, new THREE.Vector3()).sub(d.P0).dot(d.ax);

// Wie tief der Körper unter der Mitte einer Skizze reicht (entlang −n): fernster Treffer im Anzeigenetz, null = nichts darunter (I5)
const depthRay = new THREE.Raycaster();
function bodyDepth(f: Extrude) {
  const M = moveMatrix(movesAfter(live(), live().findIndex(g => g.id === f.id))), [cx, cy] = sketchMid(f), n = V(f.n).transformDirection(M);
  const P = V(f.o).addScaledVector(V(f.u), cx).addScaledVector(V(f.v), cy).applyMatrix4(M).addScaledVector(n, 0.01);
  depthRay.set(P, n.clone().negate());
  const hs = depthRay.intersectObjects(bodyGroup.children.filter(m => m.userData.body === bodyOf(f)), false);
  return hs.length ? Math.max(...hs.map(h => h.distance)) - 0.01 : null;
}
// Höhen aller ebenen Körperflächen parallel zur Skizze, gemessen entlang ihrer Normalen ab der Skizzenebene (I6: beim Ziehen daran einrasten)
function faceLevels(f: Extrude) {
  const M = moveMatrix(movesAfter(live(), live().findIndex(g => g.id === f.id))), n = V(f.n).transformDirection(M), o = V(f.o).applyMatrix4(M);
  const out = new Set<number>(), p = new THREE.Vector3(), q = new THREE.Vector3();
  for (const m of bodyGroup.children as THREE.Mesh[]) {
    const P = m.geometry.attributes.position, N = m.geometry.attributes.normal;
    for (let i = 0; i < P.count; i++) if (Math.abs(q.fromBufferAttribute(N, i).dot(n)) > 0.999) out.add(Math.round(p.fromBufferAttribute(P, i).sub(o).dot(n) * 1000) / 1000);
  }
  return [...out];
}
// Größe eines Bildschirmpixels in mm auf Höhe des Drehpunkts
const pxSize = () => 2 * camera.position.distanceTo(controls.target) * Math.tan(camera.fov * Math.PI / 360) / el.clientHeight;
// Ziel einer neuen Skizze: angeklickte Fläche, sonst das Flächenraster, sonst der Boden
// Das Raster wirkt innerhalb der Fläche wie eine echte Ebene: trifft der Strahl es vor der Fläche darunter (Blick in eine
// Bohrung), gilt das Raster. shortcut: „innerhalb“ = Rechteck um die Rastpunkte der Fläche, bei L-förmigen Flächen zu groß
const sketchOn = (hit: Hit | null) => {
  const h = isRound(hit) ? null : hit;
  if (!h || !workHit || !workPts.length) return h ?? workHit;
  const pl = planeFor(workHit), q = planeHit(pl), o = ray.ray.origin;
  if (!q || q.distanceTo(o) >= h.point.distanceTo(o) - 1e-3) return h;
  const loc = workPts.map(w => toLocal(pl, V(w.p))), x = toLocal(pl, q);
  return [0, 1].every(k => x[k] >= Math.min(...loc.map(l => l[k])) - 1e-6 && x[k] <= Math.max(...loc.map(l => l[k])) + 1e-6) ? workHit : h;
};
// Liegt die neue Skizze auf einem Körper? Nicht auf einer Ebene am Ursprung, einer Hilfsebene oder einer flachen Skizze, die selbst frei liegt
const onBody = (t: Hit | null) => {
  const g = t?.grip?.f;
  return !!t && t.grip?.part !== 'plane' && !t.free && !(g && isExtrude(g) && isFlat(g) && !g.onFace);
};
const gridAllowed = () => !display.render && !display.section; // Raster schiene durch die Schnittfläche
// Ebene Körperflächen in dieser Ebene als Rechteck in deren Koordinaten; null = keine (Ebene am Ursprung, Hilfsebene, runde Fläche)
function faceBounds(pl: Frame) {
  let out: number[][] | null = null;
  for (const m of bodyGroup.children as THREE.Mesh[]) {
    if (!m.visible || !m.userData.faces) continue;
    const b = coplanarBounds(m.geometry.attributes.position.array, m.geometry.index!.array, m.geometry.attributes.normal.array, m.userData.faces, pl);
    if (b) out = out ? [[Math.min(out[0][0], b[0][0]), Math.min(out[0][1], b[0][1])], [Math.max(out[1][0], b[1][0]), Math.max(out[1][1], b[1][1])]] : b;
  }
  return out;
}
// Linien von der Mitte aus bis genau an den Rand der Fläche (xz-Ebene der Gruppe); Rand immer dabei
function faceLines(b: number[][], step: number, color: number, opacity: number, from = 0) {
  const pos: number[] = [];
  for (const k of [0, 1]) {
    const c = (b[0][k] + b[1][k]) / 2, half = (b[1][k] - b[0][k]) / 2, at = [b[0][k], b[1][k]];
    for (let i = from; i * step < half; i++) at.push(c + i * step, c - i * step);
    for (const x of at) pos.push(...(k ? [b[0][0], 0, x, b[1][0], 0, x] : [x, 0, b[0][1], x, 0, b[1][1]]));
  }
  return new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)),
    new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false })); // Körper bleibt sichtbar
}
// Raster in eine Ebene legen: auf einer Körperfläche blau, 175 % der Fläche um ihre Mitte (man zeichnet auch mal darüber hinaus), sonst grau und groß wie der Boden
function placeGrid(pl: Frame, b: number[][] | null, fine: number) {
  disposeGroup(faceGrid);
  if (b) {
    const c = [0, 1].map(k => (b[0][k] + b[1][k]) / 2), h = (grid.userData.size ?? 400) / 2;
    const wide = camera.fov !== FOV ? [[c[0] - h, c[1] - h], [c[0] + h, c[1] + h]] // flache Ansicht wie Shapr3D: bis zum Bildrand
      : b.map(q => [0, 1].map(k => c[k] + (q[k] - c[k]) * 1.75));
    faceGrid.add(faceLines(wide, 10, 0x4da3ff, 0.9), faceLines(wide, fine, 0x4da3ff, 0.3));
  }
  else { // ohne Mittellinien: dort liegen die farbigen Achsen
    const h = (grid.userData.size ?? 400) / 2, all = [[-h, -h], [h, h]];
    faceGrid.add(faceLines(all, 10, sk().g2, 1, 1), faceLines(all, 1, sk().fine, 1, 1));
  }
  faceGrid.matrix.makeBasis(V(pl.u), V(pl.n), V(pl.v)).setPosition(V(pl.o).addScaledVector(V(pl.n), b ? 0.02 : 0)); // knapp über der Fläche
  faceGrid.matrixAutoUpdate = false;
}
// Raster nur, wo gearbeitet wird: auf der Ebene, auf der gerade gezeichnet wird oder deren flache Skizze ausgewählt ist.
// In der reinen Modellansicht keines; im leeren Modell bleibt der Boden zur Orientierung
const SKETCH_TOOLS: Tool[] = ['sphere', 'rect', 'circle', 'ellipse', 'ngon', 'slot', 'line', 'arc', 'spline', 'aux', 'text', 'trim', 'plane'];
let gridKey = '';
function updateGrid() {
  const sel = getSel(), sk = sel && isExtrude(sel) && isFlat(sel) && !movesAfter(features, features.indexOf(sel)).length ? sel : null;
  const pl: Frame | null = workFrame ?? (drag?.kind === 'sketch' ? drag.pl as Frame : null) ?? poly?.pl ?? rect3?.pl ?? sk;
  const ground = !!pl && Math.abs(pl.n[1]) > 0.999 && Math.abs(pl.o[1]) < 1e-6, flat = pl && !ground ? faceBounds(pl) : null;
  const other = !!pl && !ground && (!!flat || pl !== sk || !sk.onFace); // Skizze, deren Fläche es nicht mehr gibt: kein Raster
  const step = flat ? Math.max(gridStep(), 1, Math.max(flat[1][0] - flat[0][0], flat[1][1] - flat[0][1]) / 300) : 0;
  const key = other ? [...pl!.o, ...pl!.n, ...(flat?.flat() ?? []), step, grid.userData.size, camera.fov === FOV].join() : '';
  if (key !== gridKey) {
    gridKey = key;
    if (other) placeGrid(pl!, flat, step);
  }
  faceGrid.visible = gridAllowed() && other;
  grid.visible = fine.visible = gridAllowed() && !other && (ground || SKETCH_TOOLS.includes(tool) || !features.length);
}
// Runde Fläche: hier gibt es weder Raster noch Skizze, dafür ist die Ebene (E) da
function isRound(h: Hit | null) {
  const m = h?.tri && h.body !== undefined ? bodyMeshOf(h.body) as THREE.Mesh | undefined : undefined;
  if (!m) return false;
  const idx = m.geometry.index!, pos = m.geometry.attributes.position as THREE.BufferAttribute, p = new THREE.Vector3();
  for (let i = h!.tri![0]; i < h!.tri![0] + h!.tri![1]; i++) if (Math.abs(p.fromBufferAttribute(pos, idx.getX(i)).sub(h!.point).dot(h!.n)) > 1e-3) return true;
  return false;
}
function setWorkPlane(h: Hit | null) {
  const round = isRound(h);
  workFrame = null;
  workHit = h && !round && h.grip?.part !== 'plane' ? h : null;
  workMarks.visible = !!workHit && gridAllowed() && display.snap.showPts && display.snap.body;
  lookBack = null; unflat();
  if (round) showNotice('Raster und Skizzen gehen nur auf ebenen Flächen · an einer runden Fläche erst mit E eine Ebene anlegen');
  if (!workHit) { workView = null; workPts = []; workMarks.visible = false; return; }
  const pl = workFrame = planeFor(workHit), m = workHit.body !== undefined ? bodyMeshOf(workHit.body) : undefined;
  const all = workHit.free ? new THREE.Box3().setFromObject(bodyGroup).union(new THREE.Box3().setFromObject(group)) : null;
  const box = m ? new THREE.Box3().setFromObject(m) : all && !all.isEmpty() ? all : new THREE.Box3().setFromCenterAndSize(workHit.point, new THREE.Vector3(40, 40, 40));
  const loc = [0, 1, 2, 3, 4, 5, 6, 7].map(i => toLocal(pl, new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z)));
  const lo = [0, 1].map(k => Math.min(...loc.map(q => q[k]))), hi = [0, 1].map(k => Math.max(...loc.map(q => q[k])));
  const [x, y] = [0, 1].map(k => Math.round((lo[k] + hi[k]) / 20) * 10);
  const size = 20 * Math.ceil((Math.max(hi[0] - x, x - lo[0], hi[1] - y, y - lo[1]) + 10) / 10);
  workPts = workPoints(workHit, pl);
  workMarks.geometry.setFromPoints(workPts.map(q => V(q.p)));
  workMarks.visible = gridAllowed() && display.snap.showPts && display.snap.body;
  workView = { c: V(pl.o).addScaledVector(V(pl.u), x).addScaledVector(V(pl.v), y), r: size / 2 };
  showHint((gridAllowed() ? '' : 'Raster ist ausgeblendet, solange Schnitt oder Render an ist (unten links ausschalten) · ')
    + 'Raster auf der Fläche: hier weiterskizzieren · Leertaste = senkrecht draufschauen · P = Kanten des Körpers hierher projizieren · Doppelklick ins Leere oder Esc = zurück zum Boden');
}
// Rastpunkte der Fläche unter dem Raster: Flächenmitte (Schwerpunkt der Dreiecke), dazu aus den Kanten in dieser Ebene
// Ecken, Mitten gerader Kanten und Mittelpunkte von Bögen/Kreisen (Umkreis aus drei Kantenpunkten)
function workPoints(h: Hit, pl: Frame): { p: Vec; mid: boolean }[] {
  const m = h.body !== undefined ? bodyMeshOf(h.body) as THREE.Mesh | undefined : undefined;
  if (!m) return [];
  const out: [THREE.Vector3, boolean][] = [], fa = h.tri && faceArea(m, h.tri);
  if (fa && fa.A > 0) out.push([fa.c, true]);
  out.push(...edgePoints(m, e => e.pts.every(q => onPlane(pl, q.toArray()))));
  return out.filter(([q], i) => out.findIndex(([x]) => x.distanceTo(q) < 1e-4) === i).map(([q, mid]) => ({ p: q.toArray() as Vec, mid }));
}
// Fläche und Schwerpunkt einer B-Rep-Fläche aus ihren Dreiecken im Anzeige-Netz (tri = [Anfang, Anzahl] im Index)
function faceArea(m: THREE.Mesh, tri: number[]) {
  const idx = m.geometry.index!, pos = m.geometry.attributes.position as THREE.BufferAttribute, c = new THREE.Vector3(), t = [0, 1, 2].map(() => new THREE.Vector3());
  let A = 0;
  for (let k = tri[0]; k < tri[0] + tri[1]; k += 3) {
    t.forEach((q, j) => q.fromBufferAttribute(pos, idx.getX(k + j)));
    const a = t[1].clone().sub(t[0]).cross(t[2].clone().sub(t[0])).length() / 2;
    c.addScaledVector(t[0].clone().add(t[1]).add(t[2]).divideScalar(3), a); A += a;
  }
  return { A, c: A > 0 ? c.divideScalar(A) : c };
}
// Eine B-Rep-Kante aus dem Anzeige-Netz (Gruppe ab Index k der Kantenlinien): Punkte, gerade/geschlossen, Länge,
// Mitte (gerade) bzw. Kreismittelpunkt und Radius (gekrümmt: Umkreis aus drei Kantenpunkten)
function edgeInfo(m: THREE.Object3D, k: number) {
  const lp = (m.children[0] as THREE.LineSegments).geometry.attributes.position as THREE.BufferAttribute, groups: Int32Array = m.userData.edges, pts: THREE.Vector3[] = [];
  for (let i = groups[k]; i < groups[k] + groups[k + 1]; i++) if (i === groups[k] || (i - groups[k]) % 2) pts.push(new THREE.Vector3().fromBufferAttribute(lp, i)); // Anfang + Segmentenden
  const a = pts[0], z = pts.at(-1)!, closed = pts.length > 2 && a.distanceTo(z) < 1e-6, ab = z.clone().sub(a);
  const straight = !closed && pts.every(q => q.clone().sub(a).cross(ab).length() / (ab.length() || 1) < 1e-3);
  const length = pts.slice(1).reduce((s, q, i) => s + q.distanceTo(pts[i]), 0);
  let centre: THREE.Vector3 | null = null;
  if (!straight && pts.length >= 3) {
    const [p, q, r] = closed ? [a, pts[Math.floor(pts.length / 3)], pts[Math.floor(2 * pts.length / 3)]] : [a, pts[Math.floor(pts.length / 2)], z];
    const u = q.clone().sub(p), v = r.clone().sub(p), w = u.clone().cross(v), w2 = w.lengthSq();
    if (w2 > 1e-12) centre = p.clone().add(w.clone().cross(u).multiplyScalar(v.lengthSq()).add(v.clone().cross(w).multiplyScalar(u.lengthSq())).divideScalar(2 * w2));
  }
  return { pts, closed, straight, length, mid: straight ? a.clone().add(z).multiplyScalar(0.5) : null, centre, r: centre ? centre.distanceTo(a) : 0 };
}
// Rastpunkte aus den Kanten eines Körpers: Enden, Mitten gerader Kanten, Kreis-/Bogenmitten (Paar: Punkt, ist Mitte)
function edgePoints(m: THREE.Object3D, keep: (e: ReturnType<typeof edgeInfo>) => boolean = () => true): [THREE.Vector3, boolean][] {
  const groups: Int32Array = m.userData.edges ?? new Int32Array(), out: [THREE.Vector3, boolean][] = [];
  for (let k = 0; k < groups.length; k += 2) {
    const e = edgeInfo(m, k);
    if (e.pts.length < 2 || !keep(e)) continue;
    if (!e.closed) out.push([e.pts[0], false], [e.pts.at(-1)!, false]);
    if (e.mid) out.push([e.mid, true]); else if (e.centre) out.push([e.centre, true]);
  }
  return out;
}
// Skizzenebene: Boden oder die angeklickte Fläche
function planeFor(h: Hit | null): Frame {
  if (!h) return GROUND;
  if (workFrame && workHit && (h === workHit || samePlane(h, workHit))) return workFrame;
  const n = h.n, helper = Math.abs(n.y) < 0.99 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const u = helper.clone().cross(n).normalize(), v = n.clone().cross(u);
  const o = n.clone().multiplyScalar(n.dot(h.point)); // Lotpunkt des Ursprungs: Raster liegt wie auf dem Boden, nicht am Klickpunkt
  const pl: Frame = { o: o.toArray() as Vec, n: n.toArray() as Vec, u: u.toArray() as Vec, v: v.toArray() as Vec };
  const b = h.tri && faceBounds(pl); // Körperfläche: Einrasten und Raster gehen von ihrer Mitte aus
  if (b) pl.o = o.addScaledVector(u, (b[0][0] + b[1][0]) / 2).addScaledVector(v, (b[0][1] + b[1][1]) / 2).toArray() as Vec;
  return pl;
}

// Skizze des aufgezogenen Werkzeugs zwischen a und b
let sides = 6, typed = ''; // Ecken des n-Ecks; eingetippte Maße
let rectMode: 'diag' | 'center' | '3pt' = 'diag'; // Art des Rechtecks (Aufklappmenü)
let ngonMode: 'c' | 'e' = 'c'; // Vieleck aus der Mitte bzw. über eine Seite (T2)
let measureMode: 'obj' | 'p2p' | 'ang' = 'p2p', measurePtsCache: { p: THREE.Vector3; mid: boolean }[] | null = null;
let measAt: THREE.Vector3 | null = null; // Lage des Messwerts im Modell (Beschriftung folgt der Kamera)
const measLabel = $('measLabel');
let rect3: { pl: Frame; a: number[]; b: number[]; onFace: boolean; body?: number } | null = null; // 3-Punkt-Rechteck: Kante steht, Breite folgt der Maus
function toolFeature(pl: Frame, a: number[], b: number[], onFace: boolean): Extrude | null {
  if (tool === 'rect' && rectMode === 'center') { const f = sketchFeature('rect', pl, [2 * a[0] - b[0], 2 * a[1] - b[1]], b, nextId, onFace); return f && { ...f, mid: true }; }
  if (tool === 'rect' && rectMode === '3pt') return null; // erst die Kante; Vorschau als Linie in onMove
  if (tool === 'ngon') return Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.5 ? null : polyFeature(pl, ngonMode === 'e' ? ngonSidePts(a, b, sides) : ngonPts(a, b, sides), nextId, onFace);
  if (tool === 'slot') {
    const f = Math.min(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) < 0.5 ? null : polyFeature(pl, slotPts(a, b), nextId, onFace);
    return f && { ...f, slot: true };
  }
  if (tool === 'ellipse') return ellipseFeature(pl, a, b, nextId, onFace);
  if (tool === 'sphere') { const f = sketchFeature('circle', pl, a, b, nextId, onFace); return f && { ...f, rev: 360, ball: true }; }
  return sketchFeature(tool as 'rect' | 'circle', pl, a, b, nextId, onFace);
}
function hudText(f: Extrude) {
  return f.type === 'rect' ? `${fmt(f.p.w)} × ${len(f.p.h)}` : f.p.ry ? `${fmt(f.p.r)} × ${len(f.p.ry)}` : f.type === 'circle' ? `R ${len(f.p.r)}`
    : tool === 'ngon' ? `${sides}-Eck ${ngonMode === 'e' ? 'Seite' : 'R'} ${len(Math.hypot(drag.b[0] - drag.a[0], drag.b[1] - drag.a[1]))}` : 'Langloch';
}
// false = keine Fläche (eine Seite nach dem Einrasten 0, z. B. bei schräger Sicht auf den Boden): Form bleibt an der Maus statt still zu verschwinden
function finishSketch(b?: number[]) {
  if (b) drag.b = b;
  disposeGroup(preview);
  if (tool === 'rect' && rectMode === '3pt') { // Kante gezogen: jetzt die Breite
    if (Math.hypot(drag.b[0] - drag.a[0], drag.b[1] - drag.a[1]) < 0.5) return false;
    rect3 = { pl: drag.pl, a: drag.a, b: drag.b, onFace: drag.onFace, body: drag.body };
    showHint('Breite: Maus quer zur Kante bewegen, klicken · Esc = abbrechen');
    return true;
  }
  const f = toolFeature(drag.pl, drag.a, drag.b, drag.onFace);
  if (f) { f.body = drag.body ?? f.id; pushHistory(); nextId++; add(f); selId = f.id; setTool('select'); }
  return !!f;
}
const TOO_THIN = 'zu schmal (eine Seite 0) – weiter bewegen und klicken, Maß tippen, Shift = ohne Einrasten · Esc = abbrechen';
// Eingetippte Maße als Felder im HUD: Rechteck/Langloch zwei Felder (Tab wechselt), sonst eins
const lineTyping = () => !drag && !!poly?.pts.length && !poly.smooth && !poly.arcEnd; // Linie: Länge, Tab, Winkel
function showTyped() {
  const two = drag?.kind === 'sketch' && (tool === 'rect' || tool === 'slot' || tool === 'ellipse'), parts = typed.split('x');
  const field = (v: string | undefined, on: boolean) => `<b class="${on ? 'on' : ''}">${v || '…'}</b>`;
  hud.style.display = 'block';
  hud.innerHTML = lineTyping() ? `L ${field(parts[0], parts.length === 1)} ${display.unit} · ∠ ${field(parts[1], parts.length === 2)}° ⏎`
    : (two ? `B ${field(parts[0], parts.length === 1)} × T ${field(parts[1], parts.length === 2)}` : field(parts[0], true)) + ` ${display.unit} ⏎`;
}
// Eingetippte Maße anwenden: Rechteck/Langloch „B x T“, Kreis/n-Eck Radius (Richtung der Maus), Linie Länge in Mausrichtung
function applyTyped() {
  if (lineTyping() && poly!.hover) { // Linie: Länge (leer = bis zur Maus) und Winkel zur x-Achse der Skizze (leer = Mausrichtung)
    const [ls, as] = typed.split('x'), last = poly!.pts.at(-1)!, dx = poly!.hover[0] - last[0], dy = poly!.hover[1] - last[1];
    typed = ''; hud.style.display = 'none';
    const l = ls ? +ls * U() : Math.hypot(dx, dy), a = as ? +as * Math.PI / 180 : Math.atan2(dy, dx);
    if (!(l > 1e-6) || !isFinite(a)) return;
    poly!.pts.push([last[0] + l * Math.cos(a), last[1] + l * Math.sin(a)]);
    return showPoly(poly!.pts);
  }
  const v = typed.split(/[x*; ]+/).map(Number).filter(n => isFinite(n) && n > 0).map(n => n * U());
  typed = '';
  hud.style.display = 'none';
  if (!v.length) return;
  if (drag?.kind === 'push' && drag.started) { // Fläche auf genaues Maß ziehen
    const m = pushTo(drag.part, drag.f0, v[0]);
    if (m === null) return showNotice('Für diese Fläche gibt es kein eintippbares Maß');
    applyPush(drag.f, drag.f0, drag.part, drag.k, m * drag.k, drag.i);
    for (const o of drag.more ?? []) applyPush(o.f, o.f0, 'end', drag.k, pushTo('end', o.f0, v[0])! * drag.k); // alle auf dasselbe Maß
    if (drag.part === 'seg' && !constrain(drag.f, [drag.i, (drag.i + 1) % drag.f.pts.length])) drag.f.pts = drag.f0.pts;
    drag = null; controls.enabled = true; refresh();
  } else if (drag?.kind === 'sketch') {
    const { a, b } = drag, dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    const end = tool === 'ellipse' ? [a[0] + v[0], a[1] + (v[1] ?? v[0])] : tool === 'rect' || tool === 'slot' ? [0, 1].map(k => a[k] + (Math.sign(k ? dy : dx) || 1) * (k ? v[1] ?? v[0] : v[0]) / (tool === 'rect' && rectMode === 'center' ? 2 : 1)) // Mitte: halbe Maße zur Ecke
      : [a[0] + (l > 1e-6 && dx ? dx / l : 1) * v[0], a[1] + (dy / l) * v[0]];
    finishSketch(end);
    drag = null; controls.enabled = true; refresh();
  } else if (poly?.pts.length && poly.hover) {
    const last = poly.pts.at(-1)!, dx = poly.hover[0] - last[0], dy = poly.hover[1] - last[1], l = Math.hypot(dx, dy);
    if (l < 1e-6) return;
    poly.pts.push([last[0] + dx / l * v[0], last[1] + dy / l * v[0]]);
    showPoly(poly.pts);
  }
}

// ---------- Linien-Werkzeug: Vieleck Punkt für Punkt ----------
// path = ID der Profilskizze: der Linienzug wird Pfad eines Zugs (Sweep) statt Skizze
let poly: { pl: Frame; pts: number[][]; onFace: boolean; smooth: boolean; hover?: number[]; body?: number; arcEnd?: number[]; path?: number; aux?: boolean; cons?: Con[]; edges?: EdgeHit[] } | null = null; // edges: Zug-Pfad aus Körperkanten
let snapKind = ''; // woran der letzte Zeigerpunkt eingerastet ist: point, align, grid
let dirHit: { t: Con['t']; k?: number } | null = null; // Richtungsfang des letzten Linienpunkts; k = eigene Seite, an der er hängt
const DIR_TEXT: Record<string, string> = { h: 'waagrecht', v: 'senkrecht', par: 'parallel', perp: 'rechtwinklig', tan: 'tangential' };
// Punkt der Linie unter dem Zeiger; ohne Punktfang rastet die neue Strecke waagrecht, senkrecht, parallel oder rechtwinklig
// zu den eigenen Seiten und zu geraden Kanten (≥ 5 mm) in der Ebene ein (Shift = frei)
function polyPoint(e: PointerEvent) {
  const q = poly && sketchPoint(poly.pl, e);
  dirHit = null;
  if (!q || !poly!.pts.length || e.shiftKey || !display.snap.lines || snapKind === 'point' || poly!.smooth || poly!.arcEnd || !['line', 'aux'].includes(tool)) return q;
  const pl = poly!.pl, pts = poly!.pts, a = pts.at(-1)!;
  const refs: { d: number[]; tag: { t: Con['t']; k?: number } }[] = [{ d: [1, 0], tag: { t: 'h' } }, { d: [0, 1], tag: { t: 'v' } }];
  const k0 = pts.length - 2;
  if (k0 >= 0 && pts[k0][2]) refs.unshift({ d: endTangent(pts[k0], a, pts[k0][2]), tag: { t: 'tan', k: k0 } }); // nach einem Bogen: tangential weiter (gewinnt bei Gleichstand)
  const add = (d: number[], k?: number) => {
    const L = Math.hypot(d[0], d[1]);
    if (L > 1e-9) refs.push({ d: [d[0] / L, d[1] / L], tag: { t: 'par', k } }, { d: [-d[1] / L, d[0] / L], tag: { t: 'perp', k } });
  };
  pts.slice(0, -1).forEach((p, k) => { if (!p[2]) add([pts[k + 1][0] - p[0], pts[k + 1][1] - p[1]], k); });
  for (const [x, y] of snapSegs(pl, display.snap.edges)) {
    if (!onPlane(pl, x) || !onPlane(pl, y) || V(x).distanceTo(V(y)) < 5) continue;
    const lx = toLocal(pl, V(x)), ly = toLocal(pl, V(y));
    add([ly[0] - lx[0], ly[1] - lx[1]]);
  }
  const s = dirSnap(a, q, refs);
  if (!s) return q;
  dirHit = s.tag;
  const world = (r: number[]) => V(pl.o).addScaledVector(V(pl.u), r[0]).addScaledVector(V(pl.v), r[1]), over = 15 * pxSize();
  guides.geometry.setFromPoints([world([a[0] - s.d[0] * over, a[1] - s.d[1] * over]), world([s.q[0] + s.d[0] * over * Math.sign((s.q[0] - a[0]) * s.d[0] + (s.q[1] - a[1]) * s.d[1] || 1), s.q[1] + s.d[1] * over * Math.sign((s.q[0] - a[0]) * s.d[0] + (s.q[1] - a[1]) * s.d[1] || 1)])]);
  const col = s.tag.t === 'h' ? [0.9, 0.35, 0.35] : s.tag.t === 'v' ? [0.35, 0.8, 0.4] : [1, 0.6, 0.24];
  guides.geometry.setAttribute('color', new THREE.Float32BufferAttribute([...col, ...col], 3));
  guides.visible = true;
  markSnap(world(s.q), 0x4da3ff, 3);
  showSnapTip(world(s.q), DIR_TEXT[s.tag.t] + (s.tag.k !== undefined ? ` ${s.tag.t === 'tan' ? 'an Bogen' : 'zu Seite'} ${s.tag.k + 1}` : ''));
  return s.q;
}
function showPoly(pts: number[][]) {
  disposeGroup(preview);
  const { o, u, v } = poly!.pl;
  const world = contour(pts, poly!.smooth, false).map(([x, y]) => V(o).addScaledVector(V(u), x).addScaledVector(V(v), y));
  const line = fatLine(pairsOf(world), { color: poly!.aux ? 0xd63bd9 : 0x4da3ff });
  const start = new THREE.Mesh(new THREE.SphereGeometry(4 * pxSize(), 12, 6), new THREE.MeshBasicMaterial({ color: 0x4da3ff, depthTest: false }));
  start.position.copy(world[0]);
  preview.add(line, start);
  if (!poly!.smooth) buildDims({ ...poly!.pl, id: 0, d: 0, type: 'line', open: true, p: {}, pts }, true);
}
// Punkt auf der Skizzenebene unter der Maus, eingerastet an Punkte und Linien auf dieser Ebene, sonst ans Raster
function sketchPoint(pl: Frame, e: PointerEvent) {
  const p = planeHit(pl);
  if (!p) return null;
  const pts = snapPoints(pl), s = !e.shiftKey && snapTo(p.toArray() as Vec, pts, snapSegs(pl, display.snap.edges), 8 * pxSize());
  snapMark.visible = true; // Punkt am Zeiger: wo der nächste Klick landet
  snapKind = s ? 'point' : 'grid';
  if (!s) { // waagrecht/senkrecht zu einem Punkt ausrichten, sonst Raster
    const raw = toLocal(pl, p), loc = pts.map(q => toLocal(pl, V(q)));
    const { ax, ay } = e.shiftKey || !display.snap.lines ? { ax: null, ay: null } : alignTo(raw, loc, 8 * pxSize());
    const q = [ax ? ax[0] : snap(raw[0], e), ay ? ay[1] : snap(raw[1], e)];
    const world = (r: number[]) => V(pl.o).addScaledVector(V(pl.u), r[0]).addScaledVector(V(pl.v), r[1]);
    guides.geometry.setFromPoints([ax, ay].filter(a => a).flatMap(a => [world(a!), world(q)]));
    const cols = [ax && [0.35, 0.8, 0.4], ay && [0.9, 0.35, 0.35]].filter(c => c).flatMap(c => [...c!, ...c!]); // senkrecht grün, waagrecht rot
    guides.geometry.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    guides.visible = !!(ax || ay);
    if (ax || ay) snapKind = 'align';
    if (ax || ay) showSnapTip(world(q), ax && ay ? 'an zwei Punkten ausgerichtet' : ax ? 'senkrecht zum Punkt' : 'waagrecht zum Punkt');
    else if (e.shiftKey) showSnapTip(world(q), 'frei');
    markSnap(world(q), e.shiftKey ? 0xffffff : 0x4da3ff, 3); // Raster blau, frei weiß
    return q;
  }
  const mid = s.kind === 'point' && (workPts.some(q => q.mid && Math.hypot(...q.p.map((x, i) => x - s.p[i])) < 1e-6) || features.filter(isExtrude).some(f => keyPoints(f, 'mid').some(m => Math.hypot(...m.map((x, i) => x - s.p[i])) < 1e-6)));
  markSnap(V(s.p), s.kind === 'line' ? 0xffd75e : 0xff9a3c, s.kind === 'line' ? 3 : 5);
  showSnapTip(snapMark.position, s.kind === 'line' ? 'auf Linie' : s.kind === 'cross' ? 'Schnitt' : s.p.every(x => Math.abs(x) < 1e-9) ? 'Ursprung' : mid ? 'Mitte' : 'Endpunkt');
  return toLocal(pl, V(s.p));
}
function markSnap(p: THREE.Vector3, color: number, size: number) {
  snapMark.position.copy(p);
  snapMark.scale.setScalar(size * pxSize());
  (snapMark.material as THREE.MeshBasicMaterial).color.setHex(color);
}
const onPlane = (pl: Frame, q: ArrayLike<number>) => Math.abs(V(q).sub(V(pl.o)).dot(V(pl.n))) < 1e-3;
function snapPoints(pl: Frame, skip: Extrude[] = []): Vec[] { // skip: wird gerade verschoben
  const own = poly ? keyPoints({ ...poly.pl, id: 0, type: 'poly', p: {}, pts: poly.pts, d: 0 }) : []; // Punkte der Linie, die gerade entsteht
  const S = display.snap;
  return [...S.points ? [[0, 0, 0] as Vec, ...own, ...features.filter(isExtrude).filter(f => !skip.includes(f)).flatMap(f => keyPoints(f))] : [], ...S.body ? workPts.map(q => q.p) : []].filter(q => onPlane(pl, q));
}
// Körperkanten und Linien flacher Skizzen
function snapSegs(pl: Frame | null, bodyEdges = true): Vec[][] {
  const segs: Vec[][] = [];
  if (bodyEdges) for (const mesh of bodyGroup.children) {
    const lines = (mesh.children[0] as THREE.LineSegments).geometry.attributes.position.array;
    for (let i = 0; i < lines.length; i += 6) segs.push([[lines[i], lines[i + 1], lines[i + 2]], [lines[i + 3], lines[i + 4], lines[i + 5]]]);
  }
  for (const f of features) {
    if (!isExtrude(f) || !isFlat(f)) continue;
    const w = (f.type === 'poly' ? contour(f.pts!, f.smooth) : shapeOf(f).getPoints(32).map(v => [v.x, v.y]))
      .map(([x, y]) => [0, 1, 2].map(k => f.o[k] + x * f.u[k] + y * f.v[k]) as Vec);
    w.forEach((q, i) => { if (!f.open || i < w.length - 1) segs.push([q, w[(i + 1) % w.length]]); }); // offene Hilfslinie ohne Schluss
  }
  return pl ? segs.filter(([a, b]) => onPlane(pl, a) && onPlane(pl, b)) : segs;
}

// Bogen vom letzten Punkt nach q, tangential an das vorige Segment
function arcPts(q: number[]) {
  const pts = poly!.pts, a = pts.at(-2)!, b = pts.at(-1)!;
  const bulge = tangentBulge(endTangent(a, b, a[2] ?? 0), b, q);
  return [...pts.slice(0, -1), [b[0], b[1], bulge], q];
}
const nearPt = (q: number[] | null, p?: number[]) => !!q && !!p && Math.hypot(q[0] - p[0], q[1] - p[1]) < 8 * pxSize();
// Pfad für einen Zug zeichnen: Ebene durch die Mitte des Profils, aufgespannt von seiner Normalen und einer seiner Achsen;
// der Pfad beginnt in der Profilmitte und läuft zuerst senkrecht vom Profil weg
function startPath(f: Extrude, ax: 'u' | 'v') {
  const p = f.p, c2 = f.type === 'rect' ? [p.x + p.w / 2, p.y + p.h / 2] : f.type === 'circle' ? [p.cx, p.cy]
    : [0, 1].map(k => f.pts!.reduce((s, q) => s + q[k], 0) / f.pts!.length);
  const o = V(f.o).addScaledVector(V(f.u), c2[0]).addScaledVector(V(f.v), c2[1]), u = V(f.n), v = V(f[ax]);
  setTool('line');
  poly = { pl: { o: o.toArray() as Vec, u: u.toArray() as Vec, v: v.toArray() as Vec, n: u.clone().cross(v).toArray() as Vec }, pts: [[0, 0]], onFace: false, smooth: false, path: f.id };
  showPoly(poly.pts);
  showHint(PATH_HINT);
}
const PATH_HINT = 'Zug: Pfad Punkt für Punkt klicken (vom Profil weg) oder Körperkanten nacheinander anklicken · Enter = offen fertig · Klick auf den Anfang = geschlossen · Esc = abbrechen';
const pathHint = () => poly?.edges ? `${poly.edges.length} Kante${poly.edges.length > 1 ? 'n' : ''} im Pfad · weitere anklicken (anschließend) · Enter = fertig · Esc = abbrechen` : PATH_HINT;
// Zug-Pfad als Feature; closed = über Klick auf den Anfang geschlossen
function sweepOf(pts: number[][], closed: boolean): Sweep | null {
  const P = poly?.path !== undefined ? getById(poly.path) : undefined;
  const ed = poly!.edges;
  if (!P || !isExtrude(P) || !ed && pts.length < (closed ? 3 : 2)) return null;
  if (ed) return { id: nextId, type: 'sweep', profile: P.id, ...structuredClone(poly!.pl), pts: [], edges: ed.map(({ at, dir }) => ({ at, dir })), of: ed[0].body, body: P.body ?? ed[0].body ?? nextId };
  return { id: nextId, type: 'sweep', profile: P.id, ...structuredClone(poly!.pl), pts: structuredClone(pts), ...closed && { closed }, body: P.body ?? nextId };
}
function previewPath(pts: number[][]) { pathPreview = sweepOf(pts, false); requestBuild(); }
let lineDone = 0; // Zeitpunkt, an dem eine Linienkette offen beendet wurde (der Doppelklick danach setzt kein Raster)
// offen beenden statt schließen: Linien-Werkzeug (Linienkette), Zug-Pfad, Hilfslinie
const endOpen = () => !!poly && (poly.path !== undefined || !!poly.aux || (tool === 'line' && !poly.smooth));
function finishPoly(closed = true) {
  if (poly?.path !== undefined) { // Zug anlegen
    const s = sweepOf(poly.pts, closed);
    cancelPoly();
    if (s) { pushHistory(); nextId++; add(s); selId = s.id; setTool('select'); refresh(); }
    return;
  }
  if (poly?.aux) { // Hilfslinie: offen oder geschlossen, ohne Flächenprüfung
    const { pl, pts, onFace, body } = poly;
    cancelPoly();
    if (pts.length < 2) return;
    const f: Extrude = { id: nextId, ...structuredClone(pl), type: 'poly', p: {}, pts: structuredClone(pts), d: 0, onFace, aux: true, ...!closed && { open: true }, body: body ?? nextId };
    pushHistory(); nextId++; add(f); selId = f.id; setTool('select'); return refresh();
  }
  if (!closed && poly && !poly.smooth) { // Linienkette offen beenden: eigene Art „Linie“, bildet keine Fläche
    const { pl, pts, onFace, body } = poly;
    cancelPoly(); lineDone = performance.now();
    if (pts.length < 2) return;
    const f: Extrude = { id: nextId, ...structuredClone(pl), type: 'line', p: {}, pts: structuredClone(pts), d: 0, onFace, open: true, body: body ?? nextId };
    pushHistory(); nextId++; add(f); selId = f.id; return refresh(); // Werkzeug bleibt: nächste Linie gleich weiterzeichnen
  }
  const f = poly && polyFeature(poly.pl, poly.pts, nextId, poly.onFace, poly.smooth);
  if (!f && poly) return showHint('Ergibt keine Fläche (mind. 3 Punkte, ohne Überkreuzung) · weiterzeichnen oder Esc'); // gezeichnete Punkte nicht verwerfen
  if (f) f.body = poly!.body ?? f.id;
  if (f && !f.smooth) { // genau waagrechte/senkrechte Seiten (durch Einrasten) bleiben es: Abhängigkeit setzen
    const pts = f.pts!, cons = pts.flatMap((a, i): Con[] => {
      const b = pts[(i + 1) % pts.length];
      return a[2] ? [] : Math.abs(a[1] - b[1]) < 1e-9 ? [{ t: 'h', i }] : Math.abs(a[0] - b[0]) < 1e-9 ? [{ t: 'v', i }] : [];
    });
    cons.push(...poly!.cons ?? []);
    if (cons.length) f.cons = cons;
  }
  cancelPoly();
  if (f) { pushHistory(); nextId++; add(f); selId = f.id; setTool('select'); refresh(); }
}
function cancelPoly() { poly = null; disposeGroup(preview); hud.style.display = 'none'; if (pathPreview) { pathPreview = null; requestBuild(); } }

// ---------- Werkzeuge ----------
function onDown(e: PointerEvent) {
  if (e.button !== 0 || !ready) return;
  setRay(e);
  const ci = calib && getById(calib.id);
  if (calib && ci?.type === 'image' && calib.pts.length < 2) { const q = imagePoint(ci); if (q) { calib.pts.push(q); selId = ci.id; renderPanel(); } return; } // Maßstab setzen (F3)
  if (gizmo.object) (gizmo as any).pointerHover({ x: ndc.x, y: ndc.y, button: 0 }); // Treffer auch ohne vorherige Mausbewegung
  if (gizmo.axis) return; // Griffe zum Verschieben/Drehen bedienen sich selbst
  if (drag?.kind === 'sketch' && drag.armed) { // Form per Klick-Klick: zweiter Klick setzt den Endpunkt
    onMove(e); if (!finishSketch()) return showHud(e, TOO_THIN); drag = null; hud.style.display = 'none'; controls.enabled = true; return refresh();
  }
  const { face: h, edge } = pick();
  const hp = tool === 'select' ? ray.intersectObjects(handles.children)[0] : undefined;
  const noPick = xfPick || patPickFor !== null || patPickBody !== null || axisFor !== null || poly || tool === 'trim' || tool === 'measure';
  if (!noPick && !hp) { const o = originAt(); if (o) return chooseOrigin(o); }
  if (tool === 'trim') return trimAt(e);
  if (xfPick) return xfClick(h, edge);
  if (patPickBody !== null) { // dasselbe für den ganzen Körper
    const b = patPickBody;
    patPickBody = null;
    if (lineOf(auxPick)) { patVals.ax = `l${auxPick}`; clearSel(); selBody = b; return refresh(); }
    patRef = edge ? { ax: edge.dir, c: edge.at, label: 'gewählte Kante' } : h ? { ax: h.n.toArray() as Vec, c: h.point.toArray() as Vec, label: 'gewählte Fläche' } : null;
    clearSel(); selBody = b; if (patRef) patVals.ax = 'ref';
    showHint(patRef ? `Bezug: ${patRef.label}` : 'Nichts getroffen');
    refresh();
    return;
  }
  if (patPickFor !== null) { // Bezug für Muster/Spiegeln: Kante = Richtung durch die Kante, Fläche = Normale durch den Klickpunkt
    const id = patPickFor;
    patPickFor = null;
    if (lineOf(auxPick)) { patVals.ax = `l${auxPick}`; selId = id; return refresh(); }
    patRef = edge ? { ax: edge.dir, c: edge.at, label: 'gewählte Kante' } : h ? { ax: h.n.toArray() as Vec, c: h.point.toArray() as Vec, label: 'gewählte Fläche' } : null;
    selId = id; if (patRef) patVals.ax = 'ref';
    showHint(patRef ? `Bezug: ${patRef.label}` : 'Nichts getroffen');
    return refresh();
  }
  if (axisFor !== null) { // Drehachse: angeklickte gerade Kante, muss in der Skizzenebene liegen
    const f = getById(axisFor);
    axisFor = null;
    if (!edge || !f || !isExtrude(f)) { showHint('Keine Kante getroffen'); return refresh(); }
    const off = V(edge.at).sub(V(f.o)).dot(V(f.n)), tilt = V(edge.dir).dot(V(f.n));
    if (Math.abs(off) > 1e-3 || Math.abs(tilt) > 1e-3) { showHint('Die Kante liegt nicht in der Ebene der Skizze'); return refresh(); }
    // shortcut: Achse als feste Gerade gespeichert, nicht an die Kante gebunden → EdgeRef wie bei Rundungen, wenn sie mitwandern soll
    pushHistory(); f.axisLine = { p: edge.at, d: edge.dir }; delete f.axis; f.rev ||= 360;
    return refresh();
  }
  if (poly?.path !== undefined && (poly.edges || edge && poly.pts.length === 1)) { // Zug-Pfad aus Körperkanten (T2.5): Kanten in Reihenfolge, alle vom selben Körper
    if (!edge) return showHint('Kante anklicken · Enter = fertig · Esc = abbrechen');
    if (poly.edges && edge.body !== poly.edges[0].body) return showHint('Alle Pfadkanten müssen zum selben Körper gehören');
    (poly.edges ??= []).push(edge);
    pathPreview = sweepOf([], false); requestBuild();
    return showHint(pathHint());
  }
  if (tool === 'select' && auxPick !== null && !hp) { // Hilfslinie auswählen, mit Strg/Shift zur Auswahl dazu
    if (e.ctrlKey || e.shiftKey) toggleSel(auxPick); else { clearSel(); selId = auxPick; }
    detachGizmo(); return refresh();
  }
  if (tool === 'select' && e.altKey && h?.skipAt && !hp) { // Alt+Klick auf ein Exemplar: weglassen (I4), zurückholen im Seitenfeld
    const p = getById(h.skipAt.pat);
    if (p?.type !== 'pattern') return;
    pushHistory(); (p.skip ??= []).push(h.skipAt.key); clearSel(); selId = p.id; refresh();
    return showNotice('Exemplar weggelassen · im Seitenfeld zurückholen');
  }
  if (tool === 'select' && h?.pat !== undefined && !hp) { // Kopie eines Musters: wählt das Muster; ziehen drückt die Quelle hinein, alle Kopien folgen
    if (e.ctrlKey || e.shiftKey) { toggleSel(h.pat); return refresh(); }
    clearSel(); selId = h.pat; detachGizmo(); refresh();
    const src = getById(h.patSrc!);
    if (!src || !isExtrude(src)) return;
    drag = { kind: 'push', f: src, f0: structuredClone(src), part: 'end', k: 1, P0: h.point, D: h.n, sx: e.clientX, sy: e.clientY, started: false };
    controls.enabled = false; el.setPointerCapture(e.pointerId); return;
  }
  if (tool === 'line' || tool === 'spline' || tool === 'aux') {
    const t = sketchOn(h);
    if (!poly) poly = { pl: planeFor(t), pts: [], onFace: onBody(t), smooth: tool === 'spline', body: t?.body, ...tool === 'aux' && { aux: true } };
    const q = polyPoint(e), last = poly.pts.at(-1);
    // Druck auf den letzten Punkt: beim Ziehen entsteht ein Bogen; sonst setzt der Klick einen Punkt
    const arc = !poly.smooth && poly.pts.length >= 2 && nearPt(q, last);
    drag = { kind: 'line', arc, sx: e.clientX, sy: e.clientY, started: false }; // drag hält auch die Kamera still
    if (!arc && poly.pts.length >= 3 && nearPt(q, poly.pts[0])) finishPoly();
    else if (!arc && q && !(last && q[0] === last[0] && q[1] === last[1])) {
      poly.pts.push(q);
      if (dirHit?.k !== undefined && (dirHit.t === 'par' || dirHit.t === 'perp' || dirHit.t === 'tan')) (poly.cons ??= []).push({ t: dirHit.t, i: poly.pts.length - 2, j: dirHit.k }); // hält beim Ziehen
    }
  } else if (tool === 'arc') { // Bogen durch drei Punkte: Anfang (nur beim ersten Mal), Ende, Punkt auf dem Bogen
    const t = sketchOn(h);
    if (!poly) poly = { pl: planeFor(t), pts: [], onFace: onBody(t), smooth: false, body: t?.body };
    const q = polyPoint(e);
    if (!q) return;
    drag = { kind: 'line', arc: false, sx: e.clientX, sy: e.clientY, started: false };
    const pts = poly.pts, last = pts.at(-1);
    if (!last) pts.push(q);
    else if (!poly.arcEnd) { if (!nearPt(q, last)) poly.arcEnd = nearPt(q, pts[0]) ? pts[0] : q; }
    else {
      const b = bulge3(last, poly.arcEnd, q);
      if (b) {
        pts[pts.length - 1] = [last[0], last[1], b];
        if (poly.arcEnd === pts[0]) { poly.arcEnd = undefined; finishPoly(); } else { pts.push(poly.arcEnd); poly.arcEnd = undefined; }
      }
    }
    if (poly) showPoly(pts);
  } else if (rect3 && tool === 'rect') { // 3-Punkt-Rechteck: Klick setzt die Breite
    const q = sketchPoint(rect3.pl, e), f = q && rect3Feature(q);
    disposeGroup(preview);
    if (f) { f.body = rect3.body ?? f.id; f.cons = [1, 2, 3].map(i => ({ t: 'perp', i, j: i - 1 })); pushHistory(); nextId++; add(f); selId = f.id; rect3 = null; setTool('select'); refresh(); }
  } else if (tool === 'sphere' || tool === 'rect' || tool === 'circle' || tool === 'ngon' || tool === 'slot' || tool === 'ellipse') {
    const t = sketchOn(h), pl = planeFor(t); // auf Boden, Fläche oder Flächenraster skizzieren
    const a = sketchPoint(pl, e);
    if (!a) return;
    drag = { kind: 'sketch', pl, a, b: a, onFace: onBody(t), body: t?.body, sx: e.clientX, sy: e.clientY };
  } else if (tool === 'measure') {
    if (measureMode === 'obj') return measureObject();
    const s = measurePoint();
    if (!s) return;
    if (measure.length === (measureMode === 'ang' ? 3 : 2)) { measure = []; measureN = []; }
    measure.push(s.p);
    measureN.push(!edge && h ? h.n.clone() : null);
    showMeasure();
    return;
  } else if (tool === 'text') { // Text: Grundlinie beginnt am (eingerasteten) Klickpunkt; auf einer Fläche graviert, sonst eigener Körper erhaben
    const t = sketchOn(h), pl = planeFor(t), q = sketchPoint(pl, e);
    if (!q) return;
    const id = nextId++, o = V(pl.o).addScaledVector(V(pl.u), q[0]).addScaledVector(V(pl.v), q[1]).toArray() as Vec;
    // lesbar ausrichten: liegende Fläche → Schrift entlang Welt-X (von oben lesbar), stehende → waagrecht, oben bleibt oben
    const n = V(pl.n), u = Math.abs(n.y) > 0.99 ? new THREE.Vector3(Math.sign(n.y), 0, 0) : new THREE.Vector3(0, 1, 0).cross(n).normalize(), v = n.clone().cross(u);
    const f: Feature = { id, type: 'text', ...pl, o, u: u.toArray() as Vec, v: v.toArray() as Vec, text: 'Text', size: 10, d: t?.body !== undefined ? -1 : 2, body: t?.body ?? id };
    pushHistory(); add(f); selId = id; setTool('select'); refresh();
    showNotice('Text angelegt · im Seitenfeld ändern (Text, Schrifthöhe, Höhe; negativ = graviert)');
    setTimeout(() => panel.querySelector<HTMLInputElement>('.tx')?.select(), 0);
    return;
  } else if (tool === 'plane') {
    if (!h) return;
    const pl = planeFor(h), f: RefPlane = { id: nextId++, type: 'plane', c: h.point.toArray() as Vec, n: pl.n, u: pl.u, v: pl.v, off: 10 };
    pushHistory(); add(f); clearSel(); selId = f.id; setTool('select'); refresh();
    return;
  } else if (tool === 'shell') { // Körper aushöhlen, angeklickte Fläche bleibt offen
    if (!h || h.grip?.f && isExtrude(h.grip.f) && isFlat(h.grip.f)) return;
    const cur = getSel();
    if (e.shiftKey && cur?.type === 'shell') { pushHistory(); (cur.more ??= []).push(h.point.toArray() as Vec); refresh(); return; }
    const f: Shell = { id: nextId++, type: 'shell', at: h.point.toArray() as Vec, t: 1, body: h.body };
    pushHistory(); add(f); selId = f.id; setTool('select'); refresh();
    return;
  } else if (hp?.object.userData.push) { // ⇕-Pfeil: wie die Fläche ziehen, aber immer die ganze Skizze, kein Teilbereich (whole)
    const f = getById(hp.object.userData.push) as Extrude;
    drag = shiftDrag(f, hp.object.position.clone(), e) ?? { kind: 'push', f, f0: structuredClone(f), part: 'end', k: 1, whole: true, P0: hp.object.position.clone(), D: V(f.n).transformDirection(moveMatrix(movesAfter(live(), live().indexOf(f)))), sx: e.clientX, sy: e.clientY, started: false };
  } else if (hp?.object.userData.edgeArrow) { // Kanten-Pfeil: wie die Kante selbst ziehen
    const ea = edgeArrowAt()!;
    drag = ea.op ? { kind: 'edge', f: ea.op, P0: V(ea.op.at), arrow: true, sx: e.clientX, sy: e.clientY, started: false }
      : { kind: 'edge', f: null, edge: edgeSel[0], P0: V(edgeSel[0].at), arrow: true, sx: e.clientX, sy: e.clientY, started: false };
  } else if (hp?.object.userData.pnew) { // Pfeil einer neuen Muster-Richtung: Muster bzw. Richtung 2 entsteht beim ersten Ziehen (M3)
    const s = getSel()!, ax: Vec = hp.object.userData.pnew;
    drag = { kind: 'patd', f: s.type === 'pattern' ? s : null, src: s, ax, k: s.type === 'pattern' ? 'b' : 'a', d0: 0, P0: hp.object.position.clone(), D: V(ax).transformDirection(moveMatrix(movesAfter(live(), live().indexOf(s)))), sx: e.clientX, sy: e.clientY, started: false };
  } else if (hp?.object.userData.pk) { // Pfeil eines Musters: Abstand ziehen
    const f = getSel() as Pattern, k: 'a' | 'b' = hp.object.userData.pk;
    drag = { kind: 'patd', f, k, d0: f[k]!.d, P0: hp.object.position.clone(), D: V(f[k]!.ax).transformDirection(moveMatrix(movesAfter(live(), live().indexOf(f)))), sx: e.clientX, sy: e.clientY, started: false };
  } else if (hp) { // Punkt der ausgewählten Skizze
    const f = getSel() as Extrude | Sweep;
    drag = { kind: 'point', f, f0: structuredClone(f), i: hp.object.userData.i, sx: e.clientX, sy: e.clientY, started: false };
  } else if (edge) { // Kante: Rundung entsteht erst beim Ziehen
    drag = { kind: 'edge', f: null, edge, P0: V(edge.at), sx: e.clientX, sy: e.clientY, started: false };
  } else {
    // Fläche ohne eigenes Feature (STEP-Import, nach Booleschen Operationen …): ziehen = Fläche versetzen
    if (h && (!h.grip || h.grip.part === 'import') && h.body !== undefined) {
      if (h.grip) { selId = h.grip.f.id; refresh(); }
      drag = { kind: 'offset', f: null, at: h.point.toArray() as Vec, n: h.n.toArray() as Vec, body: h.body, P0: h.point, D: h.n, sx: e.clientX, sy: e.clientY, started: false };
      controls.enabled = false; el.setPointerCapture(e.pointerId); return;
    }
    if (!h) { drag = { kind: 'box', sx: e.clientX, sy: e.clientY, shift: e.shiftKey || e.ctrlKey, started: false }; controls.enabled = false; el.setPointerCapture(e.pointerId); return; } // Leere: Rahmen
    if (!h.grip) { if (selId !== null || selBody !== null || multi.size || edgeSel.length) { clearSel(); detachGizmo(); refresh(); } return; }
    const g = h.grip;
    if (e.shiftKey || e.ctrlKey) { toggleSel(g.f.id); refresh(); return; }
    if (!multi.has(g.f.id)) { if (g.f.id !== selId) multi.clear(); }
    else if (selId !== null) { multi.delete(g.f.id); multi.add(selId); } // Griff an einer markierten Skizze: die anderen bleiben markiert
    selId = g.f.id; selBody = null; edgeSel = []; detachGizmo(); refresh();
    if (g.part === 'import') return; // Import ohne Körpernummer: nur auswählen
    if (g.part === 'plane') { drag = { kind: 'plane', f: g.f, off0: g.f.off, P0: h.point, D: V(g.f.n), sx: e.clientX, sy: e.clientY, started: false }; controls.enabled = false; el.setPointerCapture(e.pointerId); return; }
    drag = isExtrude(g.f) && shiftDrag(g.f, h.point, e) || (g.part === 'edge'
      ? { kind: 'edge', f: g.f, P0: V(g.f.at), sx: e.clientX, sy: e.clientY, started: false }
      : { kind: 'push', f: g.f, f0: structuredClone(g.f), part: g.part, k: g.k, i: g.i, P0: h.point, D: h.n, sx: e.clientX, sy: e.clientY, started: false });
  }
  if (drag?.kind === 'edge') edgeStart(drag);
  controls.enabled = false;
  el.setPointerCapture(e.pointerId);
}

// Senkrecht auf eine flache Skizze geschaut zeigt Hochziehen zum Betrachter: dort verschiebt Ziehen sie (und markierte in gleicher Richtung)
const sketchFacing = (f: Extrude) => isFlat(f) && Math.abs(camera.getWorldDirection(new THREE.Vector3()).dot(V(f.n).transformDirection(moveMatrix(movesAfter(live(), live().indexOf(f)))))) > 0.999;
function shiftDrag(f: Extrude, P0: THREE.Vector3, e: PointerEvent) {
  if (!sketchFacing(f)) return null;
  const M = moveMatrix(movesAfter(live(), live().indexOf(f)));
  const all = [f, ...[...multi].map(getById).filter((g): g is Extrude => !!g && g !== f && isExtrude(g) && isFlat(g) && Math.abs(V(g.n).dot(V(f.n))) > 0.9999)];
  const loc = (q: Vec) => toLocal(f, V(q)), others = snapPoints(f, all).map(loc);
  return { kind: 'shift', f, f0: structuredClone(f), all: all.map(g => ({ f: g, f0: structuredClone(g) })), inv: M.clone().invert(), P0,
    pl: { ...f, o: P0.toArray(), n: V(f.n).transformDirection(M).toArray() },
    offs: keyPoints(f).map(loc).flatMap(a => others.map(b => [b[0] - a[0], b[1] - a[1]])), // Wege, bei denen ein eigener Punkt mit einem fremden fluchtet
    sx: e.clientX, sy: e.clientY, started: false };
}

el.addEventListener('pointermove', onMove);
function onMove(e: PointerEvent) {
  if (!ready) return;
  setRay(e);
  hoverOrigin(drag ? null : originAt());
  if (tool === 'trim') return showTrim();
  hideSnap();
  if (!drag && (['sphere', 'rect', 'circle', 'ngon', 'slot', 'ellipse'].includes(tool) || (!poly && ['line', 'arc', 'spline', 'aux'].includes(tool)))) sketchPoint(planeFor(sketchOn(pick().face)), e); // Einrasten schon vor dem Klick zeigen
  if (rect3 && !drag) { // 3-Punkt-Rechteck: Breite = Abstand der Maus von der Kante
    const q = sketchPoint(rect3.pl, e), f = q && rect3Feature(q);
    disposeGroup(preview);
    if (f) { preview.add(buildMesh(f, 'preview')); buildDims(f, true); showHud(e, `${fmt(Math.hypot(rect3.b[0] - rect3.a[0], rect3.b[1] - rect3.a[1]))} × ${len(Math.abs(rect3W(q!)))}`); }
    return;
  }
  if (poly && !drag) {
    const q = polyPoint(e);
    if (!q || !poly.pts.length) return;
    const last = poly.pts.at(-1)!;
    poly.hover = q;
    if (poly.arcEnd) { // Vorschau des Bogens durch q
      const b = bulge3(last, poly.arcEnd, q);
      showPoly([...poly.pts.slice(0, -1), [last[0], last[1], b], poly.arcEnd]);
      return showHud(e, b ? 'Punkt auf dem Bogen' : 'auf einer Linie');
    }
    showPoly([...poly.pts, q]);
    if (poly.path !== undefined && !poly.edges) previewPath([...poly.pts, q]);
    if (typed) return showTyped();
    return showHud(e, 'Zahl tippen');
  }
  if (!drag) {
    const h = ['select', 'shell', 'measure'].includes(tool) && pick();
    setHover(!!h && (tool !== 'shell' || !!h.face));
    if (h && tool === 'select') hoverHint(h);
    el.style.cursor = !h || tool === 'measure' ? 'crosshair' : h.edge || h.face?.grip ? 'grab' : 'default'; // Messen: Fadenkreuz trifft genauer als die Hand
    if (tool === 'measure' && measureMode !== 'obj') { // Einrastpunkt fürs Messen schon vor dem Klick zeigen
      const s = measurePoint();
      if (s) { markSnap(s.p, /^(Mitte|Endpunkt)/.test(s.kind) ? 0xff9a3c : 0x4da3ff, 4); snapMark.visible = true; showSnapTip(s.p, s.kind); }
    }
    return;
  }
  setHover(false);
  if (drag.kind === 'box') { // Auswahlrahmen aufziehen
    if (!drag.started && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) return;
    drag.started = true; drag.ex = e.clientX; drag.ey = e.clientY;
    return void Object.assign(boxSel.style, { display: 'block', left: `${Math.min(drag.sx, e.clientX)}px`, top: `${Math.min(drag.sy, e.clientY)}px`,
      width: `${Math.abs(e.clientX - drag.sx)}px`, height: `${Math.abs(e.clientY - drag.sy)}px` });
  }
  if (drag.kind === 'line') {
    if (!drag.arc || !poly) return;
    if (!drag.started && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) return;
    drag.started = true;
    const q = polyPoint(e);
    if (!q) return;
    const pts = arcPts(nearPt(q, poly.pts[0]) ? poly.pts[0] : q), b = pts.at(-2)!, L = Math.hypot(q[0] - b[0], q[1] - b[1]);
    showPoly(pts);
    return showHud(e, `Bogen R ${len(L / 2 / Math.abs(Math.sin(2 * Math.atan(b[2])) || 1e-9))}`);
  }
  if (drag.kind === 'sketch') {
    const b = sketchPoint(drag.pl, e);
    if (!b) return;
    drag.b = b;
    const f = toolFeature(drag.pl, drag.a, drag.b, drag.onFace);
    disposeGroup(preview);
    if (tool === 'rect' && rectMode === '3pt') { // Kante als Linie zeigen
      const w = (r: number[]) => V(drag.pl.o).addScaledVector(V(drag.pl.u), r[0]).addScaledVector(V(drag.pl.v), r[1]);
      preview.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([w(drag.a), w(b)]), new THREE.LineBasicMaterial({ color: 0x4da3ff, depthTest: false })));
      return showHud(e, `${len(Math.hypot(b[0] - drag.a[0], b[1] - drag.a[1]))} · erste Kante`);
    }
    if (f) {
      preview.add(buildMesh(f, 'preview'));
      buildDims(f, true);
      if (typed) showTyped(); else showHud(e, dimLabels.length ? 'Zahl tippen' : `${hudText(f)} · Zahl tippen`);
    }
  } else {
    if (!drag.started) {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) return;
      drag.started = true; pushHistory(); el.style.cursor = 'grabbing';
      if (drag.kind === 'push') drag.more = pullTogether(drag.f, drag.part, [...multi].map(getById)).map(g => {
        // shortcut: Vieleck geht ohne eigenen Bereich mit, die Mitte seines Quaders liegt nicht sicher in der Form
        const q = isFlat(g) && g.type !== 'poly' && regionFeature(features, g, bounds(g).map(([lo, hi]) => (lo + hi) / 2), nextId);
        if (q) { nextId++; add(q); multi.delete(g.id); multi.add(q.id); }
        return { f: q || g, f0: structuredClone(q || g) };
      });
      const r = drag.kind === 'push' && !drag.whole && Math.abs(drag.f.d) < 1e-6 && regionFeature(features, drag.f, drag.P0.toArray(), nextId);
      if (r) { nextId++; add(r); drag.f = r; drag.f0 = structuredClone(r); selId = r.id; } // nur den Bereich ziehen
    }
    if (drag.kind === 'offset') { // Fläche versetzen: Abstand entlang der Normalen, Feature entsteht beim ersten Ziehen
      if (!drag.f) { drag.f = { id: nextId++, type: 'offset', at: drag.at, n: drag.n, d: 0, body: drag.body } satisfies Offset; add(drag.f); selId = drag.f.id; }
      const s = lineParam(drag.P0, drag.D);
      if (s === null) return;
      drag.f.d = snap(s, e, pullStep());
      rebuild();
      return showHud(e, `Versatz: ${len(drag.f.d)}`);
    }
    if (drag.kind === 'edge') { // Wert mit Vorzeichen: in den Körper = Rundung, ins Freie = Fase, durch 0 = Art wechselt, bei 0 scharf
      const v = drag.v0 - (edgeS(drag) - drag.s0), a = snap(Math.abs(v), e, pullStep()), type: EdgeOp['type'] = v > 0 ? 'fillet' : 'chamfer';
      if (!drag.f) {
        drag.f = { id: nextId++, type, at: drag.edge.at, dir: drag.edge.dir, r: 1, body: drag.edge.body } satisfies EdgeOp;
        add(drag.f); selId = drag.f.id;
        // Gezogene Kante gehört zur Markierung: alle markierten Kanten gleich mitrunden
        const others = edgeSel.some(a => sameEdge(a, drag.edge, 4 * pxSize())) ? edgeSel.filter(a => !sameEdge(a, drag.edge, 4 * pxSize())) : [];
        multi.clear(); edgeSel = [];
        drag.more = others.map(a => { const g: EdgeOp = { id: nextId++, type: drag.f.type, at: a.at, dir: a.dir, r: 1, body: a.body }; add(g); multi.add(g.id); return g; });
      }
      drag.more ??= [...multi].map(getById).filter(isEdgeOp);
      drag.sharp = a < 0.5 || Math.abs(v) < 8 * pxSize(); // Zone um 0 (8 px, sonst kaum zu treffen): Kante bleibt scharf, beim Loslassen fällt der Eintrag weg
      for (const o of [drag.f, ...drag.more]) { o.hidden = drag.sharp || undefined; if (!drag.sharp) { o.r = a; o.type = type; } }
      rebuild();
      return showHud(e, drag.sharp ? 'scharf · in den Körper = Rundung, raus = Fase' : `${type === 'fillet' ? 'Radius' : 'Fase'}: ${len(a)}`);
    }
    if (drag.kind === 'plane') { // Ebene entlang ihrer Normalen verschieben
      const s = lineParam(drag.P0, drag.D);
      if (s === null) return;
      drag.f.off = drag.off0 + snap(s, e, pullStep());
      rebuild();
      return showHud(e, `Abstand: ${len(drag.f.off)}`);
    }
    if (drag.kind === 'patd') { // letztes Exemplar folgt der Maus, Abstand = Weg / (Anzahl − 1)
      if (!drag.f || (drag.f[drag.k]?.n ?? 0) < 2) { // neue Richtung (M3)
        const d: PatternDir = { ax: drag.ax, n: Math.max(3, drag.k === 'a' ? patVals.cnt : patVals.cnt2), d: 0 };
        drag.made = true;
        if (drag.f) drag.f.b = d;
        else { drag.f = { id: nextId++, type: 'pattern', src: patTargets(drag.src).map(g => g.id), a: d, body: bodyOf(drag.src) } satisfies Pattern; add(drag.f); patView = null; clearSel(); selId = drag.f.id; }
      }
      const s = lineParam(drag.P0, drag.D), dir = drag.f[drag.k];
      if (s === null) return;
      if (e.altKey) dir.both = true; // Alt beim Ziehen: nach beiden Seiten (I3), zurück über das Häkchen im Seitenfeld
      dir.d = snap(drag.d0 + s / (dir.n - 1), e, pullStep()) || drag.d0;
      rebuild();
      return showHud(e, `Abstand: ${len(dir.d)} · ${dir.n} Stück`);
    }
    if (drag.kind === 'point') {
      delete drag.f.src; // gezogene Projektion wandert nicht mehr mit
      const p = planeHit(drag.f);
      if (!p) return;
      const q = toLocal(drag.f, p).map(x => snap(x, e));
      if (drag.f.type === 'sweep') { // offener Pfad: keine Fläche zu prüfen, Punkt einfach versetzen
        drag.f.pts = drag.f0.pts.map((p: number[], n: number) => n === drag.i ? [q[0], q[1], ...p.slice(2)] : [...p]);
        rebuild();
        return showHud(e, `Pfadpunkt ${fmt(q[0])} / ${len(q[1])}`);
      }
      if (isSlot(drag.f)) drag.f.pts = slotMoveEnd(drag.f0.pts, drag.i, slotPull(drag.f0.pts, drag.i, q)); // Langloch bleibt Langloch, nur die Länge ändert sich
      else movePoint(drag.f, drag.f0, drag.i, q);
      if (constrain(drag.f, [drag.i])) drag.last = drag.f.pts; else drag.f.pts = drag.last ?? drag.f0.pts; // gezogener Punkt bleibt, Rest folgt
      rebuild();
      return showHud(e, `Punkt ${fmt(q[0])} / ${len(q[1])}`);
    }
    if (drag.kind === 'shift') {
      const p = planeHit(drag.pl);
      if (!p) return;
      const a = toLocal(drag.f0, drag.P0.clone().applyMatrix4(drag.inv)), b = toLocal(drag.f0, p.applyMatrix4(drag.inv)), raw = [b[0] - a[0], b[1] - a[1]];
      const { d: [du, dv], hit } = alignShift(raw, e.shiftKey || !display.snap.lines ? [] : drag.offs, 8 * pxSize(), x => snap(x, e)), w = V(drag.f0.u).multiplyScalar(du).addScaledVector(V(drag.f0.v), dv);
      for (const o of drag.all) { Object.assign(o.f, structuredClone(o.f0)); shiftSketch(o.f, w.dot(V(o.f0.u)), w.dot(V(o.f0.v))); }
      rebuild();
      return showHud(e, `verschoben ${fmt(du)} / ${len(dv)}${hit ? ' · ausgerichtet' : ''}`);
    }
    const s = lineParam(drag.P0, drag.D);
    if (s === null) return;
    let [label, val] = applyPush(drag.f, drag.f0, drag.part, drag.k, snap(s, e, pullStep()), drag.i);
    if (drag.part === 'end' && !e.shiftKey && !drag.f.rev) { // an Höhen anderer Flächen einrasten (I6), Shift = frei
      drag.levels ??= faceLevels(drag.f0);
      const t = drag.levels.reduce((b: number | null, x: number) => Math.abs(x - drag.f.d) < 8 * pxSize() && (b === null || Math.abs(x - drag.f.d) < Math.abs(b - drag.f.d)) ? x : b, null);
      if (t !== null && Math.abs(t) > 1e-6) { drag.f.d = t; label = 'bis Fläche'; val = Math.abs(t); }
    }
    if (drag.part === 'end' && drag.f.onFace && !drag.f.rev && drag.f.d < 0) { // über den Boden hinaus = durch alles (I5); Tiefe des Körpers einmal je Ziehen messen
      drag.T ??= bodyDepth(drag.f0);
      if (drag.T && -drag.f.d >= drag.T) { drag.f.d = -drag.T; drag.f.thru = true; label = 'durch alles'; val = drag.T; }
    }
    for (const o of drag.more ?? []) applyPush(o.f, o.f0, 'end', drag.k, snap(s, e, pullStep()));
    if (drag.f.thru) for (const o of drag.more ?? []) if (o.f.onFace) { o.f.d = drag.f.d; o.f.thru = true; } // mitgezogene Bohrungen ebenso
    if (drag.part === 'seg' || drag.part === 'arc') { // verschobene Seite bleibt, Abhängigkeiten ziehen den Rest nach
      if (constrain(drag.f, [drag.i, (drag.i + 1) % drag.f.pts.length])) drag.last = drag.f.pts; else drag.f.pts = drag.last ?? drag.f0.pts;
    }
    rebuild();
    if (typed) showTyped(); else showHud(e, `${label}: ${len(val)}${isCut(drag.f) ? ' (Schnitt)' : ''} · Zahl tippen`);
  }
}

el.addEventListener('pointerup', e => {
  if (!drag) return;
  onMove(e); // Endposition übernehmen
  hud.style.display = 'none';
  if (drag.kind === 'sketch' && !drag.armed && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) { // nur geklickt: Form folgt der Maus bis zum nächsten Klick
    drag.armed = true; controls.enabled = true;
    return showHud(e, 'nochmal klicken = fertig · Maß tippen + Enter · Esc = abbrechen');
  }
  if (drag.kind === 'sketch' && !finishSketch()) { drag.armed = true; controls.enabled = true; return showHud(e, TOO_THIN); }
  if (drag.kind === 'box') boxSelect(drag);
  if (drag.kind === 'edge' && !drag.started && !drag.f && !drag.arrow) { // nur Klick auf den Pfeil: Auswahl bleibt
    const near = (a: { at: Vec; dir: Vec }) => sameEdge(a, drag.edge, 4 * pxSize());
    edgeSel = e.shiftKey || e.ctrlKey ? (edgeSel.some(near) ? edgeSel.filter(a => !near(a)) : [...edgeSel, drag.edge]) : [drag.edge];
    selId = selBody = null; multi.clear();
  }
  if (drag.kind === 'line' && drag.arc && drag.started && poly) {
    const q = polyPoint(e), first = poly.pts[0];
    const tan = { t: 'tan' as const, i: poly.pts.length - 1, j: poly.pts.length - 2 }; // gezogener Bogen schließt tangential an: als Abhängigkeit merken
    if (q && nearPt(q, first)) { poly.pts = arcPts(first).slice(0, -1); (poly.cons ??= []).push(tan); finishPoly(); } // Bogen schließt die Form
    else if (q) { poly.pts = arcPts(q); (poly.cons ??= []).push(tan); }
  }
  if (drag.kind === 'line' && drag.arc && !drag.started && poly && tool === 'line' && !poly.smooth) { drag = null; controls.enabled = true; return finishPoly(false); } // Klick auf den letzten Punkt
  hideSnap();
  const wasLine = drag.kind === 'line';
  if (drag.kind === 'push') for (const o of [drag, ...drag.more ?? []]) if (o.f.and && Math.abs(o.f.d) < 1e-6) { features = features.filter(f => f !== o.f); multi.delete(o.f.id); } // flacher Bereich bringt nichts
  if (drag.kind === 'point' && !drag.started) corner = corner && corner.id === drag.f.id && corner.i === drag.i ? null : { id: drag.f.id, i: drag.i }; // Klick auf Punkt: Ecke wählen bzw. abwählen
  if (drag.kind === 'edge' && drag.sharp) dropEdgeOps([drag.f, ...drag.more]); // bis auf 0 zurückgezogen
  if (drag.kind === 'offset' && drag.f && Math.abs(drag.f.d) < 1e-6) features = features.filter(f => f !== drag.f);  // Versatz 0 bringt nichts
  if (drag.kind === 'patd' && drag.made && !drag.f[drag.k].d) { if (drag.k === 'b') delete drag.f.b; else { features = features.filter(f => f !== drag.f); selId = null; } } // hin und zurück gezogen: Abstand 0 bringt nichts
  drag = null;
  controls.enabled = true;
  if (!wasLine) refresh();
});

// ---------- UI ----------
let lastTool: Tool = 'rect'; // Leertaste wählt es wieder
const rect3W = (q: number[]) => { const { a, b } = rect3!, L = Math.hypot(b[0] - a[0], b[1] - a[1]); return ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])) / L; };
const rect3Feature = (q: number[]) => polyFeature(rect3!.pl, rect3Pts(rect3!.a, rect3!.b, rect3W(q)), nextId, rect3!.onFace);
// Aufklappmenüs der Werkzeugleiste: Art des Rechtecks, Ecken des Vielecks
const MENUS: Record<string, [string, string][]> = { xf: [['move', 'Verschieben / Drehen (Griffe)'], ['values', 'Verschieben, Drehen, Skalieren um Werte'], ['axis', 'Drehen um Achse (Kante anklicken)'], ['align', 'Ausrichten (Fläche auf Fläche)'], ['pattern', 'Muster'], ['mirror', 'Spiegeln']], measure: [['obj', 'Objekt'], ['p2p', 'Punkt zu Punkt'], ['ang', 'Winkel (3 Punkte)']], rect: [['diag', 'Diagonal'], ['center', 'Mitte'], ['3pt', '3 Punkte']], ngon: [['c', 'Aus der Mitte'], ['e', 'Über eine Seite'], ['p', 'Punkte einzeln (Linie)'], ['3', 'Dreieck'], ['5', 'Fünfeck'], ['6', 'Sechseck'], ['8', 'Achteck']] };
const flyout = $('flyout');
function modeLabels() {
  document.querySelector('#toolbar [data-tool="rect"] .mode')!.textContent = MENUS.rect.find(m => m[0] === rectMode)![1];
  document.querySelector('#toolbar [data-tool="ngon"] .mode')!.textContent = `${sides} Ecken${ngonMode === 'e' ? ', Seite' : ''}`;
  document.querySelector('#toolbar [data-tool="measure"] .mode')!.textContent = MENUS.measure.find(m => m[0] === measureMode)![1];
}
// Rechtsklick auf ein Werkzeug mit Untermenü öffnet es ebenfalls (großes Ziel statt nur des ▾-Knopfs)
document.querySelectorAll<HTMLElement>('#toolbar .dd[data-menu]').forEach(d => d.parentElement!.oncontextmenu = e => { e.preventDefault(); d.click(); });
document.querySelectorAll<HTMLElement>('#toolbar .dd[data-menu]').forEach(d => d.onclick = e => {
  e.stopPropagation();
  const m = d.dataset.menu!, r = d.parentElement!.getBoundingClientRect(), cur = m === 'rect' ? rectMode : m === 'measure' ? measureMode : m === 'xf' ? '' : String(sides);
  flyout.replaceChildren(...MENUS[m].map(([v, label]) => {
    const b = document.createElement('button');
    b.textContent = label; b.classList.toggle('on', v === cur || m === 'ngon' && v === ngonMode);
    b.onclick = () => { if (m === 'xf') { flyout.style.display = 'none'; return transformAct(v); } if (m === 'rect') rectMode = v as typeof rectMode; else if (m === 'measure') { measureMode = v as typeof measureMode; measure = []; disposeGroup(preview); setMeasureLabel(null); } else if (v === 'p') { flyout.style.display = 'none'; return setTool('line'); } else if (v === 'c' || v === 'e') ngonMode = v; else sides = +v; flyout.style.display = 'none'; setTool(m as Tool); modeLabels(); };
    return b;
  }));
  Object.assign(flyout.style, { display: 'block', left: `${r.right + 6}px`, top: `${r.top}px` });
});
addEventListener('pointerdown', e => { if (!flyout.contains(e.target as Node)) flyout.style.display = 'none'; }, true);
modeLabels();
function setTool(t: Tool) {
  dims.classList.toggle('pass', t !== 'select'); // beim Zeichnen klickt man durch die Maße hindurch
  rect3 = null;
  if (drag?.kind === 'sketch' && drag.armed) { drag = null; disposeGroup(preview); hud.style.display = 'none'; } // halb gesetzte Form verwerfen
  const keep = poly && !poly.smooth && ['line', 'arc'].includes(t) && ['line', 'arc'].includes(tool); // zwischen Linie und Bogen wechseln
  if (t !== tool && !keep) { cancelPoly(); measure = []; measureN = []; setMeasureLabel(null); }
  if (poly) poly.arcEnd = undefined;
  if (t !== 'select') lastTool = t;
  typed = '';
  tool = t;
  document.querySelectorAll<HTMLButtonElement>('#toolbar button').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  if (ready) showHint(t === 'measure' ? MEASURE_HINT[measureMode] : HINTS[t]); // solange der Kern lädt, bleibt die Ladeanzeige stehen (Klicks wirken noch nicht)
}
document.querySelectorAll<HTMLButtonElement>('#toolbar button[data-tool]').forEach(b => b.onclick = () => setTool(b.dataset.tool as Tool));
// Verschieben/Drehen, Muster, Spiegeln aus der Leiste: wirken auf die Auswahl (Körper bzw. Skizze/Schritt) und öffnen das passende Feld
document.querySelectorAll<HTMLButtonElement>('#toolbar button[data-act]').forEach(b => b.onclick = () => transformAct(b.dataset.act!));
// Transformieren: wirkt auf den ausgewählten Körper (bzw. den Körper des ausgewählten Schritts); Muster/Spiegeln einer
// ausgewählten Skizze bleiben beim Skizzen-Feld. Drehen um Achse und Ausrichten fragen Kante bzw. Flächen per Klick ab.
let xfPick: { b: number; kind: 'axis' | 'from' | 'to'; p?: THREE.Vector3; n?: THREE.Vector3 } | null = null;
function transformAct(act: string) {
  const f = getSel();
  if (selBody === null && !f) return showHint('Erst einen Körper (im Baum oder per Doppelklick) oder eine Skizze auswählen');
  setTool('select');
  const bodyOfSel = (g: Feature) => g.type === 'combine' || g.type === 'plane' ? null : g.type === 'move' ? g.body : bodyOf(g);
  if (act === 'move' && selBody === null && !multi.size && f && isExtrude(f) && isFlat(f) && !bodyIds.includes(bodyOf(f))) { // reine Skizze ohne Körper: Griffe verschieben sie in ihrer Ebene (T1)
    if (movesAfter(features, features.indexOf(f)).length) return showHint('Der Körper dieser Skizze wurde danach bewegt: Skizze vor dem Verschieben-Schritt ändern');
    gizmoSketch = f; return attachGizmo('translate');
  }
  if (selBody !== null || !isExtrude(f!) || !['pattern', 'mirror'].includes(act)) { // Körper: Griffe, Werte, Achse, Ausrichten, Muster
    const bb = selBody ?? (f ? bodyOfSel(f) : null);
    // mehrere markiert (Strg+A): alle ihre Körper gehen mit
    const more = act === 'move' && selBody === null ? [...new Set([...multi].map(id => getById(id)).filter((g): g is Feature => !!g).map(bodyOfSel))].filter((b): b is number => b !== null && b !== bb && bodyIds.includes(b)) : [];
    if (bb === null || !bodyIds.includes(bb)) return showHint('Dieser Schritt gehört zu keinem Körper');
    clearSel(); selBody = bb; refresh();
    if (act === 'move') { attachGizmo('translate'); gizmoMore = more; if (more.length) { attachGizmo('translate'); showNotice(`${more.length + 1} Körper werden zusammen verschoben`); } return; }
    if (act === 'axis') { xfPick = { b: bb, kind: 'axis' }; return showNotice('Drehachse: gerade Kante anklicken (Winkel aus „Genau verschieben / drehen“) · Esc = abbrechen'); }
    if (act === 'align') { xfPick = { b: bb, kind: 'from' }; return showNotice('Ausrichten: erst eine ebene Fläche dieses Körpers anklicken · Esc = abbrechen'); }
  }
  if (act === 'pattern' || act === 'mirror') {
    // Markierte gerade Hilfslinie ist der Bezug, nicht das, was vervielfältigt wird
    const sel = [selId, ...multi].map(id => id === null ? undefined : getById(id)).filter((g): g is Extrude => !!g && isExtrude(g));
    const parts = sel.filter(g => !noFace(g)), marked = sel.find(g => lineOf(g.id));
    if (selBody === null && parts.length && sel.length > parts.length) { multi.clear(); selId = parts[0].id; parts.slice(1).forEach(g => multi.add(g.id)); }
    patView = { mode: act === 'mirror' ? 'mir' : 'lin', key: selBody !== null ? `b${selBody}` : `s${selId}` };
    patVals.ax = selBody !== null ? 'Z' : 'u'; patRef = null;
    const near = parts[0] && [...lineChoices()].reverse().find(g => Math.abs(V(g.n).dot(V(parts[0].n))) > 0.999 && Math.abs(V(g.o).sub(V(parts[0].o)).dot(V(g.n))) < 1e-6);
    const ref = marked ?? (act === 'mirror' ? near : undefined);
    if (ref) patVals.ax = `l${ref.id}`;
    return refresh();
  }
  const d = panel.querySelector<HTMLDetailsElement>('details.vals');
  if (d) { d.open = true; d.scrollIntoView({ block: 'nearest' }); }
  showNotice('Werte eintragen, dann Verschieben, Drehen oder Skalieren');
}
// Klick während „Drehen um Achse“ / „Ausrichten“: legt eine Bewegung des Körpers an (wie die Griffe, mit Rückgängig)
function xfClick(h: Hit | null, edge: EdgeHit | null) {
  const x = xfPick!, move = (c: THREE.Vector3, q: THREE.Quaternion, t: THREE.Vector3) => {
    xfPick = null; clearSel(); selBody = x.b; pushHistory();
    add({ id: nextId++, type: 'move', body: x.b, c: c.toArray() as Vec, q: q.toArray(), t: t.toArray() as Vec }); refresh();
  };
  if (x.kind === 'axis') {
    if (!edge) return showHint('Keine Kante getroffen – gerade Kante anklicken · Esc = abbrechen');
    const ang = parseFloat(panel.querySelector<HTMLInputElement>('.ang')?.value ?? '90') || 90;
    move(V(edge.at), new THREE.Quaternion().setFromAxisAngle(V(edge.dir).normalize(), ang * Math.PI / 180), new THREE.Vector3());
    return showNotice(`Um die Kante gedreht (${ang}°) · Winkel im Seitenfeld unter „Genau verschieben / drehen“`);
  }
  if (!h) return showHint('Keine Fläche getroffen · Esc = abbrechen');
  if (x.kind === 'from') {
    if (h.body !== x.b) return showHint('Bitte eine Fläche des ausgewählten Körpers anklicken');
    xfPick = { ...x, kind: 'to', p: h.point.clone(), n: h.n.clone() };
    return showHint('Jetzt die Zielfläche anklicken: die Fläche legt sich flach darauf');
  }
  // Quellfläche dreht sich gegen die Zielnormale und liegt dann mit dem Klickpunkt auf dem Zielpunkt
  move(x.p!, new THREE.Quaternion().setFromUnitVectors(x.n!.clone().normalize(), h.n.clone().normalize().negate()), h.point.clone().sub(x.p!));
  showNotice('Ausgerichtet · Rückgängig mit Strg+Z');
}

const panel = $('panel');
// ---------- Benannte Maße (F7): Parameter-Liste unter den Schritten, Namen in jedem Maßfeld des Seitenfelds ----------
let params: Record<string, number> = {};
const paramsEl = document.createElement('div');
const BOUND_LABEL: Record<string, string> = { 'p.w': 'Breite', 'p.h': 'Tiefe', 'p.r': 'Radius', 'p.ry': 'Radius 2', d: 'Höhe/Tiefe', t: 'Wandstärke', r: 'Maß', rib: 'Rippe', 'lip.w': 'Lippe Breite', 'lip.h': 'Lippe Höhe', 'lip.c': 'Spiel', off: 'Abstand' };
function setParams() {
  const errs = applyParams(features, params);
  refresh(); renderParams();
  if (errs.length) showNotice(`Parameter: ${errs.join(' · ')}`);
}
function renderParams() {
  paramsEl.innerHTML = `<h3 class="ph">Parameter</h3>` + Object.entries(params).map(([k, v]) =>
    `<div class="prow"><span>${esc(k)}</span><input class="pv" data-k="${esc(k)}" value="${uval(v)}" inputmode="decimal"><button data-del="${esc(k)}" title="Parameter löschen">✕</button></div>`).join('')
    + `<div class="prow" title="Name = Wert; der Name geht dann in jedem Maßfeld, auch in Rechnungen wie breite/2 + 3"><input class="pn" placeholder="Name">=<input class="pnv" placeholder="Wert" inputmode="decimal"></div>`;
  const val = (x: HTMLInputElement) => { try { return evalExpr(x.value, varsIn(params, U())) * U(); } catch (e) { showNotice(e instanceof Error ? e.message : String(e)); return NaN; } };
  paramsEl.querySelectorAll<HTMLInputElement>('.pv').forEach(x => x.onchange = () => { const v = val(x); if (!isFinite(v)) return renderParams(); pushHistory(); params[x.dataset.k!] = v; setParams(); });
  paramsEl.querySelectorAll<HTMLButtonElement>('[data-del]').forEach(b => b.onclick = () => { pushHistory(); delete params[b.dataset.del!]; setParams(); });
  const pn = paramsEl.querySelector<HTMLInputElement>('.pn')!, pnv = paramsEl.querySelector<HTMLInputElement>('.pnv')!;
  pn.onchange = pnv.onchange = () => {
    const name = pn.value.trim();
    if (!name || !pnv.value.trim()) return;
    if (!PARAM_NAME.test(name)) return showNotice('Name: Buchstaben, Ziffern und _ , mit einem Buchstaben vorn');
    if (Object.hasOwn(params, name)) return showNotice(`„${name}“ gibt es schon`);
    const v = val(pnv);
    if (!isFinite(v)) return;
    pushHistory(); params[name] = v; setParams();
  };
}
renderParams();
// Maßfelder als Textfelder (Zahl oder Ausdruck); Pfeil hoch/runter zählt bei reinen Zahlen weiter wie vorher
const numberLike = (x: EventTarget | null): x is HTMLInputElement => x instanceof HTMLInputElement && !!x.dataset.num;
new MutationObserver(() => {
  panel.querySelectorAll<HTMLInputElement>('input[type=number]').forEach(x => { x.dataset.num = x.step || '1'; x.type = 'text'; x.inputMode = 'decimal'; });
  const f = selId !== null ? getById(selId) : undefined;
  if (f?.ex && !panel.querySelector('.bound') && panel.style.display !== 'none') panel.insertAdjacentHTML('beforeend', `<p class="bound" style="color:var(--accent);margin:6px 0 0">`
    + Object.entries(f.ex).map(([p, b]) => `${esc(BOUND_LABEL[p] ?? p)} = ${esc(b.e)}`).join('<br>') + '</p>');
}).observe(panel, { childList: true });
panel.addEventListener('keydown', e => {
  const x = e.target;
  if (!numberLike(x) || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || !/^\s*-?\d*[.,]?\d+\s*$/.test(x.value)) return;
  e.preventDefault();
  x.value = String(+(parseFloat(x.value.replace(',', '.')) + (e.key === 'ArrowUp' ? 1 : -1) * +x.dataset.num!).toFixed(4));
  x.dispatchEvent(new Event('change', { bubbles: true })); // wie eine Eingabe: alte Bindung fällt weg
});
// Bindung merken: vor dem Feld-Handler den Schritt festhalten, danach das geänderte Maß suchen, das dem Ausdruck entspricht
let bindFrom: { id: number; before: unknown; text: string; u: number } | null = null;
panel.addEventListener('change', e => {
  const f = selId !== null ? getById(selId) : undefined;
  bindFrom = numberLike(e.target) && f ? { id: f.id, before: JSON.parse(JSON.stringify(f)), text: e.target.value.trim(), u: U() } : null;
}, true);
panel.addEventListener('change', () => {
  const b = bindFrom, f = b && getById(b.id);
  bindFrom = null;
  if (!b || !f) return;
  let v: number;
  try { v = evalExpr(b.text, varsIn(params, b.u)) * b.u; } catch { return; }
  const at = (p: string) => p.split('.').reduce<any>((o, k) => o?.[k], f), same = (p: string) => Math.abs(at(p) - v) < 1e-6;
  const changed = changedNumbers(b.before, f);
  let hit = changed.filter(same);
  if (!changed.length) hit = changedNumbers({}, f).filter(same); // gleicher Wert wie vorher: das Maß mit diesem Wert, wenn eindeutig
  for (const p of changed) delete f.ex?.[p]; // überschrieben: alte Bindung weg
  if (usesNames(b.text) && hit.length === 1) (f.ex ??= {})[hit[0]] = { e: b.text, u: b.u };
  if (f.ex && !Object.keys(f.ex).length) delete f.ex;
  save(); renderPanel();
});
function renderPanel() {
  renderFeaturePanel();
  const f = getSel(), c = f && !edgeSel.length && confirms.get(f.id);
  if (!f || !c) return;
  panel.insertAdjacentHTML('beforeend', `<p style="color:var(--muted);margin:6px 0 4px">Bezug nur unsicher wiedergefunden (gelb). Passt die Lage, hier bestätigen.</p><button class="confirm">Bezug übernehmen</button>`);
  panel.querySelector<HTMLButtonElement>('.confirm')!.onclick = () => { pushHistory(); Object.assign(f, c); confirms.delete(f.id); refresh(); };
}
// Knopf „Konstruktion“: wandelt die Skizze und alle mitmarkierten um und zurück
const auxHtml = (f: Extrude) => canAux(f) ? `<button class="act toAux" title="Konstruktion bildet keine Fläche und keinen Körper, dient nur zum Einrasten (grün gestrichelt)">${f.aux ? 'Zurück zur Skizze' : 'Zu Konstruktion machen'}</button>` : '';
function bindAux(f: Extrude) {
  const b = panel.querySelector<HTMLButtonElement>('.toAux');
  if (b) b.onclick = () => {
    const all = [f, ...[...multi].map(getById).filter((g): g is Extrude => !!g && g !== f && isExtrude(g) && canAux(g))];
    const next = new Map(all.map(g => [g.id, withAux(g, !f.aux)]));
    if ([...next.values()].includes(null)) return showNotice('Geht nicht: diese geschlossene Form hat keine Fläche (zu klein oder überkreuzt)');
    pushHistory(); features = features.map(g => next.get(g.id) ?? g); refresh();
  };
}
function renderFeaturePanel() {
  const f = getSel();
  panel.classList.remove('wide');
  if (patView && patView.key !== (f && selBody === null ? `s${f.id}` : `b${selBody}`)) patView = null; // Auswahl gewechselt
  if (edgeSel.length) { panel.style.display = 'block'; return renderEdgeSetPanel(); }
  if (!f && selBody !== null) { panel.style.display = 'block'; return renderBodyPanel(selBody); }
  if (!f) { panel.style.display = 'none'; return; }
  panel.style.display = 'block';
  if (isExtrude(f) && noFace(f) && f.pts) { // Rechteck und Kreis als Konstruktion: unten, mit ihren Maßfeldern
    panel.innerHTML = `<h3>${esc(nameOf(f))} #${f.id}</h3><p style="color:var(--muted);margin:4px 0">${f.aux ? 'Bildet keine Fläche, dient zum Einrasten.' : 'Offene Linie, bildet keine Fläche (Klick auf den Anfangspunkt beim Zeichnen schließt zur Fläche).'} Punkte ziehen = ändern.</p>`
      + (f.type === 'line' && bodyIds.includes(bodyOf(f)) ? (f.rib ? `<label title="Wand mittig auf der Skizzenebene, quer zur Linie bis an den Körper; 0 = keine Rippe">Rippe, Dicke <input type="number" step="0.5" min="0" class="rib" value="${uval(f.rib)}"></label>`
        : `<button class="act rib" title="Wand mittig auf der Skizzenebene, quer zur Linie bis an den Körper">Rippe</button>`)
        + (linePlane(f, 0) ? `<button class="act cut">Körper hier teilen</button>` : `<p style="color:var(--muted);margin:4px 0">Teilen geht nur an einer geraden Linie.</p>`) : '')
      + auxHtml(f) + `<button class="del">Löschen</button>`;
    bindAux(f);
    const rib = panel.querySelector<HTMLElement>('.rib');
    if (rib instanceof HTMLButtonElement) rib.onclick = () => { pushHistory(); f.rib = 3; refresh(); };
    else if (rib instanceof HTMLInputElement) rib.onchange = () => { const v = mmOf(rib); if (!isFinite(v) || v < 0) return refresh(); pushHistory(); if (v > 0) f.rib = v; else delete f.rib; refresh(); };
    const cut = panel.querySelector<HTMLButtonElement>('.cut');
    if (cut) cut.onclick = () => { // Schnittebene senkrecht durch die Linie (ausgeblendet) + Teilen; beide Hälften sind eigene Körper
      const pl = linePlane(f, nextId++)!;
      const sp = { id: nextId++, type: 'split' as const, body: bodyOf(f), plane: pl.id };
      pushHistory(); add({ ...pl, name: `Schnittebene (Linie #${f.id})` }, sp); selId = sp.id; refresh();
    };
    return panel.querySelector<HTMLButtonElement>('.del')!.onclick = deleteSel;
  }
  if (f.type === 'sweep') {
    panel.innerHTML = `<h3>${esc(nameOf(f))} #${f.id}</h3><p style="color:var(--muted);margin:4px 0">Profil #${f.profile} · Pfad ${f.closed ? 'geschlossen' : 'offen'}, ${f.closed ? f.pts.length : f.pts.length - 1} Abschnitte</p>` +
      `<label>Abziehen <input type="checkbox" class="sub"${f.sub ? ' checked' : ''} style="width:auto"></label><button class="del">Löschen</button>`;
    panel.querySelector<HTMLInputElement>('.sub')!.onchange = e => { pushHistory(); f.sub = (e.target as HTMLInputElement).checked || undefined; refresh(); };
    return panel.querySelector<HTMLButtonElement>('.del')!.onclick = deleteSel;
  }
  if (f.type === 'pattern') return renderPatternPanel(f);
  if (f.type === 'image') {
    const c = calib?.id === f.id ? calib : null, d = c?.pts.length === 2 ? Math.hypot(c.pts[0][0] - c.pts[1][0], c.pts[0][1] - c.pts[1][1]) : 0;
    panel.innerHTML = `<h3>${esc(nameOf(f))}</h3><p style="color:var(--muted);margin:4px 0">Zum Nachzeichnen, nicht im Export. Auf der Ebene skizzieren (Quadrat am Ursprung anklicken).</p>
      <label>Ebene <select class="ipl">${(['xy', 'xz', 'yz'] as const).map(k => `<option value="${k}"${f.pl === k ? ' selected' : ''}>${k.toUpperCase()}-Ebene</option>`).join('')}</select></label>
      <label>Breite <input type="number" step="1" class="iw" value="${uval(f.w)}"></label><label>Mitte X <input type="number" step="1" class="ix" value="${uval(f.x)}"></label><label>Mitte Y <input type="number" step="1" class="iy" value="${uval(f.y)}"></label>
      ${d ? `<label>Gemessen ${len(d)} · echte Länge <input type="number" step="0.5" class="ical"></label>` : `<button class="act cal">${c ? `Punkt ${c.pts.length + 1} im Bild anklicken …` : 'Maßstab: 2 Punkte anklicken'}</button>`}
      <button class="del">Löschen</button>`;
    const set = (k: 'w' | 'x' | 'y', v: number) => { if (!isFinite(v) || (k === 'w' && v <= 0)) return; pushHistory(); f[k] = v; refresh(); };
    panel.querySelector<HTMLInputElement>('.iw')!.onchange = e => set('w', mmOf(e.target as HTMLInputElement));
    panel.querySelector<HTMLInputElement>('.ix')!.onchange = e => set('x', mmOf(e.target as HTMLInputElement));
    panel.querySelector<HTMLInputElement>('.iy')!.onchange = e => set('y', mmOf(e.target as HTMLInputElement));
    panel.querySelector<HTMLSelectElement>('.ipl')!.onchange = e => { pushHistory(); f.pl = (e.target as HTMLSelectElement).value as RefImage['pl']; refresh(); };
    const cal = panel.querySelector<HTMLButtonElement>('.cal');
    if (cal) cal.onclick = () => { calib = { id: f.id, pts: [] }; renderPanel(); showHint('Zwei Punkte im Bild anklicken, deren Abstand du kennst'); };
    const ical = panel.querySelector<HTMLInputElement>('.ical');
    if (ical) { ical.focus(); ical.onchange = () => { // um den Ursprung der Ebene skalieren: Mitte wandert mit, das Bild bleibt deckungsgleich
      const k = mmOf(ical) / d;
      if (!(k > 0) || !isFinite(k)) return;
      pushHistory(); f.w *= k; f.x *= k; f.y *= k; calib = null; refresh();
    }; }
    return panel.querySelector<HTMLButtonElement>('.del')!.onclick = deleteSel;
  }
  if (f.type === 'move' || f.type === 'combine' || f.type === 'split' || f.type === 'drop' || f.type === 'loft' || f.type === 'mesh') {
    panel.innerHTML = `<h3>${esc(nameOf(f))}</h3>${f.type === 'mesh' ? `<p style="color:var(--muted);margin:4px 0">Netz zum Messen und Nachzeichnen (auf eine Fläche skizzieren). Kein Körper, nicht im Export.</p>` : ''}<button class="del">Löschen</button>`;
    return panel.querySelector<HTMLButtonElement>('.del')!.onclick = deleteSel;
  }
  if (f.type === 'import') return renderImportPanel(f);
  if (f.type === 'shell') return renderShellPanel(f);
  if (f.type === 'plane') {
    panel.innerHTML = `<h3>Ebene #${f.id}</h3><label>Abstand <input type="number" step="0.5" value="${uval(f.off)}"></label><button class="del">Löschen</button>`;
    const inp = panel.querySelector('input')!;
    inp.onchange = () => { const v = mmOf(inp); if (isFinite(v)) { pushHistory(); f.off = v; refresh(); } };
    return panel.querySelector<HTMLButtonElement>('.del')!.onclick = deleteSel;
  }
  if (f.type === 'offset') {
    panel.innerHTML = `<h3>${esc(nameOf(f))} #${f.id}</h3><label>Versatz <input type="number" step="0.5" value="${uval(f.d)}"></label><button class="del">Löschen</button>`;
    const inp = panel.querySelector('input')!;
    inp.onchange = () => { const v = mmOf(inp); if (isFinite(v)) { pushHistory(); f.d = v; refresh(); } };
    return panel.querySelector<HTMLButtonElement>('.del')!.onclick = deleteSel;
  }
  if (f.type === 'draft') {
    panel.innerHTML = `<h3>${esc(nameOf(f))} #${f.id}</h3><p>${1 + (f.more?.length ?? 0)} Fläche(n), unten bleibt die Kante. Shift+Rechtsklick → weitere Fläche dazu.</p>
      <label>Winkel ° (− = oben breiter) <input type="number" step="0.5" min="-44" max="44" value="${f.a}"></label><button class="del">Löschen</button>`;
    const inp = panel.querySelector('input')!;
    inp.onchange = () => { // Grad, keine Länge: ohne Umrechnung in Zoll, Komma erlaubt
      let v = NaN; try { v = evalExpr(inp.value, params); } catch (e) { showNotice(e instanceof Error ? e.message : String(e)); }
      if (isFinite(v) && Math.abs(v) < 45) { pushHistory(); f.a = v; refresh(); } else renderPanel();
    };
    return panel.querySelector<HTMLButtonElement>('.del')!.onclick = deleteSel;
  }
  if (f.type === 'remove') {
    panel.innerHTML = `<h3>${esc(nameOf(f))} #${f.id}</h3><p>${1 + (f.more?.length ?? 0)} Fläche(n). Shift+Rechtsklick → weitere Fläche dazu.</p><button class="del">Löschen</button>`;
    return panel.querySelector<HTMLButtonElement>('.del')!.onclick = deleteSel;
  }
  if (f.type === 'text') {
    panel.innerHTML = `<h3>Text #${f.id}</h3><label>Text <input class="tx"></label>
      <label>Schrifthöhe <input type="number" step="0.5" class="ts" value="${uval(f.size)}"></label>
      <label>Höhe (− = graviert) <input type="number" step="0.5" class="td" value="${uval(f.d)}"></label><button class="del">Löschen</button>`;
    const tx = panel.querySelector<HTMLInputElement>('.tx')!;
    tx.value = f.text; // nicht als HTML einsetzen
    tx.onchange = () => { pushHistory(); f.text = tx.value; refresh(); };
    panel.querySelector<HTMLInputElement>('.ts')!.onchange = e => { const v = mmOf(e.target as HTMLInputElement); if (v > 0) { pushHistory(); f.size = v; refresh(); } };
    panel.querySelector<HTMLInputElement>('.td')!.onchange = e => { const v = mmOf(e.target as HTMLInputElement); if (isFinite(v) && v) { pushHistory(); f.d = v; refresh(); } };
    return panel.querySelector<HTMLButtonElement>('.del')!.onclick = deleteSel;
  }
  if (!isExtrude(f)) return renderEdgePanel(f);
  if (patView) return renderSketchPat(f);
  const fields = f.type === 'rect' ? [['X', 'p.x'], ['Y', 'p.y'], ['Breite', 'p.w'], ['Tiefe', 'p.h'], ['Höhe', 'd']]
    : f.p.ry ? [['Mitte X', 'p.cx'], ['Mitte Y', 'p.cy'], ['Halbachse X', 'p.r'], ['Halbachse Y', 'p.ry'], ['Höhe', 'd']]
    : f.type === 'circle' ? [['Mitte X', 'p.cx'], ['Mitte Y', 'p.cy'], ['Radius', 'p.r'], ['Höhe', 'd']]
    : [['Höhe', 'd']];
  if (f.aux) fields.pop(); // Konstruktion hat keine Höhe
  if (f.rev) fields.splice(-1, 1, ...f.ball ? [] : [['Winkel °', 'rev']]);
  const get = (k: string): number => k.split('.').reduce((o: any, p) => o[p], f);
  const name = nameOf(f);
  const other = multi.size === 1 ? getById([...multi][0]) : undefined, loftTo = isFlat(f) && !f.aux && other && isExtrude(other) && isFlat(other) && !noFace(other) ? other : null;
  const revHtml = `<label>Drehen um <select class="revAx"><option value="">–</option><option value="u">x-Achse der Skizze</option><option value="v">y-Achse der Skizze</option><option value="edge">Kante anklicken …</option></select></label>`;
  // Seltenes zugeklappt (T10.14)
  const more = f.aux ? '' : (isFlat(f) && !f.and && !f.smooth ? `<label>Versatz <input type="number" step="0.5" value="${uval(2)}" class="off"></label><button class="act addOff">Versatz anlegen</button>` : '') +
    (isFlat(f) && !f.rev ? revHtml : '') +
    (isFlat(f) ? `<button class="act sw" data-ax="u">Zug: Pfad zeichnen</button><button class="act sw" data-ax="v">Zug: Pfad quer dazu</button>` : '') +
    (!loftTo && isFlat(f) ? `<p style="color:var(--muted);margin:4px 0">Übergang: zweite Skizze mit Shift+Klick dazu</p>` : '') +
    (f.type === 'circle' && isCut(f) && !f.rev ? `<button class="act cb">Senkung anlegen</button>` : '') +
    (f.type === 'circle' && !f.rev && !f.p.ry && !isFlat(f) ? `<label title="Bolzen = Außengewinde, Bohrung = Innengewinde; setzt den Ø">Gewinde <select class="thd"><option value="">–</option>${Object.keys(THREAD_SPECS).map(m => `<option${f.thread && THREAD_SPECS[m].D === f.thread.D && THREAD_SPECS[m].P === f.thread.P ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select></label>` : '') +
    (['rect', 'poly', 'line'].includes(f.type) && !f.smooth ? `<label title="Punkt anklicken = nur diese Ecke">${corner?.id === f.id ? `Ecke (Punkt ${corner.i + 1})` : 'Alle Ecken'} <input type="number" step="0.5" value="${uval(2)}" class="cr"></label><button class="act crR">Runden</button><button class="act crF">Fasen</button>` : '');
  panel.innerHTML = `<h3>${esc(name)} #${f.id}</h3>` +
    fields.map(([l, k]) => `<label>${l} <input type="number" step="0.5" data-k="${k}" value="${k === 'rev' ? get(k) : uval(get(k))}"></label>`).join('') +
    (isSlot(f) ? `<details open class="cons"><summary>Maße</summary><label>Länge <input type="number" step="0.5" class="len" data-i="0" value="${uval(sideLen(f.pts!, 0))}"></label><label>Radius <input type="number" step="0.5" class="rad" data-i="1" value="${uval(arcR(f.pts!, 1))}"></label><button class="act free" title="Jede Seite und jeder Bogen lässt sich dann einzeln ändern">Freie Form</button></details>`
      : f.type === 'poly' && !f.smooth ? consHtml(f) : '') +
    (f.type === 'circle' && isCut(f) && !f.rev ? `<label>Vorlage <select class="thr"><option value="">–</option><optgroup label="Gewinde (Kernloch)">${Object.keys(THREADS).map(m => `<option>${m}</option>`).join('')}</optgroup><optgroup label="3D-Druck">${Object.keys(PRINT_HOLES).map(m => `<option>${m}</option>`).join('')}</optgroup></select></label><label>Mutternfalle <select class="nut"><option value="">–</option>${Object.keys(NUTS).map(m => `<option>${m}</option>`).join('')}</select></label>` : '') +
    (isCut(f) && !f.rev ? `<label>Durch alles <input type="checkbox" class="thru"${f.thru ? ' checked' : ''} style="width:auto"></label>` : '') +
    (f.rev && !f.ball ? revHtml : '') + (f.ball && !f.sub ? `<label>Halbkugel <input type="checkbox" class="half"${f.rev === 180 ? ' checked' : ''} style="width:auto"></label>` : '') + // flache Seite auf der Skizzenebene, Kuppel nach außen
    (f.rev ? `<label>Abziehen (${f.ball ? 'Loch' : 'Nut'}) <input type="checkbox" class="sub"${f.sub ? ' checked' : ''} style="width:auto"></label>` : '') + // Kugel abziehen = Halbkugel-Mulde
    (loftTo ? `<button class="act loft">Übergang (Loft) zu ${esc(nameOf(loftTo))} #${loftTo.id}</button>` : '') +
    features.filter((g): g is Pattern => g.type === 'pattern' && g.src.includes(f.id)).map(g => `<button class="act toPat" data-id="${g.id}">Im ${esc(nameOf(g))} #${g.id} – bearbeiten</button>`).join('') +
    auxHtml(f) + `<button class="del">Löschen</button>` +
    (more ? `<details class="more"${moreOpen ? ' open' : ''}><summary>Mehr</summary>${more}</details>` : '');
  panel.querySelector<HTMLDetailsElement>('details.more')?.addEventListener('toggle', e => moreOpen = (e.target as HTMLDetailsElement).open);
  panel.querySelectorAll<HTMLButtonElement>('.toPat').forEach(b => b.onclick = () => { clearSel(); selId = +b.dataset.id!; refresh(); });
  bindAux(f);
  if (f.type === 'poly' && !f.smooth) bindCons(f);
  const revAx = panel.querySelector<HTMLSelectElement>('.revAx');
  if (revAx) { // Skizze zum Drehkörper machen bzw. Achse wechseln; „–“ = wieder flache Skizze
    revAx.value = f.rev ? f.axisLine ? 'edge' : f.axis ?? 'u' : '';
    revAx.onchange = () => {
      if (revAx.value === 'edge') { axisFor = f.id; return showHint('Gerade Kante anklicken, die in der Ebene der Skizze liegt · Esc = abbrechen'); }
      pushHistory();
      delete f.axisLine;
      if (revAx.value) { f.axis = revAx.value as 'u' | 'v'; f.rev ||= 360; } else { delete f.rev; delete f.axis; }
      refresh();
    };
  }
  panel.querySelectorAll<HTMLButtonElement>('.sw').forEach(b => b.onclick = () => startPath(f, b.dataset.ax as 'u' | 'v'));
  panel.querySelector<HTMLButtonElement>('.loft')?.addEventListener('click', () => {
    pushHistory(); const id = nextId++; add({ id, type: 'loft', a: f.id, b: loftTo!.id, body: f.body ?? id }); clearSel(); selId = id; refresh();
  });
  const thr = panel.querySelector<HTMLSelectElement>('.thr');
  if (thr) { // Kernloch für metrisches Gewinde (Bohrung bekommt den Namen, Gewinde selbst wird nicht modelliert)
    thr.value = Object.keys(THREADS).find(m => f.name === `Gewinde ${m}`) ?? Object.keys(PRINT_HOLES).find(m => f.name === m) ?? '';
    thr.onchange = () => {
      pushHistory();
      const pr = PRINT_HOLES[thr.value]; // 3D-Druck (I7): Ø und bei Einschmelzmuttern auch die Tiefe
      if (pr) { f.p.r = pr.d / 2; if (pr.depth) { f.d = -pr.depth; delete f.thru; } f.name = thr.value; }
      else if (thr.value) { f.p.r = THREADS[thr.value] / 2; f.name = `Gewinde ${thr.value}`; } else delete f.name;
      refresh();
    };
  }
  const nut = panel.querySelector<HTMLSelectElement>('.nut');
  if (nut) nut.onchange = () => { // Mutternfalle: Sechskant-Tasche an derselben Stelle (I7)
    const g = nutTrap(f, nut.value, nextId);
    if (!g) return;
    pushHistory(); nextId++; add(g); selId = g.id; refresh();
    showNotice(`${g.name}: Sechskant-Tasche ${len(Math.abs(g.d))} tief, Ausrichtung mit dem Drehen-Griff ändern`);
  }
  panel.querySelector<HTMLButtonElement>('.cb')?.addEventListener('click', () => { // Senkung: weitere Bohrung, 1,8-facher Durchmesser, 1/3 so tief
    pushHistory(); const g: Extrude = { ...structuredClone(f), id: nextId++, p: { ...f.p, r: f.p.r * 1.8 }, d: -Math.max(1, Math.abs(f.d) / 3) };
    delete (g as Feature).name; delete g.thru; add(g); selId = g.id; refresh();
  });
  const thru = panel.querySelector<HTMLInputElement>('.thru');
  if (thru) thru.onchange = () => { pushHistory(); if (thru.checked) f.thru = true; else delete f.thru; refresh(); };
  const thd = panel.querySelector<HTMLSelectElement>('.thd');
  if (thd) thd.onchange = () => { // echtes Gewinde (F4): Bolzen bekommt den Nenn-Ø, Bohrung den Kern-Ø
    pushHistory();
    const T = THREAD_SPECS[thd.value];
    if (!T) delete f.thread; else { f.thread = { ...T }; f.p.r = (isCut(f) ? T.D - 1.0825 * T.P : T.D) / 2; }
    refresh();
  };
  panel.querySelectorAll<HTMLButtonElement>('.crR, .crF').forEach(b => b.onclick = () => {
    const g = roundCorners(f, corner?.id === f.id ? [corner.i] : null, mmOf(panel.querySelector<HTMLInputElement>('.cr')!), b.classList.contains('crF'));
    if (!g) return showNotice('Geht nicht: Seite zu kurz für dieses Maß, oder keine Ecke (Bögen bleiben)');
    pushHistory(); features[features.indexOf(f)] = g; corner = null; refresh();
  });
  const sub = panel.querySelector<HTMLInputElement>('.sub');
  if (sub) sub.onchange = () => { pushHistory(); f.sub = sub.checked; if (f.ball && f.sub) f.rev = 360; refresh(); }; // halbe Kuppel läge außerhalb: ganze Kugel gibt die Mulde
  const half = panel.querySelector<HTMLInputElement>('.half');
  if (half) half.onchange = () => { pushHistory(); f.rev = half.checked ? 180 : 360; refresh(); };
  const addOff = panel.querySelector<HTMLButtonElement>('.addOff');
  if (addOff) addOff.onclick = () => { // neue Skizze außen (> 0) bzw. innen (< 0) um die ausgewählte
    const g = offsetFeature(f, mmOf(panel.querySelector<HTMLInputElement>('.off')!) || 0, nextId);
    if (!g) return showNotice('Versatz zu groß: von der Skizze bleibt nichts übrig');
    pushHistory(); nextId++; add(g); selId = g.id; refresh();
  };
  panel.querySelectorAll<HTMLInputElement>('input[data-k]').forEach(inp => inp.onchange = () => {
    const v = inp.dataset.k === 'rev' ? parseFloat(inp.value) : mmOf(inp);
    if (!isFinite(v)) return;
    pushHistory();
    const ks = inp.dataset.k!.split('.'), key = ks.at(-1)!;
    const obj: any = ks.length > 1 ? f.p : f;
    if (key === 'd') delete f.thru;
    if (f.type === 'rect' && (key === 'w' || key === 'h')) rectSize(f, key, (v < 0 ? -1 : 1) * Math.max(0.5, Math.abs(v)));
    else obj[key] = ['w', 'h', 'r', 'ry'].includes(key) ? Math.max(0.5, v) : key === 'rev' ? Math.max(1, Math.min(360, v)) : v;
    refresh();
  });
  panel.querySelector<HTMLButtonElement>('.del')!.onclick = deleteSel;
}
// Maße und Abhängigkeiten eines Vielecks: je gerade Seite Länge (eingeben = festlegen), waagrecht, senkrecht;
// zwei Seiten parallel, rechtwinklig, gleich lang; Liste der gesetzten Abhängigkeiten mit ✕
const sideLen = (pts: number[][], i: number) => { const a = pts[i], b = pts[(i + 1) % pts.length]; return Math.hypot(b[0] - a[0], b[1] - a[1]); };
// Winkel zwischen Seite i und j (Grad, 0–180)
const angleOf = (pts: number[][], i: number, j: number) => {
  const d = (k: number) => [pts[(k + 1) % pts.length][0] - pts[k][0], pts[(k + 1) % pts.length][1] - pts[k][1]], a = d(i), b = d(j);
  return Math.abs(Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1])) * 180 / Math.PI;
};
const CON_TEXT = { len: 'Länge', h: 'waagrecht', v: 'senkrecht', par: '∥', perp: '⟂', eq: '=', ang: '∠', fix: 'fest', rad: 'R', tan: 'tangential an' };
const arcR = (pts: number[][], i: number) => { const a = pts[i], b = pts[(i + 1) % pts.length], c = a[2]; return Math.hypot(b[0] - a[0], b[1] - a[1]) * (1 + c * c) / (4 * Math.abs(c)); };
const conText = (c: Con) => c.t === 'len' ? `Seite ${c.i + 1} = ${len(c.val!)}` : c.t === 'fix' ? `Punkt ${c.i + 1} fest` : c.t === 'rad' ? `Bogen ${c.i + 1}: R ${len(c.val!)}`
  : c.t === 'ang' ? `Seite ${c.i + 1} ∠ Seite ${c.j! + 1} = ${+c.val!.toFixed(2)}°` : c.j === undefined ? `Seite ${c.i + 1} ${CON_TEXT[c.t]}` : `Seite ${c.i + 1} ${CON_TEXT[c.t]} Seite ${c.j + 1}`;
function consHtml(f: Extrude) {
  const pts = f.pts!, sides = pts.map((_, i) => i).filter(i => !pts[i][2]), has = (t: Con['t'], i: number) => f.cons?.some(c => c.t === t && c.i === i);
  const opts = sides.map(i => `<option value="${i}">${i + 1}</option>`).join('');
  return `<details open class="cons"><summary>Maße und Abhängigkeiten</summary>` +
    sides.map(i => `<label>Seite ${i + 1} <span><input type="number" step="0.5" class="len${has('len', i) ? ' lock' : ''}" data-i="${i}" value="${uval(sideLen(pts, i))}">` +
      `<button class="hv${has('h', i) ? ' on' : ''}" data-t="h" data-i="${i}" title="waagrecht">—</button><button class="hv${has('v', i) ? ' on' : ''}" data-t="v" data-i="${i}" title="senkrecht">|</button></span></label>`).join('') +
    pts.map((_, i) => i).filter(i => pts[i][2]).map(i => { // Bogen: Radius und tangential an die Nachbarseiten
      const nb = [(i + pts.length - 1) % pts.length, (i + 1) % pts.length].filter((j, k, a) => j !== i && a.indexOf(j) === k);
      const tan = (j: number) => f.cons?.some(c => c.t === 'tan' && ((c.i === i && c.j === j) || (c.i === j && c.j === i)));
      return `<label>Bogen ${i + 1} R <span><input type="number" step="0.5" class="rad${has('rad', i) ? ' lock' : ''}" data-i="${i}" value="${uval(arcR(pts, i))}">` +
        nb.map(j => `<button class="tan${tan(j) ? ' on' : ''}" data-i="${i}" data-j="${j}" title="tangential an Seite ${j + 1}">◠${j + 1}</button>`).join('') + `</span></label>`;
    }).join('') +
    (sides.length > 1 ? `<label>Seiten <span><select class="sa">${opts}</select> <select class="sb">${opts}</select></span></label>
      <div class="pair"><button data-t="par" title="parallel">∥</button><button data-t="perp" title="rechtwinklig">⟂</button><button data-t="eq" title="gleich lang">=</button>
      <button data-t="ang" title="Winkel zwischen den Seiten">∠</button><input class="angv" type="number" step="1" value="${+angleOf(pts, 0, 1).toFixed(1)}" style="width:4.5em">°</div>` : '') +
    `<label>Punkt <span><select class="fp">${pts.map((_, i) => `<option value="${i}">${i + 1}</option>`).join('')}</select> <button class="fix" title="Punkt an seiner Stelle festhalten">fest</button></span></label>` +
    (f.cons ?? []).map((c, k) => `<div class="con">${conText(c)}<button data-k="${k}" title="entfernen">✕</button></div>`).join('') + `</details>`;
}
function bindCons(f: Extrude) {
  if (isSlot(f)) {
    const set = (cls: string, to: (v: number) => number[][]) => { const inp = panel.querySelector<HTMLInputElement>(`.cons input.${cls}`)!; inp.onchange = () => { const v = mmOf(inp); if (isFinite(v) && v > 0) { pushHistory(); f.pts = to(v); } refresh(); }; };
    set('len', v => slotLength(f.pts!, v));
    set('rad', v => slotRadius(f.pts!, v));
    panel.querySelector<HTMLButtonElement>('.free')!.onclick = () => { pushHistory(); delete f.slot; refresh(); };
    return;
  }
  // Abhängigkeit setzen (gleiche ersetzen), Seite i bleibt stehen; widerspricht sie, bleibt alles wie vorher
  const addCon = (c: Con) => {
    const pts0 = f.pts!, cons0 = f.cons ?? [];
    pushHistory();
    f.cons = [...cons0.filter(d => !(d.t === c.t && d.i === c.i && d.j === c.j)), c];
    if (!constrain(f, [c.i])) { undoStack.pop(); f.pts = pts0; f.cons = cons0; showNotice('Diese Abhängigkeit widerspricht den anderen'); }
    refresh();
  };
  const remove = (keep: (c: Con) => boolean) => { pushHistory(); f.cons = f.cons!.filter(keep); refresh(); };
  panel.querySelectorAll<HTMLInputElement>('.cons input.len').forEach(inp => inp.onchange = () => {
    const i = +inp.dataset.i!, v = mmOf(inp);
    if (isFinite(v) && v > 0) addCon({ t: 'len', i, val: v });
    else if (f.cons) remove(c => !(c.t === 'len' && c.i === i)); // leer = Maß lösen
  });
  panel.querySelectorAll<HTMLInputElement>('.cons input.rad').forEach(inp => inp.onchange = () => {
    const i = +inp.dataset.i!, v = mmOf(inp);
    if (isFinite(v) && v > 0) addCon({ t: 'rad', i, val: v });
    else if (f.cons) remove(c => !(c.t === 'rad' && c.i === i));
  });
  panel.querySelectorAll<HTMLButtonElement>('.cons .tan').forEach(b => b.onclick = () => { // nochmal = lösen
    const i = +b.dataset.i!, j = +b.dataset.j!, same = (c: Con) => c.t === 'tan' && ((c.i === i && c.j === j) || (c.i === j && c.j === i));
    if (f.cons?.some(same)) remove(c => !same(c)); else addCon({ t: 'tan', i, j });
  });
  panel.querySelectorAll<HTMLButtonElement>('.cons .hv').forEach(b => b.onclick = () => {
    const t = b.dataset.t as Con['t'], i = +b.dataset.i!;
    if (f.cons?.some(c => c.t === t && c.i === i)) remove(c => !(c.t === t && c.i === i)); else addCon({ t, i });
  });
  const sb = panel.querySelector<HTMLSelectElement>('.sb');
  if (sb) sb.selectedIndex = 1; // zweite Seite vorwählen
  panel.querySelectorAll<HTMLButtonElement>('.cons .pair button').forEach(b => b.onclick = () => {
    const i = +panel.querySelector<HTMLSelectElement>('.sa')!.value, j = +panel.querySelector<HTMLSelectElement>('.sb')!.value;
    if (i === j) return showHint('Bitte zwei verschiedene Seiten wählen');
    const t = b.dataset.t as Con['t'];
    addCon(t === 'ang' ? { t, i, j, val: +panel.querySelector<HTMLInputElement>('.angv')!.value } : { t, i, j });
  });
  panel.querySelector<HTMLButtonElement>('.cons .fix')?.addEventListener('click', () => {
    const i = +panel.querySelector<HTMLSelectElement>('.fp')!.value;
    if (f.cons?.some(c => c.t === 'fix' && c.i === i)) return remove(c => !(c.t === 'fix' && c.i === i)); // nochmal = lösen
    addCon({ t: 'fix', i, p: f.pts![i].slice(0, 2) });
  });
  // Winkelfeld zeigt den aktuellen Winkel der gewählten Seiten
  const showAng = () => { const v = panel.querySelector<HTMLInputElement>('.angv'); if (v) v.value = String(+angleOf(f.pts!, +panel.querySelector<HTMLSelectElement>('.sa')!.value, +panel.querySelector<HTMLSelectElement>('.sb')!.value).toFixed(1)); };
  panel.querySelectorAll<HTMLSelectElement>('.cons .sa, .cons .sb').forEach(s => s.addEventListener('change', showAng));
  showAng();
  panel.querySelectorAll<HTMLButtonElement>('.cons .con button').forEach(b => b.onclick = () => { const c = f.cons![+b.dataset.k!]; remove(d => d !== c); });
}

// Maßzahlen an den Seiten der ausgewählten Skizze; festgelegte Maße orange, waagrecht/senkrecht als — / |
const dims = $('dims');
let dimLabels: { el: HTMLElement; p: THREE.Vector3; q: THREE.Vector3; b?: THREE.Vector3; plain?: boolean }[] = []; // plain = nur hinsetzen, ohne Maßlinie (Felder am Muster-Pfeil) // p = Stelle an der Skizze (mit b: Anfang und Ende der Seite), q = Punkt nach außen
const SVG = 'http://www.w3.org/2000/svg', dimSvg = document.createElementNS(SVG, 'svg'), dimStroke = document.createElementNS(SVG, 'path'), dimHeads = document.createElementNS(SVG, 'path');
dimStroke.setAttribute('class', 'st'); dimSvg.append(dimStroke, dimHeads);
let dimsLive = false; // Maße gehören zur Vorschau beim Zeichnen
// Rahmenauswahl: alle Skizzen und Features, deren Eckpunkte ganz im Rahmen liegen; Klick ohne Ziehen = Auswahl aufheben
const boxSel = $('boxSel');
function boxSelect(d: { sx: number; sy: number; ex?: number; ey?: number; shift: boolean; started: boolean }) {
  boxSel.style.display = 'none';
  if (!d.started) { if (!d.shift) { clearSel(); detachGizmo(); } return refresh(); }
  const r = el.getBoundingClientRect(), [x0, x1] = [Math.min(d.sx, d.ex!), Math.max(d.sx, d.ex!)], [y0, y1] = [Math.min(d.sy, d.ey!), Math.max(d.sy, d.ey!)];
  const inside = (p: Vec) => { const s = V(p).project(camera), x = r.left + (s.x + 1) / 2 * r.width, y = r.top + (1 - s.y) / 2 * r.height; return s.z < 1 && x >= x0 && x <= x1 && y >= y0 && y <= y1; };
  const n = selectWhere(f => keyPoints(f).every(inside), d.shift);
  showNotice(n ? `${n} ausgewählt${n > 1 ? ' · Entf = alle löschen' : ''}` : 'Nichts ganz im Rahmen');
}
// Maße an der ausgewählten Skizze oder (live) an der gerade gezeichneten Form: Seitenlängen, Bogenradien, Rechteck Breite/Tiefe, Kreisradius.
// Klick auf ein Maß = Wert tippen; geschrieben wird über das passende Feld im Seitenfeld (gleiche Prüfung und Abhängigkeiten)
let dimEditing = false; // Maß wird gerade an der Skizze getippt: nicht neu aufbauen, sonst verschwindet das Eingabefeld
function buildDims(of?: Extrude, live = false) {
  if (dimEditing) return;
  dims.replaceChildren(dimSvg);
  dimLabels = [];
  dimsLive = live;
  const f = of ?? getSel();
  if (f?.type === 'pattern') return patDims(f);
  if (!of && (isEdgeOp(f) || !f && edgeSel.length)) return edgeDims();
  if (!f || !isExtrude(f) || f.smooth || f.p.ry) return;
  const M = live ? new THREE.Matrix4() : moveMatrix(movesAfter(features, features.indexOf(f))), world = (q: number[]) => V(f.o).addScaledVector(V(f.u), q[0]).addScaledVector(V(f.v), q[1]);
  const label = (text: string, at: number[], out: number[], target: string, lock = false, end?: number[]) => {
    const el = document.createElement('span');
    el.textContent = text; if (lock) el.className = 'lock';
    el.title = 'Klicken = Maß tippen' + (f.type === 'rect' && !f.mid ? ' · mit Minus (z. B. −17,3) wächst es in die andere Richtung' : '');
    el.onmousedown = e => e.preventDefault(); // Fokus nicht auf die Seite ziehen, sonst schließt das Eingabefeld sofort
    el.onclick = e => { e.stopPropagation(); editDim(el, target); };
    dims.append(el);
    dimLabels.push({ el, p: world(at).applyMatrix4(M), q: world([at[0] + out[0], at[1] + out[1]]).applyMatrix4(M), b: end && world(end).applyMatrix4(M) });
  };
  const p = f.p;
  if (f.type === 'rect') {
    label(fmt(p.w), [p.x, p.y], [0, -1], 'input[data-k="p.w"]', false, [p.x + p.w, p.y]);
    label(fmt(p.h), [p.x + p.w, p.y], [1, 0], 'input[data-k="p.h"]', false, [p.x + p.w, p.y + p.h]);
    return;
  }
  if (f.type === 'circle') return label(`R ${fmt(p.r)}`, [p.cx + p.r, p.cy], [1, 0], 'input[data-k="p.r"]');
  const pts = f.pts!, turn = Math.sign(pts.reduce((s, a, i) => { const b = pts[(i + 1) % pts.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) || 1; // Umlaufsinn: rechts der Seite = außen bei gegen den Uhrzeigersinn
  pts.forEach((a, i) => {
    if (f.open && i === pts.length - 1) return; // offene Linie: kein Schlusssegment
    if (live && i !== (f.open ? pts.length - 2 : 0)) return; // beim Zeichnen nur die Seite, die gerade entsteht
    if (isSlot(f) && i > 1) return; // Langloch: eine Länge und ein Radius reichen, die Gegenseiten sind gleich
    const b = pts[(i + 1) % pts.length], c = (t: Con['t']) => f.cons?.some(d => d.t === t && d.i === i), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (a[2]) { // Bogen: Radius am Scheitel
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]), s = a[2] * L / 2, r = L * (1 + a[2] ** 2) / (4 * Math.abs(a[2]));
      return label(`R ${fmt(r)}`, [mid[0] + (b[1] - a[1]) / L * s, mid[1] - (b[0] - a[0]) / L * s], [(b[1] - a[1]) * Math.sign(s), (a[0] - b[0]) * Math.sign(s)], `.cons input.rad[data-i="${i}"]`, c('rad'));
    }
    label(`${fmt(sideLen(pts, i))}${c('h') ? ' —' : ''}${c('v') ? ' |' : ''}`, a, [(b[1] - a[1]) * turn, (a[0] - b[0]) * turn], `.cons input.len[data-i="${i}"]`, c('len'), b);
  });
}
// Felder am Muster-Pfeil (M4): „Abstand ▾“ bzw. „Gesamt ▾“ mit Wert, dazu die Anzahl. Wort = umschalten, Zahl = tippen (über das Seitenfeld)
// Gespeichert wird immer der Abstand; Gesamt = Abstand × (Anzahl − 1)
let patTotal = false;
function patDims(f: Pattern) {
  const src = getById(f.src[0]);
  if (f.rot || f.mir || !src || !isExtrude(src)) return;
  const [cx, cy] = sketchMid(src), M = moveMatrix(movesAfter(live(), live().indexOf(f))), r = pxSize();
  for (const k of ['a', 'b'] as const) {
    const d = f[k];
    if (!d || d.n < 2) continue;
    const dir = V(d.ax).multiplyScalar(Math.sign(d.d) || 1), el = document.createElement('span');
    el.innerHTML = `<i>${patTotal ? 'Gesamt' : 'Abstand'} ▾</i> <b data-t=".d${k}">${fmt(Math.abs(patTotal ? d.d * spanOf(d) : d.d))}</b> · <b data-t=".n${k}">${d.n}×${d.both ? ' ⇆' : ''}</b>`;
    el.title = 'Abstand/Gesamt anklicken = umschalten · Zahl anklicken = tippen';
    el.onmousedown = e => e.preventDefault();
    el.onclick = e => { e.stopPropagation(); const t = (e.target as HTMLElement).dataset.t; if (t) editDim(el, t); else { patTotal = !patTotal; renderPanel(); buildDims(); } };
    dims.append(el);
    const p = V(src.o).addScaledVector(V(src.u), cx).addScaledVector(V(src.v), cy).addScaledVector(V(src.n), src.d).addScaledVector(V(d.ax), d.d * (d.n - 1)).addScaledVector(dir, 46 * r);
    dimLabels.push({ el, p: p.clone().applyMatrix4(M), q: p.add(dir).applyMatrix4(M), plain: true });
  }
}
// Feld am Kanten-Pfeil (E1): „Rundung ▾“ bzw. „Fase ▾“ und Maß; Wort = Art umschalten, Zahl = tippen (über das Seitenfeld .r)
let corner: { id: number; i: number } | null = null; // angeklickter Eckpunkt einer Skizze: nur diese Ecke runden/fasen (F1)
let edgeKind: EdgeOp['type'] = 'fillet'; // Art für markierte Kanten, die noch keine Rundung haben
function edgeDims() {
  const ea = edgeArrowAt();
  if (!ea) return;
  const kind = ea.op?.type ?? edgeKind, el = document.createElement('span'), r = pxSize();
  el.innerHTML = `<i>${kind === 'fillet' ? 'Rundung' : 'Fase'} ▾</i> <b data-t=".r">${ea.op ? fmt(ea.op.r) : '0'}</b>`;
  el.title = 'Rundung/Fase anklicken = umschalten · Zahl anklicken = tippen (negativ = Fase, 0 = scharf)';
  el.onmousedown = e => e.preventDefault();
  el.onclick = e => {
    e.stopPropagation();
    const t = (e.target as HTMLElement).dataset.t;
    // getippt: negativ = Fase, 0 = Kante wieder scharf
    if (t) return editDim(el, t, v => {
      if (!ea.op) return void (v && addEdgeOps(v < 0 ? 'chamfer' : edgeKind, Math.abs(v)));
      pushHistory();
      const ops = [ea.op, ...[...multi].map(getById).filter(isEdgeOp)];
      if (!v) dropEdgeOps(ops); else for (const g of ops) { g.r = Math.max(0.5, Math.abs(v)); if (v < 0) g.type = 'chamfer'; }
      refresh();
    });
    if (!ea.op) { edgeKind = edgeKind === 'fillet' ? 'chamfer' : 'fillet'; return buildDims(); }
    pushHistory(); for (const g of [ea.op, ...[...multi].map(getById).filter(isEdgeOp)]) g.type = g.type === 'fillet' ? 'chamfer' : 'fillet'; refresh();
  };
  dims.append(el);
  const p = ea.P.clone().addScaledVector(ea.out, 30 * r);
  dimLabels.push({ el, p, q: p.clone().add(ea.out), plain: true });
}
// Maß an der Skizze bearbeiten: Eingabefeld an Ort und Stelle, Enter übernimmt, Esc bricht ab
// apply: eigene Übernahme statt über ein Feld im Seitenfeld (Kante ohne Rundung: legt erst beim Tippen an)
function editDim(span: HTMLSpanElement, target: string, apply?: (v: number) => void) {
  const field = panel.querySelector<HTMLInputElement>(target);
  if (!field && !apply) return showHint('Dieses Maß lässt sich hier nicht tippen (z. B. offene Linie) – im Seitenfeld ändern');
  const inp = document.createElement('input');
  inp.type = 'number'; inp.step = '0.5'; inp.value = field?.value ?? '';
  inp.style.left = span.style.left; inp.style.top = span.style.top;
  span.replaceWith(inp); inp.focus(); inp.select();
  let done = false;
  dimEditing = true;
  const finish = (ok: boolean) => {
    if (done) return; done = true; dimEditing = false;
    if (ok && apply) { const v = parseFloat(inp.value) * U(); if (!isNaN(v)) apply(v); }
    else if (ok && field && inp.value !== field.value) { field.value = inp.value; field.dispatchEvent(new Event('change')); }
    inp.remove(); buildDims();
  };
  inp.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); };
  inp.onblur = () => finish(true);
}
// Jedes Bild neu: Maßlinie mit Hilfslinien und Pfeilen neben der Kante, Zahl mittig und entlang der Linie; Radius mit Pfeil von außen
function updateDims() {
  if (dimsLive && !preview.children.length) buildDims(); // Zeichnen abgebrochen
  const W = dims.clientWidth, H = dims.clientHeight;
  const scr = (v: THREE.Vector3) => { const s = v.clone().project(camera); return { x: (s.x + 1) / 2 * W, y: (1 - s.y) / 2 * H, z: s.z }; };
  let lines = '', heads = '';
  const line = (x0: number, y0: number, x1: number, y1: number) => { lines += `M${x0} ${y0}L${x1} ${y1}`; };
  const arrow = (x: number, y: number, dx: number, dy: number) => { heads += `M${x} ${y}L${x - dx * 9 - dy * 3} ${y - dy * 9 + dx * 3}L${x - dx * 9 + dy * 3} ${y - dy * 9 - dx * 3}Z`; };
  for (const { el, p, q, b, plain } of dimLabels) {
    if (plain) { // hinter dem Pfeil, in Pfeilrichtung versetzt
      const s = scr(p), t = scr(q), ol = Math.hypot(t.x - s.x, t.y - s.y) || 1;
      el.style.display = s.z > 1 ? 'none' : '';
      el.style.left = `${s.x + (t.x - s.x) / ol * el.offsetWidth / 2}px`; el.style.top = `${s.y + (t.y - s.y) / ol * el.offsetHeight / 2}px`;
      continue;
    }
    const s = scr(p), t = scr(q), E = b && scr(b), behind = s.z > 1 || (E && E.z > 1);
    const ol = Math.hypot(t.x - s.x, t.y - s.y) || 1, ox = (t.x - s.x) / ol, oy = (t.y - s.y) / ol;
    const L = E ? Math.hypot(E.x - s.x, E.y - s.y) : 0;
    el.style.display = behind || (E && L < 1) ? 'none' : '';
    if (behind || (E && L < 1)) continue;
    if (!E) { // Radius: Zahl außen, Pfeil zeigt auf die Linie
      const a = 28, w = el.offsetWidth / 2;
      line(s.x, s.y, s.x + ox * a, s.y + oy * a);
      arrow(s.x, s.y, -ox, -oy);
      el.style.left = `${s.x + ox * (a + w * Math.abs(ox) + 9 * Math.abs(oy))}px`;
      el.style.top = `${s.y + oy * (a + w * Math.abs(ox) + 9 * Math.abs(oy))}px`;
      continue;
    }
    const ux = (E.x - s.x) / L, uy = (E.y - s.y) / L, flip = -uy * ox + ux * oy < 0 ? -1 : 1, nx = -uy * flip, ny = ux * flip, off = 24;
    const ax = s.x + nx * off, ay = s.y + ny * off, bx = E.x + nx * off, by = E.y + ny * off;
    line(s.x + nx * 4, s.y + ny * 4, ax + nx * 5, ay + ny * 5);
    line(E.x + nx * 4, E.y + ny * 4, bx + nx * 5, by + ny * 5);
    if (L > el.offsetWidth + 26) { line(ax, ay, bx, by); arrow(ax, ay, -ux, -uy); arrow(bx, by, ux, uy); } // kurze Seite: Pfeile von außen
    else { line(ax - ux * 16, ay - uy * 16, bx + ux * 16, by + uy * 16); arrow(ax, ay, ux, uy); arrow(bx, by, -ux, -uy); }
    let deg = Math.atan2(uy, ux) * 180 / Math.PI;
    if (deg > 90) deg -= 180; else if (deg <= -90) deg += 180;
    el.style.left = `${(ax + bx) / 2}px`;
    el.style.top = `${(ay + by) / 2}px`;
    el.style.transform = `translate(-50%,-50%) rotate(${deg}deg)`;
  }
  dimStroke.setAttribute('d', lines);
  dimHeads.setAttribute('d', heads);
}

function renderImportPanel(f: Import) {
  panel.innerHTML = `<h3>Import #${f.id}</h3><p></p><button class="del">Löschen</button>`;
  panel.querySelector('p')!.textContent = f.name; // Dateiname nicht als HTML einsetzen
  panel.querySelector<HTMLButtonElement>('.del')!.onclick = deleteSel;
}
const isEdgeOp = (g?: Feature): g is EdgeOp => g?.type === 'fillet' || g?.type === 'chamfer';
function renderEdgePanel(f: EdgeOp) {
  const more = [...multi].map(getById).filter(isEdgeOp); // markierte Rundungen und Fasen ändern sich mit
  panel.innerHTML = `<h3>${f.type === 'fillet' ? 'Rundung' : 'Fase'} #${f.id}${more.length ? ` + ${more.length} weitere` : ''}</h3>
    <label>Art <select><option value="fillet">Rundung</option><option value="chamfer">Fase</option></select></label>
    <label>${f.type === 'fillet' ? 'Radius' : 'Abstand'} <input class="r" type="number" step="0.5" value="${uval(f.r)}"></label>
    ${problems.get(f.id)?.bad ? `<button class="act max">Größtmögliches Maß suchen</button>` : ''}
    <button class="del">Löschen</button>`;
  const sel = panel.querySelector('select')!, inp = panel.querySelector<HTMLInputElement>('.r')!;
  sel.value = f.type;
  sel.onchange = () => { pushHistory(); for (const g of [f, ...more]) g.type = sel.value as EdgeOp['type']; refresh(); };
  inp.onchange = () => {
    const v = mmOf(inp);
    if (!isFinite(v)) return;
    pushHistory(); for (const g of [f, ...more]) g.r = Math.max(0.5, v); refresh();
  };
  const mx = panel.querySelector<HTMLButtonElement>('.max');
  if (mx) mx.onclick = () => { send({ type: 'maxEdge', features: live(), id: f.id }); showNotice('Suche das größte machbare Maß …'); };
  panel.querySelector<HTMLButtonElement>('.del')!.onclick = deleteSel;
}
// Zweite Richtung eines Musters: in der Ebene der ersten Quellskizze quer zur ersten (n × a; bei a = x der Skizze ist das y)
function crossDir(p: Pattern): Vec {
  const s = getById(p.src[0]), n = s && isExtrude(s) ? s.n : [0, 1, 0], a = p.a.ax;
  const c = [n[1] * a[2] - n[2] * a[1], n[2] * a[0] - n[0] * a[2], n[0] * a[1] - n[1] * a[0]], l = Math.hypot(...c) || 1;
  return c.map(x => x / l) as Vec;
}
// Muster bearbeiten: je Richtung Anzahl, Abstand und ⇄ (dreht dieses Muster um, legt kein zweites an)
// Fläche füllen (I1): Rand eingeben, Raster mit dem eingestellten Abstand füllt die Fläche unter der Skizze, mittig
let fillMargin = 3;
const fillHtml = () => `<fieldset><legend>Fläche füllen</legend><label>Rand (${display.unit}) <input class="rand" type="number" step="0.5" value="${uval(fillMargin)}"></label><button class="act fill">Fläche füllen</button></fieldset>`;
function wireFill(src: () => Extrude | null, gaps: () => number[], p: Pattern | null) {
  const b = panel.querySelector<HTMLButtonElement>('.fill'), r = panel.querySelector<HTMLInputElement>('.rand');
  if (!b || !r) return;
  r.onchange = () => { const v = mmOf(r); if (isFinite(v) && v >= 0) fillMargin = v; };
  b.onclick = () => { const s = src(); if (s) fillFace(s, p, gaps().map(Math.abs)); };
}
// Fläche, auf der eine Skizze liegt, als Kasten in ihren Ebenenkoordinaten, aus dem Anzeigenetz ihres Körpers
// shortcut: Kasten statt echtem Umriss; bei runden oder L-förmigen Flächen landen Ecklöcher außerhalb → Umriss vom Kern holen, wenn ein Teil das braucht
function faceBox(f: Extrude) {
  const M = moveMatrix(movesAfter(live(), live().indexOf(f))), o = V(f.o).applyMatrix4(M), [n, u, v] = [f.n, f.u, f.v].map(d => V(d).transformDirection(M));
  const box = [Infinity, -Infinity, Infinity, -Infinity], p = new THREE.Vector3(), q = new THREE.Vector3();
  for (const m of bodyGroup.children as THREE.Mesh[]) {
    if (m.userData.body !== bodyOf(f)) continue;
    const P = m.geometry.attributes.position, N = m.geometry.attributes.normal;
    for (let i = 0; i < P.count; i++) {
      if (q.fromBufferAttribute(N, i).dot(n) < 0.999 || Math.abs(p.fromBufferAttribute(P, i).sub(o).dot(n)) > 0.01) continue;
      const a = p.dot(u), c = p.dot(v);
      box[0] = Math.min(box[0], a); box[1] = Math.max(box[1], a); box[2] = Math.min(box[2], c); box[3] = Math.max(box[3], c);
    }
  }
  return box[0] < box[1] && box[2] < box[3] ? box : null;
}
function fillFace(src: Extrude, p: Pattern | null, gaps: number[]) {
  const box = faceBox(src);
  if (!box) return showHint('Unter der Skizze liegt keine ebene Körperfläche');
  const g = fillGrid(box, halfExt(src), fillMargin, gaps);
  if (!g[0] || !g[1]) return showHint('Die Form passt mit diesem Rand nicht auf die Fläche');
  const [cx, cy] = sketchMid(src);
  pushHistory();
  shiftSketch(src, g[0].start - cx, g[1].start - cy);
  const a: PatternDir = { ax: src.u, n: g[0].n, d: gaps[0] }, b: PatternDir = { ax: src.v, n: g[1].n, d: gaps[1] };
  if (p) { p.a = a; p.b = b; } else { p = { id: nextId++, type: 'pattern', src: [src.id], a, b, body: bodyOf(src) }; add(p); patView = null; }
  clearSel(); selId = p.id; refresh();
  showNotice(`Fläche gefüllt: ${g[0].n} × ${g[1].n}`);
}
function renderPatternPanel(f: Pattern) {
  if (f.rot || f.mir) { // Kreis-Muster: nur die Anzahl; Spiegeln: nichts einzustellen
    panel.innerHTML = `<h3>${esc(nameOf(f))} #${f.id}</h3><p style="color:var(--muted);margin:4px 0">Quelle: ${f.src.map(id => `#${id}`).join(', ')}</p>`
      + (f.rot ? `<label>Anzahl (360°) <input class="na" type="number" min="2" value="${f.a.n}"></label>` : '') + `<button class="del">Löschen</button>`;
    const na = panel.querySelector<HTMLInputElement>('.na');
    if (na) na.onchange = () => { const v = Math.round(parseFloat(na.value)); if (v >= 2) { pushHistory(); f.a.n = v; refresh(); } };
    return panel.querySelector<HTMLButtonElement>('.del')!.onclick = deleteSel;
  }
  const row = (k: 'a' | 'b', label: string) => { const d = f[k] ?? { n: 1, d: 20 };
    return `<label>${label}: Anzahl <input class="n${k}" type="number" min="1" value="${d.n}"></label>
      <label>${patTotal ? 'Gesamt' : 'Abstand'} <input class="d${k}" type="number" step="0.5" value="${uval(patTotal && d.n > 1 ? d.d * spanOf(d as PatternDir) : d.d)}"></label><label class="row"><input type="checkbox" class="w${k}"${(d as PatternDir).both ? ' checked' : ''}> beidseitig</label><button class="f${k}" title="Richtung umkehren">⇄ Richtung</button>`; };
  panel.innerHTML = `<h3>${esc(nameOf(f))} #${f.id}</h3><p style="color:var(--muted);margin:4px 0">Quelle: ${f.src.map(id => `#${id}`).join(', ')}</p>`
    + row('a', 'Richtung 1') + row('b', 'quer dazu') + (f.skip?.length ? `<p style="color:var(--muted);margin:4px 0">${f.skip.length} weggelassen <button class="unskip">alle zurückholen</button></p>` : `<p style="color:var(--muted);margin:4px 0">Alt+Klick auf ein Exemplar = weglassen</p>`) + (f.src.length === 1 ? fillHtml() : '') + `<button class="del">Löschen</button>`;
  wireFill(() => { const s = getById(f.src[0]); return s && isExtrude(s) ? s : null; }, () => [f.a.d, f.b && f.b.n > 1 ? f.b.d : f.a.d], f);
  panel.querySelector<HTMLButtonElement>('.unskip')?.addEventListener('click', () => { pushHistory(); delete f.skip; refresh(); });
  for (const k of ['a', 'b'] as const) {
    const dir = () => f[k] ??= { ax: crossDir(f), n: 1, d: 20 };
    const set = (fn: (d: PatternDir) => void) => { pushHistory(); fn(dir()); refresh(); };
    const n = panel.querySelector<HTMLInputElement>(`.n${k}`)!, d = panel.querySelector<HTMLInputElement>(`.d${k}`)!;
    n.onchange = () => { const v = Math.round(parseFloat(n.value)); if (v >= 1) set(x => { if (patTotal && x.n > 1 && v > 1) x.d = x.d * spanOf(x) / spanOf({ ...x, n: v }); x.n = v; }); }; // Gesamt bleibt stehen
    d.onchange = () => { const v = mmOf(d); if (isFinite(v) && v) set(x => x.d = patTotal && x.n > 1 ? v / spanOf(x) : v); };
    const w = panel.querySelector<HTMLInputElement>(`.w${k}`)!;
    w.onchange = () => set(x => { if (w.checked) x.both = true; else delete x.both; });
    panel.querySelector<HTMLButtonElement>(`.f${k}`)!.onclick = () => set(x => x.d = -x.d);
  }
  panel.querySelector<HTMLButtonElement>('.del')!.onclick = deleteSel;
}
function renderShellPanel(f: Shell) {
  panel.innerHTML = `<h3>Schale #${f.id}</h3><p style="color:var(--muted);margin:0 0 6px">${1 + (f.more?.length ?? 0)} offene Fläche(n) · weitere: H, dann Shift+Klick</p><label>Wandstärke <input type="number" step="0.5" value="${uval(f.t)}"></label>`
    + `<label title="Lippe an der Kiste, Falz am Deckel: der Falz greift mit Spiel über die Lippe">Rand <select class="lipk"><option value="">–</option><option value="lip"${f.lip?.kind === 'lip' ? ' selected' : ''}>Lippe (Kiste)</option><option value="groove"${f.lip?.kind === 'groove' ? ' selected' : ''}>Falz (Deckel)</option></select></label>`
    + (f.lip ? ([['w', 'Breite'], ['h', 'Höhe'], ['c', 'Spiel']] as const).map(([k, t]) => `<label>${t} <input type="number" step="0.1" min="0" class="lip" data-k="${k}" value="${uval(f.lip![k])}"></label>`).join('') : '')
    + `<button class="del">Löschen</button>`;
  const inp = panel.querySelector('input')!;
  inp.onchange = () => { const v = mmOf(inp); if (isFinite(v) && v > 0) { pushHistory(); f.t = v; refresh(); } };
  panel.querySelector<HTMLSelectElement>('.lipk')!.onchange = e => { // Breite = halbe Wand, Spiel 0,2 mm (3D-Druck)
    const k = (e.target as HTMLSelectElement).value as 'lip' | 'groove' | '';
    pushHistory(); if (k) f.lip = { w: Math.abs(f.t) / 2, h: 2, c: 0.2, ...f.lip, kind: k }; else delete f.lip; refresh();
  };
  panel.querySelectorAll<HTMLInputElement>('input.lip').forEach(x => x.onchange = () => { const v = mmOf(x), k = x.dataset.k as 'w' | 'h' | 'c'; if (isFinite(v) && v >= (k === 'c' ? 0 : 0.1)) { pushHistory(); f.lip![k] = v; } refresh(); });
  panel.querySelector<HTMLButtonElement>('.del')!.onclick = deleteSel;
}
// Mehrere Kanten auf einmal runden oder fasen (Shift+Klick auf Kanten)
function renderEdgeSetPanel() {
  panel.innerHTML = `<h3>${edgeSel.length} Kante${edgeSel.length > 1 ? 'n' : ''}</h3><p style="color:var(--muted);margin:0 0 6px">Shift+Klick = weitere Kanten · eine davon ziehen = alle runden</p>
    <label>Maß <input type="number" step="0.5" placeholder="${uval(2)}" class="r"></label>
    <button class="act" data-t="fillet">Runden</button><button class="act" data-t="chamfer">Fasen</button>`;
  panel.querySelectorAll<HTMLButtonElement>('button[data-t]').forEach(b => b.onclick = () => addEdgeOps(b.dataset.t as EdgeOp['type'], mmOf(panel.querySelector<HTMLInputElement>('.r')!) || 2));
}
function addEdgeOps(type: EdgeOp['type'], r: number) {
  pushHistory();
  for (const a of edgeSel) add({ id: nextId++, type, at: a.at, dir: a.dir, r: Math.max(0.5, r), body: a.body });
  selId = (features.at(-1) as EdgeOp).id; edgeSel = []; refresh();
}
// Rundungen/Fasen entfernen, ihre Kanten bleiben markiert (Kante wieder scharf)
function dropEdgeOps(ops: EdgeOp[]) {
  const gone = new Set<Feature>(ops);
  if (roll !== null) roll -= features.slice(0, roll).filter(f => gone.has(f)).length;
  features = features.filter(f => !gone.has(f));
  edgeSel = ops.map(o => ({ at: o.at, dir: o.dir, body: o.body })); selId = null; multi.clear();
}
function deleteSel() {
  if (selId === null && !multi.size && selBody !== null) { pushHistory(); add({ id: nextId++, type: 'drop', body: selBody }); clearSel(); detachGizmo(); return refresh(); } // Entf bei ausgewähltem Körper
  const ids = new Set([selId, ...multi]);
  if (!features.some(f => ids.has(f.id))) return;
  pushHistory();
  if (roll !== null) roll -= features.slice(0, roll).filter(f => ids.has(f.id)).length;
  features = features.filter(f => !ids.has(f.id)); clearSel(); refresh();
}
function toggleHidden() {
  const fs = features.filter(f => f.id === selId || multi.has(f.id));
  if (!fs.length) return;
  pushHistory(); const h = !fs[0].hidden; fs.forEach(f => f.hidden = h); refresh();
}

// ---------- Kopieren, Einfügen, Duplizieren: Skizzen/Features oder ganzer Körper, um 10 mm in X versetzt ----------
let clip: Feature[] = [], clipBody = false;
const COPY_OFFSET: Vec = [10, 0, 0];
type Copyable = Extrude | EdgeOp | Shell;
function copySel() {
  clipBody = selBody !== null;
  clip = structuredClone(features.filter((f): f is Copyable => (isExtrude(f) || f.type === 'fillet' || f.type === 'chamfer' || f.type === 'shell') && !f.hidden
    && (clipBody ? bodyOf(f) === selBody : f.id === selId || multi.has(f.id))));
  showHint(clip.length ? `${clip.length} Schritt${clip.length > 1 ? 'e' : ''} kopiert · Strg+V fügt ein` : 'Nichts zum Kopieren ausgewählt');
}
// shortcut: Bewegungen und Verrechnungen des Körpers werden nicht mitkopiert → Körper samt Verlauf kopieren (Körper-IDs umschreiben)
function paste() {
  if (!clip.length) return;
  pushHistory();
  const newBody = nextId;
  const out = (clip as Copyable[]).map(f => {
    const id = nextId++, body = clipBody ? newBody : isExtrude(f) && !f.onFace ? id : f.body; // Bodenskizze = eigener Körper
    return isExtrude(f) ? { ...movedCopy(f, id, COPY_OFFSET), body }
      : { ...structuredClone(f), id, body, at: f.at.map((x, k) => x + COPY_OFFSET[k]) as Vec };
  });
  add(...out);
  clip = structuredClone(out); // nochmal einfügen = nochmal versetzt
  clearSel();
  if (clipBody) selBody = newBody; else selId = out.at(-1)!.id;
  refresh();
}

// ---------- Rechtsklick-Menü: Befehle zu dem, was unter der Maus liegt ----------
const ctx = $('ctx');
let rDown: { x: number; y: number } | null = null;
el.addEventListener('pointerdown', e => { if (e.button === 2) rDown = { x: e.clientX, y: e.clientY }; });
el.addEventListener('pointerup', e => {
  if (e.button !== 2 || !rDown) return;
  const moved = Math.hypot(e.clientX - rDown.x, e.clientY - rDown.y) > 4; // rechts ziehen = Ansicht drehen, kein Menü
  rDown = null;
  if (moved) return;
  if (poly) return finishPoly(!endOpen()); // beim Zeichnen: Zug beenden wie Enter, kein Menü
  openCtx(e);
});
el.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('pointerdown', e => { if (!ctx.contains(e.target as Node)) ctx.style.display = 'none'; }, true);
const KINDS = { rect: 'Rechtecke', circle: 'Kreise', poly: 'Vielecke', line: 'Linien' };
function openCtx(e: PointerEvent) {
  setRay(e);
  const { face: h, edge } = pick(), g = h?.grip, prev = getSel();
  if (g && g.f.id !== selId && !multi.has(g.f.id)) { clearSel(); selId = g.f.id; refresh(); }
  const sel = getSel(), n = 1 + multi.size, items: ([string, () => void] | null)[] = [];
  if (sel) {
    items.push([n > 1 ? `${n} Schritte löschen` : 'Löschen (Entf)', deleteSel], [sel.hidden ? 'Einschalten' : 'Ausschalten', toggleHidden],
      ['Duplizieren (Strg+D)', () => { copySel(); paste(); }], ['Kopieren (Strg+C)', copySel]);
    const b = sel.type === 'move' ? sel.body : sel.type !== 'combine' && sel.type !== 'plane' ? bodyOf(sel) : null;
    if (b !== null && bodyIds.includes(b)) items.push([`Körper #${b} auswählen`, () => { clearSel(); selBody = b; refresh(); }]);
    if (isExtrude(sel)) items.push([`Alle ${KINDS[sel.type]} (${sel.d ? 'Körper' : 'Skizzen'}) auswählen`, () => showNotice(`${selectWhere(f => f.type === sel.type && !f.d === !sel.d)} ausgewählt`)]);
    if (isExtrude(sel)) items.push(['Muster / Spiegeln …', () => transformAct('pattern')]);
    items.push(null);
  } else if (edge) items.push(['Kante runden / fasen …', () => { clearSel(); edgeSel = [edge]; refresh(); }], null);
  if (h) { // Fläche löschen; mit Shift zur gewählten Löschung dazu
    const cur = prev, at = h.point.toArray() as Vec;
    items.push(e.shiftKey && cur?.type === 'remove' && bodyOf(cur) === h.body ? ['Fläche auch löschen', () => { pushHistory(); (cur.more ??= []).push(at); clearSel(); selId = cur.id; refresh(); }]
      : ['Fläche löschen', () => { const f: Remove = { id: nextId++, type: 'remove', at, body: h.body }; pushHistory(); add(f); selId = f.id; refresh(); }]);
    items.push(e.shiftKey && cur?.type === 'draft' && bodyOf(cur) === h.body ? ['Fläche auch schräg', () => { pushHistory(); (cur.more ??= []).push(at); clearSel(); selId = cur.id; refresh(); }]
      : ['Entformungsschräge …', () => { const f: Draft = { id: nextId++, type: 'draft', at, a: 3, body: h.body }; pushHistory(); add(f); selId = f.id; refresh(); }], null);
  }
  if (selBody !== null) items.push(['Körper duplizieren (Strg+D)', () => { copySel(); paste(); }], null);
  if (clip.length) items.push(['Einfügen (Strg+V)', paste]);
  items.push(['Einpassen (F)', fitView], ['Rückgängig (Strg+Z)', undo], ['Werkzeugsuche (Strg+K)', openPalette]);
  showMenu(e.clientX, e.clientY, items);
}
function showMenu(x: number, y: number, items: ([string, () => void] | null)[]) {
  ctx.replaceChildren(...items.map(it => {
    if (!it) return document.createElement('hr');
    const b = document.createElement('button');
    b.textContent = it[0];
    b.onclick = () => { ctx.style.display = 'none'; it[1](); };
    return b;
  }));
  ctx.style.display = 'block';
  ctx.style.left = `${Math.min(x, innerWidth - ctx.offsetWidth - 8)}px`;
  ctx.style.top = `${Math.min(y, innerHeight - ctx.offsetHeight - 8)}px`;
}

// Exporte: in der Desktop-App über den Speichern-Dialog, im Browser als Download
function download(name: string, blob: Blob) {
  if (isDesktop) return void saveAs(name, blob).catch(e => alert('Speichern fehlgeschlagen: ' + e));
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$('bNew').onclick = () => { if (features.length && discardOk('Neu anfangen')) { pushHistory(); features = []; meta = {}; roll = null; sheetDims = []; sheetX = {}; setFile(null); clearSel(); refresh(); } };
$('bUndo').onclick = undo;
$('bRedo').onclick = redo;
// Modell als .ofc (dasselbe JSON wie im Autosave). Desktop: Speichern schreibt in die geöffnete Datei, sonst Dialog
let filePath: string | null = null;
function setFile(path: string | null) { filePath = path; if (path && isDesktop) setRecent([path, ...recent().filter(q => q !== path)]); void setTitle(path ? `${baseName(path)} – OpenForm CAD` : 'OpenForm CAD'); }
// Ungespeicherte Änderungen (A22): Prüfsumme des zuletzt gespeicherten oder geöffneten Stands, dauerhaft, damit auch ein
// Start per Doppelklick weiß, ob der Zwischenspeicher noch Arbeit enthält, die in keiner Datei steht
const sum = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return String(h >>> 0); };
const markSaved = () => { try { localStorage.setItem('openform-saved', sum(snapshot())); } catch {} };
const unsaved = () => features.length > 0 && localStorage.getItem('openform-saved') !== sum(snapshot());
const discardOk = (what: string) => !unsaved() || confirm(`Das aktuelle Modell ist nicht gespeichert. ${what} trotzdem? (Strg+Z holt es danach zurück)`);
// true = gespeichert (Schließen darf weiter), false = abgebrochen oder fehlgeschlagen
async function saveModel(as = false) {
  if (!isDesktop) { download('modell.ofc', new Blob([snapshot()], { type: 'application/json' })); markSaved(); return true; }
  try {
    if (filePath && !as) { await writeFile(filePath, snapshot()); markSaved(); showHint(`Gespeichert: ${baseName(filePath)}`); return true; }
    const p = await saveAs(filePath ? baseName(filePath) : 'modell.ofc', snapshot());
    if (p) { setFile(p); markSaved(); showHint(`Gespeichert: ${baseName(p)}`); }
    return !!p;
  } catch (e) { alert('Speichern fehlgeschlagen: ' + e); return false; }
}
$('bSave').onclick = () => saveModel();
// Desktop: vor dem Schließen fragen, wenn das Modell nicht gespeichert ist (Rückmeldung des Nutzers 2026-11-02)
void onCloseRequested(async () => {
  if (!unsaved()) return true;
  const a = await askSave('Das Modell ist nicht gespeichert. Vor dem Schließen speichern?');
  return a === 'discard' || (a === 'save' && await saveModel());
});
const fileIn = $<HTMLInputElement>('fileIn');
// Zuletzt geöffnete oder gespeicherte Modelle (I8, Desktop): neueste zuerst, höchstens 8; „Öffnen“ zeigt sie als Menü
const recent = (): string[] => { try { const r = JSON.parse(localStorage.getItem('openform-recent') ?? '[]'); return Array.isArray(r) ? r.filter(p => typeof p === 'string') : []; } catch { return []; } };
const setRecent = (r: string[]) => { try { localStorage.setItem('openform-recent', JSON.stringify(r.slice(0, 8))); } catch {} };
async function pickFile() {
  try { const f = await openFile(); if (f?.bytes && isImageFile(f.path)) openImage(f.path, new Blob([f.bytes], { type: `image/${f.path.split('.').pop()!.toLowerCase().replace('jpg', 'jpeg')}` })); else if (f?.bytes) openMesh(f.path, f.bytes); else if (f) opened(f.path, f.text, f.path); } catch (e) { alert('Öffnen fehlgeschlagen: ' + e); }
}
async function openRecent(p: string) {
  let text: string;
  try { text = await readFile(p); } catch { setRecent(recent().filter(q => q !== p)); return alert(`${baseName(p)} lässt sich nicht mehr öffnen (verschoben oder gelöscht?) und wurde aus der Liste genommen`); }
  opened(p, text, p);
}
$('bOpen').onclick = e => {
  if (!isDesktop) return fileIn.click();
  const r = recent(), b = (e.currentTarget as HTMLElement).getBoundingClientRect();
  if (!r.length) return void pickFile();
  const dir = (p: string) => { const d = p.slice(0, -baseName(p).length - 1); return d.length > 40 ? '…' + d.slice(-40) : d; };
  showMenu(b.left, b.bottom + 4, [['Datei wählen …', pickFile], null, ...r.map(p => [`${baseName(p)}  ·  ${dir(p)}`, () => void openRecent(p)] as [string, () => void])]);
};
// STL/OBJ/3MF: als Referenz-Netz dazulegen (F2), das Modell bleibt
async function openMesh(name: string, buf: ArrayBuffer) {
  let data: string;
  try { data = toBase64(await meshPositions(name, buf)); } catch (e) { return alert(`${baseName(name)} lässt sich nicht lesen: ${e instanceof Error ? e.message : e}`); }
  pushHistory();
  const f: RefMesh = { id: nextId++, type: 'mesh', name: baseName(name), data };
  add(f); selId = f.id; refresh();
}
// Bild: als Referenz auf die XY-Ebene (Boden), 100 mm breit; Maßstab danach mit 2 Punkten (F3)
function openImage(name: string, blob: Blob) {
  const r = new FileReader();
  r.onload = () => {
    pushHistory();
    const f: RefImage = { id: nextId++, type: 'image', name: baseName(name), data: r.result as string, pl: 'xy', x: 0, y: 0, w: 100 };
    add(f); selId = f.id; refresh();
  };
  r.onerror = () => alert(`${baseName(name)} lässt sich nicht lesen`);
  r.readAsDataURL(blob);
}
// .ofc/.json = eigenes Modell öffnen, .step/.stp = Körper ins Modell importieren; path = Desktop-Pfad zum späteren Speichern
function opened(name: string, text: string, path: string | null = null) {
  const isStep = /\.(step|stp)$/i.test(name);
  if (!isStep) try { parseModel(text); } catch (e) { return alert(`${baseName(name)} lässt sich nicht öffnen: ${e instanceof Error ? e.message : e}`); } // vor pushHistory: abgelehnt = nichts verändert
  if (!isStep && !discardOk(`${baseName(name)} öffnen`)) return;
  pushHistory();
  if (!isStep) { restore(text); markSaved(); return setFile(path); }
  const f: Import = { id: nextId, type: 'import', name: baseName(name), step: text, body: nextId++ };
  add(f); selId = f.id; refresh();
}
fileIn.onchange = async () => {
  const file = fileIn.files?.[0];
  fileIn.value = '';
  if (file && isMeshFile(file.name)) return openMesh(file.name, await file.arrayBuffer());
  if (file && isImageFile(file.name)) return openImage(file.name, file);
  if (file) opened(file.name, await file.text());
};
$('bStl').onclick = () => sendExport({ type: 'export', format: 'stl' });
$('bStep').onclick = () => sendExport({ type: 'export', format: 'step' });
// ---------- Zeichnung: Blatt als SVG oder drucken (PDF), Ansichten als DXF ----------
let printNext = false; // nächstes Blatt drucken statt speichern
function sheetInfo(format: 'A4' | 'A3') {
  const b = bodyIds.find(b => !meta[b]?.hidden) ?? bodyIds[0];
  return { sheet: format, title: (b !== undefined && meta[b]?.name) || 'Modell', material: b !== undefined ? meta[b]?.mat ?? '' : '', date: new Date().toLocaleDateString('de-DE'), unit: display.unit, ...sheetX };
}
function sheet(format: 'A4' | 'A3', print: boolean) {
  printNext = print;
  sendExport({ type: 'export', format: 'svg', info: sheetInfo(format), dims: sheetDims });
}
function editSheet() {
  if (!bodyIds.length) return alert('Noch kein Körper vorhanden.');
  openSheetEditor({
    request: f => send({ type: 'sheet', info: sheetInfo(f), dims: sheetDims, skip: hiddenBodies() }),
    dims: () => sheetDims,
    change: (d, history) => { if (history) pushHistory(); sheetDims = d; save(); },
    extra: () => sheetX, setExtra: (x, history) => { if (history) pushHistory(); sheetX = x; save(); },
    print: f => sheet(f, true), save: f => sheet(f, false),
  });
}
$('bSvg').onclick = e => {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
  showMenu(r.left, r.bottom + 4, [['Zeichnung bemaßen …', editSheet], null, ['Blatt A4 als SVG', () => sheet('A4', false)], ['Blatt A3 als SVG', () => sheet('A3', false)],
    ['A4 drucken / als PDF speichern', () => sheet('A4', true)], ['A3 drucken / als PDF speichern', () => sheet('A3', true)], null,
    ['Ansichten als DXF (1:1)', () => sendExport({ type: 'export', format: 'dxf' })], ['Körper als OBJ', exportOBJ], ['Körper als 3MF (3D-Druck, ein Objekt je Körper)', () => sendExport({ type: 'export', format: '3mf' })]]);
};
// Drucken über einen unsichtbaren Rahmen; „Als PDF speichern“ im Druckdialog ergibt die PDF-Datei
function printSVG(svg: string) {
  const size = svg.match(/width="(\d+)mm" height="(\d+)mm"/)!, f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;width:0;height:0;border:0';
  document.body.append(f);
  f.contentDocument!.write(`<html><head><style>@page{size:${size[1]}mm ${size[2]}mm;margin:0}body{margin:0}svg{display:block}</style></head><body>${svg}</body></html>`);
  f.contentDocument!.close();
  setTimeout(() => { f.contentWindow!.print(); setTimeout(() => f.remove(), 1000); }, 100);
}
// SVG-Pfade (y nach unten) → DXF-Linien in mm (y nach oben); Bögen und Kurven als kurze Strecken
// shortcut: Bögen werden zu Strecken (0,5 mm) → echte ARC-Elemente, wenn jemand die DXF weiterbearbeiten will
function svgToDXF(svg: string) {
  const NS = 'http://www.w3.org/2000/svg', host = document.createElementNS(NS, 'svg'), out = ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES'];
  host.style.cssText = 'position:absolute;visibility:hidden';
  document.body.append(host);
  for (const p of new DOMParser().parseFromString(svg, 'image/svg+xml').querySelectorAll('path')) {
    const layer = p.hasAttribute('stroke-dasharray') ? 'VERDECKT' : 'SICHTBAR';
    for (const d of p.getAttribute('d')!.split(/(?=M)/)) {
      let pts: number[][];
      if (/^[\sML\d.eE+-]*$/.test(d)) { const n = d.match(/-?[\d.]+(e-?\d+)?/gi)!.map(Number); pts = Array.from({ length: n.length / 2 }, (_, i) => [n[2 * i], n[2 * i + 1]]); }
      else {
        const el = host.appendChild(document.createElementNS(NS, 'path'));
        el.setAttribute('d', d);
        const L = el.getTotalLength(), m = Math.min(2000, Math.max(8, Math.ceil(L / 0.5)));
        pts = Array.from({ length: m + 1 }, (_, i) => { const q = el.getPointAtLength(L * i / m); return [q.x, q.y]; });
        el.remove();
      }
      for (let i = 1; i < pts.length; i++)
        out.push('0', 'LINE', '8', layer, '10', String(pts[i - 1][0]), '20', String(-pts[i - 1][1]), '30', '0', '11', String(pts[i][0]), '21', String(-pts[i][1]), '31', '0');
    }
  }
  host.remove();
  return [...out, '0', 'ENDSEC', '0', 'EOF'].join('\n');
}
// Sichtbare Körper als OBJ, Z oben wie STEP/STL
function exportOBJ() {
  const g = new THREE.Group();
  g.rotation.x = Math.PI / 2; // Szene Y-oben → Z-oben
  for (const m of bodyGroup.children as THREE.Mesh[]) if (m.visible) g.add(new THREE.Mesh(m.geometry));
  if (!g.children.length) return alert('Noch kein Körper vorhanden.');
  g.updateMatrixWorld(true);
  download('modell.obj', new Blob([new OBJExporter().parse(g)], { type: 'text/plain' }));
}

// Leisten ausblenden (Tab, wie in Bildbearbeitungen) und Baum einklappen; beides merkt sich der Rechner
function toggleBare() {
  const on = document.body.classList.toggle('bare');
  try { localStorage.setItem('openform-bare', on ? '1' : ''); } catch {}
  showNotice(on ? 'Leisten ausgeblendet · Tab oder ☰ unten links zeigt sie wieder' : HINTS[tool]);
  resize(); wake(); // 3D-Ansicht nimmt den frei gewordenen Platz
}
$('bBare').onclick = $('bareBtn').onclick = () => toggleBare();
try { if (localStorage.getItem('openform-bare')) document.body.classList.add('bare'); if (localStorage.getItem('openform-treeMini')) tree.classList.add('mini'); } catch {}
try { localStorage.removeItem('openform-ai'); } catch {} // KI entfernt (0.30.0): früher gespeicherten API-Schlüssel nicht liegen lassen
addEventListener('keydown', e => {
  if ((e.target as HTMLElement).tagName === 'INPUT') return;
  const k = e.key.toLowerCase();
  // Maße tippen, solange ein Rechteck/Kreis aufgezogen wird oder eine Linie entsteht
  if ((drag?.kind === 'sketch' || drag?.kind === 'push' && drag.started || poly?.pts.length) && !e.ctrlKey) {
    if (/^[0-9.]$/.test(k) || k === ',' || (k === '-' && lineTyping() && typed.endsWith('x'))) { typed += k === ',' ? '.' : k; return showTyped(); } // Minus nur am Anfang des Winkels
    if ((k === 'tab' || k === 'x') && (drag?.kind === 'sketch' || lineTyping()) && !typed.includes('x')) { e.preventDefault(); typed += 'x'; return showTyped(); }
    if (k === 'backspace' && typed) { typed = typed.slice(0, -1); return showTyped(); }
    if (k === 'enter' && typed) return applyTyped();
    if (drag?.kind === 'sketch' && tool === 'ngon' && (k === '+' || k === '-')) { sides = Math.max(3, Math.min(24, sides + (k === '+' ? 1 : -1))); modeLabels(); return showHint(`${sides} Ecken`); }
  }
  if (e.ctrlKey && k === 'k') { e.preventDefault(); return openPalette(); }
  if (k === 'tab' && !e.ctrlKey && !e.altKey) { e.preventDefault(); return toggleBare(); }
  if (e.ctrlKey && k === 's') { e.preventDefault(); return void saveModel(e.shiftKey); } // Strg+Umschalt+S = speichern unter
  if (e.ctrlKey && k === 'o') { e.preventDefault(); return $('bOpen').click(); }
  if (e.ctrlKey && k === 'c') return copySel();
  if (e.ctrlKey && k === 'v') return paste();
  if (e.ctrlKey && k === 'd') { e.preventDefault(); copySel(); return paste(); }
  if (k === ' ') { // über einer Fläche: Raster dorthin (Strahl steht noch von der letzten Mausbewegung), sonst letztes Werkzeug
    e.preventDefault();
    const h = !poly && !drag ? pick().face : null;
    if (workHit && (!h || samePlane(h, workHit))) return lookAtWork(); // Raster liegt: draufschauen bzw. zurück
    if (h) { setWorkPlane(h); if (workHit) return lookAtWork(); if (isRound(h)) return; } // Fläche unter der Maus: gleich senkrecht darauf
    return snapView() || setTool(lastTool);
  }
  if (e.ctrlKey && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  else if (e.ctrlKey && k === 'y') { e.preventDefault(); redo(); }
  else if (e.ctrlKey && k === 'a' && !(e.target as HTMLElement).isContentEditable) { e.preventDefault(); showNotice(`${selectWhere(() => true)} ausgewählt`); }
  else if (e.ctrlKey) return; // Strg+S/R/… sind keine Werkzeugtasten
  else if (k === 'v') setTool('select');
  else if (k === 'r') setTool('rect');
  else if (k === 'c') setTool('circle');
  else if (k === 'k') setTool('sphere');
  else if (k === 'i') setTool('ellipse');
  else if (k === 'a') setTool('arc');
  else if (k === 'n') setTool('ngon');
  else if (k === 'o') setTool('slot');
  else if (k === 'h') setTool('shell');
  else if (k === 'm') setTool('measure');
  else if (k === 'e') setTool('plane');
  else if (k === 'f') fitView();
  else if (k in { 0: 1, 1: 1, 2: 1, 3: 1 }) setView(['iso', 'front', 'top', 'right'][+k]);
  else if (k === 'l') setTool('line');
  else if (k === 'g') setTool('aux');
  else if (k === 't') setTool('trim');
  else if (k === 'p') projectEdges();
  else if (k === 's') setTool('spline');
  else if ((k === 'enter' || k === 'end') && poly) finishPoly(!endOpen()); // Linie, Zug-Pfad und Hilfslinie: Enter/Ende = offen fertig
  else if (k === 'end' && drag?.kind === 'sketch') { if (!finishSketch()) return showHint(TOO_THIN); drag = null; hud.style.display = 'none'; controls.enabled = true; refresh(); } // Form an der Maus fertig
  else if (k === 'delete' || k === 'backspace') deleteSel();
  else if (k === 'f1' || e.key === '?') { e.preventDefault(); showHint($('hint').textContent === HELP + saveWarning ? HINTS[tool] : tool === 'select' ? HELP : HINTS[tool]); }
  else if (k === 'escape') escapeStep();
});

// Esc stufenweise, je Druck eine Stufe: Laufendes abbrechen (getippte Zahl, Kanten-/Bezugswahl, Zug, Ziehen; eine Linienkette
// ab zwei Punkten endet offen, T5.12) → Werkzeug verlassen → Auswahl aufheben → Flächenraster aufheben
function escapeStep() {
  ctx.style.display = 'none';
  if (typed) { typed = ''; hud.style.display = 'none'; return; }
  if (rect3) { rect3 = null; disposeGroup(preview); return showHint(HINTS[tool]); }
  if (axisFor !== null || patPickFor !== null || patPickBody !== null || xfPick) { axisFor = patPickFor = patPickBody = null; xfPick = null; if (patView) renderPanel(); return showHint(HINTS[tool]); }
  if (poly) {
    if (tool === 'line' && !poly.smooth && poly.path === undefined && poly.pts.length >= 2) return finishPoly(false);
    cancelPoly(); return showHint(HINTS[tool]);
  }
  if (drag) { drag = null; disposeGroup(preview); hud.style.display = 'none'; controls.enabled = true; return refresh(); }
  if (tool !== 'select') return setTool('select');
  if (patView) { patView = null; patRef = null; return renderPanel(); }
  if (selId !== null || selBody !== null || multi.size || edgeSel.length || gizmo.object) { clearSel(); detachGizmo(); return refresh(); }
  if (workHit) { setWorkPlane(null); showHint(HINTS[tool]); }
}

// ---------- Körper: auswählen, verschieben/drehen (Griffe oder Zahlen), mit anderem Körper verrechnen ----------
const gizmo = new TransformControls(camera, el), pivot = new THREE.Object3D(), gizmoStart = new THREE.Vector3();
scene.add(pivot, gizmo.getHelper());
gizmo.setTranslationSnap(1); gizmo.setRotationSnap(Math.PI / 12); // 1 mm bzw. 15°
gizmo.addEventListener('dragging-changed', e => { controls.enabled = !e.value; if (!e.value) commitGizmo(); });
// Griffe von Three.js umgestalten: ein schlanker Pfeil je Achse statt zwei, runde Drehringe, Farben wie die Achsen im Bild (dort ist Y oben, -Z grün).
// shortcut: greift auf das interne _gizmo von TransformControls zu, nach einem Three.js-Update prüfen
function styleGizmo() {
  gizmo.setColors(0xe05555, 0x5588ee, 0x55c060, 0xff9a3c);
  gizmo.showXYZE = false; // freies Drehen in alle Richtungen trifft man nur aus Versehen
  const g = (gizmo as any)._gizmo, up = new THREE.Vector3(0, 1, 0);
  const swap = (parent: THREE.Object3D, name: string, geos: THREE.BufferGeometry[], drop: (o: THREE.Mesh) => boolean = () => true) => {
    const olds = (parent.children as THREE.Mesh[]).filter(o => o.name === name), material = olds[0].material;
    for (const o of olds.filter(drop)) { parent.remove(o); o.geometry.dispose(); }
    for (const geo of geos) {
      const m = new THREE.Mesh(geo, material);
      m.name = name; m.renderOrder = Infinity;
      parent.add(m);
    }
  };
  for (const [name, d] of [['X', [1, 0, 0]], ['Y', [0, 1, 0]], ['Z', [0, 0, 1]]] as const) {
    const q = new THREE.Quaternion().setFromUnitVectors(up, V([...d]));
    const part = (geo: THREE.BufferGeometry, y: number) => geo.translate(0, y, 0).applyQuaternion(q);
    swap(g.gizmo.translate, name, [part(new THREE.CylinderGeometry(0.008, 0.008, 0.5, 12), 0.34), part(new THREE.ConeGeometry(0.04, 0.14, 32), 0.66)]);
    swap(g.picker.translate, name, [part(new THREE.CylinderGeometry(0.07, 0.07, 0.68, 8), 0.42)]);
  }
  const center = g.gizmo.translate.children.find((o: THREE.Mesh) => o.name === 'XYZ').material;
  center.opacity = center._opacity = 0.95;
  swap(g.gizmo.translate, 'XYZ', [new THREE.SphereGeometry(0.03, 24, 16)]);
  const ring = (r: number, e: [number, number, number]) => new THREE.TorusGeometry(r, 0.008, 8, 96, Math.PI).rotateY(Math.PI / 2).rotateX(Math.PI / 2).applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...e)));
  swap(g.gizmo.rotate, 'X', [ring(0.5, [0, 0, 0])]);
  swap(g.gizmo.rotate, 'Y', [ring(0.5, [0, 0, -Math.PI / 2])]);
  swap(g.gizmo.rotate, 'Z', [ring(0.5, [0, Math.PI / 2, 0])]);
}
styleGizmo();
const bodyMeshOf = (b: number) => bodyGroup.children.find(m => m.userData.body === b);
let gizmoSketch: Extrude | null = null; // Griffe an einer flachen Skizze statt an einem Körper
let gizmoMore: number[] = []; // weitere Körper, die mit selBody verschoben werden
function attachGizmo(mode: 'translate' | 'rotate') {
  const s = gizmoSketch && selId === gizmoSketch.id && getById(gizmoSketch.id) === gizmoSketch ? gizmoSketch : null, m = !s && selBody !== null && bodyMeshOf(selBody);
  if (!s && !m) return detachGizmo();
  if (s) { gizmoStart.fromArray(bounds(s).map(([lo, hi]) => (lo + hi) / 2)); mode = 'translate'; }
  else { gizmoSketch = null; const box = new THREE.Box3().setFromObject(m as THREE.Object3D); for (const b of gizmoMore) { const o = bodyMeshOf(b); if (o) box.expandByObject(o); } box.getCenter(gizmoStart); }
  gizmo.showX = !s || Math.abs(s.n[0]) < 0.99; gizmo.showY = !s || Math.abs(s.n[1]) < 0.99; gizmo.showZ = !s || Math.abs(s.n[2]) < 0.99; // quer zur Skizze: kein Pfeil
  pivot.position.copy(gizmoStart); pivot.quaternion.identity();
  gizmo.setMode(mode); gizmo.attach(pivot);
}
function detachGizmo() { gizmo.detach(); gizmoSketch = null; gizmoMore = []; }
function addMove(q: THREE.Quaternion, t: THREE.Vector3, s = 1) {
  if (selBody === null || t.length() < 1e-6 && Math.abs(q.w) > 1 - 1e-9 && s === 1) return;
  pushHistory();
  for (const b of [selBody, ...gizmoMore]) add({ id: nextId++, type: 'move', body: b, c: gizmoStart.toArray() as Vec, q: q.toArray(), t: t.toArray() as Vec, ...s !== 1 && { s } });
  refresh();
}
function commitGizmo() {
  if (gizmoSketch) { // nur der Anteil in der Skizzenebene zählt, sonst verlöre sie ihre Fläche
    const f = gizmoSketch, n = V(f.n), t = pivot.position.clone().sub(gizmoStart);
    t.addScaledVector(n, -t.dot(n));
    if (t.length() < 1e-6) return;
    pushHistory(); f.o = V(f.o).add(t).toArray() as Vec; return refresh();
  }
  addMove(pivot.quaternion.clone(), pivot.position.clone().sub(gizmoStart));
}
// Muster und Spiegeln: eigene Ansicht im Seitenfeld, geöffnet über die Leiste links; zeigt nur die Felder der gewählten Art
type PatMode = 'lin' | 'rot' | 'mir';
let patView: { mode: PatMode; key: string } | null = null;
const patVals = { ax: '', cnt: 3, dist: 20, cnt2: 1, dist2: 20 }; // Abstände in mm; bleiben beim Wechsel der Art und nach dem Anklicken eines Bezugs erhalten
const WORLD_AXES: Record<string, Vec> = { X: [1, 0, 0], Y: [0, 0, -1], Z: [0, 1, 0] }; // wie in der Exportdatei (Z oben = Szene +Y), durch den Ursprung
// Gerade Hilfslinien und Linien als Bezug: Spiegeln an der Linie (Ebene senkrecht zur Skizze durch sie), Reihe und Kreis entlang bzw. um sie
function lineOf(id: number | null) { const f = id === null ? undefined : getById(id); return f && isExtrude(f) && noFace(f) && linePlane(f, 0) ? f : null; }
const lineChoices = () => live().filter((f): f is Extrude => isExtrude(f) && !f.hidden && !!lineOf(f.id));
const lineOptions = (): [string, string][] => lineChoices().map(f => [`l${f.id}`, `${nameOf(f)} #${f.id}`]);
function lineAxis(a: string, mode: PatMode): { ax: Vec; c: Vec } | null {
  const f = a[0] === 'l' ? lineOf(+a.slice(1)) : null, pl = f && linePlane(f, 0);
  return pl ? { ax: mode === 'mir' ? pl.n : pl.u, c: pl.c } : null;
}
function renderPatView(title: string, axes: [string, string][], cross: boolean, note: string, pick: () => void, run: (mode: PatMode, axis: string) => void) {
  const m = patView!.mode, lab = { lin: 'Basis-Richtung', rot: 'Drehachse', mir: 'Senkrecht zur Ebene' }[m];
  const tab = (k: PatMode, t: string) => `<button data-m="${k}"${k === m ? ' class="on"' : ''}>${t}</button>`;
  const num = (cls: string, v: number) => `<div class="f">Anzahl<div class="r"><input class="${cls}" type="number" min="1" value="${v}"><button class="st" data-c="${cls}" data-d="-1">−</button><button class="st" data-c="${cls}" data-d="1">+</button></div></div>`;
  const dist = (cls: string, v: number, flip: string) => `<div class="f">Abstand (${display.unit})<div class="r"><input class="${cls}" type="number" step="0.5" value="${uval(v)}"><button class="${flip}" title="Richtung umkehren">⇄</button></div></div>`;
  panel.classList.add('wide');
  panel.innerHTML = `<h3>${esc(title)}<button class="x" title="Schließen (Esc)">✕</button></h3><div class="seg">${tab('lin', 'Reihe')}${tab('rot', 'Kreis')}${tab('mir', 'Spiegeln')}</div>
    <label>${lab} <select class="ax">${axes.map(([v, t]) => `<option value="${v}"${v === patVals.ax ? ' selected' : ''}>${esc(t)}</option>`).join('')}${patRef ? `<option value="ref"${patVals.ax === 'ref' ? ' selected' : ''}>${patRef.label}</option>` : ''}<option value="pick">Kante oder Fläche anklicken …</option></select></label>` +
    (m === 'lin' ? `<fieldset><legend>Richtung 1 (längs)</legend>${num('cnt', patVals.cnt)}${dist('dist', patVals.dist, 'flip')}</fieldset>` : '') +
    (m === 'lin' && cross ? `<fieldset><legend>Richtung 2 (quer)</legend>${num('cnt2', patVals.cnt2)}${dist('dist2', patVals.dist2, 'flip2')}</fieldset>` : '') +
    (m === 'rot' ? `<fieldset><legend>Auf 360° verteilt</legend>${num('cnt', patVals.cnt)}</fieldset>` : '') +
    (note ? `<p style="color:var(--muted);margin:4px 0">${note}</p>` : '') +
    `<button class="act run">${{ lin: 'Muster erstellen', rot: 'Kreis erstellen', mir: 'Spiegeln' }[m]}</button><button class="act back">Abbrechen</button>`;
  const q = <T extends HTMLElement>(c: string) => panel.querySelector<T>(c);
  const keep = () => {
    const n = (c: string) => parseFloat(q<HTMLInputElement>(c)?.value ?? '');
    if (isFinite(n('.cnt'))) patVals.cnt = Math.max(2, Math.round(n('.cnt')));
    if (isFinite(n('.dist'))) patVals.dist = n('.dist') * U();
    if (isFinite(n('.cnt2'))) patVals.cnt2 = Math.max(1, Math.round(n('.cnt2')));
    if (isFinite(n('.dist2'))) patVals.dist2 = n('.dist2') * U();
  };
  panel.querySelectorAll<HTMLButtonElement>('.seg button').forEach(b => b.onclick = () => { keep(); patView!.mode = b.dataset.m as PatMode; renderPanel(); });
  const ax = q<HTMLSelectElement>('.ax')!;
  ax.onchange = () => {
    keep();
    if (ax.value === 'pick') { pick(); return showHint('Kante (Richtung) oder ebene Fläche (Normale/Spiegelebene) anklicken · Esc = abbrechen'); }
    patVals.ax = ax.value;
  };
  for (const [btn, inp] of [['.flip', '.dist'], ['.flip2', '.dist2']]) q<HTMLButtonElement>(btn)?.addEventListener('click', () => { const d = q<HTMLInputElement>(inp)!; d.value = String(-parseFloat(d.value)); });
  panel.querySelectorAll<HTMLButtonElement>('.st').forEach(b => b.onclick = () => { const i = q<HTMLInputElement>('.' + b.dataset.c)!; i.value = String(Math.max(b.dataset.c === 'cnt' ? 2 : 1, (parseInt(i.value) || 1) + +b.dataset.d!)); });
  q<HTMLButtonElement>('.run')!.onclick = () => { keep(); const mode = patView!.mode; patView = null; run(mode, patVals.ax); };
  for (const c of ['.back', '.x']) q<HTMLButtonElement>(c)!.onclick = () => { patView = null; patRef = null; renderPanel(); };
}
// Skizze: ein Muster-Schritt, bleibt bearbeitbar; Rundungen der Quelle gehen im Kern mit. Mehrfachauswahl wird gemeinsam vervielfältigt
const patTargets = (f: Extrude) => [f, ...[...multi].map(getById).filter((g): g is Extrude => !!g && isExtrude(g) && !noFace(g))];
function renderSketchPat(f: Extrude) {
  const targets = patTargets(f);
  renderPatView(`${nameOf(f)} #${f.id} vervielfältigen`, [...lineOptions(), ['u', 'X-Achse der Skizze'], ['v', 'Y-Achse der Skizze'], ['X', 'Welt X'], ['Y', 'Welt Y'], ['Z', 'Welt Z']], true,
    targets.length > 1 ? `Wirkt auf alle ${targets.length} ausgewählten Skizzen` : '', () => { patPickFor = f.id; }, (mode, a) => {
      // u/v liegen in der Fläche der Skizze (Seitenwand ohne Raten der Weltachse), Kreis dann um den Skizzenursprung
      const { ax, c } = lineAxis(a, mode) ?? (a === 'ref' && patRef ? patRef : a === 'u' || a === 'v' ? { ax: f[a], c: f.o } : { ax: WORLD_AXES[a] ?? WORLD_AXES.Z, c: [0, 0, 0] as Vec });
      const p: Pattern = { id: nextId++, type: 'pattern', src: targets.map(g => g.id), a: { ax, n: patVals.cnt, d: patVals.dist }, body: bodyOf(f), ...mode !== 'lin' && { [mode]: { ax, c } } };
      if (mode === 'lin' && patVals.cnt2 > 1) p.b = { ax: crossDir(p), n: patVals.cnt2, d: patVals.dist2 };
      pushHistory(); add(p); clearSel(); selId = p.id; patRef = null; refresh();
    });
  if (patView?.mode === 'lin' && targets.length === 1) { // Fläche füllen mit den Abständen aus den Feldern (I1)
    panel.querySelector('.run')!.insertAdjacentHTML('beforebegin', fillHtml());
    const num = (c: string) => parseFloat(panel.querySelector<HTMLInputElement>(c)?.value ?? '') * U();
    wireFill(() => f, () => [num('.dist'), num('.dist2')], null);
  }
}
// Ganzer Körper: je Exemplar Kopie aller Schritte + Bewegung (bodyCopy); Kreis: gleichmäßig auf 360°
function renderBodyPat(b: number) {
  renderPatView(`Körper #${b} vervielfältigen`, [['X', 'X'], ['Y', 'Y'], ['Z', 'Z'], ...lineOptions()], false, '', () => { patPickBody = b; }, (mode, a) => {
    const { ax, c } = lineAxis(a, mode) ?? (a === 'ref' && patRef ? patRef : { ax: WORLD_AXES[a] ?? WORLD_AXES.Z, c: [0, 0, 0] as Vec }), k = patVals.cnt, m = V(ax).normalize();
    const moves: { c: Vec; q: number[]; t: Vec; s?: number }[] = mode === 'mir' ? [{ c, q: [m.x, m.y, m.z, 0], t: [0, 0, 0], s: -1 }] // −1 und halbe Drehung um die Normale = Spiegelung
      : Array.from({ length: k - 1 }, (_, i) => mode === 'lin' ? { c: [0, 0, 0] as Vec, q: [0, 0, 0, 1], t: ax.map(x => x * patVals.dist * (i + 1)) as Vec }
        : { c, q: new THREE.Quaternion().setFromAxisAngle(m, 2 * Math.PI * (i + 1) / k).toArray(), t: [0, 0, 0] as Vec });
    pushHistory();
    let out: Feature[] = [];
    for (const mv of moves) { const cp = bodyCopy(features, b, nextId, mv); nextId += cp.length; out = [...out, ...cp]; }
    add(...out); detachGizmo(); patRef = null; refresh();
    showNotice(`${moves.length} Kopie${moves.length > 1 ? 'n' : ''} von Körper #${b} angelegt`);
  });
}
function renderBodyPanel(b: number) {
  if (patView) return renderBodyPat(b);
  const others = bodyIds.filter(o => o !== b), planes = live().filter(f => f.type === 'plane');
  const bm = meta[b] ?? {};
  panel.innerHTML = `<h3>Körper #${b}</h3>
    <label>Name <input class="nm" placeholder="Körper #${b}"></label>
    <label>Werkstoff <select class="mat"><option value="">–</option>${Object.keys(MATERIALS).map(m => `<option>${m}</option>`).join('')}</select></label>
    <label>Farbe <input type="color" class="col" value="${/^#[0-9a-f]{6}$/i.test(bm.color ?? "") ? bm.color : display.color}" style="width:40px;padding:0"></label>
    <p class="info" style="margin:4px 0;color:var(--muted)"></p>
    <button class="gT">Verschieben (Griffe)</button><button class="gR">Drehen (Griffe)</button>
    <details class="vals"><summary>Genau verschieben / drehen</summary>
      <label>ΔX <input type="number" step="0.5" value="0" class="dx"></label><label>ΔY <input type="number" step="0.5" value="0" class="dy"></label>
      <label>ΔZ <input type="number" step="0.5" value="0" class="dz"></label><button class="mv">Verschieben</button>
      <label>Achse <select class="ax"><option>X</option><option>Y</option><option selected>Z</option></select></label>
      <label>Winkel ° <input type="number" step="5" value="90" class="ang"></label><button class="rt">Drehen um Mitte</button>
      <label>Maßstab % <input type="number" step="10" value="200" class="sc"></label><button class="scl">Skalieren um Mitte</button>
    </details>` +
    (planes.length ? `<label>an <select class="pl">${planes.map(p => `<option value="${p.id}">${esc(nameOf(p))} #${p.id}</option>`).join('')}</select></label><button class="split">Teilen</button>`
      : `<p style="color:var(--muted)">Teilen: erst mit E eine Ebene anlegen</p>`) +
    (others.length ? `<label>mit <select class="other">${others.map(o => `<option value="${o}">Körper #${o}</option>`).join('')}</select></label>
    <button class="op" data-op="fuse">Vereinigen</button><button class="op" data-op="cut">Abziehen</button><button class="op" data-op="common">Schnittmenge</button>` : '') +
    `<button class="drop">Körper löschen</button>`;
  panel.querySelectorAll<HTMLButtonElement>('button').forEach(x => x.classList.add('act'));
  const q = <T extends HTMLElement>(c: string) => panel.querySelector<T>(c)!;
  q<HTMLButtonElement>('.gT').onclick = () => attachGizmo('translate');
  q<HTMLButtonElement>('.gR').onclick = () => attachGizmo('rotate');
  const num = (c: string) => parseFloat(q<HTMLInputElement>(c).value) || 0;
  const setMeta = (k: keyof BodyMeta, v: any) => { pushHistory(); meta[b] = { ...meta[b], [k]: v || undefined }; refresh(); applyDisplay(); };
  q<HTMLInputElement>('.nm').value = bm.name ?? '';
  q<HTMLInputElement>('.nm').onchange = e => setMeta('name', (e.target as HTMLInputElement).value.trim());
  q<HTMLSelectElement>('.mat').value = bm.mat ?? '';
  q<HTMLSelectElement>('.mat').onchange = e => setMeta('mat', (e.target as HTMLSelectElement).value);
  q<HTMLInputElement>('.col').onchange = e => setMeta('color', (e.target as HTMLInputElement).value);
  const split = panel.querySelector<HTMLButtonElement>('.split');
  if (split) split.onclick = () => { pushHistory(); add({ id: nextId++, type: 'split', body: b, plane: +q<HTMLSelectElement>('.pl').value }); detachGizmo(); refresh(); };
  q<HTMLButtonElement>('.drop').onclick = () => { pushHistory(); add({ id: nextId++, type: 'drop', body: b }); clearSel(); detachGizmo(); refresh(); }; // als Schritt: Strg+Z oder Schritt löschen bringt ihn zurück
  q('.info').textContent = bodyVol[b] ? `${volText(bodyVol[b])}${massText(b)}` : '';
  q<HTMLButtonElement>('.scl').onclick = () => {
    const s = num('.sc') / 100;
    if (s <= 0) return;
    attachGizmo('translate');
    addMove(new THREE.Quaternion(), new THREE.Vector3(), s);
  };
  // Achsen wie in der Exportdatei: X = x, Y = −z, Z = y
  q<HTMLButtonElement>('.mv').onclick = () => { attachGizmo('translate'); addMove(new THREE.Quaternion(), new THREE.Vector3(num('.dx'), num('.dz'), -num('.dy')).multiplyScalar(U())); };
  q<HTMLButtonElement>('.rt').onclick = () => {
    attachGizmo('rotate');
    const ax = V({ X: [1, 0, 0], Y: [0, 0, -1], Z: [0, 1, 0] }[q<HTMLSelectElement>('.ax').value]!);
    addMove(new THREE.Quaternion().setFromAxisAngle(ax, num('.ang') * Math.PI / 180), new THREE.Vector3());
  };
  panel.querySelectorAll<HTMLButtonElement>('.op').forEach(x => x.onclick = () => { // b nimmt den anderen Körper auf
    const f: Combine = { id: nextId++, type: 'combine', op: x.dataset.op as Combine['op'], a: b, b: +q<HTMLSelectElement>('.other').value };
    pushHistory(); add(f); detachGizmo(); refresh();
  });
}

// ---------- Messen ----------
let measure: THREE.Vector3[] = [], measureN: (THREE.Vector3 | null)[] = []; // Punkte und, auf Flächen, deren Normalen
const MEASURE_HINT = { obj: 'Kante anklicken = Länge (Kreis: ⌀ und R) · Fläche anklicken = Flächeninhalt', p2p: 'Zwei Punkte anklicken = Abstand (Ecken, Mitten, Kreismitten rasten ein); zwei Flächen = auch deren Winkel', ang: 'Drei Punkte anklicken: Schenkel, Scheitel, Schenkel = Winkel' };
function setMeasureLabel(at: THREE.Vector3 | null, text = '') { measAt = at; measLabel.textContent = text; measLabel.style.display = at ? 'block' : 'none'; }
function placeMeasureLabel() {
  if (!measAt) return;
  const s = measAt.clone().project(camera), r = el.getBoundingClientRect();
  Object.assign(measLabel.style, { left: `${r.left + (s.x + 1) / 2 * r.width}px`, top: `${r.top + (1 - s.y) / 2 * r.height}px` });
}
const volText = (v: number) => display.unit === 'in' ? `${(v / 16387.064).toFixed(3)} in³` : `${(v / 1000).toFixed(2)} cm³`;
const areaText = (a: number) => display.unit === 'in' ? `${(a / 645.16).toFixed(3)} in²` : `${a.toFixed(a < 100 ? 2 : 1)} mm²`;
// Einrastpunkte fürs Messen: Skizzenpunkte und Körperkanten (Enden, Mitten, Kreismitten); zwischengespeichert bis zum nächsten Bau
function measurePoints() {
  return measurePtsCache ??= [
    ...features.filter(isExtrude).filter(f => !f.hidden).flatMap(f => { const mids = keyPoints(f, 'mid'); return keyPoints(f).map(p => ({ p: V(p), mid: mids.some(m => m.every((x, i) => Math.abs(x - p[i]) < 1e-9)) })); }),
    ...bodyGroup.children.filter(m => m.visible).flatMap(m => edgePoints(m)).map(([p, mid]) => ({ p, mid })),
  ];
}
// Punkt unter dem Zeiger, eingerastet an den Messpunkten (8 px auf dem Bildschirm), sonst auf Kante oder Fläche.
// In Pixeln, nicht in Weltmaß am Drehpunkt: weiter entfernte Ecken rasteten sonst nicht ein und das Maß stimmte nicht (T5.17).
// Verdeckte Punkte zählen nicht: höchstens ~10 px (in deren Tiefe) weiter weg von der Kamera als die getroffene Stelle
function measurePoint(): { p: THREE.Vector3; kind: string } | null {
  const { face: h, edge } = pick(), P = edge ? V(edge.at) : h?.point;
  if (!P) return null;
  const eye = camera.position, far = eye.distanceTo(P) * (1 + 10 * pxSize() / eye.distanceTo(controls.target)), w = el.clientWidth / 2, hh = el.clientHeight / 2;
  let best: { p: THREE.Vector3; mid: boolean } | null = null, d = 8;
  for (const c of measurePoints()) {
    if (eye.distanceTo(c.p) > far) continue;
    const q = c.p.clone().project(camera), x = Math.hypot((q.x - ndc.x) * w, (q.y - ndc.y) * hh);
    if (x < d) { d = x; best = c; }
  }
  const r = best ? { p: best.p.clone(), kind: best.mid ? 'Mitte' : 'Endpunkt' } : { p: P.clone(), kind: edge ? 'auf Kante' : 'auf Fläche' };
  // Achsfang: liegt der Punkt (auf dem Bildschirm) höchstens 8 px neben der Achse durch den vorigen Punkt, wird er darauf gezogen;
  // eingerastete Ecken bleiben, wo sie sind, und bekommen den Hinweis nur, wenn sie genau auf der Achse liegen
  const a = measure.length && measure.length < (measureMode === 'ang' ? 3 : 2) ? measure.at(-1)! : null;
  if (a) for (const [ax, name] of [[V([1, 0, 0]), 'waagrecht X'], [V([0, 0, 1]), 'waagrecht Y'], [V([0, 1, 0]), 'senkrecht Z']] as [THREE.Vector3, string][]) {
    const q = a.clone().addScaledVector(ax, r.p.clone().sub(a).dot(ax)), s1 = q.clone().project(camera), s2 = r.p.clone().project(camera);
    if (q.distanceTo(a) < 1e-6 || Math.hypot((s1.x - s2.x) * w, (s1.y - s2.y) * hh) > 8) continue;
    if (!best) return { p: q, kind: name };
    if (q.distanceTo(r.p) < 1e-3) return { p: r.p, kind: `${r.kind}, ${name}` };
  }
  return r;
}
// Objekt messen: Kante = Länge, Kreis/Bogen = ⌀/R, Fläche = Flächeninhalt
// shortcut: Länge gekrümmter Kanten und Flächeninhalt aus dem Anzeige-Netz (etwa 0,1 % zu klein bei Rundungen) → exakt über den Kern (measureArea/measureLength)
function measureObject() {
  disposeGroup(preview); measure = [];
  const { fh, eh } = lastPick;
  if (eh) {
    const m = eh.object.parent!, groups: Int32Array = m.userData.edges, r = groups && range(groups, eh.index!);
    if (!r) return;
    const k = groups.findIndex((x, i) => i % 2 === 0 && x === r[0]), e = edgeInfo(m, k);
    const text = e.straight ? `Länge ${len(e.length)}` : e.closed && e.centre ? `⌀ ${len(2 * e.r)} · R ${len(e.r)}` : e.centre ? `R ${len(e.r)} · Bogenlänge ${rough(e.length)}` : `Länge ${rough(e.length)}`;
    setMeasureLabel(e.mid ?? e.pts[Math.floor(e.pts.length / 2)], text);
    return showHint(text + (e.closed && e.centre ? ` · Umfang ${len(2 * Math.PI * e.r)}` : '')); // Umfang aus dem Radius, die Netzlänge ist etwas kürzer
  }
  const h = pick().face;
  if (fh && h?.tri) {
    const fa = faceArea(fh.object as THREE.Mesh, h.tri);
    setMeasureLabel(fa.c, `Fläche ${areaText(fa.A)}`);
    return showHint(`Fläche ${areaText(fa.A)}`);
  }
  setMeasureLabel(null);
}
function showMeasure() {
  disposeGroup(preview);
  const mat = new THREE.MeshBasicMaterial({ color: 0xff9a3c, depthTest: false });
  for (const p of measure) { const m = new THREE.Mesh(new THREE.SphereGeometry(4 * pxSize(), 12, 6), mat.clone()); m.position.copy(p); m.renderOrder = 2; preview.add(m); }
  const need = measureMode === 'ang' ? 3 : 2;
  if (measure.length > 1) preview.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(measure), new THREE.LineBasicMaterial({ color: 0xff9a3c, depthTest: false })));
  if (measure.length < need) { setMeasureLabel(null); return showHint(measureMode === 'ang' ? ['Scheitel anklicken', 'zweiten Schenkel anklicken'][measure.length - 1] : 'Zweiten Punkt anklicken'); }
  if (measureMode === 'ang') {
    const [a, b, c] = measure, u = a.clone().sub(b), v = c.clone().sub(b), deg = u.angleTo(v) * 180 / Math.PI;
    setMeasureLabel(b, `${deg.toFixed(2)}°`);
    return showHint(`Winkel ${deg.toFixed(2)}° · Ergänzung ${(180 - deg).toFixed(2)}°`);
  }
  const [a, b] = measure, d = b.clone().sub(a);
  setMeasureLabel(a.clone().add(b).multiplyScalar(0.5), len(d.length()));
  // Achsen wie in der Exportdatei: X = x, Y = −z, Z = y
  const [n1, n2] = measureN, ang = n1 && n2 ? ` · Winkel der Flächen ${(Math.acos(Math.max(-1, Math.min(1, n1.dot(n2)))) * 180 / Math.PI).toFixed(1)}°` : '';
  showHint(`Abstand ${len(d.length())} · ΔX ${fmt(d.x)} · ΔY ${fmt(-d.z)} · ΔZ ${fmt(d.y)}${ang}`);
}

// ---------- Ansichten ----------
const VIEWS: Record<string, Vec> = { iso: [1, 0.8, 1], top: [0, 1, 1e-4], bottom: [0, -1, 1e-4], front: [0, 0, 1], back: [0, 0, -1], right: [1, 0, 0], left: [-1, 0, 0] };
// Kamera weich zu neuer Lage fahren, statt zu springen: auf einem Bogen ums Ziel, damit der Abstand unterwegs nicht einbricht
let fly: { p0: THREE.Vector3; t0: THREE.Vector3; p1: THREE.Vector3; t1: THREE.Vector3; f0: number; f1: number; start: number; spin?: number } | null = null;
function flyTo(pos: THREE.Vector3, target: THREE.Vector3, fov = camera.fov) {
  if (![...pos.toArray(), ...target.toArray()].every(Number.isFinite)) return; // NaN in der Kamera ließe das Bild dauerhaft leer
  fly = { p0: camera.position.clone(), t0: controls.target.clone(), p1: pos, t1: target, f0: camera.fov, f1: fov, start: performance.now() };
  // Nachlauf eines früheren Drehens/Verschiebens verwerfen, sonst kippt er die Ansicht nach dem Flug (z. B. aus „senkrecht“).
  // shortcut: interne Felder von OrbitControls (three 0.186); bei einem three-Update prüfen
  (controls as unknown as { _sphericalDelta: THREE.Spherical })._sphericalDelta.set(0, 0, 0);
  (controls as unknown as { _panOffset: THREE.Vector3 })._panOffset.set(0, 0, 0);
}
// Aus der flachen Ansicht zurück zu 45°, gleicher Bildausschnitt; sofort (beim Drehen) oder als Flug
function unflat(now = false) {
  if (camera.fov === FOV) return;
  const d = camera.position.clone().sub(controls.target), p = controls.target.clone().addScaledVector(d, tanH(camera.fov) / tanH(FOV));
  if (!now) return flyTo(p, controls.target.clone(), FOV);
  camera.position.copy(p); setFov(FOV);
}
function setFov(f: number) {
  const k = tanH(FOV) / tanH(f); // near/far mitwachsen lassen: gleiche Tiefenauflösung, nichts wird abgeschnitten
  Object.assign(camera, { fov: f, near: 0.1 * k, far: 5000 * k }); camera.updateProjectionMatrix();
  if (sun.castShadow !== (f === FOV)) { sun.castShadow = f === FOV; sun.shadow.needsUpdate = true; } // flach wie Shapr3D: ohne Schatten
}
// Flache Ansicht echt orthografisch: gleiche Bildhöhe am Ziel wie der 2°-Kegel, so stimmen pxSize, Zoom und Verschieben weiter
const isOrtho = () => camera.fov === FLAT && !fly;
function orthoProjection() {
  if (!isOrtho()) return;
  const h = camera.position.distanceTo(controls.target) * tanH(FLAT), w = h * camera.aspect;
  camera.projectionMatrix.makeOrthographic(-w, w, h, -h, camera.near, camera.far);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}
function stepFly() {
  if (!fly) return;
  const t = Math.min(1, (performance.now() - fly.start) / 400), s = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
  controls.target.lerpVectors(fly.t0, fly.t1, s);
  const a = fly.p0.clone().sub(fly.t0), b = fly.p1.clone().sub(fly.t1), la = a.length(), lb = b.length();
  if (fly.spin) camera.position.copy(a).applyAxisAngle(new THREE.Vector3(0, 1, 0), fly.spin * s).add(controls.target);
  else if (!la || !lb) camera.position.lerpVectors(fly.p0, fly.p1, s);
  else {
    // sichtbare Bildhöhe statt Abstand überblenden: beim Wechsel des Öffnungswinkels bleibt das Bild gleich groß
    const f = fly.f0 + (fly.f1 - fly.f0) * s, h = la * tanH(fly.f0) + (lb * tanH(fly.f1) - la * tanH(fly.f0)) * s;
    const q = new THREE.Quaternion().setFromUnitVectors(a.clone().normalize(), b.clone().normalize());
    camera.position.copy(a).normalize().applyQuaternion(new THREE.Quaternion().slerp(q, s)).multiplyScalar(h / tanH(f)).add(controls.target);
    if (fly.f0 !== fly.f1) setFov(t === 1 ? fly.f1 : f);
  }
  if (t === 1) fly = null;
}
// Ansicht um die Hochachse drehen; in der Draufsicht dreht das den Grundriss im Bild
function turnView(dir: number) {
  if (fly) return;
  flyTo(camera.position.clone(), controls.target.clone());
  fly!.spin = dir * Math.PI / 2;
}
document.querySelectorAll<HTMLButtonElement>('#cubeTurn button').forEach(b => b.onclick = () => turnView(+b.dataset.turn!));
function setView(name: string) {
  if (name === 'fit') return fitView();
  const dist = camera.position.distanceTo(controls.target);
  flyTo(controls.target.clone().addScaledVector(V(VIEWS[name]).normalize(), dist), controls.target.clone());
}
// Leertaste ohne Fläche: auf die nächstliegende Seite des Würfels flach stellen; steht die Ansicht schon flach: zurück zur vorigen
function snapView() {
  const dir = camera.position.clone().sub(controls.target).normalize();
  const near = Object.keys(VIEWS).filter(v => v !== 'iso').map(v => ({ v, k: V(VIEWS[v]).normalize().dot(dir) })).sort((a, b) => b.k - a.k)[0];
  if (near.k > 0.99999) {
    if (!lookBack) return false;
    flyTo(lookBack.p, lookBack.t); lookBack = null;
    showHint('Zurück zur vorigen Ansicht');
    return true;
  }
  lookBack = { p: camera.position.clone(), t: controls.target.clone() };
  setView(near.v);
  showHint('Flach auf die nächste Seite · Leertaste = zurück zur vorigen Ansicht');
  return true;
}
// Senkrecht auf das Flächenraster schauen, so dass es das Bild füllt; nochmal = zurück zur Ansicht davor; Drehen = zurück zu 45°.
// Kamera-oben bleibt die Welt-Hochachse (OrbitControls verträgt kein anderes up); bei liegenden Flächen legt der winzige
// waagrechte Versatz fest, was im Bild oben ist
let flatDir: THREE.Vector3 | null = null;
function lookAtWork() {
  if (!workHit || !workView) return;
  if (lookBack) { flyTo(lookBack.p, lookBack.t, FOV); lookBack = null; return showHint('Zurück zur vorigen Ansicht · Leertaste = wieder draufschauen'); }
  lookBack = { p: camera.position.clone(), t: controls.target.clone() };
  const n = workHit.n.clone();
  if (camera.position.clone().sub(workView.c).dot(n) < 0) n.negate(); // Skizze von unten gesehen: von unten draufschauen
  // Versatz auf der Seite, von der man kommt, eingerastet auf ±x/±z: kleinste Drehung im Bild, Achsen bleiben gerade (Gleichstand = von vorne)
  const o = camera.position.clone().sub(controls.target), h = Math.abs(o.z) >= Math.abs(o.x) ? new THREE.Vector3(0, 0, Math.sign(o.z) || 1) : new THREE.Vector3(Math.sign(o.x), 0, 0);
  const dir = Math.abs(n.y) > 0.999 ? new THREE.Vector3(0, Math.sign(n.y), 0).addScaledVector(h, 1e-4).normalize() : n;
  flatDir = dir;
  flyTo(workView.c.clone().addScaledVector(dir, workView.r / Math.sin(FLAT * Math.PI / 360) * 1.05), workView.c.clone(), FLAT);
  showHint('Senkrecht auf die Fläche · Leertaste = zurück zur vorigen Ansicht');
}
const samePlane = (a: Hit, b: Hit) => a.n.dot(b.n) > 0.9999 && Math.abs(a.n.dot(a.point.clone().sub(b.point))) < 1e-3;
// Drei Ebenen am Ursprung: anklicken = senkrecht draufschauen und dort skizzieren. Boden = zurück zum Normalfall; bleiben auf dem Bild gleich groß
const originPlanes = new THREE.Group();
for (const [name, n, u, v, pos] of [['XY-Ebene', [0, 1, 0], [1, 0, 0], [0, 0, -1], [30, 0, 30]], ['XZ-Ebene', [0, 0, 1], [1, 0, 0], [0, 1, 0], [30, 30, 0]], ['YZ-Ebene', [1, 0, 0], [0, 0, -1], [0, 1, 0], [0, 30, 30]]] as [string, Vec, Vec, Vec, Vec][]) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(36, 36), new THREE.MeshBasicMaterial({ color: 0xb8c0cc, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }));
  m.matrixAutoUpdate = false;
  m.matrix.makeBasis(V(u), V(v), V(n)).setPosition(V(pos));
  m.userData = { name, n };
  originPlanes.add(m);
}
scene.add(originPlanes);
// Quadrat unter der Maus; Körper und Skizzen davor oder darauf behalten den Klick
function originAt() {
  originPlanes.scale.setScalar(pxSize()); // nicht aufs nächste Bild warten: sonst sind die Quadrate kurz zu groß und fangen Klicks ab
  originPlanes.updateMatrixWorld(true);
  const hit = originPlanes.visible && ray.intersectObjects(originPlanes.children)[0];
  return hit && !pick().face ? hit.object : null;
}
let originOver: THREE.Object3D | null = null;
function hoverOrigin(o: THREE.Object3D | null) {
  if (o === originOver) return;
  if (!o) showHint(HINTS[tool]);
  originOver = o;
  for (const m of originPlanes.children as THREE.Mesh[]) (m.material as THREE.MeshBasicMaterial).opacity = m === o ? 0.5 : 0.18;
  el.style.cursor = o ? 'pointer' : '';
  if (o) showHint(`${o.userData.name}: anklicken = senkrecht draufschauen und hier skizzieren`);
}
function chooseOrigin(o: THREE.Object3D) {
  const n = V(o.userData.n);
  if (n.y) { setWorkPlane(null); setView('top'); }
  else { setWorkPlane({ point: new THREE.Vector3(), n, grip: null, free: true }); lookAtWork(); }
  showHint(`${o.userData.name}: Skizzenwerkzeug wählen und hier zeichnen`);
}
// Kamera so setzen, dass Körper und Skizzen ganz zu sehen sind
// Boden-Raster wächst mit dem Modell (Zellen bleiben 10 mm / 1 mm), damit große Teile nicht über den Rand ragen
function fitGrid() {
  const b = new THREE.Box3().setFromObject(bodyGroup).union(new THREE.Box3().setFromObject(group));
  const ext = b.isEmpty() ? 0 : Math.max(-b.min.x, b.max.x, -b.min.z, b.max.z);
  const size = Math.max(400, 200 * Math.ceil(ext * 1.25 / 100));
  if (size === grid.userData.size) return;
  grid.userData.size = size;
  for (const [g, n, c1, c2] of [[grid, size / 10, sk().g1, sk().g2], [fine, size, sk().fine, sk().fine]] as const) {
    g.geometry.dispose(); g.geometry = new THREE.GridHelper(size, n, c1, c2).geometry;
  }
}
function fitView() {
  const box = new THREE.Box3().setFromObject(bodyGroup).union(new THREE.Box3().setFromObject(group));
  if (box.isEmpty()) return resetView();
  const c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2;
  const dir = camera.position.clone().sub(controls.target).normalize();
  flyTo(c.clone().addScaledVector(dir, Math.max(r, 5) / Math.sin(camera.fov * Math.PI / 360) * 1.1), c);
}
// Doppelklick: Drehpunkt auf die angeklickte Stelle legen und dort ein Raster zum Weiterskizzieren; ins Leere = Raster weg
el.addEventListener('dblclick', e => {
  if (poly || performance.now() - lineDone < 600) return; // Doppelklick beendet die Linienkette, kein Raster
  setRay(e as unknown as PointerEvent);
  if (originAt()) return; // die Ebene hat schon der einfache Klick gewählt
  const h = pick().face;
  setWorkPlane(h);
  if (!h) return showHint(HINTS[tool]);
  flyTo(camera.position.clone().add(h.point).sub(controls.target), h.point.clone());
});

// ---------- Ansichtswürfel oben links: Seite anklicken = Ansicht, dreht sich mit der Kamera ----------
const cubeRenderer = new CSS3DRenderer(), cubeScene = new THREE.Scene(), cubeCam = new THREE.PerspectiveCamera(30, 1, 1, 1000);
cubeRenderer.setSize(96, 96);
$('cube').append(cubeRenderer.domElement);
for (const [view, label, rot] of [['front', 'VORNE', [0, 0, 0]], ['back', 'HINTEN', [0, Math.PI, 0]], ['right', 'RECHTS', [0, Math.PI / 2, 0]],
  ['left', 'LINKS', [0, -Math.PI / 2, 0]], ['top', 'OBEN', [-Math.PI / 2, 0, 0]], ['bottom', 'UNTEN', [Math.PI / 2, 0, 0]]] as const) {
  const d = document.createElement('div');
  d.className = 'face'; d.textContent = label; d.title = `Ansicht ${label.toLowerCase()}`;
  d.onclick = () => setView(view);
  const o = new CSS3DObject(d);
  o.rotation.set(rot[0], rot[1], rot[2]);
  o.position.copy(V(VIEWS[view]).normalize().multiplyScalar(28));
  cubeScene.add(o);
}
$('cube').ondblclick = () => { // Standardansicht: Iso, Modell im Bild
  fitView();
  if (fly) fly.p1 = fly.t1.clone().addScaledVector(V(VIEWS.iso).normalize(), fly.p1.distanceTo(fly.t1));
};
function renderCube() {
  cubeCam.position.copy(camera.position).sub(controls.target).normalize().multiplyScalar(220);
  cubeCam.quaternion.copy(camera.quaternion);
  cubeRenderer.render(cubeScene, cubeCam);
}
document.querySelectorAll<HTMLButtonElement>('#views button[data-view]').forEach(b => b.onclick = () => setView(b.dataset.view!));

// ---------- Darstellung: Draht, transparent, Kanten, Schnitt, Render, Farbe (nur Anzeige, wird lokal gemerkt) ----------
const display = { wire: false, glass: false, edges: true, section: 0, secOff: 0, render: false, color: '#c9ced6', grid: 0, unit: 'mm' as 'mm' | 'in', skin: 'graphit' as Skin,
  snap: { grid: true, lines: true, points: true, body: true, edges: true, showPts: true, hints: true } as Record<string, boolean> }; // Einrasten-Menü
try { Object.assign(display, JSON.parse(localStorage.getItem('openform-view') ?? '{}')); } catch {}
let envMap: THREE.Texture | null = null;
const cut = new THREE.Plane();
function applyDisplay() {
  localStorage.setItem('openform-view', JSON.stringify(display));
  envMap ??= new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envMap;
  scene.environmentIntensity = display.render ? 1 : 0.3;
  if (grid.userData.skin !== display.skin) { // Skin gewechselt: Oberfläche, Hintergrund und Raster (Farben stecken in der Geometrie) neu
    if (!SKINS[display.skin]) display.skin = 'graphit';
    grid.userData.skin = display.skin; grid.userData.size = 0;
    document.documentElement.dataset.skin = display.skin;
    (scene.background as THREE.Color).set(sk().bg);
    fitGrid();
  }
  renderer.toneMapping = display.render ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
  workMarks.visible = !!workHit && gridAllowed() && display.snap.showPts && display.snap.body;
  renderer.localClippingEnabled = !!display.section;
  if (bodyGroup.children.length && display.section) { // Schnittebene durch die Mitte aller Körper; Achsen wie in der Exportdatei (X, Y = −z, Z = y)
    const box = new THREE.Box3().setFromObject(bodyGroup), n = V([[1, 0, 0], [0, 0, 1], [0, -1, 0]][display.section - 1]);
    const half = Math.abs(box.getSize(new THREE.Vector3()).dot(n)) / 2; // Regler −1 … 1 = ganze Tiefe des Modells
    cut.setFromNormalAndCoplanarPoint(n, box.getCenter(new THREE.Vector3()).addScaledVector(n, display.secOff * half * 0.999));
  }
  for (const mesh of bodyGroup.children as THREE.Mesh[]) {
    const m = mesh.material as THREE.MeshStandardMaterial, lines = mesh.children[0] as THREE.LineSegments;
    const bm = meta[mesh.userData.body];
    m.color.set(bm?.color ?? display.color);
    mesh.visible = !bm?.hidden;
    m.emissive.set(mesh.userData.body === selBody ? 0x5a2a00 : 0x000000);
    m.wireframe = display.wire;
    m.transparent = display.glass; m.opacity = display.glass ? 0.35 : 1; m.depthWrite = !display.glass;
    m.metalness = display.render ? 0.35 : 0.1; m.roughness = display.render ? 0.35 : 0.6;
    m.clippingPlanes = (lines.material as THREE.Material).clippingPlanes = mesh.userData.fat.material.clippingPlanes = display.section ? [cut] : null;
    m.side = display.section && !display.wire ? THREE.FrontSide : THREE.DoubleSide; // im Schnitt zeigt cap die Innenseiten
    mesh.userData.cap.visible = !!display.section && !display.wire && !display.glass;
    mesh.userData.cap.material.clippingPlanes = display.section ? [cut] : null;
    m.needsUpdate = true;
    mesh.userData.fat.visible = display.edges;
    mesh.userData.fat.material.color.set(sk().edge);
  }
  document.querySelectorAll<HTMLButtonElement>('#views button[data-show]').forEach(b => {
    const v = display[b.dataset.show as 'wire'];
    b.classList.toggle('on', !!v);
    if (b.dataset.show === 'section') b.lastChild!.textContent = display.section ? `Schnitt ${'XYZ'[display.section - 1]}` : 'Schnitt';
  });
  $<HTMLInputElement>('bodyColor').value = display.color;
  $('secOff').style.display = display.section ? '' : 'none';
  $<HTMLInputElement>('secOff').value = String(display.secOff);
  $<HTMLSelectElement>('gridStep').value = String(display.grid);
  $('gridUnit').textContent = display.unit;
  gizmo.setTranslationSnap(U() > 1 ? 2.54 : 1); // 0,1 in bzw. 1 mm
  $<HTMLSelectElement>('unit').value = display.unit;
  $<HTMLSelectElement>('skin').value = display.skin;
}
$<HTMLSelectElement>('skin').onchange = e => { display.skin = (e.target as HTMLSelectElement).value as Skin; applyDisplay(); updateGrid(); wakeShadow(); };
$<HTMLInputElement>('secOff').oninput = e => { display.secOff = +(e.target as HTMLInputElement).value; applyDisplay(); };
$<HTMLSelectElement>('unit').onchange = e => { display.unit = (e.target as HTMLSelectElement).value as 'mm' | 'in'; applyDisplay(); renderPanel(); renderTree(); renderParams(); buildDims(); };
$<HTMLSelectElement>('gridStep').onchange = e => { display.grid = +(e.target as HTMLSelectElement).value; applyDisplay(); };
// Einrasten-Menü: Schalter je Fangart, Anzeige, Rastergröße (alles lokal gemerkt wie die übrige Darstellung)
const snapMenu = $('snapMenu');
display.snap = { grid: true, lines: true, points: true, body: true, edges: true, showPts: true, hints: true, ...display.snap };
snapMenu.querySelectorAll<HTMLInputElement>('[data-snap]').forEach(c => {
  c.checked = display.snap[c.dataset.snap!];
  c.onchange = () => { display.snap[c.dataset.snap!] = c.checked; applyDisplay(); };
});
$('bSnap').onclick = () => { snapMenu.style.display = snapMenu.style.display === 'flex' ? 'none' : 'flex'; };
addEventListener('pointerdown', e => { if (!snapMenu.contains(e.target as Node) && e.target !== $('bSnap')) snapMenu.style.display = 'none'; }, true);

// Symbole und Tooltips für die Werkzeugleiste
const ICONS: Partial<Record<Tool, string>> = {
  select: '<path d="M4 2l9 6-4 1 2 5-2 1-2-5-3 3z"/>', rect: '<rect x="2" y="4" width="12" height="8"/>', circle: '<circle cx="8" cy="8" r="5.5"/>', sphere: '<circle cx="8" cy="8" r="6"/><path d="M2 8c2 2.5 10 2.5 12 0"/>',
  ngon: '<path d="M8 2l5.2 3v6L8 14l-5.2-3V5z"/>', slot: '<rect x="1.5" y="5" width="13" height="6" rx="3"/>', line: '<path d="M2 13L6 4l8 5"/><circle cx="6" cy="4" r="1"/>',
  spline: '<path d="M2 12c3-9 6 3 12-8"/>', ellipse: '<ellipse cx="8" cy="8" rx="6.5" ry="4"/>', arc: '<path d="M2 12A7 7 0 0 1 14 12"/><circle cx="8" cy="5" r="1"/>', plane: '<path d="M1.5 12l4-8h9l-4 8z"/>', shell: '<path d="M2 5l6-3 6 3v6l-6 3-6-3z M5 6.5l3 1.5 3-1.5"/>', measure: '<path d="M2 11L11 2l3 3-9 9z M5 8l1.5 1.5 M7 6l1.5 1.5 M9 4l1.5 1.5"/>',
  text: '<path d="M3 4V2.5h10V4 M8 2.5v11 M6 13.5h4"/>', aux: '<path d="M1.5 8h2 M6 8h2 M10.5 8h2" stroke-dasharray="none"/>', trim: '<circle cx="4" cy="4" r="2"/><circle cx="4" cy="12" r="2"/><path d="M5.5 5.5L14 12 M5.5 10.5L14 4"/>',
};
const ICONS2: Record<string, string> = {
  bAll: '<path d="M2.5 2.5h4v4h-4z M9.5 2.5h4v4h-4z M2.5 9.5h4v4h-4z M9.5 9.5h4v4h-4z"/>',
  move: '<path d="M8 1.5v13 M1.5 8h13 M8 1.5L6.5 3 M8 1.5L9.5 3 M8 14.5L6.5 13 M8 14.5L9.5 13 M1.5 8L3 6.5 M1.5 8L3 9.5 M14.5 8L13 6.5 M14.5 8L13 9.5"/>',
  pattern: '<circle cx="3.5" cy="3.5" r="1"/><circle cx="8" cy="3.5" r="1"/><circle cx="12.5" cy="3.5" r="1"/><circle cx="3.5" cy="8" r="1"/><circle cx="8" cy="8" r="1"/><circle cx="12.5" cy="8" r="1"/><circle cx="3.5" cy="12.5" r="1"/><circle cx="8" cy="12.5" r="1"/><circle cx="12.5" cy="12.5" r="1"/>',
  mirror: '<path d="M8 1.5v13 M6 4L1.5 12H6z M10 4l4.5 8H10z"/>',
  bNew: '<path d="M4 1.5h5.5L12.5 4.5v10H4z M9.5 1.5v3h3 M13 1v3 M11.5 2.5h3"/>', bOpen: '<path d="M1.5 13V3.5h4.5l1.5 1.5h5.5V7 M1.5 13l2.5-6h10.5l-2.5 6z"/>', bSave: '<path d="M2.5 2.5h9l2 2v9h-11z M5 2.5v4h5v-4 M5 13.5v-4.5h6v4.5"/>',
  bUndo: '<path d="M6 3L2.5 6.5 6 10 M2.5 6.5H10a3.5 3.5 0 0 1 0 7H7"/>', bRedo: '<path d="M10 3l3.5 3.5L10 10 M13.5 6.5H6a3.5 3.5 0 0 0 0 7h3"/>',
  bStl: '<path d="M2 5l6-3 6 3v6l-6 3-6-3z M2 5l6 3 6-3 M8 8v6"/>', bStep: '<path d="M2 5l6-3 6 3v6l-6 3-6-3z M2 5l6 3 6-3 M8 8v6"/>', bSvg: '<path d="M2 14V3l11 11z M5 11V8.5L7.5 11z M4 14v-1.5 M7 14v-1.5 M10 14v-1.5"/>',
  iso: '<path d="M2 5l6-3 6 3v6l-6 3-6-3z M2 5l6 3 6-3 M8 8v6"/>', top: '<path d="M2 5l6-3 6 3-6 3z M2 5v6l6 3 6-3V5 M8 8v6"/>', front: '<rect x="3" y="5" width="8.5" height="8.5"/><path d="M3 5l2.5-2.5H14v8.5l-2.5 2.5 M11.5 5L14 2.5"/>', right: '<rect x="4.5" y="2.5" width="8.5" height="8.5"/><path d="M4.5 2.5L2 5v8.5h8.5l2.5-2.5 M2 13.5L4.5 11"/>',
  fit: '<path d="M2 6V2h4 M10 2h4v4 M14 10v4h-4 M6 14H2v-4 M2 2l4 4 M14 2l-4 4 M14 14l-4-4 M2 14l4-4"/>', wire: '<path d="M2 2h12v12H2z M6 2v12 M10 2v12 M2 6h12 M2 10h12"/>', glass: '<path d="M2 5l6-3 6 3v6l-6 3-6-3z M2 5l6 3 6-3 M8 8v6" stroke-dasharray="1.5 1.5"/>',
  edges: '<rect x="2.5" y="2.5" width="11" height="11" rx="1"/><path d="M2.5 13.5L13.5 2.5"/>', section: '<path d="M3 5l4-3v9l-4 3z M9 5l4-3v9l-4 3z" stroke-dasharray="1.5 1.5"/>', render: '<circle cx="8" cy="8" r="6"/><path d="M5 5.5a3.5 3.5 0 0 1 3-1.5"/>',
  bSnap: '<path d="M3 2.5v6a5 5 0 0 0 10 0v-6h-3v6a2 2 0 0 1-4 0v-6z M3 5h3 M10 5h3"/>',
};
const svgOf = (k: string, cls = '') => `<svg class="${cls}" viewBox="0 0 16 16">${ICONS2[k] ?? ''}</svg>`;
document.querySelectorAll<HTMLButtonElement>('#top button').forEach(b => b.insertAdjacentHTML('afterbegin', svgOf(b.id, ['bOpen', 'bStl', 'bStep', 'bSvg'].includes(b.id) ? 'ac' : '')));
document.querySelectorAll<HTMLButtonElement>('#views button').forEach(b => b.insertAdjacentHTML('afterbegin', svgOf(b.dataset.view ?? b.dataset.show ?? b.id)));
document.querySelectorAll<HTMLButtonElement>('#toolbar button').forEach(b => {
  const t = b.dataset.tool as Tool;
  b.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 16 16">${ICONS[t] ?? ICONS2[b.dataset.act ?? b.id] ?? ''}</svg>`);
  if (t) b.title = HINTS[t];
});
document.querySelectorAll<HTMLButtonElement>('#views button[data-show]').forEach(b => b.onclick = () => {
  const k = b.dataset.show as 'wire' | 'glass' | 'edges' | 'render' | 'section';
  if (k === 'section') display.section = (display.section + 1) % 4; else display[k] = !display[k];
  applyDisplay();
});
$<HTMLInputElement>('bodyColor').oninput = e => { display.color = (e.target as HTMLInputElement).value; applyDisplay(); };
applyDisplay();

// ---------- Werkzeugsuche (Strg+K): alle Knöpfe der Werkzeugleiste und der oberen Leiste ----------
const palette = $('palette'), palIn = palette.querySelector('input')!, palList = palette.querySelector('div')!;
// Alle Modellierfunktionen an einer Stelle (auch in der Werkzeugsuche); was am Modell passiert, erklärt der Hinweis
const FUNCS: [string, () => void][] = [
  ['Extrudieren', () => showHint('Extrudieren: Skizze anklicken und ziehen, Zahl tippen = genaues Maß')],
  ['Fläche versetzen', () => showHint('Fläche versetzen: Fläche eines Körpers anklicken und ziehen')],
  ['Abrundung / Fase', () => showHint('Abrundung / Fase: Kante ziehen, nach außen = Rundung, nach innen = Fase. Art im Seitenfeld wechseln')],
  ['Kugel', () => setTool('sphere')],
  ['Gehäuse (Schale)', () => setTool('shell')],
  ['Loft (Übergang)', () => showHint('Loft: zwei Skizzen auf verschiedenen Ebenen anlegen, eine anklicken, die zweite mit Shift+Klick dazu, im Seitenfeld „Übergang (Loft)“')],
  ['Umlaufen (Drehkörper)', () => showHint('Umlaufen: Skizze anklicken, im Seitenfeld „Drehen um“ die Achse wählen')],
  ['Sweep (Zug)', () => showHint('Sweep: Skizze anklicken, im Seitenfeld „Zug: Pfad zeichnen“')],
  ['Kante versetzen', () => showHint('Kante versetzen: Skizze anklicken, im Seitenfeld Versatz eintragen und „Versatz anlegen“')],
  ['Projizieren', () => projectEdges()],
  null!,
  ...['Vereinigung', 'Subtrahieren', 'Schneiden (Schnittmenge)', 'Körper teilen'].map((n): [string, () => void] => [n, () => { transformAct('move'); if (selBody !== null) showHint(`${n}: im Seitenfeld des Körpers wählen`); }]),
  null!,
  ['Fläche löschen (Loch schließen)', () => showHint('Fläche löschen: Rechtsklick auf die Wand eines Lochs oder eine Rundung, „Fläche löschen“')],
];
$('bAll').onclick = e => {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
  showMenu(r.right + 12, r.top - 120, FUNCS);
};
const commands = () => [...document.querySelectorAll<HTMLButtonElement>('#toolbar button, #top button, #views button')]
  .map(b => ({ label: [...b.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent).join('').replace(/[↶↷]/g, '').trim(), run: () => b.click() }))
  .concat(FUNCS.filter(Boolean).map(([label, run]) => ({ label, run })));
function renderPalette() {
  const q = palIn.value.toLowerCase(), hits = commands().filter(c => c.label.toLowerCase().includes(q));
  palList.replaceChildren(...hits.map((c, i) => {
    const d = document.createElement('div');
    d.textContent = c.label; // Beschriftung als Text, nicht als HTML
    if (!i) d.className = 'first';
    d.onclick = () => { closePalette(); c.run(); };
    return d;
  }));
  return hits;
}
function openPalette() { palette.style.display = 'block'; palIn.value = ''; renderPalette(); palIn.focus(); }
function closePalette() { palette.style.display = 'none'; palIn.blur(); }
palIn.oninput = renderPalette;
palIn.onkeydown = e => {
  if (e.key === 'Escape') closePalette();
  if (e.key === 'Enter') { const c = renderPalette()[0]; closePalette(); c?.run(); }
};
palIn.onblur = () => setTimeout(closePalette, 150);

// L2: feste Leisten links/rechts mit ziehbarer Breite (gemerkt); die 3D-Ansicht bekommt den Rest. Wird es zu eng,
// geht links auf Symbole und rechts wird schmaler, bevor die 3D-Ansicht unter 480 px fällt
const dock = { L: 230, R: 260, P: 0 };
try { Object.assign(dock, JSON.parse(localStorage.getItem('openform-dock') ?? '{}')); } catch {}
function applyDock() {
  const bare = document.body.classList.contains('bare'), W = innerWidth, MINV = 480;
  let L = bare ? 0 : dock.L, R = bare ? 0 : dock.R;
  const rail = !bare && (L < 120 || W - L - R < MINV);
  if (rail) L = 64;
  if (!bare && W - L - R < MINV) R = Math.max(200, W - L - MINV);
  document.body.classList.toggle('rail', rail);
  const s = document.documentElement.style;
  s.setProperty('--L', `${L}px`); s.setProperty('--R', `${R}px`); s.setProperty('--T', `${$('top').offsetHeight}px`);
  if (dock.P) s.setProperty('--pH', `${dock.P}px`);
}
function resize() {
  applyDock();
  const w = Math.max(1, el.clientWidth), h = Math.max(1, el.clientHeight);
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
el.id = 'view';
addEventListener('resize', resize); resize();
const saveDock = () => { try { localStorage.setItem('openform-dock', JSON.stringify(dock)); } catch {} };
for (const [id, k] of [['splitL', 'L'], ['splitR', 'R']] as const) {
  const sp = $(id);
  sp.onpointerdown = e => {
    sp.setPointerCapture(e.pointerId); sp.classList.add('drag');
    const x0 = e.clientX, w0 = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(`--${k}`));
    sp.onpointermove = m => { const d = (m.clientX - x0) * (k === 'L' ? 1 : -1); dock[k] = Math.round(Math.max(k === 'L' ? 64 : 200, Math.min(480, w0 + d))); resize(); wake(); };
    sp.onpointerup = () => { sp.onpointermove = null; sp.classList.remove('drag'); saveDock(); };
  };
}
$('splitP').onpointerdown = e => {
  const sp = $('splitP'), top = $('dockR').getBoundingClientRect().top, H = $('dockR').clientHeight;
  sp.setPointerCapture(e.pointerId); sp.classList.add('drag');
  sp.onpointermove = m => { dock.P = Math.round(Math.max(80, Math.min(H - 80, m.clientY - top))); applyDock(); };
  sp.onpointerup = () => { sp.onpointermove = null; sp.classList.remove('drag'); saveDock(); };
};
const ro = new ResizeObserver(() => { resize(); wake(); }); // obere Leiste bricht um, Fenster oder Leisten ändern die Größe
ro.observe($('top')); ro.observe(el);
// Nur zeichnen, wenn sich etwas tut: nach jeder Eingabe, Kernantwort oder Kamerabewegung noch kurz, sonst einmal je Sekunde als Sicherung.
// Der Schatten hängt nur an den Körpern: beim reinen Drehen der Kamera bleibt er liegen (2048² je Bild wäre die teuerste Arbeit)
let awake = 0, lastDraw = 0;
const wake = () => { awake = performance.now() + 400; };
const wakeShadow = () => { wake(); sun.shadow.needsUpdate = true; };
sun.shadow.autoUpdate = false;
for (const t of ['pointermove', 'wheel', 'resize', 'focus']) addEventListener(t, wake, { capture: true, passive: true });
for (const t of ['pointerdown', 'pointerup', 'click', 'keydown', 'keyup', 'input', 'change']) addEventListener(t, wakeShadow, { capture: true, passive: true });
worker.addEventListener('message', wakeShadow);
gizmo.addEventListener('objectChange', wakeShadow);
controls.addEventListener('change', wake);
let orbiting = false; // nur echtes Drehen zählt, nicht der Nachlauf (Damping) eines früheren Drehens nach einem Kameraflug
controls.addEventListener('start', () => orbiting = true);
controls.addEventListener('end', () => orbiting = false);
controls.addEventListener('change', () => { // gedreht statt nur verschoben/gezoomt: flache Ansicht verlassen wie Shapr3D
  if (!orbiting || fly || camera.fov === FOV || !flatDir || camera.position.clone().sub(controls.target).normalize().dot(flatDir) > 0.99999) return;
  unflat(true); lookBack = null; flatDir = null;
});
wakeShadow();
renderer.setAnimationLoop(now => {
  stepFly();
  stepWheel();
  controls.update();
  if (!fly && !wheel.left && now > awake && now - lastDraw < 1000) return;
  lastDraw = now;
  scaleHandles();
  orthoProjection();
  renderer.render(scene, camera);
  renderCube();
  updateScale();
  originPlanes.visible = gridAllowed();
  updateGrid();
  const view = camera.position.clone().sub(controls.target).normalize();
  for (const a of axes) a.line.visible = Math.abs(a.d.dot(view)) < 0.995; // Blick längs der Achse: sie wäre nur ein störender Strich durchs Bild
  originPlanes.scale.setScalar(pxSize());
  updateDims();
  placeMeasureLabel();
});

try { const s = localStorage.getItem('openform'); if (s) load(s); } catch {}
refresh();
// Desktop: per Doppelklick auf eine .ofc-Datei gestartet → diese öffnen
if (isDesktop) initialFile().then(async p => { if (p) opened(p, await readFile(p), p); }).catch(e => alert('Datei konnte nicht geöffnet werden: ' + e));

// Maßstab: runde Länge (1, 2 oder 5 × 10ⁿ mm), die auf Höhe des Drehpunkts etwa 100 Pixel lang ist
const scaleBar = $('scale');
function updateScale() {
  const u = 100 * pxSize() / U(), e = 10 ** Math.floor(Math.log10(u)), nice = [5, 2, 1].find(k => k * e <= u)! * e; // in Anzeigeeinheit
  const label = `${+nice.toFixed(4)} ${display.unit}`;
  (scaleBar.firstElementChild as HTMLElement).style.width = `${nice * U() / pxSize()}px`;
  if (scaleBar.lastElementChild!.textContent !== label) scaleBar.lastElementChild!.textContent = label;
}
